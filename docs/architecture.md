# Architecture

Magento Architect AI is a local, read-only stdio MCP server. It does not call any LLM API; it gives the client model verified evidence, a 30-category checklist and a fixed report format.

## Layers

- `index.ts`: starts the server (v0.8.0) and sends the review instructions.
- `core/config.ts`, `core/project.ts`: allowed project root, safe path resolution, module discovery.
- `core/files.ts`: file-kind detection and bounded directory walk.
- `core/frontend.ts`: detects Hyvä / Luma / Breeze / PWA per theme and per file, plus MSI.
- `core/classes.ts`: PSR-4 class resolver (app/code, `vendor/composer/autoload_psr4.php`, root composer.json). Reports "missing" only when the namespace prefix is known.
- `core/git.ts`: changed files and changed line ranges (`git diff --unified=0`), ref validation.
- `core/runners.ts`: optional external tools (phpcs, phpstan, phpmd, eslint, stylelint, composer audit, php -l, xmllint with a Magento URN→XSD catalog). `execFile` without a shell, timeout (`MAGENTO_RUNNER_TIMEOUT_MS`) and output limits; missing tools are reported as skipped.
- `analyzers/source.ts`: masks comments and strings without shifting offsets, finds functions, loops and brace depth.
- `analyzers/rule-engine.ts`: declarative pattern rules (path filters, masked/raw text, multiline, once-per-file).
- `analyzers/php-heuristics.ts`, `templates.ts`, `javascript.ts`, `styles.ts`, `graphql.ts`, `project-files.ts`: per-file rules for PHP, phtml, JS/RequireJS, LESS/CSS, GraphQL schema, composer and infrastructure files.
- `analyzers/xml/parser.ts`, `xml/magento-xml.ts`: dependency-free XML parser with line numbers; 30 Magento XML types with root/URN checks and type-specific rules; extracts facts (classes, plugins, preferences, routes, ACL, observers...) for cross-file checks.
- `analyzers/project.ts`: cross-file checks (class/method references, plugin rules, preference/frontName/observer conflicts, ACL, db_schema whitelist, module structure, layout templates, RequireJS map, theme overrides, indexer/mview, queues, secret files tracked in Git).
- `checklist/source.ts`, `checklist/catalog.ts`: the 30-category checklist (762 checks), each marked 🤖 rule-assisted, 🧰 tool-assisted or 🧠 AI-guided and linked to rule ids.
- `topics/`: one folder per review topic (`topic` argument on the review tools). `topics/index.ts` is the registry, `topics/analyzers.ts` plugs each topic's rules into the PHP and XML analyzers through `analyzers/topic-hooks.ts`, `topics/types.ts` defines `ReviewTopic`.
- `topics/database/`: everything database-specific: `index.ts` (topic definition), `checks.ts` (mandatory checks DB01–DB21, listed in every PHP/phtml/XML evidence; `format_review_report` refuses the report until each has a verdict), `php-rules.ts` (PHP/phtml database rules), `schema-rules.ts` (db_schema.xml rules). The db_schema whitelist cross-file check stays in `analyzers/project.ts`.
- `topics/catalog-eav/`: product collections and EAV: `checks.ts` (EAV01–EAV16, reusing database rules by name), `php-rules.ts` (attribute, category, gallery and configurable-children lookups per product, SKU scans, value-table reads, custom attribute models, many EAV joins). Full reviews list it only when the `catalog` facet is in scope (`fullReviewFacets`).
- `topics/api/`: REST/GraphQL and integrations: `checks.ts` (API01–API21), `php-rules.ts` (HTTP calls in loops and resolvers, timeouts of 0, unbounded or non-idempotent retries, payload logging, unvalidated resolver args, full data responses, generic exceptions in services), `schema-rules.ts` (sensitive schema fields through the new `GQL_TOPIC_HOOKS`, raised GraphQL query limits in di.xml). Full reviews list it when the `api`, `graphql` or `integration` facet is in scope.
- `topics/performance/`: the full performance checklist: `checks.ts` (74 checks with the checklist's own ids PERF-DB-001 … PERF-OPS-005, reusing rules of every other topic by name), `php-rules.ts` (getFirstItem without limit, leading-wildcard LIKE, RAND(), HTTP in transactions, forceReload, unlimited category trees, reindex in requests, Update on Save, indexers without partial reindex, cached blocks without tags/key, cache flush, session writes, logs in loops, HTTP in blocks, inline JSON), `xml-rules.ts` (plugins on hot classes, ESI ttl, head scripts). Required only in focused reviews (`inFullReview: false`).
- `topics/frontend/`: the full frontend checklist: `checks.ts` (57 checks FE-LAYOUT-001 … FE-EMAIL-004), `template-rules.ts` (docblocks, helpers, echo style, translations, inline style/require, Alpine CSP, labels, clickable divs), `js-rules.ts` (Luma only: AMD/strict, URLs, $t, AJAX errors/form key, customer-data reloads, event namespaces, modern syntax, ready handlers, map overrides), `style-rules.ts` (Luma LESS: theme _module.less copies, colours, media queries, global selectors), `xml-rules.ts` (layout override files, names, default handle, moves, template prefixes), `email-rules.ts` (@subject/@vars/header-footer, TransportBuilder store and sender). JS, LESS and template hooks run through `JS_TOPIC_*`, `STYLE_TOPIC_HOOKS`, `TEMPLATE_TOPIC_*` and `EMAIL_TOPIC_HOOKS` in `src/topics/analyzers.ts`. Required only in focused reviews.
- `topics/security/`: the full security checklist: `checks.ts` (107 checks with the checklist's own ids SEC-XSS-001 … SEC-MISC-007, reusing the core security rules by name), `php-rules.ts` (pattern rules plus a request-taint pass: request values used as SQL identifiers, prices, class/method names, template filter input, layout handles, log/mail values and regexes; GET actions that write, uploads without allow-lists, webhooks without signatures, grid renderers without escaping, secrets in customer-data/config providers), `xml-rules.ts` (CSP relaxed in config.xml/csp_whitelist.xml, security defaults, html grid cells, Magento_Backend::admin web API routes), `email-rules.ts` (`{{var x|raw}}` in email templates; email templates are file kind `email`). Required only in focused reviews (`inFullReview: false`).
- New topic = new folder under `topics/` plus a skill under `skills/`; nothing else in the analyzers changes. `checklist/topics.ts` and `checklist/db-queries.ts` only re-export the new locations.
- `engine.ts`: runs a review over paths or a Git diff, filters diff findings to changed lines, never reads `app/etc/env.php`, `auth.json`, `.env` or keys.
- `tools/register.ts`: MCP tools, checklist resources and the `magento_code_review` prompt.
- `report/*`: the four-section report (findings, assessment, roadmap, next steps), severity sorting and duplicate merging.

## Tools

`detect_magento_project`, `get_project_context`, `list_custom_modules`, `detect_frontend_stack`, `review_file`, `review_path`, `review_git_diff`, `run_static_analysis`, `get_review_checklist`, `list_review_rules`, `format_review_report`.

Resources: `magento-review://checklist`, `magento-review://checklist/{C01..C30}`, `magento-review://rules`.

## Security model

Read-only; every path is resolved inside the project root; secret files are never read and secret values in evidence are masked; external tools run only on request, without a shell, with timeouts.

## Packaging

The repository root is both a Claude Code plugin (`.claude-plugin/plugin.json`, MCP server declared inline, `skills/`) and a Cursor plugin (`.cursor-plugin/plugin.json`, `mcp.json`, `skills/`, `rules/`). `.claude-plugin/marketplace.json` lists the plugin so it installs with `/plugin marketplace add`. Both plugins start `server/magento-review-mcp.mjs`, which `scripts/bundle.mjs` (esbuild) builds from `src/index.ts` with every dependency included, so users need only Node.js 20+. Each skill has a `references/` folder of Magento notes it loads on demand; every note that states Magento or Hyvä facts lists the official pages it was checked against. `tests/packaging.test.ts` checks the manifests, the bundle version, the skill frontmatter, that every reference is linked from its SKILL.md, that links resolve, and that fact notes cite official sources.
