import { test } from "node:test";
import assert from "node:assert/strict";
import { analyzePhp } from "../src/analyzers/php-heuristics.js";
import { analyzeGraphql } from "../src/analyzers/graphql.js";
import { analyzeXml } from "../src/analyzers/xml/magento-xml.js";
import { API_CHECKS, unknownApiRuleRefs } from "../src/topics/api/checks.js";
import { findTopic, mandatoryTopics, topicRules } from "../src/topics/index.js";
import "../src/engine.js";

const ids = (fs: Array<{ ruleId: string }>) => fs.map(f => f.ruleId);
const php = (src: string, p = "app/code/Acme/Erp/Model/Sync.php") => ids(analyzePhp(`<?php\n${src}`, { path: p, kind: "php" }));
const has = (r: string[], id: string) => assert.ok(r.includes(id), `${id} expected in ${r.join(", ")}`);
const lacks = (r: string[], id: string) => assert.ok(!r.includes(id), `${id} not expected in ${r.join(", ")}`);
const RESOLVER = "app/code/Acme/Erp/Model/Resolver/Stock.php";

test("all 21 mandatory API checks exist, in order, with registered rules", () => {
  assert.equal(API_CHECKS.length, 21);
  assert.deepEqual(API_CHECKS.map(c => c.id), Array.from({ length: 21 }, (_, i) => `API${String(i + 1).padStart(2, "0")}`));
  assert.deepEqual(unknownApiRuleRefs(), []);
});

test("API09/API21: HTTP calls per product and in field resolvers", () => {
  has(php("class S { function a($items) { foreach ($items as $p) { $r = $this->httpClient->request('GET', '/stock/' . $p->getSku()); } } }"), "MAGENTO.API.HTTP_IN_LOOP");
  lacks(php("class S { function a($skus) { return $this->httpClient->request('POST', '/stock', ['json' => $skus, 'timeout' => 5]); } }"), "MAGENTO.API.HTTP_IN_LOOP");
  const resolver = "use Magento\\Framework\\GraphQl\\Query\\ResolverInterface;\nclass Stock implements ResolverInterface { public function resolve($field, $context, $info, array $value = null, array $args = null) { return $this->curl->get('https://erp/x/' . $value['sku']); } }";
  has(php(resolver, RESOLVER), "MAGENTO.API.HTTP_IN_RESOLVER");
  lacks(php(resolver.replace("implements ResolverInterface", "implements BatchResolverInterface").replace("ResolverInterface;", "BatchResolverInterface;"), RESOLVER), "MAGENTO.API.HTTP_IN_RESOLVER");
});

test("API10: resolver arguments used without validation", () => {
  const r = (body: string) => php(`class X implements ResolverInterface { public function resolve($field, $context, $info, array $value = null, array $args = null) { ${body} } }`, RESOLVER);
  has(r("return $this->repo->get($args['sku']);"), "MAGENTO.API.ARGS_NOT_VALIDATED");
  lacks(r("if (empty($args['sku'])) { throw new GraphQlInputException(__('sku is required')); } return $this->repo->get($args['sku']);"), "MAGENTO.API.ARGS_NOT_VALIDATED");
});

test("API18/API19/API20: timeouts of 0, unbounded retries, writes retried without idempotency", () => {
  has(php("curl_setopt($ch, CURLOPT_TIMEOUT, 0);"), "MAGENTO.API.TIMEOUT_DISABLED");
  has(php("$c = new Client(['timeout' => 0]);"), "MAGENTO.API.TIMEOUT_DISABLED");
  lacks(php("$c = new Client(['timeout' => 10]);"), "MAGENTO.API.TIMEOUT_DISABLED");
  lacks(php("class S { function a() { while (true) { try { return $this->client->request('GET', '/x'); } catch (\\Exception $e) {} } } }"), "MAGENTO.API.HTTP_IN_LOOP");
  has(php("class S { function a() { while (true) { try { return $this->client->request('GET', '/x'); } catch (\\Exception $e) {} } } }"), "MAGENTO.API.UNBOUNDED_RETRY");
  has(php("class S { function a($o) { for ($attempt = 0; $attempt < 3; $attempt++) { try { return $this->client->post('/orders', $o); } catch (\\Exception $e) {} } } }"), "MAGENTO.API.RETRY_NON_IDEMPOTENT");
  lacks(php("class S { function a($o) { for ($attempt = 0; $attempt < 3; $attempt++) { try { return $this->client->post('/orders', ['headers' => ['Idempotency-Key' => $o->getId()]]); } catch (\\Exception $e) {} } } }"), "MAGENTO.API.RETRY_NON_IDEMPOTENT");
});

test("API14: full payloads in logs", () => {
  has(php("$this->logger->info('ERP response', [json_encode($response)]);"), "MAGENTO.API.LOG_PAYLOAD");
  has(php("$this->logger->debug($result->getBody());"), "MAGENTO.API.LOG_PAYLOAD");
  lacks(php("$this->logger->info('ERP order sent', ['id' => $id, 'status' => $status]);"), "MAGENTO.API.LOG_PAYLOAD");
});

test("API01/API15: full data arrays and generic exceptions in Api service implementations", () => {
  const svc = (body: string) => php(`use Acme\\Erp\\Api\\ItemManagementInterface;\nclass ItemManagement implements ItemManagementInterface { public function get($id) { ${body} } }`, "app/code/Acme/Erp/Model/ItemManagement.php");
  has(svc("$item = $this->itemFactory->create(); return $item->getData();"), "MAGENTO.API.FULL_DATA_RESPONSE");
  has(svc("throw new \\Exception('Item not found');"), "MAGENTO.API.GENERIC_EXCEPTION");
  lacks(svc("throw new NoSuchEntityException(__('Item %1 not found', $id));"), "MAGENTO.API.GENERIC_EXCEPTION");
});

test("API13/API08: sensitive schema fields and raised query limits", () => {
  const g = ids(analyzeGraphql('type AcmeCustomer {\n  email: String\n  password_hash: String\n  api_key: String\n}\ninput AcmeLogin {\n  password: String\n}\n', { path: "etc/schema.graphqls", kind: "graphqls" }));
  assert.equal(g.filter(x => x === "GQL.SCHEMA.SENSITIVE_FIELD").length, 2);
  const di = (v: number) => ids(analyzeXml(`<?xml version="1.0"?>\n<config xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:noNamespaceSchemaLocation="urn:magento:framework:ObjectManager/etc/config.xsd">\n <type name="Magento\\Framework\\GraphQl\\Query\\QueryComplexityLimiter">\n  <arguments>\n   <argument name="queryDepth" xsi:type="number">${v}</argument>\n  </arguments>\n </type>\n</config>\n`, { path: "app/code/Acme/Erp/etc/graphql/di.xml", kind: "xml" }).findings);
  has(di(50), "GQL.QUERY_LIMITS_RAISED");
  lacks(di(15), "GQL.QUERY_LIMITS_RAISED");
});

test("topic: aliases, reused rules, full-review facets", () => {
  for (const k of ["api", "graphql", "REST API", "resolvers"]) assert.equal(findTopic(k)?.id, "api", k);
  const rules = topicRules(findTopic("api")!);
  for (const id of ["MAGENTO.GQL.N_PLUS_ONE", "MAGENTO.DB.LOAD_IN_LOOP", "MAGENTO.PERF.HTTP_NO_TIMEOUT", "MAGENTO.API.HTTP_IN_LOOP"]) assert.ok(rules.has(id), id);
  assert.ok(mandatoryTopics(["php"], undefined, ["graphql"]).some(t => t.id === "api"));
  assert.ok(mandatoryTopics(["php"], undefined, ["integration"]).some(t => t.id === "api"));
  assert.ok(!mandatoryTopics(["php"], undefined, ["catalog"]).some(t => t.id === "api"));
});
