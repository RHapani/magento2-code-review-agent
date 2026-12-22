---
name: magento-performance
description: >-
  Magento 2 performance review: full page cache breakers (cacheable=false), cache tags and HTTP context, private content sections, GraphQL query cache, N+1 loads, collections without paging, product collection and EAV loading (attributes, categories, gallery, configurable children, PLP per-product queries), observers and plugins on hot paths, remote calls in requests, indexer and mview setup. Use when the user asks why a Magento page, PLP, checkout, API, cron or import is slow, or wants a performance, caching, indexer, frontend-performance, product collection or EAV review (full performance checklist PERF-DB-001 to PERF-OPS-005). Checklist categories C04, C22, C28. Not for multi-node or queue design (magento-scalability) or a database-only review (magento-database-performance). States likely impact only and never claims measured timings without profiling data.
---

# Magento Performance Review Skill

Check query count, N+1 patterns, collection loading, EAV attribute loading, repeated repository calls, cache behavior, expensive loops, synchronous external calls, memory usage and queue suitability. Explain the likely runtime impact and avoid claiming measured performance without profiling evidence.

The mandatory database query checks DB01–DB21 in every review's evidence are this skill's first priority: give each a verdict in `format_review_report`'s `mandatoryChecks`.

## Full performance checklist (PERF-DB-001 … PERF-OPS-005)

For a performance review ("check performance", "why is it slow", "caching", "FPC"), pass `topic: "performance"` to `review_path` / `review_git_diff` / `review_file`. The evidence lists all 74 checks (queries and collections, EAV, indexers, cache, plugins and observers, objects and memory, external calls, GraphQL/REST, frontend, operations) with their rule hits. Give each a verdict in `mandatoryChecks`; the report is refused until every one has one. Mark checks for file types not in scope `not-applicable`. Walk them with [references/performance-checklist.md](references/performance-checklist.md).

## Product collections and EAV (EAV01–EAV16)

For a product collection, EAV or listing (PLP) review, pass `topic: "catalog-eav"` to `review_path` / `review_git_diff` / `review_file`. A full review also lists EAV01–EAV16 whenever its scope touches catalog code. Either way, give each EAV check a verdict in `mandatoryChecks` next to the DB checks; the report is refused until every listed check has one. The checks cover attribute selection, per-product loads, gallery, category and configurable-children lookups, stock and price per product, paging, `getSize()`, single-SKU lookups, indexed data, custom attribute models and EAV joins, plus the PLP scenario (no per-product queries for 48 listed products).

Checklist categories: C04,C22,C28 (`get_review_checklist`). Use `review_path` / `review_git_diff` for rule evidence and verify each finding in the code before reporting it.

## References

Read a file only when the review needs it:

- [references/caching.md](references/caching.md): when layout cacheable flags, cache tags, private content or GraphQL caching.
- [references/data-access-and-indexing.md](references/data-access-and-indexing.md): when collections, loops, queries, observers on hot paths or indexers.
- [references/product-collections-and-eav.md](references/product-collections-and-eav.md): when walking EAV01–EAV16 or reviewing product listings, attributes and catalog collections.
- [references/performance-checklist.md](references/performance-checklist.md): when walking the 74 PERF checks of a `performance` review.

Finish with one `format_review_report` call so the answer uses the 4-section report (see the magento-review-report skill).
