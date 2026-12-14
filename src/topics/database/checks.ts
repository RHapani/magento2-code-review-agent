/**
 * Database topic: the mandatory database query checks (DB01–DB21).
 *
 * These are the project owner's highest-priority review points. Every review that
 * touches PHP, PHTML or XML lists all of them in the evidence output (even with
 * checklist=false), and format_review_report refuses to render until each one has
 * a verdict, so none can be skipped.
 */
import { RULE_REGISTRY } from "../../analyzers/types.js";
import type { TopicCheck } from "../types.js";

export type DbQueryCheck = TopicCheck;

export const DB_QUERY_CHECKS: DbQueryCheck[] = [
  { id: "DB01", text: "Never execute database queries inside a foreach loop unnecessarily", rules: ["MAGENTO.DB.LOAD_IN_LOOP", "MAGENTO.DB.SAVE_IN_LOOP", "MAGENTO.DB.COUNT_IN_LOOP"], verify: "Loops (foreach/for/while, array_map/array_walk callbacks, collection walk) that call repositories, load(), collections, fetch*/query or helper methods that do." },
  { id: "DB02", text: "Avoid N+1 query problems", rules: ["MAGENTO.DB.LOAD_IN_LOOP", "MAGENTO.GQL.N_PLUS_ONE"], verify: "One query for the list plus one per row, including GraphQL field resolvers and ViewModels called per item." },
  { id: "DB03", text: "Load multiple records using collections instead of loading individual models repeatedly", rules: ["MAGENTO.DB.LOAD_IN_LOOP"], verify: "Per-ID loads that could be one collection/SearchCriteria with an IN filter." },
  { id: "DB04", text: "Select only the required columns instead of fetching every column", rules: ["MAGENTO.DB.SELECT_STAR", "MAGENTO.DB.SELECT_NO_COLUMNS", "MAGENTO.DB.SELECT_ALL_ATTRIBUTES"], verify: "Select::from() without a column list, columns('*'), addAttributeToSelect('*'), full models where two fields are used." },
  { id: "DB05", text: "Avoid unnecessary EAV attribute loading", rules: ["MAGENTO.DB.SELECT_ALL_ATTRIBUTES", "MAGENTO.EAV.FULL_LOAD_FOR_ATTRIBUTE"], verify: "Attributes selected but never used, full product loads to read one value (use getAttributeRawValue)." },
  { id: "DB06", text: "Avoid loading the same product or customer multiple times in one request", rules: ["MAGENTO.DB.REPEATED_LOAD", "MAGENTO.DB.LOAD_IN_LOOP"], verify: "The same entity loaded in several classes/methods of one request (block + ViewModel + plugin); pass the object or cache it per request." },
  { id: "DB07", text: "Always use appropriate database indexes", rules: ["DB.LOOKUP_COLUMN_NO_INDEX", "DB.REDUNDANT_INDEX"], verify: "Every column used in WHERE, JOIN or ORDER BY on custom tables has an index in db_schema.xml." },
  { id: "DB08", text: "Add composite indexes when query conditions require them", rules: ["DB.REDUNDANT_INDEX"], verify: "Queries filtering on several columns together (e.g. customer_id + status, store_id + created_at) have one composite index in that column order." },
  { id: "DB09", text: "Avoid unnecessary joins, especially on large catalog tables", rules: ["MAGENTO.DB.JOIN_EAV_VALUE_TABLE"], verify: "Joins whose columns are never used, joins on catalog_product_entity_* / sales tables, joins without store/row_id conditions." },
  { id: "DB10", text: "Avoid SELECT * in custom queries", rules: ["MAGENTO.DB.SELECT_STAR", "MAGENTO.DB.SELECT_NO_COLUMNS"], verify: "Raw SQL and Select builders that fetch every column." },
  { id: "DB11", text: "Use pagination for large datasets", rules: ["MAGENTO.DB.UNBOUNDED_COLLECTION", "MAGENTO.DB.SEARCH_CRITERIA_NO_PAGE", "MAGENTO.DB.FETCH_UNBOUNDED", "GQL.SCHEMA.PAGINATION"], verify: "Collections, getList() and fetchAll() over growing tables without setPageSize/setCurPage/limit; APIs returning unbounded lists." },
  { id: "DB12", text: "Avoid fetching all products into PHP memory", rules: ["MAGENTO.DB.ALL_PRODUCTS", "MAGENTO.DB.UNBOUNDED_COLLECTION", "MAGENTO.DB.COUNT_COLLECTION"], verify: "Product collections, getAllIds(), getData() or toArray() on the whole catalog; crons/exports must batch." },
  { id: "DB13", text: "Avoid unnecessary COUNT(*) queries on large tables", rules: ["MAGENTO.DB.COUNT_FOR_EXISTENCE", "MAGENTO.DB.COUNT_IN_LOOP", "MAGENTO.DB.COUNT_COLLECTION"], verify: "getSize()/COUNT(*) used only to test existence, counts per row, counts computed but never shown." },
  { id: "DB14", text: "Avoid running the same query repeatedly when its result can be reused", rules: ["MAGENTO.DB.REPEATED_LOAD", "MAGENTO.PERF.CONFIG_IN_LOOP", "MAGENTO.QUOTE.COLLECT_TOTALS_REPEATED"], verify: "Identical lookups in several methods or per item without a per-request cache (private property keyed by ID)." },
  { id: "DB15", text: "Use EXPLAIN to analyze expensive queries", rules: [], verify: "For every new custom query on a large table, state which index it uses; recommend running EXPLAIN on a production-size copy. Never connect to a database yourself." },
  { id: "DB16", text: "Check slow query logs before deciding which indexes to add", rules: [], verify: "Index additions/removals should be justified by slow query log or APM evidence; ask for it in Next Steps when a change adds or drops indexes." },
  { id: "DB17", text: "Avoid database queries from template files", rules: ["TPL.BUSINESS_LOGIC"], verify: "PHTML calling collections, repositories, load(), getConnection() or block methods that query per render." },
  { id: "DB18", text: "Avoid database operations inside frequently executed plugins and observers", rules: ["MAGENTO.PLUGIN.DB_CALL", "MAGENTO.OBSERVER.HEAVY_LOGIC", "EVT.FREQUENT_EVENT"], verify: "Plugins on product/price/block/quote item methods and observers on load/save/render events that query." },
  { id: "DB19", text: "Use correct database column types", rules: ["DB.COLUMN_DEFINITION", "DB.COLUMN_TYPE_CHOICE", "DB.IDENTITY_SIGNED"], verify: "Money/qty as decimal with precision and scale, dates as date/datetime/timestamp, sensible varchar lengths, unsigned IDs." },
  { id: "DB20", text: "Define primary keys and foreign keys/indexes appropriately", rules: ["DB.NO_PRIMARY_KEY", "DB.FK_ON_DELETE", "DB.FK_TYPE_MISMATCH", "DB.LOOKUP_COLUMN_NO_INDEX"], verify: "Every table has a primary key; references to other entities have a foreign key with onDelete and matching column type." },
  { id: "DB21", text: "Cart/checkout with many items: batch-load products, stock and prices, reuse calculated results", rules: ["MAGENTO.DB.LOAD_IN_LOOP", "MAGENTO.PERF.STOCK_IN_LOOP", "MAGENTO.PERF.PRICE_IN_LOOP", "MAGENTO.QUOTE.COLLECT_TOTALS_REPEATED"], verify: "Code run per quote item (plugins, observers, totals collectors, validators) that loads the product, checks stock or loads price rules separately for each of e.g. 100 items." }
];

/** Rule ids referenced here that are not registered (used by tests). */
export function unknownDbRuleRefs(): string[] {
  return [...new Set(DB_QUERY_CHECKS.flatMap(c => c.rules))].filter(r => !RULE_REGISTRY.has(r));
}
