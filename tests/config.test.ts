import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { mkdirSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { loadConfig, resolveProjectRoot } from "../src/core/config.js";
import { pickRoot } from "../src/core/client-roots.js";
import { withProjectRoot } from "../src/tools/register.js";

const cwd = mkdtempSync(path.join(tmpdir(), "mrv-cwd-"));

test("unset or blank MAGENTO_PROJECT_ROOT uses the start folder", () => {
  assert.deepEqual(resolveProjectRoot(undefined, cwd), { root: cwd });
  assert.deepEqual(resolveProjectRoot("   ", cwd), { root: cwd });
});

test("unexpanded editor placeholders are ignored", () => {
  for (const raw of ["${workspaceFolder}", "${env:HOME}/shop", "$HOME/shop"]) {
    const r = resolveProjectRoot(raw, cwd);
    assert.equal(r.root, cwd);
    assert.match(r.ignored ?? "", /unexpanded/);
  }
});

test("a missing folder or a file is ignored", () => {
  assert.match(resolveProjectRoot(path.join(cwd, "nope"), cwd).ignored ?? "", /not an existing folder/);
  const file = path.join(cwd, "file.txt");
  writeFileSync(file, "x");
  assert.equal(resolveProjectRoot(file, cwd).root, cwd);
});

test("an existing folder is used, relative paths resolve from the start folder", () => {
  const other = mkdtempSync(path.join(tmpdir(), "mrv-root-"));
  assert.deepEqual(resolveProjectRoot(other, cwd), { root: other });
  assert.deepEqual(resolveProjectRoot(".", cwd), { root: cwd });
});

test("walks up from a subfolder to the Magento root, else keeps the open folder", async () => {
  const { findMagentoRoot } = await import("../src/core/config.js");
  const { mkdirSync } = await import("node:fs");
  const shop = mkdtempSync(path.join(tmpdir(), "mrv-shop-"));
  mkdirSync(path.join(shop, "bin"));
  writeFileSync(path.join(shop, "bin", "magento"), "");
  const sub = path.join(shop, "app", "code", "Acme");
  mkdirSync(sub, { recursive: true });
  assert.equal(findMagentoRoot(sub), shop);
  assert.equal(findMagentoRoot(shop), shop);
  const plain = mkdtempSync(path.join(tmpdir(), "mrv-plain-"));
  assert.equal(findMagentoRoot(plain), plain);
});

function magentoShop(prefix = "mrv-shop-") {
  const shop = mkdtempSync(path.join(tmpdir(), prefix));
  mkdirSync(path.join(shop, "bin"));
  writeFileSync(path.join(shop, "bin", "magento"), "");
  mkdirSync(path.join(shop, "app", "code", "Acme", "Ajax"), { recursive: true });
  writeFileSync(path.join(shop, "app", "code", "Acme", "Ajax", "registration.php"), "<?php\n");
  return shop;
}

function fakeServer() {
  const registered = new Map<string, { meta: { inputSchema?: Record<string, unknown>; description?: string }; cb: (...a: unknown[]) => Promise<{ content: { text?: string }[]; isError?: boolean }> }>();
  const fake = { registerTool: (name: string, meta: never, cb: never) => { registered.set(name, { meta, cb }); } };
  return { fake, registered };
}

test("server folder counts only when it is a Magento project", () => {
  const shop = magentoShop();
  const inside = loadConfig({}, path.join(shop, "app", "code"));
  assert.equal(inside.projectRoot, shop);
  assert.equal(inside.rootSource, "server folder");
  const plain = mkdtempSync(path.join(tmpdir(), "mrv-plain-"));
  assert.equal(loadConfig({}, plain).rootSource, "unresolved");
  assert.equal(loadConfig({ MAGENTO_PROJECT_ROOT: "${workspaceFolder}" }, plain).rootSource, "unresolved");
  assert.equal(loadConfig({ MAGENTO_PROJECT_ROOT: shop }, plain).rootSource, "MAGENTO_PROJECT_ROOT");
});

test("editor roots: a Magento workspace folder wins over other folders", () => {
  const shop = magentoShop();
  const other = mkdtempSync(path.join(tmpdir(), "mrv-other-"));
  assert.equal(pickRoot([pathToFileURL(other).href, pathToFileURL(shop).href]), shop);
  assert.equal(pickRoot([pathToFileURL(other).href]), other);
  assert.equal(pickRoot(["https://example.com", "file:///does/not/exist"]), undefined);
});

test("every tool result names the project root; projectRoot and absolute paths re-point it", async () => {
  const shop = magentoShop();
  const config = loadConfig({}, mkdtempSync(path.join(tmpdir(), "mrv-plugin-")));
  const { fake, registered } = fakeServer();
  const server = withProjectRoot(fake as never, config);
  server.registerTool("detect_magento_project", { description: "d" }, async () => ({ content: [{ type: "text" as const, text: config.projectRoot }] }));
  server.registerTool("review_file", { description: "r", inputSchema: { filePath: {} } }, async (a: { filePath: string }) => ({ content: [{ type: "text" as const, text: a.filePath }] }));
  server.registerTool("review_git_diff", { description: "g", inputSchema: {} }, async () => { throw new Error("not git"); });
  server.registerTool("format_review_report", { description: "f" }, async () => ({ content: [{ type: "text" as const, text: "report" }] }));

  assert.ok(registered.get("review_file")!.meta.inputSchema!.projectRoot, "projectRoot argument is offered");
  assert.ok(registered.get("detect_magento_project")!.meta.inputSchema!.projectRoot);
  assert.match(registered.get("review_file")!.meta.description!, /Never run pgrep/);
  assert.equal(registered.get("format_review_report")!.meta.inputSchema, undefined);

  const unresolved = await registered.get("detect_magento_project")!.cb({}, {});
  assert.match(unresolved.content.at(-1)!.text!, /not a Magento project.*projectRoot/);

  const byArg = await registered.get("detect_magento_project")!.cb({ projectRoot: shop }, {});
  assert.equal(byArg.content[0].text, shop);
  assert.equal(byArg.content.at(-1)!.text, `Project root used: ${shop} (from projectRoot argument)`);

  const bad = await registered.get("detect_magento_project")!.cb({ projectRoot: "${workspaceFolder}" }, {});
  assert.equal(bad.isError, true);

  const shop2 = magentoShop("mrv-shop2-");
  config.rootSource = "server folder";
  const abs = path.join(shop2, "app", "code", "Acme", "Ajax", "registration.php");
  const byPath = await registered.get("review_file")!.cb({ filePath: abs }, {});
  assert.equal(byPath.content[0].text, abs, "projectRoot is stripped, other args pass through");
  assert.equal(config.projectRoot, shop2);
  assert.match(byPath.content.at(-1)!.text!, /from absolute path/);

  const err = await registered.get("review_git_diff")!.cb({}, {});
  assert.equal(err.isError, true);
  assert.match(err.content[0].text!, /^not git .*projectRoot.*Do not inspect processes/);

  const rep = await registered.get("format_review_report")!.cb({}, {});
  assert.deepEqual(rep.content.map(c => c.text), ["report"]);
});

test("get_server_info reports the running version", async () => {
  const { registerTools } = await import("../src/tools/register.js");
  const { VERSION } = await import("../src/version.js");
  const { fake, registered } = fakeServer();
  const all = { ...fake, registerPrompt: () => {}, registerResource: () => {} };
  const config = loadConfig({}, magentoShop());
  registerTools(all as never, config);
  const r = await registered.get("get_server_info")!.cb({}, {});
  const info = JSON.parse(r.content[0].text!);
  assert.equal(info.version, VERSION);
  assert.equal(info.projectRoot, config.projectRoot);
});
