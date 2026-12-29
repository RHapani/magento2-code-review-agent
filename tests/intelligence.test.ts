import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { loadConfig } from "../src/core/config.js";
import { parseConstructor } from "../src/intelligence/di.js";
import { parsePhpReturnArray } from "../src/intelligence/php-array.js";
import { registerTools } from "../src/tools/register.js";

// Expected results in this file were checked against Magento 2.4.7's own ObjectManager.
const XSI = 'xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"';

function shop(configPhp?: string) {
  const root = mkdtempSync(path.join(tmpdir(), "mrv-intel-"));
  const put = (file: string, text: string) => {
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    writeFileSync(path.join(root, file), text);
  };
  put("app/etc/di.xml", `<config ${XSI}><preference for="Acme\\One\\Api\\SvcInterface" type="Acme\\One\\Model\\Legacy"/></config>`);
  put("app/etc/env.php", "<?php return ['system' => ['default' => ['acme' => ['general' => ['label' => 'FROM_ENV']]]]];");
  put("app/etc/config.php", configPhp ?? `<?php
return [
    // One loads after Two on purpose
    'modules' => ['Acme_Two' => 1, 'Acme_One' => 1, 'Acme_Off' => 0],
    'system' => ['default' => ['acme' => ['general' => ['label' => 'locked']]]]
];`);
  for (const m of ["One", "Two", "Off", "New"]) {
    put(`app/code/Acme/${m}/registration.php`, `<?php\nuse Magento\\Framework\\Component\\ComponentRegistrar;\nComponentRegistrar::register(ComponentRegistrar::MODULE, 'Acme_${m}', __DIR__);`);
    put(`app/code/Acme/${m}/etc/module.xml`, `<config><module name="Acme_${m}"/></config>`);
  }
  put("app/code/Acme/One/Api/SvcInterface.php", "<?php\nnamespace Acme\\One\\Api;\ninterface SvcInterface { public function run($a); }");
  put("app/code/Acme/One/Model/Base.php", "<?php\nnamespace Acme\\One\\Model;\nclass Base { public function __construct(protected Dep $dep, array $list = [], ?string $label = null) {} }");
  put("app/code/Acme/One/Model/Svc.php", "<?php\nnamespace Acme\\One\\Model;\nclass Svc extends Base implements \\Acme\\One\\Api\\SvcInterface { public function run($a) {} final public function locked() {} }");
  put("app/code/Acme/One/Model/Dep.php", "<?php\nnamespace Acme\\One\\Model;\nclass Dep { public function __construct(\\Acme\\One\\Api\\SvcInterface $svc) {} }");
  put("app/code/Acme/One/Plugin/A.php", "<?php\nnamespace Acme\\One\\Plugin;\nclass A { public function beforeRun($s, $a) {} public function afterRun($s, $r) {} }");
  put("app/code/Acme/One/Plugin/B.php", "<?php\nnamespace Acme\\One\\Plugin;\nclass B extends A { public function aroundRun($s, callable $p, $a) {} }");
  put("app/code/Acme/One/etc/di.xml", `<config ${XSI}>
<preference for="Acme\\One\\Api\\SvcInterface" type="Acme\\One\\Model\\Svc"/>
<virtualType name="AcmeVirtual" type="Acme\\One\\Model\\Svc"><arguments>
  <argument name="list" xsi:type="array"><item name="x" xsi:type="string">1</item><item name="y" xsi:type="string">2</item></argument>
  <argument name="typo" xsi:type="string">z</argument>
</arguments></virtualType>
<type name="Acme\\One\\Model\\Base"><arguments><argument name="label" xsi:type="string">base</argument></arguments></type>
<type name="Acme\\One\\Api\\SvcInterface"><plugin name="b" type="Acme\\One\\Plugin\\B" sortOrder="20"/></type>
<type name="Acme\\One\\Model\\Svc"><plugin name="a" type="Acme\\One\\Plugin\\A" sortOrder="10"/><plugin name="c" type="Acme\\One\\Plugin\\A" sortOrder="30"/></type>
</config>`);
  put("app/code/Acme/Two/etc/di.xml", `<config ${XSI}><preference for="Acme\\One\\Api\\SvcInterface" type="Acme\\Two\\Never"/></config>`);
  put("app/code/Acme/Off/etc/di.xml", `<config ${XSI}><preference for="Acme\\One\\Api\\SvcInterface" type="Acme\\Off\\Never"/></config>`);
  put("app/code/Acme/Two/etc/frontend/di.xml", `<config ${XSI}>
<virtualType name="AcmeVirtual"><arguments><argument name="list" xsi:type="array"><item name="y" xsi:type="string">9</item></argument></arguments></virtualType>
<type name="Acme\\One\\Model\\Svc"><plugin name="c"/></type></config>`);
  put("app/code/Acme/Two/etc/adminhtml/di.xml", `<config ${XSI}><type name="Acme\\One\\Model\\Svc"><plugin name="b" disabled="true"/></type></config>`);
  put("app/code/Acme/One/etc/events.xml", '<config><event name="acme_save"><observer name="one" instance="Acme\\One\\Missing"/><observer name="two" instance="Acme\\One\\Model\\Dep"/></event></config>');
  put("app/code/Acme/Two/etc/frontend/events.xml", '<config><event name="acme_save"><observer name="two" disabled="true"/></event></config>');
  put("app/code/Acme/One/etc/frontend/routes.xml", '<config><router id="standard"><route id="acme" frontName="acme"><module name="Acme_One"/></route></router></config>');
  put("app/code/Acme/Two/etc/frontend/routes.xml", '<config><router id="standard"><route id="other" frontName="acme"><module name="Acme_Two"/></route><route id="acme"><module name="Acme_Two" before="Acme_One"/></route></router></config>');
  for (const m of ["One", "Two"]) put(`app/code/Acme/${m}/Controller/Index/View.php`, "<?php");
  put("app/code/Acme/One/etc/config.xml", "<config><default><acme><general><label>default</label><api_key>s3cr3t-value</api_key><password_lifetime>90</password_lifetime></general></acme></default><websites><base><acme><general><label>web</label></general></acme></base></websites></config>");
  put("app/code/Acme/One/etc/adminhtml/system.xml", '<config><system><section id="acme"><group id="general"><field id="label" type="text"><label>Label</label></field></group></section></system></config>');
  put("app/code/Acme/One/view/frontend/templates/box.phtml", "module");
  put("app/code/Acme/One/view/frontend/layout/default.xml", '<page><body><referenceContainer name="content"><block name="acme.box" class="Acme\\One\\Block\\Box" template="Acme_One::box.phtml"/></referenceContainer></body></page>');
  for (const [t, parent] of [["base", ""], ["child", "<parent>Acme/base</parent>"]]) {
    put(`app/design/frontend/Acme/${t}/registration.php`, `<?php\nuse \\Magento\\Framework\\Component\\ComponentRegistrar;\nComponentRegistrar::register(ComponentRegistrar::THEME, 'frontend/Acme/${t}', __DIR__);`);
    put(`app/design/frontend/Acme/${t}/theme.xml`, `<theme><title>t</title>${parent}</theme>`);
  }
  put("app/design/frontend/Acme/base/Acme_One/templates/box.phtml", "base theme");
  put("app/design/frontend/Acme/child/Acme_One/layout/default.xml", '<page><body><referenceBlock name="acme.box" remove="true"/></body></page>');
  return { root, put };
}

async function connect(root: string) {
  const server = new McpServer({ name: "t", version: "0" });
  registerTools(server, loadConfig({ MAGENTO_PROJECT_ROOT: root }));
  const client = new Client({ name: "c", version: "0" });
  const [a, b] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(a), client.connect(b)]);
  const raw = async (name: string, args: Record<string, unknown> = {}) => (await client.callTool({ name, arguments: args })) as { isError?: boolean; content: Array<{ text: string }> };
  const call = async (name: string, args: Record<string, unknown> = {}) => {
    const r = await raw(name, args);
    assert.ok(!r.isError, r.content[0].text);
    return JSON.parse(r.content[0].text);
  };
  return { client, raw, call };
}

test("lookup tools are listed as read-only next to the existing tools", async () => {
  const { client } = await connect(shop().root);
  const { tools } = await client.listTools();
  const lookup = ["resolve_di_preference", "find_class_plugins", "resolve_virtual_type", "trace_class_dependencies", "find_event_observers", "find_route_conflicts", "get_effective_config", "find_layout_blocks", "find_template_override"];
  for (const name of lookup) assert.equal(tools.find(t => t.name === name)?.annotations?.readOnlyHint, true, name);
  for (const name of ["review_path", "review_git_diff", "review_file", "format_review_report"]) assert.ok(tools.some(t => t.name === name), name);
  assert.equal(tools.length, 13 + lookup.length);
});

test("preference: config.php order decides, disabled modules are ignored", async () => {
  const { call } = await connect(shop().root);
  const r = await call("resolve_di_preference", { type: "\\Acme\\One\\Api\\SvcInterface" });
  assert.equal(r.resolvesTo, "Acme\\One\\Model\\Svc");
  assert.equal(r.file, "app/code/Acme/One/Model/Svc.php");
  assert.deepEqual(r.chain[0].declarations.map((d: { module: string; wins: boolean }) => [d.module, d.wins]), [["app/etc", false], ["Acme_Two", false], ["Acme_One", true]]);
  assert.ok(r.notes.some((n: string) => /does not list them.*Acme_New/.test(n)));
});

test("plugins: inheritance, around nesting and area overrides", async () => {
  const { call } = await connect(shop().root);
  const global = await call("find_class_plugins", { class: "Acme\\One\\Api\\SvcInterface", method: "run", area: "global" });
  assert.equal(global.interceptedClass, "Acme\\One\\Model\\Svc");
  assert.deepEqual(global.callOrder.map((s: string) => s.replace(/ \(Acme.*/, "")), [
    "before: a", "before: b", "around (until $proceed): b", "before: c", "original method", "after: c", "around (after $proceed): b", "after: a", "after: b"
  ]);
  const admin = await call("find_class_plugins", { class: "Acme\\One\\Model\\Svc", area: "adminhtml" });
  const b = admin.plugins.find((p: { name: string }) => p.name === "b");
  assert.equal(b.disabled, true);
  assert.equal(b.class, "Acme\\One\\Plugin\\B");
});

test("plugins: repeating a plugin in another area without sortOrder resets it to 0", async () => {
  const { call } = await connect(shop().root);
  const r = await call("find_class_plugins", { class: "Acme\\One\\Model\\Svc", area: "frontend" });
  assert.deepEqual(r.plugins.map((p: { name: string; sortOrder: number }) => [p.name, p.sortOrder]), [["c", 0], ["a", 10], ["b", 20]]);
  assert.match(r.plugins[0].warning, /sortOrder 30 was reset to 0: app\/code\/Acme\/Two\/etc\/frontend\/di\.xml:3/);
});

test("plugins: repeating a plugin on a child class without sortOrder resets it too", async () => {
  const { root, put } = shop();
  put("app/code/Acme/One/Model/Child.php", "<?php\nnamespace Acme\\One\\Model;\nclass Child extends Svc {}");
  put("app/code/Acme/Two/etc/graphql/di.xml", `<config ${XSI}><type name="Acme\\One\\Model\\Child"><plugin name="c" type="Acme\\One\\Plugin\\A"/></type></config>`);
  const { call } = await connect(root);
  const r = await call("find_class_plugins", { class: "Acme\\One\\Model\\Child", area: "graphql" });
  assert.equal(r.plugins[0].name, "c");
  assert.match(r.plugins[0].warning, /sortOrder 30 was reset to 0: app\/code\/Acme\/Two\/etc\/graphql/);
  assert.equal(r.plugins.filter((p: { warning?: string }) => p.warning).length, 1);
});

test("plugins: final methods are reported", async () => {
  const { call } = await connect(shop().root);
  const r = await call("find_class_plugins", { class: "Acme\\One\\Model\\Svc", method: "locked" });
  assert.match(r.problems[0], /final/);
});

test("virtual type: inherited arguments; an area file replaces the whole array", async () => {
  const { call } = await connect(shop().root);
  const g = await call("resolve_virtual_type", { type: "AcmeVirtual", area: "global" });
  assert.equal(g.class, "Acme\\One\\Model\\Svc");
  assert.deepEqual(Object.keys(g.arguments.list.items), ["x", "y"]);
  assert.equal(g.arguments.label.value, "base");
  assert.match(g.problems.join(), /"typo" does not match/);
  const f = await call("resolve_virtual_type", { type: "AcmeVirtual", area: "frontend" });
  assert.deepEqual(Object.keys(f.arguments.list.items), ["y"]);
});

test("dependencies: preference followed, circular dependency reported", async () => {
  const { call } = await connect(shop().root);
  const r = await call("trace_class_dependencies", { class: "Acme\\One\\Model\\Svc", depth: 3 });
  assert.equal(r.constructorOwner, "Acme\\One\\Model\\Base");
  assert.equal(r.dependencies[0].dependencies[0].via, "preference");
  assert.deepEqual(r.cycles, [["Acme\\One\\Model\\Svc", "Acme\\One\\Model\\Dep", "Acme\\One\\Model\\Svc"]]);
  assert.equal(r.dependencies[2].value, "base");
});

test("constructor parsing: grouped use, promotion, unions, attributes", () => {
  const params = parseConstructor(`<?php
namespace A\\B;
use X\\{Y, Z\\W as Q};
class C { public function __construct(private readonly Y $y, #[\\SensitiveParameter] ?Q $q = null, int|string $n = 5, \\D\\E|null $e = null, array $l = ['a,b' => [1, 2]], Local ...$rest) {} }`);
  assert.deepEqual(params.map(p => [p.name, p.type, p.optional]), [["y", "X\\Y", false], ["q", "X\\Z\\W", true], ["n", "int|string", true], ["e", "D\\E", true], ["l", "array", true], ["rest", "A\\B\\Local", false]]);
});

test("observers: area file can disable one; missing classes are problems", async () => {
  const { call } = await connect(shop().root);
  const r = await call("find_event_observers", { event: "ACME_save" });
  assert.deepEqual(r.observers.map((o: { name: string; disabled: boolean }) => [o.name, o.disabled]), [["one", false], ["two", true]]);
  assert.match(r.problems[0], /Acme\\One\\Missing does not exist/);
});

test("routes: a shared frontName is a conflict, a repeated action an override", async () => {
  const { call } = await connect(shop().root);
  const r = await call("find_route_conflicts", {});
  assert.equal(r.confirmedConflicts[0].frontName, "acme");
  assert.deepEqual(r.controllerOverrides, [{ route: "acme", action: "Index/View", used: "app/code/Acme/Two/Controller/Index/View.php", shadowed: ["app/code/Acme/One/Controller/Index/View.php"] }]);
});

test("config: locked values win, secrets are hidden and env.php is never read", async () => {
  const { raw, call } = await connect(shop().root);
  const r = await call("get_effective_config", { path: "acme/general" });
  const value = (p: string, scope = "default") => r.values.find((v: { path: string; scope: string }) => v.path === `acme/general/${p}` && v.scope === scope).value;
  assert.equal(value("label"), "locked");
  assert.equal(value("label", "websites/base"), "web");
  assert.equal(value("password_lifetime"), "90");
  const text = (await raw("get_effective_config", { path: "acme" })).content[0].text;
  assert.doesNotMatch(text, /s3cr3t-value|FROM_ENV/);
});

test("templates and layout: parent theme override used, removal in child theme shown", async () => {
  const { call } = await connect(shop().root);
  const t = await call("find_template_override", { template: "Acme_One::box.phtml", theme: "Acme/child" });
  assert.equal(t.perTheme[0].used, "app/design/frontend/Acme/base/Acme_One/templates/box.phtml");
  assert.equal(t.moduleFile, "app/code/Acme/One/view/frontend/templates/box.phtml");
  const l = await call("find_layout_blocks", { blockClass: "Acme\\One\\Block\\Box" });
  assert.deepEqual(l.hits.map((h: { action: string; owner: string }) => [h.action, h.owner]), [["declares", "Acme_One"], ["removes", "theme Acme/child"]]);
});

test("edits are picked up without restarting the server", async () => {
  const { root, put } = shop();
  const { call } = await connect(root);
  await call("resolve_di_preference", { type: "Acme\\One\\Api\\SvcInterface" });
  put("app/code/Acme/One/etc/di.xml", `<config ${XSI}><preference for="Acme\\One\\Api\\SvcInterface" type="Acme\\One\\Model\\Changed"/></config>`);
  const r = await call("resolve_di_preference", { type: "Acme\\One\\Api\\SvcInterface" });
  assert.equal(r.resolvesTo, "Acme\\One\\Model\\Changed");
  assert.match(r.problems[0], /does not exist/);
});

test("invalid input is rejected and an unreadable config.php is reported, not guessed", async () => {
  const { raw } = await connect(shop().root);
  assert.equal((await raw("find_template_override", { template: "Acme_One::../../../../etc/env.php" })).isError, true);
  assert.equal((await raw("resolve_di_preference", { type: "../../etc/passwd" })).isError, true);
  assert.equal((await raw("find_layout_blocks", {})).isError, true);
  const { call } = await connect(shop("<?php return ['modules' => getModules()];").root);
  const r = await call("resolve_di_preference", { type: "Acme\\One\\Api\\SvcInterface" });
  assert.ok(r.notes.some((n: string) => /could not be read as a plain array.*estimated/.test(n)));
});

test("php array reader accepts literals only", () => {
  const v = parsePhpReturnArray("<?php\nreturn array('a' => ['b' => 1, 2 => \"x\", 'y'], 'c' => null,);");
  assert.deepEqual([...(v!.get("a") as Map<string, unknown>)], [["b", 1], ["2", "x"], ["3", "y"]]);
  assert.equal(parsePhpReturnArray("<?php return ['a' => getenv('X')];"), undefined);
  assert.equal(parsePhpReturnArray("<?php return ['a' => \"$x\"];"), undefined);
});
