# Review workflow with the magento-review MCP

Load this when planning a review: choosing the tool and arguments, deciding which focused skill to pull in, or handling a scope the main skill does not spell out.

## Pick one evidence call

| Request | Call | Notes |
|---------|------|-------|
| A module, theme or folder | `review_path` with `paths: ["app/code/Vendor/Module"]` | External analyzers run by default for module and folder scopes. |
| The whole project | `review_path` with `paths: ["."]` | Covers `app/code`, `app/design`, config and infrastructure files. Analyzers are off by default here; pass `runners` to turn them on. |
| Uncommitted changes | `review_git_diff` (no `base`) | Includes untracked files unless `includeUntracked: false`. |
| Staged changes | `review_git_diff` with `staged: true` | |
| A branch or PR | `review_git_diff` with `base: "origin/develop"` or `"origin/main...HEAD"` | Findings are limited to changed lines unless `onlyChangedLines: false`. |
| One file | `review_file` with `filePath` | Cross-file checks for that file run unless `projectChecks: false`. |

Useful options: `runners: []` skips external analyzers (fast pass); `checklist: false` drops the AI-guided checks from the response; `maxFiles` caps large folders; `format: "json"` returns raw findings.

The response already holds project context (edition, version, PHP, frontend stack per theme, MSI), rule and cross-file findings with evidence lines, analyzer output and the AI-guided checks for the files in scope. Do not call `get_project_context`, `detect_frontend_stack`, `run_static_analysis` or `get_review_checklist` again for the same scope.

Call the other tools only for a standalone question:
- `run_static_analysis` for a different tool set, such as `composer-audit` or a specific `phpstanLevel`.
- `get_review_checklist` with `category` (`C01`–`C30` or a title word) to read a category in full.
- `list_review_rules` to explain what a rule id checks.

## Which focused skill to load

Load the focused skill whose area dominates the findings or the user's question. Each has its own `references/`.

| Area | Skill | Checklist categories |
|------|-------|----------------------|
| DI, plugins, observers, service contracts | magento-architecture | C02, C03, C05, C08 |
| XSS, SQL, CSRF, ACL, secrets | magento-security | C11, C21, C25 |
| Speed, caching, N+1, indexers | magento-performance | C04, C22, C28 |
| Database only: queries, N+1, indexes, DB01–DB21 (call with `topic: "database"`) | magento-database-performance | C04, C27 |
| Product collections, EAV attributes, PLP per-product queries, EAV01–EAV16 (call with `topic: "catalog-eav"`) | magento-performance | C28 |
| REST/GraphQL performance and safety, integrations, API01–API21 (call with `topic: "api"`) | magento-api-review | C10, C15 |
| Full performance checklist, PERF-DB-001 … PERF-OPS-005 (call with `topic: "performance"`) | magento-performance | C04, C22, C28 |
| Full security checklist, SEC-XSS-001 … SEC-MISC-007 (call with `topic: "security"`) | magento-security | C11 |
| Full frontend checklist: layout, templates, JS, LESS, Hyvä, accessibility, emails, FE-LAYOUT-001 … FE-EMAIL-004 (call with `topic: "frontend"`) | magento-frontend-review | C18–C26 |
| `db_schema.xml`, patches, queries | magento-database | C04, C27 |
| REST, GraphQL, integrations | magento-api-review | C06, C10, C15 |
| Any Magento XML | magento-xml-review | C12–C17 |
| Templates, JS, LESS, Hyvä, Luma | magento-frontend-review | C18–C26 |
| Stock, reservations, salable qty | magento-msi | C29 |
| Multi-node, cron, queues, locks | magento-scalability | C09, C28 |
| Tests | magento-testing | C30 (Testing) |
| Composer, CI, Docker, nginx, deploy | magento-devops-review | C30 (infrastructure), C28 |

## Verifying findings

- Read the files behind every Critical, High and Medium row in one parallel batch, together with the module's entry points (controllers, plugins, observers, `di.xml`, templates).
- Drop a finding you cannot confirm, or keep it as Low with "(verify manually)".
- Open core or vendor code only when a verdict depends on it, such as a plugin target's signature.
- For pricing, stock, quote, checkout, order and customer code, follow the callers and the `di.xml`/`events.xml` wiring inside the module before judging impact.
- Apply frontend rules only for the stack the evidence reports for each file.

## Finishing

Call `format_review_report` once and return its Markdown unchanged. The magento-review-report skill explains severities, ratings and the layout.

## Limits

- Read-only: do not edit files unless the user asks for fixes after the review.
- Never open or quote `app/etc/env.php`, `auth.json`, `.env` or key files.
- The MCP does not run the application, the test suite or database queries; say so instead of claiming runtime results.
