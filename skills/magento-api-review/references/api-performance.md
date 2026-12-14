# API performance and safety: verifying API01–API21

Load this for an `api` review, or when a full review's evidence lists the API checks (the scope has resolvers, `schema.graphqls`, `webapi.xml`, `/Api/` code or outbound HTTP clients). Rule hits are candidates only: confirm each in the code and also look for what no rule flags. Many checks reuse database, EAV and core rules by name.

## Response size and loading (API01–API07, API16, API21)

- API01, API02, API16: responses built from `getData()`/`toArray()` or full product objects, and output types or data interfaces with fields no client uses. Return what the schema or data interface declares, nothing more.
- API03, API04: list queries and routes take `pageSize`/`currentPage` or search criteria and apply them; services never load a whole table and filter in PHP. Adobe Commerce can cap page sizes for REST and GraphQL: the Web API input limits default to a maximum page size of 300 and a default page size of 20, and are off until `webapi/validation/input_limit_enabled` / `graphql/validation/input_limit_enabled` is set to 1.
- API05–API07: a field resolver runs for every parent item. Per-item repository calls are N+1; use `BatchResolverInterface` / `BatchServiceContractResolverInterface` or collect IDs and load once. Child resolvers should read what the parent resolver already put in `$value` instead of loading the entity again.
- API21 (e.g. `GET /V1/products?searchCriteria[pageSize]=100`): follow the code that runs for each returned product (plugins on the repository, extension attribute loaders, resolvers). Inventory, prices, categories, extra attributes and ERP data must be loaded once for the page. Put "measure SQL query count and time per request before and after" in Next Steps; the server never measures it.

## Nesting, external calls and waiting (API08, API09, API17–API20)

- API08: Magento limits GraphQL `queryDepth` and `queryComplexity` through arguments in `GraphQl/etc/di.xml`; a custom module that raises them (rule `GQL.QUERY_LIMITS_RAISED`) needs a documented reason. Also look for schema designs that force deep nesting to reach data.
- API09: no ERP, PIM, pricing or stock service call per product in a resolver, data provider or plugin. Batch the call for the page, cache it, or sync in the background.
- API17, API18: every outbound client sets connect and read timeouts; a timeout of 0 waits forever. No `sleep()` polling inside a customer request.
- API19, API20: retries are limited, back off, and happen only on timeouts, 5xx or 429. A retried POST/PUT/PATCH (order, payment, ERP export) sends an idempotency key or checks whether the first attempt succeeded.

## Validation, access and exposure (API10–API15)

- API10: required arguments, types and ranges are checked first; GraphQL throws `GraphQlInputException`, REST services throw `InputException` / `LocalizedException`.
- API11: `webapi.xml` resources (`anonymous`, `self`, ACL), forced customer parameters, resolver context checks and entity ownership (see rest-webapi.md and graphql.md).
- API12: Adobe Commerce 2.4.7 and later can rate-limit order and payment-information requests (REST and GraphQL) with `sales/backpressure/*` settings backed by Redis; REST then answers HTTP 429. Other public or expensive endpoints need limits at the CDN/WAF or in the module. Rate limiting is configuration, so no rule can prove it: decide from the endpoint's exposure and say what to configure.
- API13: no secrets, password hashes, card data or internal row IDs in output types or data interfaces; exception messages do not reach clients.
- API14: no full request/response bodies or Authorization headers in logs; log an ID, status and timing.
- API15: Adobe documents HTTP 400 when a service throws a service exception and HTTP 500 for any other exception (network, database or generic errors). Throw Magento framework exceptions such as `NoSuchEntityException`, `InputException` or `AuthorizationException` instead of a generic `\Exception`.

## Sources (checked 2026-12-14)

- https://developer.adobe.com/commerce/webapi/graphql/usage/security-configuration
- https://developer.adobe.com/commerce/webapi/get-started/api-security
- https://developer.adobe.com/commerce/webapi/get-started/rate-limiting
- https://developer.adobe.com/commerce/webapi/get-started/gs-web-api-response
- https://developer.adobe.com/commerce/webapi/graphql/develop/resolvers
