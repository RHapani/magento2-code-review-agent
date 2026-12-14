/**
 * Product collection and EAV topic: the mandatory checks EAV01–EAV16.
 *
 * They are required in a focused `catalog-eav` review and in every full review
 * whose scope touches catalog code. Rules are reused by name: many come from the
 * database topic (src/topics/database/), the rest from ./php-rules.ts.
 */
import { RULE_REGISTRY } from "../../analyzers/types.js";
import type { TopicCheck } from "../types.js";

export const EAV_CHECKS: TopicCheck[] = [
  { id: "EAV01", text: "Don't load every product attribute unnecessarily", rules: ["MAGENTO.DB.SELECT_ALL_ATTRIBUTES", "MAGENTO.EAV.FULL_LOAD_FOR_ATTRIBUTE"], verify: "addAttributeToSelect('*'), full repository loads or product models used where a few attributes are read." },
  { id: "EAV02", text: "Use addAttributeToSelect() for the required attributes", rules: ["MAGENTO.DB.SELECT_ALL_ATTRIBUTES"], verify: "Product/category collections select exactly the attributes the code reads afterwards; values read later but never selected come back empty or trigger extra loads." },
  { id: "EAV03", text: "Avoid loading products individually in loops", rules: ["MAGENTO.DB.LOAD_IN_LOOP", "MAGENTO.DB.REPEATED_LOAD"], verify: "Repository get()/getById(), load() or a new collection per item; load all IDs/SKUs once with an IN filter." },
  { id: "EAV04", text: "Avoid unnecessary getCustomAttribute() calls that cause repeated loading", rules: ["MAGENTO.EAV.FULL_LOAD_FOR_ATTRIBUTE", "MAGENTO.EAV.ATTRIBUTE_LOOKUP_IN_LOOP"], verify: "Products loaded only to call getCustomAttribute(), and attribute metadata, option text or raw values looked up per product." },
  { id: "EAV05", text: "Avoid loading media gallery data if not required", rules: ["MAGENTO.EAV.MEDIA_GALLERY_IN_LOOP"], verify: "Gallery images/entries read for listings that show one image; when needed, add it once to the collection (addMediaGalleryData())." },
  { id: "EAV06", text: "Avoid loading category information unnecessarily", rules: ["MAGENTO.EAV.CATEGORY_IN_LOOP"], verify: "getCategoryIds()/getCategoryCollection() or category repository calls per product; use addCategoryIds() on the collection or one category collection." },
  { id: "EAV07", text: "Avoid unnecessary stock and price calculations", rules: ["MAGENTO.PERF.STOCK_IN_LOOP", "MAGENTO.PERF.PRICE_IN_LOOP"], verify: "Salable qty, stock item or final price/rule calculation per product where the price/stock index or one batched call would do." },
  { id: "EAV08", text: "Avoid repeated category collection loading", rules: ["MAGENTO.DB.LOAD_IN_LOOP", "MAGENTO.DB.REPEATED_LOAD", "MAGENTO.EAV.CATEGORY_IN_LOOP"], verify: "The same category collection or tree built again per product, per block or per call; build once and reuse." },
  { id: "EAV09", text: "Avoid loading configurable child products repeatedly", rules: ["MAGENTO.EAV.CHILDREN_IN_LOOP"], verify: "getUsedProducts()/getUsedProductCollection()/getChildrenIds() per parent in a loop; collect parent IDs and load children once." },
  { id: "EAV10", text: "Use pagination for product collections", rules: ["MAGENTO.DB.ALL_PRODUCTS", "MAGENTO.DB.UNBOUNDED_COLLECTION"], verify: "Product collections without setPageSize()/setCurPage() in listings, crons, feeds and exports." },
  { id: "EAV11", text: "Avoid unnecessary getSize() calls", rules: ["MAGENTO.DB.COUNT_FOR_EXISTENCE", "MAGENTO.DB.COUNT_IN_LOOP", "MAGENTO.DB.COUNT_COLLECTION"], verify: "getSize() for existence checks, per item, or on collections whose count is never shown." },
  { id: "EAV12", text: "Avoid loading complete product collections for a single SKU lookup", rules: ["MAGENTO.EAV.SKU_SCAN"], verify: "Iterating a collection to find one SKU or ID; use getIdBySku(), a repository get($sku) or a collection filtered by sku with page size 1." },
  { id: "EAV13", text: "Use appropriate indexed data where available", rules: ["MAGENTO.EAV.DIRECT_VALUE_TABLE_QUERY", "MAGENTO.DB.JOIN_EAV_VALUE_TABLE"], verify: "Raw reads of catalog_product_entity_* value tables or price/stock calculations where the price, stock or category-product index tables already hold the data." },
  { id: "EAV14", text: "Review custom EAV attributes and their backend/frontend models", rules: ["MAGENTO.EAV.CUSTOM_ATTRIBUTE_MODEL"], verify: "Custom backend/frontend/source models added by patches: no queries per product in afterLoad/getOptionText/getValue, sensible scope, used_in_product_listing and is_filterable only when needed." },
  { id: "EAV15", text: "Avoid excessive joins and filters on EAV tables", rules: ["MAGENTO.EAV.MANY_ATTRIBUTE_JOINS", "MAGENTO.DB.JOIN_EAV_VALUE_TABLE"], verify: "Many joinAttribute()/joinField()/addAttributeToFilter()/addAttributeToSort() on one collection, each a join on a value table." },
  { id: "EAV16", text: "Product listing (e.g. 48 products on a PLP): no per-product queries for inventory, category, price or custom attributes", rules: ["MAGENTO.DB.LOAD_IN_LOOP", "MAGENTO.PERF.STOCK_IN_LOOP", "MAGENTO.PERF.PRICE_IN_LOOP", "MAGENTO.EAV.CATEGORY_IN_LOOP", "MAGENTO.EAV.ATTRIBUTE_LOOKUP_IN_LOOP", "MAGENTO.EAV.MEDIA_GALLERY_IN_LOOP"], verify: "Blocks, ViewModels, plugins and templates run per listed product: everything they need is batch-loaded on the collection before rendering." }
];

/** Rule ids referenced here that are not registered (used by tests). */
export function unknownEavRuleRefs(): string[] {
  return [...new Set(EAV_CHECKS.flatMap(c => c.rules))].filter(r => !RULE_REGISTRY.has(r));
}
