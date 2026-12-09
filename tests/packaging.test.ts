import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (p: string) => readFileSync(path.join(root, p), "utf8");
const json = (p: string) => JSON.parse(read(p));
const pkg = json("package.json");

function frontmatter(text: string): Record<string, string> {
  const m = /^---\n([\s\S]*?)\n---\n/.exec(text);
  assert.ok(m, "file must start with YAML frontmatter");
  const out: Record<string, string> = {};
  let key = "";
  for (const line of m[1].split("\n")) {
    const kv = /^([a-zA-Z_-]+):\s*(.*)$/.exec(line);
    if (kv) {
      key = kv[1];
      out[key] = kv[2] === ">-" ? "" : kv[2];
    } else if (key) {
      out[key] = `${out[key]} ${line.trim()}`.trim();
    }
  }
  return out;
}

test("Claude Code and Cursor manifests agree with package.json", () => {
  const claude = json(".claude-plugin/plugin.json");
  const cursor = json(".cursor-plugin/plugin.json");
  for (const manifest of [claude, cursor]) {
    assert.equal(manifest.name, pkg.name);
    assert.equal(manifest.version, pkg.version);
  }
  assert.match(read("src/version.ts"), new RegExp(`VERSION = "${pkg.version.replace(/\./g, "\\.")}"`), "src/version.ts reports a different version");
  assert.match(read("src/index.ts"), /version: VERSION/, "src/index.ts must report VERSION");
  const lock = json("package-lock.json");
  assert.equal(lock.version, pkg.version);
  assert.equal(lock.packages[""].version, pkg.version);
  const market = json(".claude-plugin/marketplace.json");
  assert.equal(market.plugins.length, 1);
  assert.equal(market.plugins[0].name, pkg.name);
  assert.equal(market.plugins[0].source, "./");
});

test("both plugins start the bundled MCP server", () => {
  const claude = json(".claude-plugin/plugin.json").mcpServers["magento-review"];
  const cursor = json("mcp.json").mcpServers["magento-review"];
  assert.deepEqual(claude.args, ["${CLAUDE_PLUGIN_ROOT}/server/magento-review-mcp.mjs"]);
  assert.deepEqual(cursor.args, ["${CURSOR_PLUGIN_ROOT}/server/magento-review-mcp.mjs"]);
  assert.ok(existsSync(path.join(root, "server/magento-review-mcp.mjs")), "run `npm run bundle`");
  const banner = read("server/magento-review-mcp.mjs").split("\n", 3).join("\n");
  assert.match(banner, new RegExp(`v${pkg.version.replace(/\./g, "\\.")}:`), "bundle is stale; run `npm run bundle`");
});

test("every skill has a portable name and description", () => {
  const dirs = readdirSync(path.join(root, "skills"), { withFileTypes: true }).filter(d => d.isDirectory());
  assert.ok(dirs.length > 0);
  for (const dir of dirs) {
    const fm = frontmatter(read(`skills/${dir.name}/SKILL.md`));
    assert.equal(fm.name, dir.name, `${dir.name}: name must match its folder`);
    assert.match(fm.name, /^[a-z0-9]+(-[a-z0-9]+)*$/);
    assert.ok(fm.description && fm.description.length >= 80, `${dir.name}: description too short`);
    assert.ok(fm.description.length <= 1024, `${dir.name}: description over 1024 characters`);
    assert.ok(!/[<>]/.test(fm.description), `${dir.name}: no angle brackets in description`);
    assert.ok(/\bUse when\b/.test(fm.description), `${dir.name}: description should say when to use it`);
  }
});

test("every review skill ends in the 4-section report", () => {
  for (const dir of readdirSync(path.join(root, "skills"))) {
    if (dir === "magento-review-report") continue;
    assert.match(read(`skills/${dir}/SKILL.md`), /format_review_report/, `${dir} must hand off to format_review_report`);
  }
});

test("Cursor rule has valid frontmatter", () => {
  const fm = frontmatter(read("rules/magento-review.mdc"));
  assert.ok(fm.description);
  assert.equal(fm.alwaysApply, "true");
});

test("every skill ships references that its SKILL.md links to", () => {
  for (const dir of readdirSync(path.join(root, "skills"))) {
    const refDir = path.join(root, "skills", dir, "references");
    assert.ok(existsSync(refDir), `${dir}: references/ folder missing`);
    const refs = readdirSync(refDir).filter(f => f.endsWith(".md"));
    assert.ok(refs.length > 0, `${dir}: references/ is empty`);
    const skill = read(`skills/${dir}/SKILL.md`);
    for (const ref of refs) {
      assert.ok(skill.includes(`(references/${ref})`), `${dir}: SKILL.md does not link references/${ref}`);
    }
  }
});

test("relative links in skills and references resolve", () => {
  for (const dir of readdirSync(path.join(root, "skills"))) {
    const base = path.join(root, "skills", dir);
    const files = ["SKILL.md", ...readdirSync(path.join(base, "references")).map(f => `references/${f}`)];
    for (const file of files) {
      const text = readFileSync(path.join(base, file), "utf8");
      for (const m of text.matchAll(/\]\(([^)#\s]+)\)/g)) {
        const target = m[1];
        if (/^[a-z]+:/i.test(target)) continue;
        assert.ok(existsSync(path.resolve(path.dirname(path.join(base, file)), target)), `${dir}/${file}: broken link ${target}`);
      }
    }
  }
});

test("Magento fact references cite official sources", () => {
  const internal = new Set(["review-workflow.md", "severity-and-ratings.md", "example-report.md"]);
  for (const dir of readdirSync(path.join(root, "skills"))) {
    for (const ref of readdirSync(path.join(root, "skills", dir, "references"))) {
      if (internal.has(ref)) continue;
      const text = read(`skills/${dir}/references/${ref}`);
      const sources = text.split(/^## Sources/m)[1] ?? "";
      const urls = sources.match(/https:\/\/(developer\.adobe\.com|experienceleague\.adobe\.com|docs\.hyva\.io)\/\S+/g) ?? [];
      assert.ok(urls.length > 0, `${dir}/references/${ref}: no official sources listed`);
    }
  }
});
