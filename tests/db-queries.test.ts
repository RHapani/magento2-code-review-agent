import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { analyzePhp } from "../src/analyzers/php-heuristics.js";
import { analyzeTemplate } from "../src/analyzers/templates.js";
import { analyzeXml } from "../src/analyzers/xml/magento-xml.js";
import { DB_QUERY_CHECKS, unknownDbRuleRefs } from "../src/checklist/db-queries.js";
import { renderEvidence, jsonEvidence } from "../src/report/evidence.js";
import { renderReviewReport } from "../src/report/format.js";
import { loadConfig } from "../src/core/config.js";
import type { ReviewResult } from "../src/engine.js";
import "../src/engine.js";

const ids = (fs: Array<{ ruleId: string }>) => fs.map(f => f.ruleId);
const php = (src: string, p = "app/code/V/M/Model/X.php") => ids(analyzePhp(`<?php\n${src}`, { path: p, kind: "php" }));
const has = (r: string[], id: string) => assert.ok(r.includes(id), `${id} expected in ${r.join(", ")}`);
const lacks = (r: string[], id: string) => assert.ok(!r.includes(id), `${id} not expected in ${r.join(", ")}`);

test("all 21 mandatory DB checks exist, in order, with registered rules", () => {
  assert.equal(DB_QUERY_CHECKS.length, 21);
  assert.deepEqual(DB_QUERY_CHECKS.map(c => c.id), Array.from({ length: 21 }, (_, i) => `DB${String(i + 1).padStart(2, "0")}`));
  assert.deepEqual(unknownDbRuleRefs(), []);
  for (const c of DB_QUERY_CHECKS) assert.ok(c.verify.length > 20, `${c.id} has reviewer guidance`);
});

test("DB01/DB02: queries inside array_map callbacks and via helper methods are loops too", () => {
  has(php("class X { function a($ids) { return array_map(fn($id) => $this->productRepository->getById($id), $ids); } }"), "MAGENTO.DB.LOAD_IN_LOOP");
  const hidden = analyzePhp("<?php\nclass X {\n function run($ids) {\n  foreach ($ids as $id) {\n   $this->name($id);\n  }\n }\n private function name($id) {\n  return $this->connection->fetchOne($this->select);\n }\n}\n", { path: "app/code/V/M/Model/X.php", kind: "php" });
  const f = hidden.find(x => x.ruleId === "MAGENTO.DB.LOAD_IN_LOOP" && x.line === 5);
  assert.ok(f, "loop calling a querying helper is flagged");
  assert.match(f!.title, /\$this->name\(\)/);
  lacks(php("class X { function a($ids) { return array_map('intval', $ids); } }"), "MAGENTO.DB.LOAD_IN_LOOP");
});

test("DB04/DB10: Select builder without columns and '*' columns are flagged", () => {
  has(php("$s = $this->connection->select()->from($this->getTable('acme_log'));"), "MAGENTO.DB.SELECT_NO_COLUMNS");
  lacks(php("$s = $this->connection->select()->from(['l' => $this->getTable('acme_log')], ['id', 'sku']);"), "MAGENTO.DB.SELECT_NO_COLUMNS");
  has(php("$s = $this->connection->select()->from(['l' => 'acme_log'], '*');"), "MAGENTO.DB.SELECT_STAR");
  has(php("$s = $c->getSelect()->columns(['main_table.*']);"), "MAGENTO.DB.SELECT_STAR");
});

test("DB05: whole product loaded to read one attribute", () => {
  has(php("$n = $this->productRepository->getById($id)->getName();"), "MAGENTO.EAV.FULL_LOAD_FOR_ATTRIBUTE");
  lacks(php("$p = $this->productRepository->getById($id);"), "MAGENTO.EAV.FULL_LOAD_FOR_ATTRIBUTE");
});

test("DB06/DB14: same entity loaded twice outside loops", () => {
  has(php("class X {\n function a($id) { return $this->productRepository->getById($id); }\n function b($id) { return $this->productRepository->getById($id)->getSku(); }\n}"), "MAGENTO.DB.REPEATED_LOAD");
  lacks(php("class X {\n function a($id) { return $this->productRepository->getById($id); }\n function b($sku) { return $this->productRepository->get($sku); }\n}"), "MAGENTO.DB.REPEATED_LOAD");
});

test("DB09: manual join on an EAV value table", () => {
  has(php("$s->joinLeft(['v' => $this->getTable('catalog_product_entity_varchar')], 'v.entity_id = e.entity_id', ['value']);"), "MAGENTO.DB.JOIN_EAV_VALUE_TABLE");
});

test("DB11/DB12: getList without page size, unbounded fetchAll, whole product collection", () => {
  has(php("class X { function a() { $c = $this->searchCriteriaBuilder->create(); return $this->orderRepository->getList($c)->getItems(); } }"), "MAGENTO.DB.SEARCH_CRITERIA_NO_PAGE");
  lacks(php("class X { function a() { $c = $this->searchCriteriaBuilder->setPageSize(100)->create(); return $this->orderRepository->getList($c); } }"), "MAGENTO.DB.SEARCH_CRITERIA_NO_PAGE");
  has(php("class X { function a() { return $this->connection->fetchAll($this->connection->select()->from('acme_log', ['id'])); } }"), "MAGENTO.DB.FETCH_UNBOUNDED");
  has(php("class X { function a() { $c = $this->productCollectionFactory->create(); $c->addAttributeToFilter('status', 1); foreach ($c as $p) {} } }"), "MAGENTO.DB.ALL_PRODUCTS");
  lacks(php("class X { function a() { $c = $this->productCollectionFactory->create(); $c->setPageSize(500); } }"), "MAGENTO.DB.ALL_PRODUCTS");
});

test("DB13: COUNT used for existence and inside loops", () => {
  has(php("if ($collection->getSize() > 0) { return true; }"), "MAGENTO.DB.COUNT_FOR_EXISTENCE");
  has(php("if (!$collection->getSize()) { return; }"), "MAGENTO.DB.COUNT_FOR_EXISTENCE");
  has(php("foreach ($ids as $id) { $n = $this->connection->fetchOne('SELECT COUNT(*) FROM t WHERE id = ?', [$id]); }"), "MAGENTO.DB.COUNT_IN_LOOP");
});

test("DB17: fetch calls in templates count as data loading", () => {
  const r = ids(analyzeTemplate("<?php $rows = $block->getConnection()->fetchAll($sql); ?>", { path: "app/code/V/M/view/frontend/templates/x.phtml", kind: "phtml" } as never));
  has(r, "TPL.BUSINESS_LOGIC");
});

test("DB18: plugin methods that hit the database", () => {
  const src = "class P {\n public function afterGetName($subject, $result) {\n  return $this->productRepository->getById($subject->getId())->getSku();\n }\n}";
  has(php(src, "app/code/V/M/Plugin/ProductPlugin.php"), "MAGENTO.PLUGIN.DB_CALL");
  lacks(php("class P {\n public function afterGetName($subject, $result) {\n  return strtoupper($result);\n }\n}", "app/code/V/M/Plugin/ProductPlugin.php"), "MAGENTO.PLUGIN.DB_CALL");
});

test("DB21: per-item stock and price calls in a cart loop", () => {
  const src = "class C { function a($quote) { foreach ($quote->getAllVisibleItems() as $item) {\n $qty = $this->getProductSalableQty->execute($item->getSku(), 1);\n $s = $this->stockRegistry->getStockItem($item->getProductId());\n $p = $item->getProduct()->getFinalPrice();\n } } }";
  const r = php(src);
  has(r, "MAGENTO.PERF.STOCK_IN_LOOP");
  has(r, "MAGENTO.PERF.PRICE_IN_LOOP");
});

const schema = (tables: string) => `<?xml version="1.0"?>
<schema xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:noNamespaceSchemaLocation="urn:magento:framework:Setup/Declaration/Schema/etc/schema.xsd">
${tables}
</schema>`;
const xml = (s: string) => ids(analyzeXml(s, { path: "app/code/V/M/etc/db_schema.xml", kind: "xml" }).findings);

test("DB07/DB08/DB19/DB20: schema checks for keys, indexes and column types", () => {
  const r = xml(
    schema(`<table name="acme_order_note" resource="default" engine="innodb" comment="Notes">
    <column xsi:type="int" name="note_id" unsigned="true" nullable="false" identity="true"/>
    <column xsi:type="int" name="order_id" unsigned="false" nullable="false"/>
    <column xsi:type="int" name="customer_id" unsigned="true" nullable="true"/>
    <column xsi:type="smallint" name="store_id" unsigned="true" nullable="false"/>
    <column xsi:type="float" name="fee_amount" nullable="true"/>
    <column xsi:type="varchar" name="created_at" length="32" nullable="true"/>
    <constraint xsi:type="primary" referenceId="PRIMARY"><column name="note_id"/></constraint>
    <constraint xsi:type="foreign" referenceId="ACME_NOTE_ORDER_ID" table="acme_order_note" column="order_id" referenceTable="sales_order" referenceColumn="entity_id" onDelete="CASCADE"/>
    <index referenceId="ACME_NOTE_STORE_ID" indexType="btree"><column name="store_id"/></index>
    <index referenceId="ACME_NOTE_STORE_ID_CREATED_AT" indexType="btree"><column name="store_id"/><column name="created_at"/></index>
  </table>`)
  );
  has(r, "DB.FK_TYPE_MISMATCH");
  has(r, "DB.LOOKUP_COLUMN_NO_INDEX");
  has(r, "DB.REDUNDANT_INDEX");
  has(r, "DB.COLUMN_TYPE_CHOICE");
  const ok = xml(
    schema(`<table name="acme_log" resource="default" engine="innodb" comment="Log">
    <column xsi:type="int" name="log_id" unsigned="true" nullable="false" identity="true"/>
    <column xsi:type="int" name="product_id" unsigned="true" nullable="false"/>
    <column xsi:type="decimal" name="price" precision="20" scale="6" nullable="true"/>
    <constraint xsi:type="primary" referenceId="PRIMARY"><column name="log_id"/></constraint>
    <constraint xsi:type="foreign" referenceId="ACME_LOG_PRODUCT" table="acme_log" column="product_id" referenceTable="catalog_product_entity" referenceColumn="entity_id" onDelete="CASCADE"/>
  </table>`)
  );
  for (const id of ["DB.FK_TYPE_MISMATCH", "DB.LOOKUP_COLUMN_NO_INDEX", "DB.REDUNDANT_INDEX", "DB.COLUMN_TYPE_CHOICE"]) lacks(ok, id);
});

const result = (kinds: ReviewResult["kinds"], findings: ReviewResult["findings"] = []): ReviewResult =>
  ({ scope: "x", files: [], kinds, frontend: { projectStack: "luma", themes: [], msiInstalled: false } as never, findings, runnerResults: [], notes: [], truncated: false, facets: [] });

test("evidence always lists all 21 DB checks for PHP/XML scopes, even with checklist off", () => {
  const f = analyzePhp("<?php\nforeach ($ids as $id) { $this->productRepository->getById($id); }\n", { path: "a.php", kind: "php" }).map(x => ({ ...x, file: "a.php" }));
  const md = renderEvidence(result({ php: 1 }, f), { maxRows: 50, checklist: false, note: "n" });
  assert.match(md, /Mandatory database query checks \(21\)/);
  for (const c of DB_QUERY_CHECKS) assert.ok(md.includes(`**${c.id}**`), `${c.id} listed`);
  assert.match(md, /\*\*DB01\*\*[^\n]*MAGENTO\.DB\.LOAD_IN_LOOP ×1/);
  const json = jsonEvidence(result({ xml: 1 }), { maxRows: 50, checklist: false, note: "n" });
  assert.equal(json.mandatoryChecks.length, 1);
  assert.equal(json.mandatoryChecks[0].checks.length, 21);
  assert.doesNotMatch(renderEvidence(result({ less: 1 }), { maxRows: 50, checklist: true, note: "n" }), /Mandatory database/);
});

test("format_review_report refuses a PHP review until every DB check has a verdict", async () => {
  const { registerTools } = await import("../src/tools/register.js");
  const shop = mkdtempSync(path.join(tmpdir(), "mrv-db-"));
  mkdirSync(path.join(shop, "bin"));
  writeFileSync(path.join(shop, "bin", "magento"), "");
  mkdirSync(path.join(shop, "app", "code", "Acme", "Shop", "Model"), { recursive: true });
  writeFileSync(path.join(shop, "app", "code", "Acme", "Shop", "Model", "X.php"), "<?php\nclass X {}\n");
  const registered = new Map<string, { cb: (...a: unknown[]) => Promise<{ content: { text?: string }[]; isError?: boolean }> }>();
  const fake = { registerTool: (name: string, _m: never, cb: never) => registered.set(name, { cb }), registerPrompt: () => {}, registerResource: () => {} };
  registerTools(fake as never, loadConfig({}, shop));
  const call = (n: string, a: Record<string, unknown>) => registered.get(n)!.cb(a, {});

  const ev = await call("review_file", { filePath: "app/code/Acme/Shop/Model/X.php", format: "markdown", projectChecks: false });
  assert.match(ev.content[0].text!, /Mandatory database query checks/);
  const refused = await call("format_review_report", { findings: [] });
  assert.equal(refused.isError, true);
  assert.match(refused.content[0].text!, /Missing: DB01 /);
  const partial = await call("format_review_report", { findings: [], databaseChecks: [{ id: "DB01", status: "pass" }] });
  assert.equal(partial.isError, true);
  assert.doesNotMatch(partial.content[0].text!, /DB01 Never/);

  const all = DB_QUERY_CHECKS.map(c => ({ id: c.id, status: c.id === "DB18" ? "issue" : c.id === "DB21" ? "not-applicable" : "pass" }));
  const ok = await call("format_review_report", { findings: [], databaseChecks: all });
  assert.notEqual(ok.isError, true);
  assert.match(ok.content[0].text!, /Database query checks:\*\* 21\/21 checked · 1 with issues \(DB18\) · 1 not applicable/);
  // The gate resets after a report: a report without a new review is not blocked.
  assert.notEqual((await call("format_review_report", { findings: [] })).isError, true);
});

test("report summary line is omitted when no DB verdicts are given", () => {
  assert.doesNotMatch(renderReviewReport({ findings: [] }), /Database query checks/);
});

test("topics: database topic maps aliases, rules and checks", async () => {
  const { TOPICS, findTopic, topicRules, unknownTopicRuleRefs, renderTopics } = await import("../src/checklist/topics.js");
  assert.deepEqual(unknownTopicRuleRefs(), []);
  for (const k of ["database", "db", "DB performance", "queries"]) assert.equal(findTopic(k)?.id, "database", k);
  assert.equal(findTopic("nope"), undefined);
  const db = TOPICS.find(t => t.id === "database")!;
  const rules = topicRules(db);
  for (const id of ["MAGENTO.DB.LOAD_IN_LOOP", "MAGENTO.PERF.STOCK_IN_LOOP", "DB.FK_TYPE_MISMATCH", "MAGENTO.DB.SQL_INJECTION", "TPL.BUSINESS_LOGIC"]) assert.ok(rules.has(id), id);
  for (const id of ["TPL.XSS.UNESCAPED_OUTPUT", "MAGENTO.PHP.OBJECT_MANAGER", "JS.AJAX_IN_LOOP"]) assert.ok(!rules.has(id), id);
  assert.match(renderTopics(), /`database`/);
});

test("focused database review: only DB findings and DB checklist, DB checks required", async () => {
  const { registerTools } = await import("../src/tools/register.js");
  const shop = mkdtempSync(path.join(tmpdir(), "mrv-topic-"));
  mkdirSync(path.join(shop, "bin"));
  writeFileSync(path.join(shop, "bin", "magento"), "");
  const mod = path.join(shop, "app", "code", "Acme", "Shop");
  mkdirSync(path.join(mod, "Model"), { recursive: true });
  mkdirSync(path.join(mod, "view", "frontend", "templates"), { recursive: true });
  writeFileSync(path.join(mod, "Model", "X.php"), "<?php\nclass X {\n function a($ids) {\n  $om = \\Magento\\Framework\\App\\ObjectManager::getInstance();\n  foreach ($ids as $id) { $this->productRepository->getById($id); }\n }\n}\n");
  writeFileSync(path.join(mod, "view", "frontend", "templates", "x.phtml"), "<?= $block->getTitle() ?>\n");
  const registered = new Map<string, { cb: (...a: unknown[]) => Promise<{ content: { text?: string }[]; isError?: boolean }> }>();
  const fake = { registerTool: (name: string, _m: never, cb: never) => registered.set(name, { cb }), registerPrompt: () => {}, registerResource: () => {} };
  registerTools(fake as never, loadConfig({}, shop));
  const call = (n: string, a: Record<string, unknown>) => registered.get(n)!.cb(a, {});

  const full = (await call("review_path", { paths: ["app/code/Acme/Shop"], runners: [], checklist: true, maxFiles: 100, includeVendor: false, maxFindings: 100, format: "json" })).content[0].text!;
  assert.match(full, /MAGENTO\.PHP\.OBJECT_MANAGER/);
  assert.match(full, /TPL\.XSS\.UNESCAPED_OUTPUT/);
  await call("format_review_report", { findings: [], mandatoryChecks: DB_QUERY_CHECKS.map(c => ({ id: c.id, status: "pass" })) });

  const focused = JSON.parse((await call("review_path", { paths: ["app/code/Acme/Shop"], checklist: true, maxFiles: 100, includeVendor: false, maxFindings: 100, format: "json", topic: "database" })).content[0].text!);
  assert.equal(focused.focus.topic, "database");
  const rules = new Set(focused.findings.map((f: { rule: string }) => f.rule));
  assert.ok(rules.has("MAGENTO.DB.LOAD_IN_LOOP"));
  assert.ok(!rules.has("MAGENTO.PHP.OBJECT_MANAGER") && !rules.has("TPL.XSS.UNESCAPED_OUTPUT"), [...rules].join(","));
  assert.deepEqual(focused.runners, [], "no external analyzers by default for the database topic");
  for (const c of focused.aiChecks ?? []) assert.match(c.category, /^C(04|27) /);
  assert.equal(focused.mandatoryChecks[0].topic, "database");

  const refused = await call("format_review_report", { findings: [] });
  assert.equal(refused.isError, true);
  assert.match(refused.content[0].text!, /Database query checks DB01–DB21/);
  const ok = await call("format_review_report", { title: "Acme_Shop Database Review", findings: [], mandatoryChecks: DB_QUERY_CHECKS.map(c => ({ id: c.id, status: "pass" })) });
  assert.notEqual(ok.isError, true);
  assert.match(ok.content[0].text!, /Database query checks:\*\* 21\/21 checked · no issues/);
});

test("review prompt with a topic tells the agent to pass it", async () => {
  const { buildReviewPrompt } = await import("../src/report/guidelines.js");
  const { findTopic } = await import("../src/checklist/topics.js");
  assert.match(buildReviewPrompt("app/code/Acme/Shop", undefined, findTopic("db")), /topic: "database"/);
});
