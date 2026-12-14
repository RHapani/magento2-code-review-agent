/**
 * Database topic: PHP and PHTML rules.
 *
 * Every database-specific PHP rule lives here: SQL construction, raw queries,
 * selected columns and EAV attributes, queries/loads/saves in loops (N+1),
 * COUNT queries, pagination, whole catalog in memory, repeated loads, joins,
 * transactions, stock/price per cart item and database work in plugins.
 * The PHP analyzer runs them through src/topics/analyzers.ts.
 */
import { inRanges, lineOf } from "../../analyzers/source.js";
import type { PatternRule } from "../../analyzers/rule-engine.js";
import type { PhpScan } from "../../analyzers/topic-hooks.js";
import { defineRules, makeFinding, ruleMap, type ReviewFinding, type RuleMeta } from "../../analyzers/types.js";

const PHP: RuleMeta["kinds"] = ["php"];
const PHP_TPL: RuleMeta["kinds"] = ["php", "phtml"];

/** Line/pattern based database rules. */
export const databasePatternRules: PatternRule[] = defineRules<PatternRule>([
  {
    id: "MAGENTO.DB.SQL_INJECTION",
    category: "security",
    severity: "high",
    confidence: "medium",
    title: "SQL built with concatenated or interpolated variables",
    on: "code",
    pattern:
      /(["'][^"']*\b(SELECT|INSERT\s+INTO|DELETE\s+FROM|UPDATE\s+[`\w{$]+\s+SET|WHERE|ORDER\s+BY|GROUP\s+BY|HAVING)\b[^"']*["']\s*\.\s*\$(?!\w*[tT]able\w*\b|this->getTable|this->resource|this->connection->getTableName|connection->getTableName)|"[^"]*\b(SELECT|INSERT\s+INTO|DELETE\s+FROM|SET|WHERE|ORDER\s+BY|IN\s*\()\b[^"]*\{?\$(?!\w*[tT]able\w*\b)\w+)/i,
    explanation: "Request or entity data concatenated into SQL is a classic injection vector.",
    recommendation: "Use the select builder with bound parameters (`where('col = ?', $v)`, `quoteInto`, named binds) instead of string concatenation.",
    manual: true,
    kinds: PHP_TPL
  },
  {
    id: "MAGENTO.DB.WHERE_CONCAT",
    category: "security",
    severity: "high",
    confidence: "high",
    title: "Select::where() with a concatenated/interpolated value instead of a placeholder",
    on: "code",
    pattern: /->(where|orWhere|having)\(\s*(["'][^"'?]*["']\s*\.\s*\$|"[^"?]*\$\w)/,
    explanation: "where() only escapes values passed through the `?` placeholder.",
    recommendation: "Use `->where('column = ?', $value)` or `->where('column IN (?)', $values)`.",
    kinds: PHP_TPL
  },
  {
    id: "MAGENTO.DB.RAW_QUERY",
    category: "database",
    severity: "low",
    confidence: "medium",
    title: "Raw SQL query executed",
    pattern: /->(query|rawQuery|multiQuery|exec)\s*\(\s*['"$]/,
    exclude: /->query\s*\(\s*\$select\b/,
    explanation: "Raw SQL bypasses table prefixes, resource models and plugins.",
    recommendation: "Prefer resource models, repositories or the Select builder with bound parameters and getTable().",
    manual: true,
    kinds: PHP_TPL
  },
  {
    id: "MAGENTO.DB.HARDCODED_TABLE",
    category: "database",
    severity: "low",
    confidence: "medium",
    title: "Table name hard-coded in SQL (ignores table prefix)",
    on: "code",
    pattern: /["'][^"']*\b(FROM|JOIN|INTO|UPDATE)\s+`?[a-z][a-z0-9_]*_(entity|item|flat|index|grid|eav\w*|order|quote|website|store)\b/i,
    explanation: "Hard-coded table names break installations that use a DB table prefix.",
    recommendation: "Resolve names with `$connection->getTableName()` / `$resource->getTable()`.",
    kinds: PHP_TPL
  },
  {
    id: "MAGENTO.DB.SELECT_ALL_ATTRIBUTES",
    category: "performance",
    severity: "medium",
    confidence: "high",
    title: "addAttributeToSelect('*') loads every EAV attribute",
    pattern: /addAttributeToSelect\s*\(\s*['"]\*['"]/,
    on: "code",
    explanation: "Selecting all EAV attributes multiplies joins/queries and memory on large catalogs.",
    recommendation: "Select only the attributes the feature needs.",
    kinds: PHP_TPL
  },
  {
    id: "MAGENTO.DB.SELECT_STAR",
    category: "performance",
    severity: "low",
    confidence: "medium",
    title: "SELECT * / every column fetched",
    on: "code",
    pattern: /["']\s*SELECT\s+\*\s+FROM|->(from|join|joinLeft|joinInner|joinRight|columns)\s*\([^;]*?(["'](\w+\.)?\*["']|\[\s*["'](\w+\.)?\*["']\s*\])/i,
    explanation: "Fetching all columns wastes I/O and memory on wide tables and breaks when columns change.",
    recommendation: "Select only the required columns, e.g. ->from(['t' => $table], ['entity_id', 'sku']).",
    kinds: PHP_TPL
  },
  {
    id: "MAGENTO.DB.COUNT_COLLECTION",
    category: "performance",
    severity: "medium",
    confidence: "medium",
    title: "count() on a collection loads all items",
    pattern: /\bcount\s*\(\s*\$[\w>-]*([cC]ollection|->getItems\(\))\w*\s*\)/,
    explanation: "count() forces the full collection to load; getSize() runs a COUNT query.",
    recommendation: "Use $collection->getSize() when only the number is needed.",
    kinds: PHP_TPL
  },
  {
    id: "MAGENTO.DB.SELECT_NO_COLUMNS",
    category: "performance",
    severity: "low",
    confidence: "medium",
    title: "Select::from() without a column list (selects every column)",
    pattern: /->from\s*\(\s*(?:[^,()]|\((?:[^()]|\([^()]*\))*\))+\)/,
    when: (_ctx, t) => /->select\s*\(|getSelect\s*\(|Select\b/.test(t.bare),
    explanation: "Without a second argument the Select builder fetches `table.*`, the same as SELECT *.",
    recommendation: "Pass the needed columns: ->from(['t' => $this->getTable('x')], ['id', 'sku']).",
    manual: true,
    kinds: PHP_TPL
  },
  {
    id: "MAGENTO.EAV.FULL_LOAD_FOR_ATTRIBUTE",
    category: "performance",
    severity: "medium",
    confidence: "medium",
    title: "Whole product/category loaded to read one value",
    pattern: /(product|category)Repository->(get|getById)\s*\((?:[^()]|\([^()]*\))*\)\s*->(get(?!Id\b)[A-Z]\w*|getData|getCustomAttribute|getAttributeText)\s*\(/i,
    explanation: "A repository load reads every EAV attribute, media gallery and extension attributes just to return one value.",
    recommendation: "Read the value with the resource model's getAttributeRawValue(), or a collection that selects only that attribute.",
    manual: true,
    kinds: PHP_TPL
  },
  {
    id: "MAGENTO.DB.JOIN_EAV_VALUE_TABLE",
    category: "performance",
    severity: "medium",
    confidence: "medium",
    title: "Manual join on an EAV value table of a large entity",
    on: "code",
    pattern: /->join\w*\s*\([^;]*(catalog_product_entity|catalog_category_entity|customer_entity|customer_address_entity)_(varchar|int|decimal|text|datetime)\b/,
    explanation: "Each EAV value-table join scans a large table; several of them on the catalog multiply the cost, and missing store_id / row_id (Commerce staging) conditions return wrong rows.",
    recommendation: "Check every join is needed; prefer addAttributeToSelect()/joinAttribute() or index tables, and join on the indexed key columns with the store condition.",
    manual: true,
    kinds: PHP_TPL
  },
  {
    id: "MAGENTO.DB.COUNT_FOR_EXISTENCE",
    category: "performance",
    severity: "low",
    confidence: "medium",
    title: "getSize() (COUNT query) used only to check whether a row exists",
    pattern: /->getSize\s*\(\s*\)\s*(>|>=|==|===|!=|!==|<)\s*[01]\b|\bif\s*\(\s*!?\s*\$[\w>-]+->getSize\s*\(\s*\)\s*\)/,
    explanation: "getSize() runs COUNT(*) over every matching row; on large tables that is far more work than finding one row.",
    recommendation: "Use setPageSize(1)->getFirstItem(), or a select with ->limit(1) and fetchOne().",
    manual: true,
    kinds: PHP_TPL
  }
]);

/** Rules implemented as code (need loops, functions or the whole file). */
const R = ruleMap([
  {
    id: "MAGENTO.DB.LOAD_IN_LOOP",
    category: "performance",
    severity: "medium",
    confidence: "medium",
    title: "Entity load / repository / query call inside a loop (N+1)",
    explanation: "Loading entities one by one in a loop multiplies DB queries on large catalogs/orders.",
    recommendation: "Load in bulk with a filtered collection or SearchCriteria (IN filter) before the loop.",
    manual: true,
    kinds: PHP_TPL
  },
  {
    id: "MAGENTO.DB.SAVE_IN_LOOP",
    category: "performance",
    severity: "medium",
    confidence: "medium",
    title: "save()/delete() inside a loop",
    explanation: "Per-row writes in loops are slow and lock-heavy.",
    recommendation: "Use insertMultiple/insertOnDuplicate or batch through the resource model inside one transaction.",
    manual: true,
    kinds: PHP_TPL
  },
  {
    id: "MAGENTO.DB.TRANSACTION_NO_ROLLBACK",
    category: "database",
    severity: "high",
    confidence: "high",
    title: "beginTransaction() without rollBack()",
    explanation: "A failure leaves the transaction open, holding locks and partial writes.",
    recommendation: "Wrap in try { commit } catch { rollBack; rethrow }.",
    kinds: PHP
  },
  {
    id: "MAGENTO.DB.UNBOUNDED_COLLECTION",
    category: "performance",
    severity: "low",
    confidence: "low",
    title: "Collection loaded without filter or page size",
    explanation: "Unbounded collections load whole tables into memory on large catalogs.",
    recommendation: "Add filters and setPageSize()/setCurPage(), or iterate in batches.",
    manual: true,
    kinds: PHP
  },
  {
    id: "MAGENTO.PERF.STOCK_IN_LOOP",
    category: "performance",
    severity: "medium",
    confidence: "medium",
    title: "Stock / salable quantity checked per item inside a loop",
    explanation: "Each stock or salable-qty call queries the stock tables and reservations; for a 100-item cart that is 100+ queries.",
    recommendation: "Collect the SKUs first and check them together (MSI AreProductsSalableInterface takes several SKUs per call), or read stock for all items with one query filtered by IN.",
    manual: true,
    kinds: PHP_TPL
  },
  {
    id: "MAGENTO.PERF.PRICE_IN_LOOP",
    category: "performance",
    severity: "medium",
    confidence: "low",
    title: "Price / price-rule calculation per item inside a loop",
    explanation: "Final price and catalog/cart rule calculation load rules and run queries for every item; repeated calls on large carts slow checkout.",
    recommendation: "Load prices for all items at once (price index / collection with addFinalPrice()), reuse computed results and keep rule loading outside the loop.",
    manual: true,
    kinds: PHP
  },
  {
    id: "MAGENTO.DB.SEARCH_CRITERIA_NO_PAGE",
    category: "performance",
    severity: "medium",
    confidence: "medium",
    title: "Repository getList() without a page size",
    explanation: "Without setPageSize() the repository returns every matching entity in one call, loading them all into memory.",
    recommendation: "Set setPageSize()/setCurrentPage() on the search criteria and iterate page by page.",
    manual: true,
    kinds: PHP
  },
  {
    id: "MAGENTO.DB.FETCH_UNBOUNDED",
    category: "performance",
    severity: "low",
    confidence: "low",
    title: "fetchAll/fetchCol/fetchPairs on a select without LIMIT or WHERE",
    explanation: "Fetching a whole table into a PHP array grows with the data and exhausts memory on large catalogs.",
    recommendation: "Add a WHERE condition and LIMIT/limitPage(), or iterate with a batched query (e.g. Magento\\Framework\\DB\\Query\\Generator).",
    manual: true,
    kinds: PHP
  },
  {
    id: "MAGENTO.DB.ALL_PRODUCTS",
    category: "performance",
    severity: "medium",
    confidence: "medium",
    title: "Product collection loaded without page size or ID limit",
    explanation: "Status/visibility filters still match most of the catalog; loading every product into PHP memory does not scale.",
    recommendation: "Use setPageSize()/setCurPage() batches (or the query batch generator) and select only needed attributes.",
    manual: true,
    kinds: PHP
  },
  {
    id: "MAGENTO.DB.COUNT_IN_LOOP",
    category: "performance",
    severity: "medium",
    confidence: "medium",
    title: "COUNT query inside a loop",
    explanation: "A COUNT(*) per iteration scans the table again for each item.",
    recommendation: "Count once with GROUP BY for all keys before the loop and look the result up.",
    manual: true,
    kinds: PHP_TPL
  },
  {
    id: "MAGENTO.DB.REPEATED_LOAD",
    category: "performance",
    severity: "low",
    confidence: "low",
    title: "Same entity loaded more than once in this class",
    explanation: "Loading the same product/customer/order again repeats the queries (ProductRepository and CustomerRepository cache by ID per request, but load(), factories and collections do not).",
    recommendation: "Load once and pass the object along, or keep it in a private property keyed by ID.",
    manual: true,
    kinds: PHP_TPL
  },
  {
    id: "MAGENTO.PLUGIN.DB_CALL",
    category: "performance",
    severity: "medium",
    confidence: "medium",
    title: "Plugin method performs database work",
    explanation: "A plugin runs on every call of the intercepted method; queries there multiply on hot methods (product getters, price, blocks, quote items).",
    recommendation: "Keep plugins light: batch-load data once, cache it per request, or move the work to a less frequent point.",
    manual: true,
    kinds: PHP
  }
]);

export const LOAD_CALL = /->(load|getById|getList|getBySku)\s*\(|Repository->\w+\s*\(|->getCollection\s*\(|CollectionFactory->create\s*\(|->fetch(All|Row|One|Col|Pairs)\s*\(|->query\s*\(/;
export const SAVE_CALL = /->(save|delete)\s*\(/;
const STOCK_CALL = /->(getStockItem|getStockItemBySku|getStockQty|getStockStatus|getStockStatusBySku|getProductStockStatus|getProductStockStatusBySku|verifyStock|checkQty)\s*\(|(getProductSalableQty|isProductSalable|isProductSalableForRequestedQty|getSourceItemsBySku|sourceItemsBySku|getStockItemData|getProductQtyInStock)\w*->execute\s*\(/;
const PRICE_CALL = /->(getFinalPrice|getRulePrice|getRulePrices|getCatalogRulePrice|getTierPrice|getTierPrices|calcRulePrice|getRulesFromProduct|calculatePrice)\s*\(|RuleFactory->create\s*\(|->getPriceInfo\s*\(\s*\)\s*->getPrice\s*\(/;
const COUNT_CALL = /getSelectCountSql\s*\(|\bCOUNT\s*\(/i;

/** Database checks that need the file's structure (loops, functions, class). */
export function databasePhpChecks(s: PhpScan): ReviewFinding[] {
  const out: ReviewFinding[] = [];
  const { t, bare, starts, fns, loops, isPhpFile, isTest, classDecl, path, at, seen } = s;
  const scan = (re: RegExp, rule: RuleMeta) => {
    const g = new RegExp(re.source, "g");
    let m: RegExpExecArray | null;
    while ((m = g.exec(bare))) {
      if (!inRanges(m.index, loops)) continue;
      const line = lineOf(starts, m.index);
      const key = `${rule.id}:${line}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(makeFinding(rule, line, at(line)));
    }
  };

  if (!isTest) {
    scan(LOAD_CALL, R["MAGENTO.DB.LOAD_IN_LOOP"]);
    scan(STOCK_CALL, R["MAGENTO.PERF.STOCK_IN_LOOP"]);
    if (isPhpFile) scan(PRICE_CALL, R["MAGENTO.PERF.PRICE_IN_LOOP"]);
    // COUNT( lives in SQL strings, so match on code (strings kept; offsets are identical).
    {
      const g = new RegExp(COUNT_CALL.source, "gi");
      let m: RegExpExecArray | null;
      while ((m = g.exec(t.code))) {
        if (!inRanges(m.index, loops)) continue;
        // SQL COUNT( only lives inside a string (blanked in `bare`); PHP's count() does not.
        if (!/^getSelectCountSql/.test(m[0]) && bare[m.index] === t.code[m.index]) continue;
        const line = lineOf(starts, m.index);
        const key = `MAGENTO.DB.COUNT_IN_LOOP:${line}`;
        if (seen.has(key)) continue;
        seen.add(key);
        out.push(makeFinding(R["MAGENTO.DB.COUNT_IN_LOOP"], line, at(line)));
      }
    }
    // Loops that call a method of this class which itself queries the database (hidden N+1).
    const querying = new Map<string, number>();
    for (const fn of fns) {
      const body = bare.slice(fn.open, fn.close);
      if (fn.name !== "__construct" && LOAD_CALL.test(body)) querying.set(fn.name, fn.startLine);
    }
    if (querying.size) {
      const g = /\$this->(\w+)\s*\(/g;
      let m: RegExpExecArray | null;
      while ((m = g.exec(bare))) {
        if (!querying.has(m[1]) || !inRanges(m.index, loops)) continue;
        const line = lineOf(starts, m.index);
        const key = `MAGENTO.DB.LOAD_IN_LOOP:${line}`;
        if (seen.has(key)) continue;
        seen.add(key);
        out.push(makeFinding(R["MAGENTO.DB.LOAD_IN_LOOP"], line, at(line), { title: `Loop calls $this->${m[1]}(), which queries the database (line ${querying.get(m[1])}) (N+1)` }));
      }
    }
    scan(SAVE_CALL, R["MAGENTO.DB.SAVE_IN_LOOP"]);
  }

  if (classDecl && /\/Plugin\//.test(path) && !isTest) {
    for (const fn of fns) {
      if (!/^(before|after|around)[A-Z]/.test(fn.name)) continue;
      const body = bare.slice(fn.open, fn.close);
      const hit = body.search(new RegExp(`${LOAD_CALL.source}|${SAVE_CALL.source}|${STOCK_CALL.source}`));
      if (hit >= 0) {
        const line = lineOf(starts, fn.open + hit);
        out.push(makeFinding(R["MAGENTO.PLUGIN.DB_CALL"], line, at(line), { title: `Plugin ${fn.name}() performs database work` }));
      }
    }
  }

  if (!isPhpFile) return out;

  const begin = bare.search(/->beginTransaction\s*\(/);
  if (begin >= 0 && !/->rollBack\s*\(/i.test(bare)) {
    const line = lineOf(starts, begin);
    out.push(makeFinding(R["MAGENTO.DB.TRANSACTION_NO_ROLLBACK"], line, at(line)));
  }

  const coll = bare.search(/->getCollection\s*\(\s*\)|CollectionFactory->create\s*\(\s*\)/);
  if (
    coll >= 0 &&
    !isTest &&
    !/->(setPageSize|setCurPage|addFieldToFilter|addAttributeToFilter|addFilter|addIdFilter|addStoreFilter|setPage|getFirstItem|getSize|addCategoryFilter|addCustomerFilter|setOrder|limit|getAllIds)\s*\(/.test(bare) &&
    !/DataProvider/.test(path)
  ) {
    const line = lineOf(starts, coll);
    out.push(makeFinding(R["MAGENTO.DB.UNBOUNDED_COLLECTION"], line, at(line)));
  }

  if (!isTest) {
    const paged = /->(setPageSize|setCurrentPage|setCurPage|limit|limitPage)\s*\(/.test(bare);
    const getList = bare.search(/->getList\s*\(/);
    if (getList >= 0 && /searchCriteriaBuilder|SearchCriteriaBuilder/.test(bare) && !paged) {
      const line = lineOf(starts, getList);
      out.push(makeFinding(R["MAGENTO.DB.SEARCH_CRITERIA_NO_PAGE"], line, at(line)));
    }
    const fetch = bare.search(/->fetch(All|Col|Pairs|Assoc)\s*\(/);
    if (fetch >= 0 && !paged && !/->(where|orWhere|joinInner)\s*\(|\bWHERE\b|\bLIMIT\b/i.test(t.code)) {
      const line = lineOf(starts, fetch);
      out.push(makeFinding(R["MAGENTO.DB.FETCH_UNBOUNDED"], line, at(line)));
    }
    const prod = bare.search(/(productCollectionFactory|ProductCollectionFactory)->create\s*\(|Catalog\\Model\\ResourceModel\\Product\\CollectionFactory\b[\s\S]*?->create\s*\(/);
    if (prod >= 0 && !paged && !/->(addIdFilter|getFirstItem|getSize|setPage)\s*\(|add(Field|Attribute)ToFilter\s*\(\s*'(entity_id|sku|row_id)'/.test(t.code) && !/DataProvider/.test(path)) {
      const line = lineOf(starts, prod);
      out.push(makeFinding(R["MAGENTO.DB.ALL_PRODUCTS"], line, at(line)));
    }
    // Same entity loaded twice: identical receiver, method and argument.
    const loads = new Map<string, number>();
    const re = /(\$this->\w*(?:[rR]epository|[mM]odel|[fF]actory\s*->\s*create\s*\(\s*\))|\$\w*[rR]epository)\s*->\s*(get|getById|getBySku|load)\s*\(\s*(\$[\w>\-\[\]'"]+(?:\s*,\s*[^()]*)?)\)/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(t.code))) {
      if (inRanges(m.index, loops)) continue; // loops are LOAD_IN_LOOP's job
      const key = `${m[1].replace(/\s+/g, "")}|${m[2]}|${m[3].replace(/\s+/g, "")}`;
      const line = lineOf(starts, m.index);
      const first = loads.get(key);
      if (first === undefined) loads.set(key, line);
      else if (first !== line) {
        out.push(makeFinding(R["MAGENTO.DB.REPEATED_LOAD"], line, at(line), { title: `Same entity loaded again (${m[2]}(${m[3].trim()}) first at line ${first})` }));
        loads.set(key, line);
      }
    }
  }

  return out;
}
