/**
 * Performance topic: PHP and PHTML rules for the PERF-* checklist items no other
 * topic covers. Run by the PHP analyzer through src/topics/analyzers.ts.
 */
import { inRanges, lineOf } from "../../analyzers/source.js";
import type { PatternRule } from "../../analyzers/rule-engine.js";
import type { PhpScan } from "../../analyzers/topic-hooks.js";
import { defineRules, makeFinding, ruleMap, type ReviewFinding, type RuleMeta } from "../../analyzers/types.js";

const PHP: RuleMeta["kinds"] = ["php"];
const PHP_TPL: RuleMeta["kinds"] = ["php", "phtml"];
const TEST_PATH = /\/Test\/|\/tests?\//i;

/** Line/pattern based rules. */
export const performancePatternRules: PatternRule[] = defineRules<PatternRule>([
  {
    id: "MAGENTO.PERF.LIKE_LEADING_WILDCARD",
    category: "performance",
    severity: "medium",
    confidence: "medium",
    title: "LIKE filter with a leading % wildcard",
    on: "code",
    pattern: /['"]like['"]\s*=>\s*['"]%|\bLIKE\s+['"]%|['"]%['"]\s*\.\s*\$\w+/i,
    notPath: TEST_PATH,
    explanation: "A leading wildcard ('%term%') cannot use a B-tree index, so MySQL scans the whole table on every request.",
    recommendation: "Use the search engine (OpenSearch) for customer-facing search, or match on a prefix ('term%') against an indexed column.",
    manual: true,
    kinds: PHP_TPL
  },
  {
    id: "MAGENTO.PERF.ORDER_BY_RAND",
    category: "performance",
    severity: "high",
    confidence: "high",
    title: "ORDER BY RAND()",
    on: "code",
    pattern: /ORDER\s+BY\s+RAND\s*\(|['"`]\s*RAND\s*\(\s*\)\s*['"`]|->order\s*\(\s*new\s+\\?[\w\\]*(Expr|Expression)\s*\(\s*['"]RAND\s*\(/i,
    notPath: TEST_PATH,
    explanation: "RAND() ordering makes MySQL generate and sort a random value for every matching row; cost grows with the table, not the result.",
    recommendation: "Pick random IDs in PHP from a cached ID list (or a random offset with LIMIT) and load only those rows.",
    kinds: PHP_TPL
  },
  {
    id: "MAGENTO.PERF.FORCE_RELOAD",
    category: "performance",
    severity: "medium",
    confidence: "medium",
    title: "Product repository called with forceReload = true",
    pattern: /[rR]epository\w*\s*->\s*get(ById)?\s*\([^;()]*(\([^()]*\))?[^;()]*,[^;]*,[^;]*,\s*true\s*\)/,
    notPath: TEST_PATH,
    manual: true,
    explanation: "forceReload bypasses the repository's in-memory instance cache and loads the full product again from the database.",
    recommendation: "Use get()/getById() without forceReload (pass editMode and storeId only) unless the code really needs fresh data after a save.",
    kinds: PHP_TPL
  },
  {
    id: "MAGENTO.PERF.INDEXER_FORCE_ON_SAVE",
    category: "performance",
    severity: "medium",
    confidence: "high",
    title: "Code switches an indexer to Update on Save",
    pattern: /->\s*setScheduled\s*\(\s*false\s*\)/,
    notPath: TEST_PATH,
    explanation: "Update on Save reindexes synchronously during every entity save, which slows admin saves, imports and APIs on large catalogs.",
    recommendation: "Leave the indexer mode to the merchant (Update by Schedule on production) and make the indexer support partial reindex through mview.",
    kinds: PHP
  },
  {
    id: "MAGENTO.PERF.REINDEX_IN_REQUEST",
    category: "performance",
    severity: "high",
    confidence: "medium",
    title: "Full reindex triggered from a request, observer or save flow",
    pattern: /->\s*(reindexAll|executeFull)\s*\(/,
    path: /\/(Observer|Plugin|Controller|Block|ViewModel|Model|Service)\//,
    notPath: /\/(Indexer|Console|Cron|Test|Setup)\/|\/Model\/Indexer\//,
    explanation: "A full reindex rebuilds every row of the index; run from a request or save it blocks the caller for minutes on large catalogs and locks index tables.",
    recommendation: "Reindex only the changed IDs (reindexList/reindexRow) or leave it to mview and the indexer cron.",
    kinds: PHP
  },
  {
    id: "MAGENTO.CACHE.FLUSH_ALL",
    category: "cache",
    severity: "high",
    confidence: "medium",
    title: "Code flushes/cleans all caches",
    on: "code",
    pattern: /\$(this->)?_?\w*(cache|frontend|pool)\w*\s*->\s*(flush|clean)\s*\(\s*\)|cacheManager\s*->\s*flush\s*\(|['"]cache:(flush|clean)['"]|CLEANING_MODE_ALL/i,
    notPath: TEST_PATH,
    explanation: "Flushing every cache empties the full page cache and configuration caches for the whole store, so the next visitors all hit PHP and the database at once.",
    recommendation: "Invalidate by tags (clean with the entity's cache tags) or mark a cache type invalid with TypeListInterface::invalidate().",
    kinds: PHP
  },
  {
    id: "MAGENTO.PERF.SESSION_WRITE",
    category: "performance",
    severity: "medium",
    confidence: "medium",
    title: "Session written from an observer or plugin",
    pattern: /\$this->\w*[sS]ession\w*\s*->\s*(set[A-Z]\w*|setData|unsetData|unset[A-Z]\w*)\s*\(/,
    path: /\/(Observer|Plugin)\//,
    explanation: "Observers and plugins run on many requests; writing the session there keeps it locked longer and serializes parallel AJAX requests of the same visitor.",
    recommendation: "Write the session only in the action that changes the state, and only when the value actually changes.",
    manual: true,
    kinds: PHP
  },
  {
    id: "MAGENTO.PERF.CATEGORY_TREE_UNLIMITED",
    category: "performance",
    severity: "medium",
    confidence: "medium",
    title: "Category tree loaded without a depth limit",
    pattern: /->\s*getCategories\s*\(\s*[^,()]+(\([^()]*\))?\s*(\)|,\s*0\s*[,)])|->\s*loadChildren\s*\(\s*0?\s*\)/,
    notPath: TEST_PATH,
    explanation: "A recursion level of 0 (the default) loads the whole subtree; on large catalogs that is thousands of categories per request.",
    recommendation: "Pass the depth the page shows (e.g. getCategories($rootId, 2)) and select only the attributes the menu needs.",
    manual: true,
    kinds: PHP_TPL
  },
  {
    id: "TPL.INLINE_JSON_BLOB",
    category: "performance",
    severity: "medium",
    confidence: "low",
    title: "Whole model or collection serialized into the HTML",
    on: "code",
    pattern: /(json_encode|->serialize)\s*\([^;]*(->getData\s*\(\s*\)|->toArray\s*\(|->getItems\s*\(|[cC]ollection)/,
    explanation: "Inline JSON with complete product or collection data inflates every page (and every cached copy) and leaks fields the page never uses.",
    recommendation: "Expose only the fields the script needs (build the array in the Block/ViewModel) or load the data on demand.",
    manual: true,
    kinds: ["phtml"]
  }
]);

/** Rules implemented as code. */
const R = ruleMap([
  {
    id: "MAGENTO.PERF.FIRST_ITEM_NO_LIMIT",
    category: "performance",
    severity: "medium",
    confidence: "low",
    title: "getFirstItem() on a collection without setPageSize(1)",
    explanation: "getFirstItem() loads the whole collection and then returns the first row.",
    recommendation: "Add setPageSize(1) (and setCurPage(1)) before getFirstItem(), or use the repository / fetchOne for a single value.",
    manual: true,
    kinds: PHP_TPL
  },
  {
    id: "MAGENTO.PERF.HTTP_IN_TRANSACTION",
    category: "performance",
    severity: "high",
    confidence: "medium",
    title: "External HTTP call inside a database transaction",
    explanation: "The transaction keeps its row locks while the remote service answers; a slow service blocks every other write on those rows and can cause lock wait timeouts.",
    recommendation: "Call the remote service before beginTransaction() or after commit(), or publish a queue message after commit.",
    kinds: PHP
  },
  {
    id: "MAGENTO.PERF.GET_TABLE_IN_LOOP",
    category: "performance",
    severity: "low",
    confidence: "medium",
    title: "getTable()/select() built inside a loop",
    explanation: "Resolving table names and building a new Select per iteration repeats work that can be done once.",
    recommendation: "Resolve table names and build the Select before the loop; bind changing values or use one IN query.",
    kinds: PHP_TPL
  },
  {
    id: "MAGENTO.PERF.LOG_IN_LOOP",
    category: "performance",
    severity: "low",
    confidence: "medium",
    title: "Logging inside a loop",
    explanation: "debug/info logging per item writes thousands of lines per request or cron run and slows hot loops.",
    recommendation: "Log a summary after the loop, or guard detailed logging with a debug setting that is off in production.",
    kinds: PHP
  },
  {
    id: "MAGENTO.PERF.HTTP_IN_RENDER",
    category: "performance",
    severity: "high",
    confidence: "medium",
    title: "External HTTP call from a Block or ViewModel (page render)",
    explanation: "A remote call while rendering adds the third party's latency to the page and breaks the page when the service is down.",
    recommendation: "Fetch in a cron/queue and read stored data, cache the response, or load it client-side after the page renders.",
    manual: true,
    kinds: PHP
  },
  {
    id: "MAGENTO.PERF.ATTRIBUTE_LISTING_FLAGS",
    category: "performance",
    severity: "low",
    confidence: "low",
    title: "New attributes enabled for listing, filtering, search or sorting",
    explanation: "used_in_product_listing, is_filterable, is_searchable and used_for_sort_by each add the attribute to listing collections, the flat/search indexes or layered navigation.",
    recommendation: "Enable each flag only when the storefront needs it.",
    manual: true,
    kinds: PHP
  },
  {
    id: "MAGENTO.PERF.INDEXER_NO_PARTIAL",
    category: "performance",
    severity: "medium",
    confidence: "medium",
    title: "Custom indexer without a real partial reindex",
    explanation: "executeList()/executeRow() that are empty or call executeFull() turn every mview update into a full reindex (or skip updates).",
    recommendation: "Implement executeList()/executeRow() for the given IDs only, and subscribe the right tables/columns in mview.xml.",
    kinds: PHP
  },
  {
    id: "MAGENTO.CACHE.BLOCK_NO_IDENTITIES",
    category: "cache",
    severity: "medium",
    confidence: "medium",
    title: "Cached block without getIdentities()",
    explanation: "A block cached with a lifetime but without IdentityInterface::getIdentities() has no cache tags, so saving the entity it shows does not invalidate it.",
    recommendation: "Implement IdentityInterface and return the entities' cache tags (e.g. Product::CACHE_TAG . '_' . $id).",
    kinds: PHP
  },
  {
    id: "MAGENTO.CACHE.BLOCK_CACHE_KEY",
    category: "cache",
    severity: "medium",
    confidence: "medium",
    title: "Cached block without getCacheKeyInfo()",
    explanation: "Without its own cache key the block is cached once and shown for every store, currency, customer group or parameter it depends on.",
    recommendation: "Override getCacheKeyInfo() and include store, currency, customer group, theme and every parameter the output varies by.",
    manual: true,
    kinds: PHP
  }
]);

const HTTP_CALL = /\bcurl_exec\s*\(|\$(this->)?\w*(client|curl|http|guzzle)\w*\s*->\s*(request|send|sendRequest|post|get|put|patch|delete|write|makeRequest)\s*\(/i;

/** Structural performance checks. */
export function performancePhpChecks(s: PhpScan): ReviewFinding[] {
  const out: ReviewFinding[] = [];
  const { bare, starts, loops, isTest, at, seen, fns, classDecl, path } = s;
  if (isTest) return out;
  const code = s.t.code;
  const push = (rule: RuleMeta, index: number, extra?: Partial<ReviewFinding>) => {
    const line = lineOf(starts, index);
    const key = `${rule.id}:${line}`;
    if (seen.has(key)) return;
    seen.add(key);
    out.push(makeFinding(rule, line, at(line), extra));
  };

  // getFirstItem() without a page size in the same statement or the 400 characters before it.
  for (const m of bare.matchAll(/->\s*getFirstItem\s*\(\s*\)/g)) {
    const i = m.index ?? 0;
    const stmtStart = Math.max(bare.lastIndexOf(";", i), bare.lastIndexOf("{", i));
    const before = bare.slice(Math.max(0, i - 400), i);
    if (!/setPageSize\s*\(|->limit\s*\(|setCurPage\s*\(/.test(bare.slice(stmtStart, i)) && !/setPageSize\s*\(\s*1\s*\)/.test(before)) push(R["MAGENTO.PERF.FIRST_ITEM_NO_LIMIT"], i);
  }

  // HTTP calls between beginTransaction() and commit()/rollBack().
  for (const m of bare.matchAll(/->\s*beginTransaction\s*\(\s*\)/g)) {
    const from = m.index ?? 0;
    const end = bare.slice(from).search(/->\s*(commit|rollBack)\s*\(/);
    const body = bare.slice(from, end < 0 ? bare.length : from + end);
    const h = body.search(HTTP_CALL);
    if (h >= 0) push(R["MAGENTO.PERF.HTTP_IN_TRANSACTION"], from + h);
  }

  // Work repeated per loop iteration.
  for (const m of bare.matchAll(/->\s*(getTable|getTableName)\s*\(|->\s*select\s*\(\s*\)/g)) if (inRanges(m.index ?? 0, loops)) push(R["MAGENTO.PERF.GET_TABLE_IN_LOOP"], m.index ?? 0);
  for (const m of bare.matchAll(/\$(this->)?_?logger\w*\s*->\s*(debug|info|notice)\s*\(/gi)) if (inRanges(m.index ?? 0, loops)) push(R["MAGENTO.PERF.LOG_IN_LOOP"], m.index ?? 0);

  // Remote calls while rendering.
  if (/\/(Block|ViewModel)\//.test(path)) {
    const h = bare.search(HTTP_CALL);
    if (h >= 0) push(R["MAGENTO.PERF.HTTP_IN_RENDER"], h);
  }

  // Attribute flags in setup patches: one finding per file.
  if (/\/Setup\//.test(path)) {
    const flags = [...code.matchAll(/['"](used_in_product_listing|is_filterable|is_searchable|used_for_sort_by|is_filterable_in_search|visible_in_advanced_search)['"]\s*=>\s*(true|[12]|['"][12]['"])/g)];
    if (flags.length) push(R["MAGENTO.PERF.ATTRIBUTE_LISTING_FLAGS"], flags[0].index ?? 0, { title: `${flags.length} listing/filter/search/sort flag(s) enabled (${[...new Set(flags.map(f => f[1]))].join(", ")})` });
  }

  if (classDecl) {
    // Custom indexers: executeList/executeRow must do partial work.
    if (/\bimplements\b[^{]*\b(ActionInterface|MviewActionInterface)\b/.test(bare) && /function\s+executeFull\s*\(/.test(bare)) {
      for (const fn of fns) {
        if (fn.name !== "executeList" && fn.name !== "executeRow") continue;
        const body = bare.slice(fn.open + 1, fn.close).trim();
        if (!body || /->\s*executeFull\s*\(/.test(body)) push(R["MAGENTO.PERF.INDEXER_NO_PARTIAL"], fn.start, { title: `${fn.name}() ${body ? "runs a full reindex" : "is empty"}` });
      }
    }
    // Blocks cached with a lifetime: tags and cache key.
    if (/\/Block\//.test(path)) {
      const cached = code.search(/['"]cache_lifetime['"]\s*=>|setCacheLifetime\s*\(|function\s+getCacheLifetime\s*\(/);
      if (cached >= 0 && !/['"]cache_lifetime['"]\s*=>\s*(false|null)|return\s+(null|false)\s*;/.test(code.slice(cached, cached + 300))) {
        if (!/function\s+getIdentities\s*\(/.test(bare)) push(R["MAGENTO.CACHE.BLOCK_NO_IDENTITIES"], cached);
        if (!/function\s+getCacheKeyInfo\s*\(/.test(bare)) push(R["MAGENTO.CACHE.BLOCK_CACHE_KEY"], cached);
      }
    }
  }
  return out;
}
