# Verifying the database checks DB01–DB21

Load this while walking the mandatory database checks. Rule hits are candidates only: confirm each in the code, and also look for what no rule flags.

## Queries and loading (DB01–DB06, DB14, DB21)

- DB01–DB03: any repository call, `load()`, collection, `fetch*()` or `query()` inside `foreach`/`for`/`while`, an `array_map`/`array_walk` callback, a collection `walk()`, or a method of the same class called from a loop. Load the whole set before the loop with one collection or one `getList()` filtered by the IDs, then look items up in an array.
- DB04–DB05: `Select::from()` without a column list, `'*'` columns, `addAttributeToSelect('*')`, or a full product load used for one or two values. Select the needed columns and attributes only.
- DB06 / DB14: the same entity or the same query run again in another method, block, ViewModel or plugin of the same request. Load once and pass the object, or keep the result in a private property keyed by ID.
- DB21 (large carts): code that runs per quote item (plugins on quote items, observers, totals collectors, validators) and loads the product, checks stock or salable quantity, or calculates prices or rules for each item separately. Collect SKUs or IDs first and resolve them together.

## Result size and counting (DB11–DB13)

- DB11–DB12: collections, `getList()` and `fetchAll()` over tables that grow (orders, customers, products, quotes) without `setPageSize()`/`setCurPage()` or a limit. Crons, exports and indexer-like code must work in batches.
- DB13: `getSize()` or `COUNT(*)` used only to test whether a row exists, a count per row inside a loop, or a count computed and never used. `getSize()` runs a `COUNT` query; `count()` on a collection loads every row first.

## Schema and indexes (DB07–DB10, DB19–DB20)

- DB07–DB08: every column used in `WHERE`, `JOIN` or `ORDER BY` on a custom table has an index in `db_schema.xml`; columns filtered together have one composite index in that column order. An index that is a left prefix of another index is redundant.
- DB09–DB10: joins whose columns are never used, joins on large catalog or sales tables, and `SELECT *` in raw SQL.
- DB19: money and quantities as `decimal` with `precision` and `scale`, dates as `date`/`datetime`/`timestamp`, explicit `length` on `varchar`, unsigned identity columns.
- DB20: every table has a primary key; references to other tables have a foreign key with `onDelete` and the same column type and signedness as the referenced column.
- Declarative schema declares these in `db_schema.xml` with `<column>`, `<constraint xsi:type="primary|unique|foreign">` and `<index>` elements, and needs `db_schema_whitelist.json` for removals.

## Evidence for index changes (DB15–DB16)

- The server never queries a database. When a finding adds, drops or changes an index, or a new query runs on a large table, put "run EXPLAIN on a production-size copy" and "check the slow query log" in Next Steps instead of guessing.

## Templates, plugins and observers (DB17–DB18)

- DB17: templates call only Block or ViewModel methods that return prepared data; no collections, repositories, `load()` or `getConnection()` in `.phtml`.
- DB18: a plugin runs every time its target method runs, and observers on frequent events run on every request that dispatches them. Database work there multiplies; keep them light, cache per request or move the work elsewhere.

## Sources (checked 2026-12-13)

- https://developer.adobe.com/commerce/php/development/components/declarative-schema/configuration
- https://developer.adobe.com/commerce/php/development/components/plugins
- https://developer.adobe.com/commerce/php/development/components/indexing/
