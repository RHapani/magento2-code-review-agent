# Product collections and EAV: verifying EAV01–EAV16

Load this for a `catalog-eav` review, or when a full review's evidence lists the EAV checks (the scope touches catalog code). Rule hits are candidates only: confirm each in the code and also look for what no rule flags. Many checks reuse the database rules (`MAGENTO.DB.*`, `MAGENTO.PERF.*`) by name, so one finding can support a DB and an EAV verdict.

## Why it matters

Product and category values are EAV attributes, stored across several MySQL tables, so every extra attribute, join or per-product lookup adds queries. Adobe's best-practice guide warns that a large number of attributes and options increases database queries and index size and slows the storefront and the Admin.

## Loading attributes (EAV01, EAV02, EAV04, EAV14)

- EAV01–EAV02: `addAttributeToSelect('*')`, a full repository load or a product model used to read one or two values. Select only the attributes the code reads afterwards.
- EAV04: products loaded only to call `getCustomAttribute()`, and attribute metadata, option text or raw values looked up per product (`getAttributeRawValue()`, `getAttributeText()`, `eavConfig->getAttribute()` in a loop).
- EAV14: custom attributes added by data patches with their own backend, frontend or source model. These models run for every product that loads or renders the attribute: no query per product in them, and only the scope and listing/filter flags the feature needs. Custom (user-defined) attributes are cached only when `dev/caching/cache_user_defined_attributes` is enabled; system attributes are preloaded through `attributesForPreload` on `Magento\Eav\Model\Config` in `di.xml`.

## Per-product work in listings (EAV03, EAV05–EAV09, EAV16)

- EAV03: repository `get()`/`getById()`, `load()` or a new collection per item.
- EAV05: gallery images or entries read per product where the listing shows one image.
- EAV06 / EAV08: `getCategoryIds()`, `getCategoryCollection()`, a category repository call or a new category collection per product or per block.
- EAV07: salable quantity, stock item or final price calculated per product where the price or stock index, or one batched call, would do.
- EAV09: `getUsedProducts()`, `getUsedProductCollection()` or `getChildrenIds()` per parent in a loop.
- EAV16 (e.g. 48 products on a PLP): follow every Block, ViewModel, plugin and template that runs per listed product. Everything they need must be on the collection before rendering, not fetched per product.

## Size, lookups and joins (EAV10–EAV13, EAV15)

- EAV10: product collections in listings, crons, feeds and exports without `setPageSize()`/`setCurPage()`.
- EAV11: `getSize()` used to test existence, called per item, or on a collection whose count is never shown.
- EAV12: iterating a collection to find one SKU or ID. Filter by `sku` with page size 1, or use the repository.
- EAV13: hand-written reads of `catalog_product_entity_*` value tables, or price and stock calculated where index tables already hold the data. Indexers exist to transform this data and keep storefront reads fast.
- EAV15: many `joinAttribute()`, `joinField()`, `addAttributeToFilter()` or `addAttributeToSort()` calls on one collection; each one joins a value table.

The server never runs queries. When a finding changes how a listing loads data, put "profile the page and compare the query count before and after" in Next Steps instead of guessing timings.

## Sources (checked 2026-12-13)

- https://developer.adobe.com/commerce/php/development/components/attributes
- https://experienceleague.adobe.com/docs/commerce-operations/implementation-playbook/best-practices/planning/product-attributes-and-options.html
- https://developer.adobe.com/commerce/php/development/components/indexing/
