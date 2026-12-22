# Performance checklist: verifying PERF-DB-001 … PERF-OPS-005

Load this for a `performance` review. The evidence lists all 74 checks with their rule hits; rule hits are candidates only, so confirm each in the code and look for what no rule flags. "AI-guided" checks have no static rule: decide them by reading the code. Rule of thumb: fix the algorithm and the query first; add cache only on top of correct code.

## PERF-DB: Queries, collections, N+1

| ID | Check | Rules |
|----|-------|-------|
| PERF-DB-001 | No load/getById/getList inside loops (N+1): fetch all IDs first, then one collection or getList with an `in` filter | `MAGENTO.DB.LOAD_IN_LOOP`, `MAGENTO.GQL.N_PLUS_ONE` |
| PERF-DB-002 | No save() inside loops for bulk operations: insertMultiple, insertOnDuplicate, insertArray or a bulk resource-model method in one transaction | `MAGENTO.DB.SAVE_IN_LOOP` |
| PERF-DB-003 | Collections select only needed fields; never '*' on EAV collections in listings | `MAGENTO.DB.SELECT_ALL_ATTRIBUTES`, `MAGENTO.DB.SELECT_STAR`, `MAGENTO.DB.SELECT_NO_COLUMNS` |
| PERF-DB-004 | Always limit: setPageSize() + setCurPage(); for one row use setPageSize(1)->getFirstItem() | `MAGENTO.DB.UNBOUNDED_COLLECTION`, `MAGENTO.DB.ALL_PRODUCTS`, `MAGENTO.PERF.FIRST_ITEM_NO_LIMIT` |
| PERF-DB-005 | getSize() for counts, not count($collection) / count($collection->getItems()) | `MAGENTO.DB.COUNT_COLLECTION`, `MAGENTO.DB.COUNT_FOR_EXISTENCE` |
| PERF-DB-006 | Large datasets iterated in batches (pagination loop, ResourceModel\Iterator::walk, fetch() row by row), never getItems() on 100k+ rows | `MAGENTO.DB.UNBOUNDED_COLLECTION`, `MAGENTO.DB.FETCH_UNBOUNDED`, `MAGENTO.DB.ALL_PRODUCTS` |
| PERF-DB-007 | fetchCol, fetchPairs, fetchOne for simple reads instead of hydrating models | `MAGENTO.EAV.FULL_LOAD_FOR_ATTRIBUTE` |
| PERF-DB-008 | Filters, joins and sort columns are indexed | `DB.LOOKUP_COLUMN_NO_INDEX`, `DB.REDUNDANT_INDEX` |
| PERF-DB-009 | No LIKE '%term%' on large tables for customer-facing search; use the search engine (OpenSearch) | `MAGENTO.PERF.LIKE_LEADING_WILDCARD` |
| PERF-DB-010 | No ORDER BY RAND(), no SELECT * joins of wide tables, no subqueries per row | `MAGENTO.PERF.ORDER_BY_RAND`, `MAGENTO.DB.SELECT_STAR`, `MAGENTO.DB.JOIN_EAV_VALUE_TABLE`, `MAGENTO.DB.LOAD_IN_LOOP` |
| PERF-DB-011 | No queries in templates, toHtml(), or getters called per item in a listing | `TPL.BUSINESS_LOGIC`, `MAGENTO.BLOCK.BUSINESS_LOGIC`, `MAGENTO.DB.LOAD_IN_LOOP` |
| PERF-DB-012 | Transactions are short; no external HTTP calls inside DB transactions | `MAGENTO.PERF.HTTP_IN_TRANSACTION`, `MAGENTO.DB.TRANSACTION_NO_ROLLBACK` |
| PERF-DB-013 | Repeated identical queries in one request memoized in the service (per-request cache keyed by args), reset-safe | `MAGENTO.DB.REPEATED_LOAD`, `MAGENTO.PERF.CONFIG_IN_LOOP` |
| PERF-DB-014 | clear()/resetData or a new collection instance when reusing collections in loops to avoid memory growth | AI-guided |
| PERF-DB-015 | getTable() once, not inside loops; prepared select reused | `MAGENTO.PERF.GET_TABLE_IN_LOOP` |

## PERF-EAV: Product/category/customer EAV

| ID | Check | Rules |
|----|-------|-------|
| PERF-EAV-001 | Don't load a full product to read one attribute: getAttributeRawValue() or a collection with that attribute only | `MAGENTO.EAV.FULL_LOAD_FOR_ATTRIBUTE` |
| PERF-EAV-002 | No product load()/getById per item in listings; add attributes to the listing collection (catalog_attributes.xml / used_in_product_listing) | `MAGENTO.DB.LOAD_IN_LOOP`, `MAGENTO.EAV.ATTRIBUTE_LOOKUP_IN_LOOP` |
| PERF-EAV-003 | Use the ProductRepository instance cache: getById($id, false, $storeId); no forceReload=true without reason | `MAGENTO.PERF.FORCE_RELOAD` |
| PERF-EAV-004 | New attributes set used_in_product_listing, is_filterable, is_searchable, used_for_sort_by only when needed | `MAGENTO.PERF.ATTRIBUTE_LISTING_FLAGS`, `MAGENTO.EAV.CUSTOM_ATTRIBUTE_MODEL` |
| PERF-EAV-005 | No getMediaGalleryImages(), getTypeInstance()->getUsedProducts(), getStockItem() in listing loops | `MAGENTO.EAV.MEDIA_GALLERY_IN_LOOP`, `MAGENTO.EAV.CHILDREN_IN_LOOP`, `MAGENTO.PERF.STOCK_IN_LOOP` |
| PERF-EAV-006 | Category trees loaded with depth limits and needed attributes only | `MAGENTO.PERF.CATEGORY_TREE_UNLIMITED`, `MAGENTO.DB.SELECT_ALL_ATTRIBUTES` |

## PERF-IDX: Indexers and mview

| ID | Check | Rules |
|----|-------|-------|
| PERF-IDX-001 | Custom indexers support partial reindex (executeList, executeRow) and Update by Schedule (mview.xml subscriptions with the right columns) | `MAGENTO.PERF.INDEXER_NO_PARTIAL`, `INDEXER.MVIEW` |
| PERF-IDX-002 | No full reindex or reindexAll() from the request path, observers or save flows | `MAGENTO.PERF.REINDEX_IN_REQUEST` |
| PERF-IDX-003 | Code does not force indexers to Update on Save | `MAGENTO.PERF.INDEXER_FORCE_ON_SAVE` |
| PERF-IDX-004 | Index tables have proper indexes; batch size configurable | `DB.LOOKUP_COLUMN_NO_INDEX`, `DB.NO_PRIMARY_KEY` |
| PERF-IDX-005 | Direct SQL writes to entity tables also notify mview / reindex affected IDs | `MAGENTO.EAV.DIRECT_VALUE_TABLE_QUERY` |

## PERF-CACHE: Full page, block and app cache

| ID | Check | Rules |
|----|-------|-------|
| PERF-CACHE-001 | No cacheable="false" on blocks in handles that apply to cacheable pages (default, catalog_product_view, catalog_category_view, cms_*) | `LAYOUT.CACHEABLE_FALSE` |
| PERF-CACHE-002 | Customer-specific data loaded via private content (customer-data sections + sections.xml) or AJAX, not rendered server-side on cacheable pages | `MAGENTO.CACHE.SESSION_IN_BLOCK` |
| PERF-CACHE-003 | No session (CustomerSession, CheckoutSession) data read in blocks/ViewModels rendered on cacheable pages | `MAGENTO.CACHE.SESSION_IN_BLOCK` |
| PERF-CACHE-004 | Entity-based blocks implement IdentityInterface::getIdentities() with correct cache tags | `MAGENTO.CACHE.BLOCK_NO_IDENTITIES` |
| PERF-CACHE-005 | Vary data that must split the cache goes into HttpContext via plugin, sparingly | AI-guided |
| PERF-CACHE-006 | Block cache (cache_lifetime, getCacheKeyInfo()) keys include store, currency, customer group, theme and varying params | `MAGENTO.CACHE.BLOCK_CACHE_KEY` |
| PERF-CACHE-007 | Custom cache type (cache.xml + TypeInterface) for expensive computed data; tags for targeted invalidation; data serialized with SerializerInterface | AI-guided |
| PERF-CACHE-008 | Invalidate by tags or TypeListInterface::invalidate, never flush all caches from code | `MAGENTO.CACHE.FLUSH_ALL` |
| PERF-CACHE-009 | Cached values contain no per-customer or secret data unless keyed and scoped correctly | `MAGENTO.CACHE.SESSION_IN_BLOCK`, `MAGENTO.CACHE.BLOCK_CACHE_KEY` |
| PERF-CACHE-010 | ESI blocks (ttl in layout) used only when needed; each ESI is a separate backend request | `LAYOUT.ESI_TTL` |
| PERF-CACHE-011 | GET controllers that should be cached set public cache headers; POST/AJAX endpoints don't break FPC | `MAGENTO.CONTROLLER.HTTP_METHOD` |
| PERF-CACHE-012 | Caching is not used to mask an underlying defect (N+1, heavy plugin); fix the defect first | `MAGENTO.DB.LOAD_IN_LOOP`, `MAGENTO.PLUGIN.DB_CALL` |

## PERF-PLG: Interceptors and events on hot paths

| ID | Check | Rules |
|----|-------|-------|
| PERF-PLG-001 | No plugins on very hot methods (Product getPrice/getFinalPrice/getData, AbstractModel::getData, Escaper, UrlInterface::getUrl, Template::fetchView, price render, ScopeConfig::getValue) without strong reason | `DI.PLUGIN_HOT_METHOD` |
| PERF-PLG-002 | Plugins return early when not applicable (cheap checks first) | `MAGENTO.PLUGIN.DB_CALL` |
| PERF-PLG-003 | Around plugins avoided where before/after suffice | `MAGENTO.PLUGIN.AROUND` |
| PERF-PLG-004 | Observers on frequent events (*_load_after, layout_*, controller_action_*, *_collection_load_after) are cheap and bail early | `EVT.FREQUENT_EVENT`, `MAGENTO.OBSERVER.HEAVY_LOGIC` |
| PERF-PLG-005 | Global-area plugins scoped to the needed area | `DI.GLOBAL_SCOPE`, `EVT.GLOBAL_SCOPE` |

## PERF-OBJ: Object creation and memory

| ID | Check | Rules |
|----|-------|-------|
| PERF-OBJ-001 | Heavy dependencies proxied when not used on every call path | `MAGENTO.DI.TOO_MANY_DEPENDENCIES` |
| PERF-OBJ-002 | No large arrays/collections kept in service properties across iterations | AI-guided |
| PERF-OBJ-003 | No factories/collections created inside tight loops when one can be reused | `MAGENTO.DB.LOAD_IN_LOOP` |
| PERF-OBJ-004 | No recursive loading that can explode (category children loading full products) | `MAGENTO.EAV.CHILDREN_IN_LOOP`, `MAGENTO.EAV.CATEGORY_IN_LOOP`, `MAGENTO.PERF.CATEGORY_TREE_UNLIMITED` |
| PERF-OBJ-005 | Generators (yield) for streaming large exports | AI-guided |

## PERF-EXT: External calls

| ID | Check | Rules |
|----|-------|-------|
| PERF-EXT-001 | Every HTTP call has connect + read timeouts | `MAGENTO.PERF.HTTP_NO_TIMEOUT`, `MAGENTO.API.TIMEOUT_DISABLED` |
| PERF-EXT-002 | No synchronous third-party calls during page render, add-to-cart or checkout unless business-critical; otherwise queue/cron with cached result | `MAGENTO.PERF.SYNC_HTTP_IN_EVENT`, `MAGENTO.PERF.HTTP_IN_RENDER`, `MAGENTO.API.HTTP_IN_RESOLVER` |
| PERF-EXT-003 | Retries with backoff and a cap; failure doesn't break the storefront (graceful degradation) | `MAGENTO.API.UNBOUNDED_RETRY`, `MAGENTO.API.RETRY_NON_IDEMPOTENT` |
| PERF-EXT-004 | Responses cached when stable (rates, config, tokens until expiry) | AI-guided |
| PERF-EXT-005 | Batch API calls instead of one call per item | `MAGENTO.API.HTTP_IN_LOOP` |

## PERF-GQL: GraphQL / REST

| ID | Check | Rules |
|----|-------|-------|
| PERF-GQL-001 | Resolvers for list fields use BatchResolverInterface / batch service contracts or a deferred loader | `MAGENTO.GQL.N_PLUS_ONE` |
| PERF-GQL-002 | Cacheable queries declare @cache(cacheIdentity: ...) with correct tags; customer-specific queries @cache(cacheable: false) | `GQL.SCHEMA.CACHE` |
| PERF-GQL-003 | Pagination enforced with a sensible max page size | `GQL.SCHEMA.PAGINATION` |
| PERF-GQL-004 | Query depth/complexity limits not raised without reason (QueryComplexityLimiter args) | `GQL.QUERY_LIMITS_RAISED` |
| PERF-GQL-005 | Resolvers don't load full models when the parent value already contains the data ($value['model']) | `MAGENTO.GQL.N_PLUS_ONE`, `MAGENTO.DB.REPEATED_LOAD` |
| PERF-GQL-006 | REST getList endpoints cap page size | `MAGENTO.DB.SEARCH_CRITERIA_NO_PAGE` |

## PERF-FE: Frontend

| ID | Check | Rules |
|----|-------|-------|
| PERF-FE-001 | JS loaded via RequireJS/x-magento-init only on pages that need it; no global inclusion in default.xml for page-specific scripts | `RJS.GLOBAL_DEPS`, `LAYOUT.HEAD_SCRIPT` |
| PERF-FE-002 | No synchronous XHR; no blocking scripts in <head> | `JS.SYNC_AJAX`, `JS.REQUIREJS.SYNC_REQUIRE`, `LAYOUT.HEAD_SCRIPT` |
| PERF-FE-003 | customer-data reloads limited; sections.xml invalidates only the affected sections | `SECTIONS.INVALIDATE_ALL` |
| PERF-FE-004 | Images: proper sizes via view.xml, loading="lazy" below the fold, explicit width/height, WebP/AVIF where supported | `TPL.IMG.LAZY`, `TPL.IMG.DIMENSIONS` |
| PERF-FE-005 | No large inline JSON blobs (e.g. full product data) in HTML | `TPL.INLINE_JSON_BLOB`, `TPL.ALPINE.INLINE_DATA` |
| PERF-FE-006 | CSS: no huge per-module LESS imports into every page; critical CSS considered; no unused libraries added globally | `CSS.REMOTE_IMPORT`, `RJS.GLOBAL_DEPS` |
| PERF-FE-007 | Third-party scripts loaded async/defer and after consent where needed | `TPL.EXTERNAL_SCRIPT`, `JS.DYNAMIC_SCRIPT`, `LAYOUT.REMOTE_ASSET` |
| PERF-FE-008 | Fonts preloaded / font-display: swap | `CSS.FONT_DISPLAY` |
| PERF-FE-009 | Knockout bindings not used for big static lists (render server-side) | AI-guided |
| PERF-FE-010 | Hyvä: Alpine components small, no RequireJS/jQuery reintroduced | `JS.HYVA.REQUIREJS`, `TPL.HYVA.REQUIREJS`, `TPL.ALPINE.INLINE_DATA` |

## PERF-OPS: Operational

| ID | Check | Rules |
|----|-------|-------|
| PERF-OPS-001 | Code works in production mode (no reliance on developer-mode auto generation, no runtime static file writes) | AI-guided |
| PERF-OPS-002 | No debug logging in hot loops; log level appropriate | `MAGENTO.PERF.LOG_IN_LOOP`, `JS.DEBUG` |
| PERF-OPS-003 | No sleep()/usleep() in the request path | `MAGENTO.PERF.SLEEP` |
| PERF-OPS-004 | Async email sending / async grid indexing compatible | AI-guided |
| PERF-OPS-005 | Session usage minimal (session locking blocks parallel AJAX requests); no session writes on every request | `MAGENTO.PERF.SESSION_WRITE` |

## Facts behind the checks

- One block with `cacheable="false"` disables page caching for the whole page; in `default.xml` it disables it for every page. Entity blocks implement `IdentityInterface` so saves invalidate them, and HTTP context values must never be per user (Adobe: public content).
- Around plugins "increase stack traces and affect performance"; use before/after where possible (Adobe: plugins).
- Proxies delay creating an expensive dependency until one of its methods is called; configure them in `di.xml` with the `\Proxy` suffix (Adobe: proxies).
- In Update by Schedule mode mview creates MySQL AFTER triggers on the subscribed tables and writes changed IDs to a changelog; indexers then reindex only those IDs (Adobe: indexing).
- Registering everything in the `global` area makes bootstrapping heavier (Adobe: extension best practices).
- `getCategories($parent, $recursionLevel = 0, ...)`: a recursion level of 0 loads the whole subtree; `ProductRepository::getById($id, $editMode, $storeId, $forceReload)` reloads from the database when `$forceReload` is true (Magento source).
- Magento ships GraphQL `queryDepth` 20 and `queryComplexity` limits in `GraphQl/etc/di.xml` (Adobe: GraphQL security configuration).

## Sources (checked 2026-12-21)

- https://developer.adobe.com/commerce/php/development/cache/page/public-content
- https://developer.adobe.com/commerce/php/development/cache/page/private-content
- https://developer.adobe.com/commerce/php/development/components/plugins
- https://developer.adobe.com/commerce/php/development/components/proxies
- https://developer.adobe.com/commerce/php/development/components/indexing/
- https://developer.adobe.com/commerce/php/best-practices/extensions/security
- https://developer.adobe.com/commerce/webapi/graphql/usage/security-configuration
- https://github.com/magento/magento2/blob/2.4-develop/app/code/Magento/Catalog/Model/ResourceModel/Category.php
