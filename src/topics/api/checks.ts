/**
 * API topic (REST / GraphQL): the mandatory checks API01–API21.
 *
 * Required in a focused `api` review and in every full review whose scope
 * touches API or integration code (resolvers, schema.graphqls, webapi.xml,
 * Api service implementations, HTTP clients). Rules are reused by name from the
 * database and catalog-eav topics and the core analyzers; the rest live in
 * ./php-rules.ts and ./schema-rules.ts.
 */
import { RULE_REGISTRY } from "../../analyzers/types.js";
import type { TopicCheck } from "../types.js";

export const API_CHECKS: TopicCheck[] = [
  { id: "API01", text: "Return only required response fields", rules: ["MAGENTO.API.FULL_DATA_RESPONSE", "MAGENTO.DB.SELECT_ALL_ATTRIBUTES"], verify: "Responses built from getData()/toArray() or whole models; data interfaces and output types that carry fields no client uses." },
  { id: "API02", text: "Avoid returning complete product objects unnecessarily", rules: ["MAGENTO.API.FULL_DATA_RESPONSE", "MAGENTO.EAV.FULL_LOAD_FOR_ATTRIBUTE"], verify: "Custom endpoints returning ProductInterface (with all attributes, media, options) where an ID, SKU, name and price would do." },
  { id: "API03", text: "Implement pagination", rules: ["GQL.SCHEMA.PAGINATION", "MAGENTO.DB.SEARCH_CRITERIA_NO_PAGE"], verify: "List queries/routes take pageSize/currentPage (search criteria) and apply them; responses include total_count/page_info." },
  { id: "API04", text: "Avoid loading entire collections in API requests", rules: ["MAGENTO.DB.UNBOUNDED_COLLECTION", "MAGENTO.DB.ALL_PRODUCTS", "MAGENTO.DB.FETCH_UNBOUNDED"], verify: "Collections, getList() and fetchAll() in services and resolvers without a limit, filtered in PHP afterwards." },
  { id: "API05", text: "Avoid N+1 queries in GraphQL resolvers", rules: ["MAGENTO.GQL.N_PLUS_ONE", "MAGENTO.DB.LOAD_IN_LOOP"], verify: "Field resolvers on list items that call a repository, load() or a collection per parent item." },
  { id: "API06", text: "Use batch resolvers where appropriate", rules: ["MAGENTO.GQL.N_PLUS_ONE"], verify: "Fields resolved for many parents use BatchResolverInterface / BatchServiceContractResolverInterface or a data provider that loads all IDs at once." },
  { id: "API07", text: "Avoid duplicate resolver execution and repeated data fetching", rules: ["MAGENTO.DB.REPEATED_LOAD", "MAGENTO.GQL.N_PLUS_ONE"], verify: "Sibling resolvers loading the same entity again instead of reading $value from the parent resolver, or the same lookup repeated per request." },
  { id: "API08", text: "Avoid unnecessary nested GraphQL queries", rules: ["GQL.QUERY_LIMITS_RAISED"], verify: "Schema designs that need deep nesting to reach data, recursive types without a limit, and di.xml overrides that raise queryDepth/queryComplexity." },
  { id: "API09", text: "Avoid making external API calls from individual product resolvers", rules: ["MAGENTO.API.HTTP_IN_RESOLVER", "MAGENTO.API.HTTP_IN_LOOP"], verify: "Resolvers, data providers and plugins on product data that call an ERP/PIM/pricing service per product." },
  { id: "API10", text: "Implement request validation", rules: ["MAGENTO.API.ARGS_NOT_VALIDATED", "PHP.MASS_ASSIGNMENT"], verify: "Required arguments, types, ranges and lengths checked before use; GraphQlInputException / InputException with a clear message." },
  { id: "API11", text: "Implement appropriate authentication and authorization", rules: ["WEBAPI.ANONYMOUS", "MAGENTO.GQL.MISSING_AUTH", "MAGENTO.SECURITY.IDOR", "WEBAPI.MINE_WITHOUT_FORCE"], verify: "webapi.xml resources (anonymous/self/ACL), forced customer parameters, resolver context checks and ownership of the requested entity." },
  { id: "API12", text: "Add rate limiting where appropriate", rules: [], verify: "Public or expensive endpoints (login, search, order and payment placement, custom lookups) have rate limiting (Commerce backpressure for orders/payments, CDN/WAF limits) and Web API input limits enabled." },
  { id: "API13", text: "Avoid exposing internal database IDs or sensitive information unnecessarily", rules: ["GQL.SCHEMA.SENSITIVE_FIELD", "PHP.EXCEPTION.MESSAGE_EXPOSED"], verify: "Output types and data interfaces exposing row IDs, hashes, tokens, card data, internal notes or exception messages." },
  { id: "API14", text: "Avoid logging complete API payloads containing sensitive data", rules: ["MAGENTO.API.LOG_PAYLOAD", "PHP.LOG.SENSITIVE_DATA"], verify: "Request/response bodies, headers (Authorization) and tokens written to logs; debug logging left on in production." },
  { id: "API15", text: "Use appropriate HTTP status codes", rules: ["MAGENTO.API.GENERIC_EXCEPTION", "MAGENTO.GQL.EXCEPTION_TYPE"], verify: "Invalid input and missing entities raise service exceptions (400/404) or GraphQL input/no-such-entity exceptions, not generic exceptions that become 500." },
  { id: "API16", text: "Avoid returning unnecessary nested data", rules: ["MAGENTO.API.FULL_DATA_RESPONSE"], verify: "Responses that embed full child objects (items, children, media, extension attributes) where an ID or summary would do." },
  { id: "API17", text: "Implement timeouts for external API calls", rules: ["MAGENTO.PERF.HTTP_NO_TIMEOUT"], verify: "Every outbound HTTP client sets connect and read timeouts." },
  { id: "API18", text: "Avoid indefinite waiting for external services", rules: ["MAGENTO.API.TIMEOUT_DISABLED", "MAGENTO.PERF.SLEEP", "MAGENTO.API.UNBOUNDED_RETRY"], verify: "Timeouts of 0, sleep()-based polling and waits for a remote result inside a customer request." },
  { id: "API19", text: "Implement retry mechanisms carefully", rules: ["MAGENTO.API.UNBOUNDED_RETRY"], verify: "Retries are limited, use backoff, happen only on timeouts/5xx/429, and long recovery is moved to a queue." },
  { id: "API20", text: "Avoid retrying non-idempotent operations without an idempotency strategy", rules: ["MAGENTO.API.RETRY_NON_IDEMPOTENT"], verify: "Retried POST/PUT/PATCH calls (orders, payments, ERP exports) send an idempotency key or check the first attempt's result." },
  { id: "API21", text: "Product API (e.g. pageSize=100): batch-load inventory, prices, categories, attributes and external data; no per-product calls", rules: ["MAGENTO.DB.LOAD_IN_LOOP", "MAGENTO.PERF.STOCK_IN_LOOP", "MAGENTO.PERF.PRICE_IN_LOOP", "MAGENTO.EAV.CATEGORY_IN_LOOP", "MAGENTO.EAV.ATTRIBUTE_LOOKUP_IN_LOOP", "MAGENTO.API.HTTP_IN_LOOP"], verify: "Follow the code path per returned product: every extra lookup is resolved once for the page. Recommend measuring SQL query count and time per request (profiler/New Relic) before and after." }
];

/** Rule ids referenced here that are not registered (used by tests). */
export function unknownApiRuleRefs(): string[] {
  return [...new Set(API_CHECKS.flatMap(c => c.rules))].filter(r => !RULE_REGISTRY.has(r));
}
