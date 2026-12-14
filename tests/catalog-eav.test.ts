import { test } from "node:test";
import assert from "node:assert/strict";
import { analyzePhp } from "../src/analyzers/php-heuristics.js";
import { EAV_CHECKS, unknownEavRuleRefs } from "../src/topics/catalog-eav/checks.js";
import { findTopic, mandatoryTopics, topicRules } from "../src/topics/index.js";
import { renderEvidence, jsonEvidence } from "../src/report/evidence.js";
import type { ReviewResult } from "../src/engine.js";
import "../src/engine.js";

const ids = (fs: Array<{ ruleId: string }>) => fs.map(f => f.ruleId);
const php = (src: string, p = "app/code/V/M/Block/X.php") => ids(analyzePhp(`<?php\n${src}`, { path: p, kind: "php" }));
const has = (r: string[], id: string) => assert.ok(r.includes(id), `${id} expected in ${r.join(", ")}`);
const lacks = (r: string[], id: string) => assert.ok(!r.includes(id), `${id} not expected in ${r.join(", ")}`);

test("all 16 mandatory EAV checks exist, in order, with registered rules", () => {
  assert.equal(EAV_CHECKS.length, 16);
  assert.deepEqual(EAV_CHECKS.map(c => c.id), Array.from({ length: 16 }, (_, i) => `EAV${String(i + 1).padStart(2, "0")}`));
  assert.deepEqual(unknownEavRuleRefs(), []);
  for (const c of EAV_CHECKS) assert.ok(c.rules.length > 0 && c.verify.length > 20, c.id);
});

test("EAV04/EAV06/EAV09/EAV05: attribute, category, children and gallery lookups per product", () => {
  const loop = (body: string) => php(`class X { function a($c) { foreach ($c as $p) { ${body} } } }`);
  has(loop("$v = $this->productResource->getAttributeRawValue($p->getId(), 'color', 0);"), "MAGENTO.EAV.ATTRIBUTE_LOOKUP_IN_LOOP");
  has(loop("$ids = $p->getCategoryIds();"), "MAGENTO.EAV.CATEGORY_IN_LOOP");
  has(loop("$kids = $p->getTypeInstance()->getUsedProducts($p);"), "MAGENTO.EAV.CHILDREN_IN_LOOP");
  has(loop("$img = $p->getMediaGalleryImages();"), "MAGENTO.EAV.MEDIA_GALLERY_IN_LOOP");
  const outside = php("class X { function a($p) { $ids = $p->getCategoryIds(); $k = $p->getTypeInstance()->getUsedProducts($p); $g = $p->getMediaGalleryImages(); } }");
  for (const id of ["MAGENTO.EAV.CATEGORY_IN_LOOP", "MAGENTO.EAV.CHILDREN_IN_LOOP", "MAGENTO.EAV.MEDIA_GALLERY_IN_LOOP"]) lacks(outside, id);
});

test("EAV12: scanning a collection for one SKU", () => {
  has(php("class X { function a($c, $sku) { foreach ($c as $p) { if ($p->getSku() === $sku) { return $p; } } } }"), "MAGENTO.EAV.SKU_SCAN");
  lacks(php("class X { function a($sku) { return $this->productResource->getIdBySku($sku); } }"), "MAGENTO.EAV.SKU_SCAN");
});

test("EAV13/EAV15: raw value-table reads and many attribute joins", () => {
  has(php("$s = $this->connection->select()->from($this->getTable('catalog_product_entity_int'), ['value']);"), "MAGENTO.EAV.DIRECT_VALUE_TABLE_QUERY");
  lacks(php("$s = $this->connection->select()->from($this->getTable('catalog_product_entity'), ['sku']);"), "MAGENTO.EAV.DIRECT_VALUE_TABLE_QUERY");
  const many = Array.from({ length: 6 }, (_, i) => `$c->addAttributeToFilter('a${i}', 1);`).join("\n");
  has(php(many), "MAGENTO.EAV.MANY_ATTRIBUTE_JOINS");
  lacks(php(many.split("\n").slice(0, 3).join("\n")), "MAGENTO.EAV.MANY_ATTRIBUTE_JOINS");
});

test("EAV14: custom attribute models flagged, core models not", () => {
  has(php("$eav->addAttribute('catalog_product', 'x', ['source' => \\Acme\\Shop\\Model\\Source\\X::class]);", "app/code/Acme/Shop/Setup/Patch/Data/X.php"), "MAGENTO.EAV.CUSTOM_ATTRIBUTE_MODEL");
  has(php("use Acme\\Shop\\Model\\Source\\Color;\n$eav->addAttribute('catalog_product', 'x', ['source' => Color::class]);", "app/code/Acme/Shop/Setup/Patch/Data/X.php"), "MAGENTO.EAV.CUSTOM_ATTRIBUTE_MODEL");
  lacks(php("use Magento\\Eav\\Model\\Entity\\Attribute\\Source\\Boolean;\n$eav->addAttribute('catalog_product', 'x', ['source' => Boolean::class]);", "app/code/Acme/Shop/Setup/Patch/Data/X.php"), "MAGENTO.EAV.CUSTOM_ATTRIBUTE_MODEL");
  lacks(php("$eav->addAttribute('catalog_product', 'x', ['source' => \\Magento\\Eav\\Model\\Entity\\Attribute\\Source\\Boolean::class]);", "app/code/Acme/Shop/Setup/Patch/Data/X.php"), "MAGENTO.EAV.CUSTOM_ATTRIBUTE_MODEL");
});

test("topic: aliases, rule set reuses DB rules by name", () => {
  for (const k of ["catalog-eav", "eav", "product collection", "plp"]) assert.equal(findTopic(k)?.id, "catalog-eav", k);
  const rules = topicRules(findTopic("eav")!);
  for (const id of ["MAGENTO.DB.LOAD_IN_LOOP", "MAGENTO.PERF.STOCK_IN_LOOP", "MAGENTO.EAV.SKU_SCAN"]) assert.ok(rules.has(id), id);
  assert.ok(!rules.has("TPL.XSS.UNESCAPED_OUTPUT"));
});

const result = (facets: string[]): ReviewResult =>
  ({ scope: "x", files: [], kinds: { php: 1 }, frontend: { projectStack: "luma", themes: [], msiInstalled: false } as never, findings: [], runnerResults: [], notes: [], truncated: false, facets } as never);

test("full reviews require EAV checks only when the scope touches catalog code", () => {
  assert.deepEqual(mandatoryTopics(["php"], undefined, ["catalog"]).map(t => t.id), ["database", "catalog-eav"]);
  assert.deepEqual(mandatoryTopics(["php"], undefined, []).map(t => t.id), ["database"]);
  const md = renderEvidence(result(["catalog"]), { maxRows: 50, checklist: false, note: "n" });
  for (const c of EAV_CHECKS) assert.ok(md.includes(`**${c.id}**`), c.id);
  assert.equal(jsonEvidence(result([]), { maxRows: 50, checklist: false, note: "n" }).mandatoryChecks.length, 1);
  assert.deepEqual(mandatoryTopics(["php"], findTopic("eav"), []).map(t => t.id), ["catalog-eav"]);
});
