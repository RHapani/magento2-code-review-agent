/**
 * API topic (REST / GraphQL): PHP rules for resolvers, service implementations
 * and outbound integrations. Run by the PHP analyzer through src/topics/analyzers.ts.
 */
import { inRanges, lineOf, matchBracket } from "../../analyzers/source.js";
import type { PatternRule } from "../../analyzers/rule-engine.js";
import type { PhpScan } from "../../analyzers/topic-hooks.js";
import { defineRules, makeFinding, ruleMap, type ReviewFinding, type RuleMeta } from "../../analyzers/types.js";

const PHP: RuleMeta["kinds"] = ["php"];
const TEST_PATH = /\/Test\/|\/tests?\//i;

/** Line/pattern based rules. */
export const apiPatternRules: PatternRule[] = defineRules<PatternRule>([
  {
    id: "MAGENTO.API.TIMEOUT_DISABLED",
    category: "performance",
    severity: "high",
    confidence: "high",
    title: "External call timeout set to 0 (wait forever)",
    on: "code",
    pattern: /CURLOPT_(CONNECT)?TIMEOUT(_MS)?\s*(=>|,)\s*0\s*[,)\]]|['"](timeout|connect_timeout|read_timeout)['"]\s*=>\s*0(\.0)?\s*[,\]]|->setTimeout\s*\(\s*0\s*\)/,
    notPath: TEST_PATH,
    explanation: "A timeout of 0 means no limit: a slow or dead third party keeps the PHP worker (and the customer's request or the cron) waiting indefinitely.",
    recommendation: "Set short connect and read timeouts (a few seconds) and handle the timeout as a failure.",
    kinds: PHP
  },
  {
    id: "MAGENTO.API.LOG_PAYLOAD",
    category: "security",
    severity: "medium",
    confidence: "medium",
    title: "Complete API request/response payload written to the log",
    on: "code",
    pattern: /(logger|log|_logger)\w*\s*->\s*(debug|info|notice|warning|error|critical|alert|emergency|log)\s*\([^;]*((json_encode|print_r|var_export|serialize)\s*\(\s*\$\w*(request|response|payload|body|params|result)\w*|->getBody\s*\(\s*\)|->getBodyParams\s*\(\s*\))/i,
    notPath: TEST_PATH,
    explanation: "Full payloads carry customer data, addresses, tokens and payment details into log files, and large payloads bloat the logs.",
    recommendation: "Log an identifier, status and timing; mask or drop personal and secret fields, and only log bodies behind a debug flag that is off in production.",
    manual: true,
    kinds: PHP
  }
]);

/** Rules implemented as code. */
const R = ruleMap([
  {
    id: "MAGENTO.API.HTTP_IN_LOOP",
    category: "performance",
    severity: "high",
    confidence: "medium",
    title: "External HTTP call inside a loop",
    explanation: "One remote call per product/item multiplies the third party's latency by the number of items (100 products → 100 round trips) and fails the whole request when it is slow.",
    recommendation: "Call the remote API once for the whole set (bulk endpoint), cache the results, or move the sync to a queue/cron and read stored data in the request.",
    manual: true,
    kinds: PHP
  },
  {
    id: "MAGENTO.API.HTTP_IN_RESOLVER",
    category: "performance",
    severity: "high",
    confidence: "medium",
    title: "GraphQL field resolver calls an external service",
    explanation: "A field resolver runs once per parent item: an external call in a product-level resolver runs for every product in the response.",
    recommendation: "Fetch remote data once for all items (batch resolver or a data provider keyed by IDs), cache it, or sync it in the background and read it locally.",
    manual: true,
    kinds: PHP
  },
  {
    id: "MAGENTO.API.UNBOUNDED_RETRY",
    category: "performance",
    severity: "high",
    confidence: "medium",
    title: "External call retried in an unbounded loop",
    explanation: "while (true) / for (;;) around a remote call retries forever when the service is down, holding the worker and hammering the service.",
    recommendation: "Limit attempts (e.g. 3), add backoff between them, retry only on timeouts and 5xx/429, and hand longer recovery to a queue.",
    manual: true,
    kinds: PHP
  },
  {
    id: "MAGENTO.API.RETRY_NON_IDEMPOTENT",
    category: "api",
    severity: "medium",
    confidence: "low",
    title: "POST/PUT/PATCH call retried without an idempotency key",
    explanation: "Retrying a write after a timeout can create a second order, payment, shipment or ERP record when the first attempt actually succeeded.",
    recommendation: "Send an idempotency key / unique reference the remote side de-duplicates on, or check whether the first attempt succeeded before retrying.",
    manual: true,
    kinds: PHP
  },
  {
    id: "MAGENTO.API.ARGS_NOT_VALIDATED",
    category: "api",
    severity: "medium",
    confidence: "low",
    title: "GraphQL resolver uses $args without validating them",
    explanation: "Missing or malformed arguments end in PHP notices, generic errors or queries with unexpected filters instead of a clear input error.",
    recommendation: "Check required arguments and ranges first and throw GraphQlInputException with a clear message.",
    manual: true,
    kinds: PHP
  },
  {
    id: "MAGENTO.API.FULL_DATA_RESPONSE",
    category: "performance",
    severity: "medium",
    confidence: "low",
    title: "API returns a model's complete data array",
    explanation: "getData()/toArray() returns every loaded field, including internal and possibly sensitive ones, and makes the response larger than the client needs.",
    recommendation: "Build the response from the fields the schema or data interface declares.",
    manual: true,
    kinds: PHP
  },
  {
    id: "MAGENTO.API.GENERIC_EXCEPTION",
    category: "api",
    severity: "low",
    confidence: "medium",
    title: "Web API service throws a generic exception",
    explanation: "Adobe Commerce returns HTTP 400 for service exceptions and HTTP 500 for any other exception, so a generic \\Exception for bad input or a missing entity reaches the client as a server error.",
    recommendation: "Throw InputException/LocalizedException for invalid input, NoSuchEntityException for missing entities and AuthorizationException for access problems.",
    kinds: PHP
  }
]);

const HTTP_CALL = /\bcurl_exec\s*\(|\$(this->)?\w*(client|curl|http|guzzle)\w*\s*->\s*(request|send|sendRequest|post|get|put|patch|delete|write|makeRequest)\s*\(/i;
const HTTP_WRITE = /->\s*(post|put|patch)\s*\(|['"](POST|PUT|PATCH)['"]|CURLOPT_POST\b|CURLOPT_CUSTOMREQUEST/;

/** Loop, resolver and service checks for APIs and integrations. */
export function apiPhpChecks(s: PhpScan): ReviewFinding[] {
  const out: ReviewFinding[] = [];
  const { bare, starts, loops, isTest, at, seen, classDecl } = s;
  if (isTest) return out;
  const push = (rule: RuleMeta, index: number, extra?: Partial<ReviewFinding>) => {
    const line = lineOf(starts, index);
    const key = `${rule.id}:${line}`;
    if (seen.has(key)) return;
    seen.add(key);
    out.push(makeFinding(rule, line, at(line), extra));
  };

  // Retry loops: unbounded, and writes retried without an idempotency key.
  const loopsWithHeader: Array<{ head: string; body: string; at: number; range: [number, number] }> = [];
  for (const m of bare.matchAll(/\b(while|for)\s*\(/g)) {
    const open = (m.index ?? 0) + m[0].length - 1;
    const close = matchBracket(bare, open);
    if (close < 0) continue;
    let k = close + 1;
    while (k < bare.length && /\s/.test(bare[k])) k++;
    if (bare[k] !== "{") continue;
    const end = matchBracket(bare, k);
    if (end > 0) loopsWithHeader.push({ head: bare.slice(open, close + 1), body: bare.slice(k, end), at: m.index ?? 0, range: [k, end] });
  }
  for (const m of bare.matchAll(/\bdo\s*\{/g)) {
    const open = (m.index ?? 0) + m[0].length - 1;
    const close = matchBracket(bare, open);
    if (close < 0) continue;
    const tail = /^\s*while\s*\(([^;]*)\)\s*;/.exec(bare.slice(close + 1));
    if (tail) loopsWithHeader.push({ head: `(${tail[1]})`, body: bare.slice(open, close), at: m.index ?? 0, range: [open, close] });
  }
  const idempotent = /idempoten|Idempotency-Key|X-Request-Id|requestId|request_id/i.test(s.t.code);
  const retryRanges: Array<[number, number]> = [];
  for (const l of loopsWithHeader) {
    if (!HTTP_CALL.test(l.body)) continue;
    const unbounded = /^\((true|1|;;)\)$/i.test(l.head.replace(/\s+/g, ""));
    const retry = unbounded || /retr|attempt|tries/i.test(l.head);
    if (retry) retryRanges.push(l.range);
    if (unbounded) push(R["MAGENTO.API.UNBOUNDED_RETRY"], l.at);
    else if (retry && HTTP_WRITE.test(s.t.code.slice(l.range[0], l.range[1])) && !idempotent) push(R["MAGENTO.API.RETRY_NON_IDEMPOTENT"], l.at);
  }

  // HTTP calls per item (retry loops are not per item).
  const http = new RegExp(HTTP_CALL.source, "gi");
  for (const m of bare.matchAll(http)) {
    const i = m.index ?? 0;
    if (inRanges(i, loops) && !inRanges(i, retryRanges) && !/async/i.test(m[0])) push(R["MAGENTO.API.HTTP_IN_LOOP"], i);
  }

  const isResolver = /\bimplements\b[^{]*\bResolverInterface\b/.test(bare) && /function\s+resolve\s*\(/.test(bare);
  const isBatch = /BatchResolverInterface|BatchServiceContractResolverInterface/.test(bare);
  if (isResolver && classDecl) {
    const h = bare.search(HTTP_CALL);
    if (h >= 0 && !isBatch && !/CacheInterface|->load\s*\(\s*\$cacheKey|cache->load/i.test(bare)) push(R["MAGENTO.API.HTTP_IN_RESOLVER"], h);
    const args = bare.search(/\$args\s*\[/);
    if (args >= 0 && !/GraphQlInputException|isset\s*\(\s*\$args|empty\s*\(\s*\$args|array_key_exists\s*\([^)]*\$args|validat/i.test(bare)) push(R["MAGENTO.API.ARGS_NOT_VALIDATED"], args);
  }

  // A class that implements a service contract (an interface in an Api namespace).
  const imports = new Map<string, string>();
  for (const m of s.t.code.matchAll(/^\s*use\s+\\?([\w\\]+?)(?:\s+as\s+(\w+))?\s*;/gm)) imports.set(m[2] ?? m[1].split("\\").pop()!, m[1]);
  const impl = /\bclass\s+\w+[^{]*?\bimplements\s+([^{]+)\{/.exec(bare)?.[1] ?? "";
  const servicePath = /\/(Model|Service)\//.test(s.path) && impl.split(",").map(x => x.trim()).some(n => /\\Api\\/.test(n.includes("\\") ? n : imports.get(n) ?? ""));
  if ((isResolver || /\/Controller\//.test(s.path) || servicePath) && classDecl) {
    for (const m of bare.matchAll(/return\s+\$\w+\s*->\s*(getData|toArray|debug)\s*\(\s*\)\s*;|->setData\s*\(\s*\$\w+\s*->\s*(getData|toArray)\s*\(\s*\)\s*\)/g)) push(R["MAGENTO.API.FULL_DATA_RESPONSE"], m.index ?? 0);
  }
  if (servicePath && !isResolver && classDecl) {
    for (const m of bare.matchAll(/throw\s+new\s+\\?(Exception|RuntimeException|ErrorException|LogicException)\s*\(([^;]*)\)\s*;/g)) if (!/\$e\w*\s*$|\$e\w*->getMessage/.test(m[2])) push(R["MAGENTO.API.GENERIC_EXCEPTION"], m.index ?? 0);
  }
  return out;
}
