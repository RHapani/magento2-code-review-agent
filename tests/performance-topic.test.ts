import { test } from "node:test";
import assert from "node:assert/strict";
import { analyzePhp } from "../src/analyzers/php-heuristics.js";
import { analyzeXml } from "../src/analyzers/xml/magento-xml.js";
import { PERF_CHECKS, unknownPerfRuleRefs } from "../src/topics/performance/checks.js";
import { findTopic, mandatoryTopics, topicRules } from "../src/topics/index.js";
import { z } from "zod";
import { reviewReportShape } from "../src/report/schema.js";
import "../src/engine.js";

const ids = (fs: Array<{ ruleId: string }>) => fs.map(f => f.ruleId);
const php = (src: string, p = "app/code/Acme/Perf/Model/X.php", kind: "php" | "phtml" = "php") => ids(analyzePhp(`<?php\n${src}`, { path: p, kind }));
const has = (r: string[], id: string) => assert.ok(r.includes(id), `${id} expected in ${r.join(", ")}`);
const lacks = (r: string[], id: string) => assert.ok(!r.includes(id), `${id} not expected in ${r.join(", ")}`);
const xml = (body: string, p: string) => ids(analyzeXml(`<?xml version="1.0"?>\n${body}\n`, { path: p, kind: "xml" }).findings);

test("all 74 performance checks, with the checklist's own ids and registered rules", () => {
  assert.equal(PERF_CHECKS.length, 74);
  assert.equal(new Set(PERF_CHECKS.map(c => c.id)).size, 74);
  for (const c of PERF_CHECKS) assert.match(c.id, /^PERF-(DB|EAV|IDX|CACHE|PLG|OBJ|EXT|GQL|FE|OPS)-\d{3}$/);
  assert.deepEqual(unknownPerfRuleRefs(), []);
  const groups = Object.fromEntries(["DB", "EAV", "IDX", "CACHE", "PLG", "OBJ", "EXT", "GQL", "FE", "OPS"].map(g => [g, PERF_CHECKS.filter(c => c.id.startsWith(`PERF-${g}-`)).length]));
  assert.deepEqual(groups, { DB: 15, EAV: 6, IDX: 5, CACHE: 12, PLG: 5, OBJ: 5, EXT: 5, GQL: 6, FE: 10, OPS: 5 });
});

test("report schema accepts PERF-DB-001 style ids", () => {
  assert.ok(z.object(reviewReportShape).safeParse({ findings: [], mandatoryChecks: [{ id: "PERF-CACHE-012", status: "pass" }, { id: "DB01", status: "issue" }] }).success);
});

test("PERF-DB: getFirstItem, LIKE '%x%', RAND(), HTTP in transaction, getTable in loop", () => {
  has(php("$i = $this->collectionFactory->create()->addFieldToFilter('sku', $s)->getFirstItem();"), "MAGENTO.PERF.FIRST_ITEM_NO_LIMIT");
  lacks(php("$i = $this->collectionFactory->create()->addFieldToFilter('sku', $s)->setPageSize(1)->getFirstItem();"), "MAGENTO.PERF.FIRST_ITEM_NO_LIMIT");
  has(php("$c->addFieldToFilter('name', ['like' => '%' . $q . '%']);"), "MAGENTO.PERF.LIKE_LEADING_WILDCARD");
  lacks(php("$c->addFieldToFilter('name', ['like' => $q . '%']);"), "MAGENTO.PERF.LIKE_LEADING_WILDCARD");
  has(php("$s->order(new \\Zend_Db_Expr('RAND()'));"), "MAGENTO.PERF.ORDER_BY_RAND");
  has(php("class X { function a() { $this->connection->beginTransaction(); $this->httpClient->post('/erp', $d); $this->connection->commit(); } }"), "MAGENTO.PERF.HTTP_IN_TRANSACTION");
  lacks(php("class X { function a() { $this->httpClient->post('/erp', $d); $this->connection->beginTransaction(); $this->connection->commit(); } }"), "MAGENTO.PERF.HTTP_IN_TRANSACTION");
  has(php("class X { function a($ids) { foreach ($ids as $id) { $t = $this->resource->getTableName('acme_log'); } } }"), "MAGENTO.PERF.GET_TABLE_IN_LOOP");
});

test("PERF-EAV: forceReload, unlimited category trees, listing flags", () => {
  has(php("$p = $this->productRepository->getById($id, false, $storeId, true);"), "MAGENTO.PERF.FORCE_RELOAD");
  lacks(php("$p = $this->productRepository->getById($id, false, $storeId);"), "MAGENTO.PERF.FORCE_RELOAD");
  has(php("$tree = $this->categoryResource->getCategories($rootId);"), "MAGENTO.PERF.CATEGORY_TREE_UNLIMITED");
  lacks(php("$tree = $this->categoryResource->getCategories($rootId, 2);"), "MAGENTO.PERF.CATEGORY_TREE_UNLIMITED");
  has(php("$eav->addAttribute('catalog_product', 'x', ['used_in_product_listing' => true, 'is_filterable' => 1]);", "app/code/Acme/Perf/Setup/Patch/Data/AddX.php"), "MAGENTO.PERF.ATTRIBUTE_LISTING_FLAGS");
});

test("PERF-IDX: reindex in request, Update on Save, partial reindex", () => {
  has(php("class X { function execute($o) { $this->indexer->reindexAll(); } }", "app/code/Acme/Perf/Observer/Save.php"), "MAGENTO.PERF.REINDEX_IN_REQUEST");
  lacks(php("class X { function execute() { $this->indexer->reindexAll(); } }", "app/code/Acme/Perf/Console/Command/Reindex.php"), "MAGENTO.PERF.REINDEX_IN_REQUEST");
  has(php("$this->indexerRegistry->get('acme')->setScheduled(false);"), "MAGENTO.PERF.INDEXER_FORCE_ON_SAVE");
  const idx = (list: string) => php(`class I implements \\Magento\\Framework\\Indexer\\ActionInterface, \\Magento\\Framework\\Mview\\ActionInterface {\n public function executeFull() { $this->rebuild(); }\n public function executeList(array $ids) { ${list} }\n public function executeRow($id) { $this->rebuild([$id]); }\n public function execute($ids) { $this->rebuild($ids); }\n}`, "app/code/Acme/Perf/Model/Indexer/I.php");
  has(idx("$this->executeFull();"), "MAGENTO.PERF.INDEXER_NO_PARTIAL");
  lacks(idx("$this->rebuild($ids);"), "MAGENTO.PERF.INDEXER_NO_PARTIAL");
});

test("PERF-CACHE: flush all, cached blocks without tags/key; layout ttl", () => {
  has(php("$this->cache->clean();"), "MAGENTO.CACHE.FLUSH_ALL");
  lacks(php("$this->cache->clean([\\Magento\\Catalog\\Model\\Product::CACHE_TAG . '_' . $id]);"), "MAGENTO.CACHE.FLUSH_ALL");
  const block = (extra: string) => php(`class B extends \\Magento\\Framework\\View\\Element\\Template {\n protected function _construct() { $this->addData(['cache_lifetime' => 3600]); }\n ${extra}\n}`, "app/code/Acme/Perf/Block/Promo.php");
  has(block(""), "MAGENTO.CACHE.BLOCK_NO_IDENTITIES");
  has(block(""), "MAGENTO.CACHE.BLOCK_CACHE_KEY");
  const ok = block("public function getIdentities() { return []; }\n public function getCacheKeyInfo() { return []; }");
  lacks(ok, "MAGENTO.CACHE.BLOCK_NO_IDENTITIES");
  lacks(ok, "MAGENTO.CACHE.BLOCK_CACHE_KEY");
  const layout = '<page xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:noNamespaceSchemaLocation="urn:magento:framework:View/Layout/etc/page_configuration.xsd">\n <head>\n  <script src="Acme_Perf::js/slider.js"/>\n  <script src="Acme_Perf::js/ok.js" defer="defer"/>\n </head>\n <body>\n  <referenceContainer name="content"><block class="Acme\\Perf\\Block\\Promo" name="acme.promo" ttl="3600"/></referenceContainer>\n </body>\n</page>';
  const l = xml(layout, "app/code/Acme/Perf/view/frontend/layout/default.xml");
  has(l, "LAYOUT.ESI_TTL");
  assert.equal(l.filter(x => x === "LAYOUT.HEAD_SCRIPT").length, 1);
});

test("PERF-PLG/EXT/OPS/FE: hot plugins, HTTP in blocks, logs in loops, session writes, inline JSON", () => {
  const di = (type: string) => xml(`<config xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:noNamespaceSchemaLocation="urn:magento:framework:ObjectManager/etc/config.xsd">\n <type name="${type}">\n  <plugin name="acme_x" type="Acme\\Perf\\Plugin\\X"/>\n </type>\n</config>`, "app/code/Acme/Perf/etc/frontend/di.xml");
  has(di("Magento\\Catalog\\Model\\Product"), "DI.PLUGIN_HOT_METHOD");
  lacks(di("Magento\\Checkout\\Model\\Cart"), "DI.PLUGIN_HOT_METHOD");
  has(php("class B { function getRates() { return $this->httpClient->get('https://rates'); } }", "app/code/Acme/Perf/Block/Rates.php"), "MAGENTO.PERF.HTTP_IN_RENDER");
  has(php("class X { function a($items) { foreach ($items as $i) { $this->logger->debug('item ' . $i->getId()); } } }"), "MAGENTO.PERF.LOG_IN_LOOP");
  has(php("class P { function afterX($s, $r) { $this->customerSession->setAcmeFlag(1); return $r; } }", "app/code/Acme/Perf/Plugin/X.php"), "MAGENTO.PERF.SESSION_WRITE");
  has(php("?><script>var p = <?= json_encode($block->getProduct()->getData()) ?>;</script>", "app/code/Acme/Perf/view/frontend/templates/x.phtml", "phtml"), "TPL.INLINE_JSON_BLOB");
});

test("performance topic: aliases, focused only, reuses rules from other topics", () => {
  for (const k of ["performance", "perf", "caching", "fpc"]) assert.equal(findTopic(k)?.id, "performance", k);
  const rules = topicRules(findTopic("performance")!);
  for (const id of ["MAGENTO.DB.LOAD_IN_LOOP", "MAGENTO.EAV.CHILDREN_IN_LOOP", "MAGENTO.API.HTTP_IN_LOOP", "LAYOUT.CACHEABLE_FALSE", "TPL.IMG.LAZY", "MAGENTO.PERF.ORDER_BY_RAND"]) assert.ok(rules.has(id), id);
  assert.ok(!mandatoryTopics(["php", "js"], undefined, ["catalog", "api"]).some(t => t.id === "performance"));
  assert.deepEqual(mandatoryTopics(["js"], findTopic("perf"), []).map(t => t.id), ["performance"]);
});
