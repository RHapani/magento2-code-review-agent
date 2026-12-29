# Developer Productivity MCP: repository audit

Audited: `magento2-code-review-agent` v0.9.0, from the source code, not from the README. Baseline before any change: type check clean, 106 of 106 tests passing.

**Status words:** FULLY IMPLEMENTED · PARTIALLY IMPLEMENTED · DOCUMENTED BUT NOT IMPLEMENTED · NOT IMPLEMENTED · DUPLICATE / OVERLAPPING · NOT APPLICABLE

**Priority:** P0 = next, P1 = soon, P2 = later, P3 = only on demand. **Complexity:** S, M, L.

## 1. Summary

- The project is a strong **static review** server: 404 built-in rules, a 30-category checklist with 762 checks, 6 focused topics, 8 external analyzers, Git-diff review and a Markdown/PDF report.
- It had almost no **lookup** ability. It could flag "two preferences conflict", but could not answer "which one wins?". Phase 1 (section A) now fills that gap.
- It has no **runtime** access: no `bin/magento`, database, logs, Redis, Varnish, OpenSearch, New Relic or Cloud. Sections B, C, E and F are therefore mostly NOT IMPLEMENTED.
- The brief proposes 50 tools. Many overlap. **Rule for this project: anything the MCP already does is skipped, not built again.** New checks extend an existing rule or tool first; a new tool is added only when nothing existing answers the question. Rows marked FULLY IMPLEMENTED or DUPLICATE / OVERLAPPING below are therefore closed.

## 2. What exists

### Tools registered in v0.9.0 (13)

All in `src/tools/register.ts`.

| Tool | Purpose | Main code |
|---|---|---|
| `review_path` | Review a module, folder, theme or project | `src/engine.ts` |
| `review_git_diff` | Review changed lines | `src/engine.ts`, `src/core/git.ts` |
| `review_file` | Review one file | `src/engine.ts` |
| `run_static_analysis` | PHPCS, PHPStan, PHPMD, ESLint, Stylelint, composer audit, `php -l`, XSD validation | `src/core/runners.ts` |
| `format_review_report` | Four-section report and PDF; refuses missing mandatory verdicts | `src/report/` |
| `get_review_checklist`, `list_review_topics`, `list_review_rules` | Checklist, topics, rule catalogue | `src/checklist/`, `src/topics/` |
| `get_server_info`, `detect_magento_project`, `get_project_context`, `list_custom_modules`, `detect_frontend_stack` | Server and project context | `src/core/` |

Plus 3 resources and the `magento_code_review` prompt.

### Analyzers

| Area | Files | Notes |
|---|---|---|
| Backend PHP | `src/analyzers/php-heuristics.ts` | Pattern based on masked source, not an AST |
| XML | `src/analyzers/xml/` | Own parser; 30 Magento XML types |
| Cross-file | `src/analyzers/project.ts` | Classes, plugins, preferences, routes, ACL, whitelist, RequireJS, theme overrides |
| Frontend | `javascript.ts`, `templates.ts`, `styles.ts`, `src/topics/frontend/` | Luma and Hyvä told apart per file |
| Database | `src/topics/database/`, `src/topics/catalog-eav/` | Code and `db_schema.xml` only; no database connection |
| Security | `src/topics/security/` | 107 checks |
| Performance | `src/topics/performance/` | 74 checks; static, no measurements |
| API | `src/topics/api/`, `src/analyzers/graphql.ts` | 21 checks |
| DevOps | `src/analyzers/project-files.ts` | Composer, Docker, Compose, CI, shell, nginx |
| Testing and QA | `MODULE.NO_TESTS`, `skills/magento-testing/` | One rule and guidance only |

Tests: `tests/*.test.ts` with fixtures written inline. Dependencies: `@modelcontextprotocol/sdk`, `zod`, `pdf-lib`.

## 3. Limitations found in the existing code

Numbers 1, 2 and 8 are fixed; the rest are recommendations.

| # | Finding | Where | Priority | Size |
|---|---|---|---|---|
| 1 | Conflict rules index only `app/code`. A custom preference, plugin name or route that clashes with a **Composer** module is not flagged in a review | `project.ts`, "Project-wide index" | Fixed | M |
| 2 | Vendor modules are searched only at `vendor/x/y/registration.php`, so packages that register from `src/` are missed | `project.ts`, `projectChecks` | Fixed | S |
| 3 | Edition and version are cached for the life of the server, so they go stale after `composer update` | `core/project.ts`, `projectSummary` | P1 | S |
| 4 | Existing tools have no MCP annotations (`readOnlyHint`), so clients cannot tell that they are safe | `tools/register.ts` | P1 | S |
| 5 | `MAGENTO_REVIEW_PROFILE` is reported but changes nothing | `core/config.ts` | P2 | S |
| 6 | `.magento.app.yaml` and `.magento/*.yaml` are scanned only by generic infrastructure patterns; no Cloud-specific rules | `project-files.ts` | P1 | M |
| 7 | `list_custom_modules` ignores custom modules installed through Composer | `core/project.ts` | P2 | S |
| 8 | Tool counts disagreed: README 12, `architecture.md` and the manual test plan 11, code 13 | docs | Fixed | S |
| 9 | No CI workflow in the repository runs the tests | repository root | P1 | S |

Findings 1 and 2 were fixed inside the existing rules, with no new rule or tool: `DI.PREFERENCE_CONFLICT`, `PLUGIN.NAME_OVERRIDE`, `PLUGIN.SORT_ORDER_CONFLICT`, `ROUTE.FRONTNAME_CONFLICT`, `EVT.OBSERVER_NAME_CONFLICT`, `WEBAPI.ROUTE_CONFLICT` and `RJS.MAP_CONFLICT` now compare `app/code` with every enabled Composer module.

- Except for `RJS.MAP_CONFLICT`, each finding names every module involved with file and line. Except for `sortOrder` clashes, it also names the winner.
- Replacing only a Magento core default is not a conflict (`DI.PREFERENCE_CORE` already reports it); the core default is named for reference.
- A clash between two Composer modules is reported in whole-project reviews. Disabled Composer modules are ignored.
- Preferences are compared within one area. For a global preference overridden by an area, use `resolve_di_preference`.

## 4. Capability audit

"Before" is v0.9.0.

### A. Configuration intelligence: delivered in Phase 1

| Capability | Before | Existing overlap | Now |
|---|---|---|---|
| Effective DI preferences | PARTIALLY IMPLEMENTED | `DI.PREFERENCE_CONFLICT` | `resolve_di_preference` |
| Plugins on a class and method; before/after/around | PARTIALLY IMPLEMENTED | `PLUGIN.*` rules | `find_class_plugins` |
| Plugin sortOrder and call order | PARTIALLY IMPLEMENTED | `PLUGIN.SORT_ORDER_CONFLICT` | `find_class_plugins` with `method` |
| Virtual types and constructor arguments | PARTIALLY IMPLEMENTED | names only, for class checks | `resolve_virtual_type` |
| Event observers | PARTIALLY IMPLEMENTED | `EVT.OBSERVER_NAME_CONFLICT` | `find_event_observers` |
| Merged and area-specific configuration | NOT IMPLEMENTED | | `get_effective_config`; `area` on the DI and event tools |
| Layout handles and blocks | PARTIALLY IMPLEMENTED | template existence check | `find_layout_blocks` |
| Template overrides | PARTIALLY IMPLEMENTED | `THEME.*` rules | `find_template_override` |
| Route conflicts | PARTIALLY IMPLEMENTED | `ROUTE.FRONTNAME_CONFLICT` (reviews); the lookup adds controller overrides | `find_route_conflicts` |
| Constructor dependencies | NOT IMPLEMENTED | dependency count rule | `trace_class_dependencies` |
| Configuration differences between modules | NOT IMPLEMENTED | | every tool lists all competing declarations |

Limits: `app/etc/env.php` and `core_config_data` are not read; layout created in PHP or in the admin is not visible; Hyvä compatibility modules (`CompatModuleRegistry`) are not followed.

### B. Runtime diagnostics

| Capability | Status | Recommendation | Priority | Size |
|---|---|---|---|---|
| Version and edition | FULLY IMPLEMENTED | `get_project_context` (from Composer files) | | |
| Installed modules | PARTIALLY IMPLEMENTED | Include Composer modules and enabled state | P1 | S |
| Mode, indexers, cache, module and schema status | NOT IMPLEMENTED | One `get_magento_status` tool with a `sections` argument | P0 | M |
| Cron status | NOT IMPLEMENTED | Magento has no CLI command for it; needs read access to `cron_schedule` | P1 | M |
| Queue status | NOT IMPLEMENTED | The CLI only lists consumers; backlog needs the database or RabbitMQ | P2 | M |
| Exceptions, system and exception logs | NOT IMPLEMENTED | One `analyze_logs` tool: group, count, redact | P0 | M |

The proposed `get_indexer_status`, `get_cache_status`, `get_module_status`, `get_deployment_status` and `get_magento_runtime_status` are DUPLICATE / OVERLAPPING with one another.

Dependency: a way to run a fixed list of read-only `bin/magento` commands, including inside DDEV or Docker. `bin/magento` starts the application and may write to `var/` or `generated/`, so it should be off by default.

### C. Database and indexer diagnostics

| Capability | Status | Recommendation | Priority | Size |
|---|---|---|---|---|
| Declared table, index and foreign key inspection | PARTIALLY IMPLEMENTED | `inspect_table_schema`: merge every `db_schema.xml` for one table (no database needed) | P0 | M |
| Indexer dependencies, mview subscriptions | PARTIALLY IMPLEMENTED | `inspect_indexer`: merge `indexer.xml` and `mview.xml` | P1 | S |
| Missing index hints | PARTIALLY IMPLEMENTED | `DB.LOOKUP_COLUMN_NO_INDEX` exists; confirm with EXPLAIN | P2 | M |
| EXPLAIN | DOCUMENTED BUT NOT IMPLEMENTED | DB15 asks the reviewer to use it; no tool runs it. Needs a database | P1 | M |
| Slow queries | DOCUMENTED BUT NOT IMPLEMENTED | DB16, same. Start by parsing a slow-log file the user supplies | P2 | M |
| Live versus declared schema | NOT IMPLEMENTED | Add to `inspect_table_schema` once a connection exists | P2 | M |
| EAV attribute, mview backlog, connections | NOT IMPLEMENTED | Needs a database | P2 | M |

Dependency: a **read-only** MySQL user from separate environment variables, never from `env.php`. The server should accept one `SELECT` or `EXPLAIN SELECT` only and must refuse `EXPLAIN ANALYZE`, because that executes the query.

### D. Frontend diagnostics

| Capability | Status | Recommendation | Priority | Size |
|---|---|---|---|---|
| Hyvä, Luma, Alpine, RequireJS, Knockout, LESS, CSS review | FULLY IMPLEMENTED | `topic: "frontend"` | | |
| Layout rendering, template overrides | PARTIALLY IMPLEMENTED | Covered by the Phase 1 tools | | |
| RequireJS chains and mixins | PARTIALLY IMPLEMENTED | `resolve_js_component`: effective map, paths and mixins for one component | P1 | M |
| Accessibility | PARTIALLY IMPLEMENTED | More template rules; real testing needs a browser | P2 | M |
| CSP | PARTIALLY IMPLEMENTED | Static rules exist; reading browser violations is new | P2 | M |
| Unused JS and CSS | NOT IMPLEMENTED | Static results would be unreliable; use browser coverage data | P3 | L |
| Static content deployment | NOT IMPLEMENTED | Part of `get_magento_status` | P2 | S |

`analyze_hyva_components` and `analyze_checkout_frontend` are DUPLICATE / OVERLAPPING with `review_path` plus the frontend topic.

### E. Performance diagnostics

| Capability | Status | Recommendation | Priority | Size |
|---|---|---|---|---|
| N+1, slow resolvers, external calls, caching mistakes | FULLY IMPLEMENTED (static) | `topic: "performance"` | | |
| Fastly and Varnish response headers | NOT IMPLEMENTED | `inspect_http_cache`: request one URL twice, explain the headers | P1 | S |
| Redis, OpenSearch, PHP-FPM health | NOT IMPLEMENTED | One `inspect_service` tool | P2 | M |
| New Relic transactions | NOT IMPLEMENTED | Prefer an existing New Relic MCP server next to this one | P3 | M |
| PHP memory, request profiles | NOT IMPLEMENTED | Read an exported profile; do not estimate | P3 | L |

Rule for every tool here: without a measurement, return what is missing. Never return an estimate as a metric.

### F. Adobe Commerce Cloud and DevOps

| Capability | Status | Recommendation | Priority | Size |
|---|---|---|---|---|
| Docker, Compose, CI, nginx, shell review | FULLY IMPLEMENTED (static) | | | |
| Cloud YAML, hooks, services, crons | PARTIALLY IMPLEMENTED | Cloud rules inside the existing review, plus a `cloud` topic | P1 | M |
| Deployment logs | NOT IMPLEMENTED | Same `analyze_logs` tool | P1 | S |
| Environment comparison | NOT IMPLEMENTED | Compare names and versions only, never values | P2 | M |
| DDEV | NOT IMPLEMENTED | Detect it, because section B needs it | P0 | S |
| PHP-FPM configuration | NOT IMPLEMENTED | Add to infrastructure rules | P2 | S |

### G. API and integrations

| Capability | Status | Recommendation | Priority | Size |
|---|---|---|---|---|
| REST and GraphQL design, auth, timeouts, retries | FULLY IMPLEMENTED (static) | `topic: "api"` | | |
| Payload validation | NOT IMPLEMENTED | `validate_api_payload` against `webapi.xml` and the service interfaces | P1 | M |
| Integration failures, token expiry, duplicates | NOT IMPLEMENTED | `analyze_logs` with an integration filter | P1 | S |
| Webhooks | PARTIALLY IMPLEMENTED | Signature rule exists in the security topic | P2 | S |
| Sending live API requests | NOT APPLICABLE | Can create orders or charge cards; keep it out of a read-only server | | |

### H. Business logic

| Capability | Status | Recommendation | Priority | Size |
|---|---|---|---|---|
| MSI, checkout and pricing review | PARTIALLY IMPLEMENTED | Rules, checklist category C29, `magento-msi` skill | | |
| Quote totals order | NOT IMPLEMENTED | `inspect_totals`: merged `sales.xml` collectors in order | P1 | S |
| Product types, payment and shipping methods | PARTIALLY IMPLEMENTED | Defaults through `get_effective_config` | P2 | S |
| Price rules, salable quantity, reservations, store scopes, tax | NOT IMPLEMENTED | Data questions; need a database | P2 | L |

### I. Testing and QA

| Capability | Status | Recommendation | Priority | Size |
|---|---|---|---|---|
| PHPStan, PHPCS, PHPMD, ESLint, Stylelint | FULLY IMPLEMENTED | `run_static_analysis` | | |
| Tests suggested from a Git diff | NOT IMPLEMENTED | `suggest_tests`: changed class → its plugins, observers, APIs and existing tests. Builds directly on Phase 1 | P0 | M |
| Coverage | NOT IMPLEMENTED | Read an existing `clover.xml` | P2 | S |
| Generating test code | NOT APPLICABLE | The client model writes tests; the server should supply the facts | | |

### J. Upgrade intelligence

| Capability | Status | Recommendation | Priority | Size |
|---|---|---|---|---|
| PHP deprecations | PARTIALLY IMPLEMENTED | `PHP.DEPRECATED_FUNCTION`, PHPCS, PHPStan | | |
| Deprecated Magento classes and methods | PARTIALLY IMPLEMENTED | A few rules only. Read `@deprecated` in the installed `vendor/` | P0 | M |
| Removed APIs, changed signatures, schema changes | NOT IMPLEMENTED | `check_upgrade`: compare what custom code uses with a **target** Magento source folder | P0 | L |
| Theme overrides against the new core | PARTIALLY IMPLEMENTED | Reuse `find_template_override` | P1 | M |
| Third-party and Composer compatibility | NOT IMPLEMENTED | `composer why-not`; needs network and credentials | P1 | M |

How to tell the two kinds apart:

- **Confirmed breaking change:** a class, method, parameter or table the custom code uses is absent or different in the target source. Report both locations.
- **Potential concern:** `@deprecated`, a changed parent class, an overridden template that changed. Report as "check".

Without a target source folder the tool must say so and must not list breaking changes from memory.

## 5. Recommended order

| Phase | Content | Needs from the team |
|---|---|---|
| **1. Done** | Section A: nine lookup tools | |
| **2** | `suggest_tests`, `inspect_table_schema`, `inspect_indexer`, `inspect_totals`, `analyze_logs` | Nothing: files only |
| **3** | `check_upgrade`, `@deprecated` scan, Cloud rules | A target Magento version to test with |
| **4** | `get_magento_status` through host, DDEV or Docker | Agreement that the server may run `bin/magento` |
| **5** | EXPLAIN, live schema, cron and queue backlog | A read-only database user |
| **6** | Cache headers, services, other integrations | Decide which services matter |

Phases 4 and 5 change the security promise in the README ("read-only, no database"). They should be opt-in, off by default, and documented there.

## 6. Phase 1: what changed

- **New:** `src/intelligence/` (6 files) and `tests/intelligence.test.ts`.
- **Changed in existing source:** one import and one call in `src/tools/register.ts`; one sentence in the server instructions in `src/report/guidelines.ts`; `resolveName` exported in `src/core/classes.ts`. One line was added to the Cursor rule. No rule, checklist item, report format or existing tool changed in this phase; the conflict rules were extended afterwards (section 3).
- **Dependencies added:** none.

### Accuracy

Results were compared with Magento's own classes (`ObjectManager\Config`, `Interception\PluginList`, `Event\Config`, `Route\Config`, `App\Config\Initial`) on Magento Open Source 2.4.7 with every core module enabled, plus two test modules.

| Compared | Areas | Matching |
|---|---|---|
| Preferences, virtual types, argument structure | 6 | 15,853 of 15,853 types each |
| Plugin call order per method | 6 | 2,080 of 2,080 |
| Observers per event | 6 | 980 of 980 |
| Route module order | frontend | 36 of 36 |
| Store configuration defaults | default scope | 1,327 of 1,327 |
| Constructor parameters | | 9,358 of 9,370; the other 12 extend PHP or library classes and are reported as unresolved |
| Layout file order | frontend, no theme | 149 of 149 handles |

Not compared with Magento: `webapi_soap`, theme fallback and theme layout order (fixture tests only), Adobe Commerce modules, other versions. Constant and `init_parameter` arguments were compared by name, not value.

The comparison corrected three wrong assumptions, now covered by tests. The most useful in daily work: **repeating a plugin in another area, or on a child class, without `sortOrder` resets it to 0.** Core does this with `adminAuthentication` (100 → 0 in `Magento_Rss`), and `find_class_plugins` warns about it.
