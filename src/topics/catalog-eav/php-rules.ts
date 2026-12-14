/**
 * Product collection and EAV topic: PHP and PHTML rules.
 * Run by the PHP analyzer through src/topics/analyzers.ts.
 */
import { inRanges, lineOf } from "../../analyzers/source.js";
import type { PatternRule } from "../../analyzers/rule-engine.js";
import type { PhpScan } from "../../analyzers/topic-hooks.js";
import { defineRules, makeFinding, ruleMap, type ReviewFinding, type RuleMeta } from "../../analyzers/types.js";

const PHP: RuleMeta["kinds"] = ["php"];
const PHP_TPL: RuleMeta["kinds"] = ["php", "phtml"];

/** Line/pattern based rules. */
export const catalogEavPatternRules: PatternRule[] = defineRules<PatternRule>([
  {
    id: "MAGENTO.EAV.DIRECT_VALUE_TABLE_QUERY",
    category: "performance",
    severity: "low",
    confidence: "medium",
    title: "Direct query on an EAV value table",
    on: "code",
    pattern: /(->from\s*\(|getTable(Name)?\s*\(|\bFROM\s+)[^;]*\b(catalog_product_entity|catalog_category_entity)_(varchar|int|decimal|text|datetime)\b/i,
    explanation: "Reading EAV value tables by hand repeats work the indexers already did and must handle store fallback and row_id (Commerce staging) itself.",
    recommendation: "Use a collection with addAttributeToSelect(), the resource model's getAttributeRawValue(), or the price, stock and category-product index tables where they hold the data.",
    manual: true,
    kinds: PHP_TPL
  }
]);

/** Rules implemented as code (loops, whole file). */
const R = ruleMap([
  {
    id: "MAGENTO.EAV.CUSTOM_ATTRIBUTE_MODEL",
    category: "performance",
    severity: "low",
    confidence: "low",
    title: "Custom EAV attribute with its own backend/frontend/source model",
    explanation: "Attribute models run for every product that loads or renders the attribute; a query in afterLoad(), getAllOptions() or getValue() runs per product on listings.",
    recommendation: "Check the model does no per-product queries (cache options, load in bulk) and that scope, used_in_product_listing and is_filterable are set only when needed.",
    manual: true,
    kinds: PHP
  },
  {
    id: "MAGENTO.EAV.ATTRIBUTE_LOOKUP_IN_LOOP",
    category: "performance",
    severity: "medium",
    confidence: "medium",
    title: "EAV attribute value or option text looked up per item in a loop",
    explanation: "getAttributeRawValue() runs a query per call, and option text resolved per product repeats the source model work for every listed item.",
    recommendation: "Select the attribute on the collection (addAttributeToSelect) and resolve option labels once before the loop.",
    manual: true,
    kinds: PHP_TPL
  },
  {
    id: "MAGENTO.EAV.CATEGORY_IN_LOOP",
    category: "performance",
    severity: "medium",
    confidence: "medium",
    title: "Category data loaded per product inside a loop",
    explanation: "Product::getCategoryIds() queries catalog_category_product when the IDs were not loaded with the collection; getCategoryCollection() builds a collection per product.",
    recommendation: "Call addCategoryIds() on the product collection, or load one category collection for all IDs before the loop.",
    manual: true,
    kinds: PHP_TPL
  },
  {
    id: "MAGENTO.EAV.CHILDREN_IN_LOOP",
    category: "performance",
    severity: "medium",
    confidence: "medium",
    title: "Configurable/bundle children loaded per parent inside a loop",
    explanation: "getUsedProducts()/getUsedProductCollection() load the child products for each parent; inside a loop that is one child load per listed product.",
    recommendation: "Collect the parent IDs and load the children once (one collection filtered by parent), then group them in PHP.",
    manual: true,
    kinds: PHP_TPL
  },
  {
    id: "MAGENTO.EAV.MEDIA_GALLERY_IN_LOOP",
    category: "performance",
    severity: "low",
    confidence: "low",
    title: "Media gallery read per product inside a loop",
    explanation: "Gallery data is not part of collection items by default; reading it per product either returns nothing or triggers per-product gallery loading.",
    recommendation: "Skip the gallery when one image is shown (use the image attribute), or call addMediaGalleryData() once on the collection.",
    manual: true,
    kinds: PHP_TPL
  },
  {
    id: "MAGENTO.EAV.SKU_SCAN",
    category: "performance",
    severity: "medium",
    confidence: "medium",
    title: "Collection iterated to find one SKU/ID",
    explanation: "Loading a whole product collection to compare SKUs in PHP reads every row for a single match.",
    recommendation: "Use the product resource's getIdBySku(), ProductRepository::get($sku), or a collection filtered by sku with setPageSize(1).",
    manual: true,
    kinds: PHP_TPL
  },
  {
    id: "MAGENTO.EAV.MANY_ATTRIBUTE_JOINS",
    category: "performance",
    severity: "low",
    confidence: "medium",
    title: "Many EAV attribute joins/filters on one collection",
    explanation: "Each joinAttribute()/addAttributeToFilter()/addAttributeToSort() on a non-static attribute adds a join on a value table; many of them on the catalog make the query slow.",
    recommendation: "Keep only the needed joins/filters, filter on static or indexed columns, or read from index tables.",
    manual: true,
    kinds: PHP_TPL
  }
]);

const ATTRIBUTE_LOOKUP = /->getAttributeRawValue\s*\(|->getAttributeText\s*\(/;
const CATEGORY_CALL = /->getCategoryIds\s*\(\s*\)|->getCategoryCollection\s*\(|categoryRepository->get\s*\(|categoryCollectionFactory->create\s*\(/i;
const CHILDREN_CALL = /->(getUsedProducts|getUsedProductCollection|getUsedProductIds|getChildrenIds|getSelectionsCollection|getAssociatedProducts)\s*\(/;
const GALLERY_CALL = /->(getMediaGalleryImages|getMediaGalleryEntries|getMediaGallery)\s*\(/;
const SKU_COMPARE = /->getSku\s*\(\s*\)\s*(===?|!==?)\s*\$|\$\w+\s*(===?|!==?)\s*\$\w+->getSku\s*\(\s*\)/;

/** Loop and whole-file checks for product collections and EAV. */
export function catalogEavPhpChecks(s: PhpScan): ReviewFinding[] {
  const out: ReviewFinding[] = [];
  const { bare, starts, loops, isTest, at, seen } = s;
  if (isTest) return out;
  const scan = (re: RegExp, rule: RuleMeta) => {
    const g = new RegExp(re.source, re.flags.includes("i") ? "gi" : "g");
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
  scan(ATTRIBUTE_LOOKUP, R["MAGENTO.EAV.ATTRIBUTE_LOOKUP_IN_LOOP"]);
  scan(CATEGORY_CALL, R["MAGENTO.EAV.CATEGORY_IN_LOOP"]);
  scan(CHILDREN_CALL, R["MAGENTO.EAV.CHILDREN_IN_LOOP"]);
  scan(GALLERY_CALL, R["MAGENTO.EAV.MEDIA_GALLERY_IN_LOOP"]);
  scan(SKU_COMPARE, R["MAGENTO.EAV.SKU_SCAN"]);

  // Custom attribute models: one finding per file, resolving short names through `use` imports.
  const imports = new Map<string, string>();
  for (const m of s.t.code.matchAll(/^\s*use\s+\\?([\w\\]+?)(?:\s+as\s+(\w+))?\s*;/gm)) imports.set(m[2] ?? m[1].split("\\").pop()!, m[1]);
  const models: { name: string; index: number }[] = [];
  for (const m of s.t.code.matchAll(/['"](?:backend|frontend|source)(?:_model)?['"]\s*=>\s*(?:\\?([\w\\]+)::class|['"]\\?([A-Z]\w*\\[\w\\]+)['"])/g)) {
    const raw = m[1] ?? m[2];
    const fqcn = raw.includes("\\") ? raw : imports.get(raw) ?? raw;
    if (!/^Magento\\/.test(fqcn)) models.push({ name: fqcn, index: m.index ?? 0 });
  }
  if (models.length) {
    const line = lineOf(starts, models[0].index);
    const names = [...new Set(models.map(x => x.name.split("\\").pop()))].slice(0, 5).join(", ");
    out.push(makeFinding(R["MAGENTO.EAV.CUSTOM_ATTRIBUTE_MODEL"], line, at(line), { title: `${models.length} custom EAV attribute model(s) to review (${names})` }));
  }

  const joins = [...bare.matchAll(/->(joinAttribute|joinField|addAttributeToFilter|addAttributeToSort)\s*\(/g)];
  if (joins.length >= 6) {
    const line = lineOf(starts, joins[5].index ?? 0);
    out.push(makeFinding(R["MAGENTO.EAV.MANY_ATTRIBUTE_JOINS"], line, at(line), { title: `${joins.length} EAV attribute joins/filters/sorts in this file` }));
  }
  return out;
}
