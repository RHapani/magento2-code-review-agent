---
name: magento-api-review
description: >-
  Magento 2 REST, SOAP and GraphQL review: webapi.xml routes and resource access (anonymous, self, ACL), forced parameters, service interface docblocks, schema.graphqls, resolvers and batch resolvers, GraphQL exceptions and cache identities, and outbound integrations (timeouts, retries, idempotency), plus API performance: response size, pagination, N+1 and batch resolvers, nesting limits, external calls per product, rate limiting and payload logging. Use when the user asks to review a Magento API endpoint, resolver, headless/PWA or mobile backend, ERP/PIM integration, or why an API is slow. Checklist categories C06, C10, C15. Not for storefront templates (magento-frontend-review). Does not call live endpoints or use credentials.
---

# Magento API Review Skill

Review REST and GraphQL contracts, resolver efficiency, input validation, authorization, response shape, idempotency, timeout/retry behavior, error handling, versioning and integration observability.

## API checks (API01–API21)

For an API-only review, pass `topic: "api"` (aliases: rest, graphql, webapi, resolvers, integration) to `review_path` / `review_git_diff` / `review_file`. A full review also lists API01–API21 whenever its scope has resolvers, `schema.graphqls`, `webapi.xml`, `/Api/` code or outbound HTTP clients. Give each check a verdict in `format_review_report`'s `mandatoryChecks`; the report is refused until every listed check has one. The checks cover response fields, full objects, pagination, whole collections, N+1 and batch resolvers, repeated fetching, nesting limits, external calls per product, validation, auth, rate limiting, internal IDs and sensitive data, payload logging, status codes, timeouts, indefinite waits, retries and idempotency, plus the products-API scenario (100 products without per-product lookups).

Checklist categories: C06,C10,C15 (`get_review_checklist`). Use `review_path` / `review_git_diff` for rule evidence and verify each finding in the code before reporting it.

## References

Read a file only when the review needs it:

- [references/rest-webapi.md](references/rest-webapi.md): when webapi.xml routes, access and service interface docblocks.
- [references/graphql.md](references/graphql.md): when schema.graphqls, resolvers, GraphQL errors or caching.
- [references/api-performance.md](references/api-performance.md): when walking API01–API21, or reviewing API response size, batching, nesting limits, rate limits, timeouts and retries.

Finish with one `format_review_report` call so the answer uses the 4-section report (see the magento-review-report skill).
