import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { loadConfig } from "../src/core/config.js";
import { runReview } from "../src/engine.js";

const DIRS: Record<string, string> = {
  Magento_Core: "vendor/magento/module-core",
  Ext_Pay: "vendor/ext/module-pay/src",
  Ext_Ship: "vendor/ext/module-ship",
  Ext_Off: "vendor/ext/module-off",
  Acme_Shop: "app/code/Acme/Shop"
};

/** A project with a core module, three Composer extensions (one disabled) and one app/code module. */
function project(files: Record<string, Record<string, string>>) {
  const root = mkdtempSync(path.join(tmpdir(), "mrv-conf-"));
  const put = (file: string, text: string) => {
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    writeFileSync(path.join(root, file), text);
  };
  put("bin/magento", "");
  put("composer.json", "{}");
  put("app/etc/config.php", "<?php\nreturn ['modules' => ['Magento_Core' => 1, 'Ext_Pay' => 1, 'Acme_Shop' => 1, 'Ext_Ship' => 1, 'Ext_Off' => 0]];");
  put("vendor/composer/autoload_psr4.php", "<?php return array();");
  put("vendor/composer/autoload_files.php", `<?php\nreturn array(\n${Object.values(DIRS).filter(d => d.startsWith("vendor/")).map((d, i) => `'${i}' => $vendorDir . '${d.replace("vendor", "")}/registration.php',`).join("\n")}\n);`);
  for (const [name, dir] of Object.entries(DIRS)) {
    put(`${dir}/registration.php`, `<?php\nComponentRegistrar::register(ComponentRegistrar::MODULE, '${name}', __DIR__);`);
    put(`${dir}/etc/module.xml`, `<config><module name="${name}"/></config>`);
    for (const [file, xml] of Object.entries(files[name] ?? {})) put(`${dir}/${file}`, xml);
  }
  const review = async (scope: string, rule: string) => (await runReview(loadConfig({ MAGENTO_PROJECT_ROOT: root }), { paths: [scope] })).findings.filter(f => f.ruleId === rule);
  return { review };
}

const pref = (type: string) => ({ "etc/di.xml": `<config><preference for="Core\\Api\\X" type="${type}"/></config>` });
const plugin = (name: string, type: string, order: number) => ({ "etc/di.xml": `<config><type name="Core\\Model\\X"><plugin name="${name}" type="${type}" sortOrder="${order}"/></type></config>` });

test("preference clash with Composer modules names every module and the winner", async () => {
  const { review } = project({ Magento_Core: pref("Core\\Model\\X"), Ext_Pay: pref("Ext\\Pay\\X"), Ext_Ship: pref("Ext\\Ship\\X"), Ext_Off: pref("Ext\\Off\\X"), Acme_Shop: pref("Acme\\Shop\\X") });
  const found = await review("app/code/Acme/Shop", "DI.PREFERENCE_CONFLICT");
  assert.equal(found.length, 1);
  assert.equal(found[0].file, "app/code/Acme/Shop/etc/di.xml");
  const title = found[0].title;
  for (const part of ["Acme_Shop → Acme\\Shop\\X (app/code/Acme/Shop/etc/di.xml:1)", "Ext_Pay → Ext\\Pay\\X (vendor/ext/module-pay/src/etc/di.xml:1)", "Ext_Ship → Ext\\Ship\\X", "Magento default: Core\\Model\\X", "Wins: Ext_Ship"]) assert.ok(title.includes(part), `${part} in: ${title}`);
  assert.doesNotMatch(title, /Ext_Off/);
});

test("replacing only a core default is not a conflict", async () => {
  const { review } = project({ Magento_Core: pref("Core\\Model\\X"), Acme_Shop: pref("Acme\\Shop\\X") });
  assert.deepEqual(await review(".", "DI.PREFERENCE_CONFLICT"), []);
});

test("a clash between two Composer modules appears in whole-project reviews only", async () => {
  const { review } = project({ Ext_Pay: pref("Ext\\Pay\\X"), Ext_Ship: pref("Ext\\Ship\\X") });
  const all = await review(".", "DI.PREFERENCE_CONFLICT");
  assert.equal(all.length, 1);
  assert.match(all[0].title, /Ext_Pay.*Ext_Ship.*Wins: Ext_Ship/);
  assert.deepEqual(await review("app/code/Acme/Shop", "DI.PREFERENCE_CONFLICT"), []);
});

test("plugin names and sortOrder are compared with Composer modules", async () => {
  const named = project({ Ext_Pay: plugin("save", "Ext\\Pay\\P", 5), Acme_Shop: plugin("save", "Acme\\Shop\\P", 7) });
  assert.match((await named.review("app/code/Acme/Shop", "PLUGIN.NAME_OVERRIDE"))[0].title, /Ext_Pay → Ext\\Pay\\P.*Wins: Acme_Shop/);
  const order = project({ Magento_Core: plugin("c", "Core\\P", 10), Ext_Pay: plugin("a", "Ext\\Pay\\P", 10), Acme_Shop: plugin("b", "Acme\\Shop\\P", 10) });
  const found = await order.review("app/code/Acme/Shop", "PLUGIN.SORT_ORDER_CONFLICT");
  assert.match(found[0].title, /Ext_Pay a .*Acme_Shop b /);
  assert.doesNotMatch(found[0].title, /Magento_Core/);
});

test("routes, REST routes and observers are compared with Composer modules", async () => {
  const files = (m: string) => ({
    "etc/frontend/routes.xml": `<config><router id="standard"><route id="${m}" frontName="pay"><module name="${m}"/></route></router></config>`,
    "etc/webapi.xml": `<routes><route url="/V1/pay" method="GET"><service class="${m}\\Api" method="get"/><resources><resource ref="self"/></resources></route></routes>`,
    "etc/events.xml": `<config><event name="e"><observer name="o" instance="${m}\\O"/></event></config>`
  });
  const { review } = project({ Ext_Pay: files("Ext_Pay"), Acme_Shop: files("Acme_Shop") });
  assert.match((await review("app/code/Acme/Shop", "ROUTE.FRONTNAME_CONFLICT"))[0].title, /Ext_Pay route.*Wins: Ext_Pay/);
  assert.match((await review("app/code/Acme/Shop", "WEBAPI.ROUTE_CONFLICT"))[0].title, /Ext_Pay\\Api::get.*Wins: Acme_Shop/);
  assert.match((await review("app/code/Acme/Shop", "EVT.OBSERVER_NAME_CONFLICT"))[0].title, /Ext_Pay\\O.*Wins: Acme_Shop/);
});

test("switching a Composer module's observer off is not a conflict", async () => {
  const { review } = project({ Ext_Pay: { "etc/events.xml": '<config><event name="e"><observer name="o" instance="Ext\\O"/></event></config>' }, Acme_Shop: { "etc/events.xml": '<config><event name="e"><observer name="o" disabled="true"/></event></config>' } });
  assert.deepEqual(await review("app/code/Acme/Shop", "EVT.OBSERVER_NAME_CONFLICT"), []);
});
