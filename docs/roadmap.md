# Roadmap

## v0.1.0 – Foundation
- stdio MCP server
- Magento project detection
- Composer metadata hints
- custom module discovery
- bounded, read-only PHP heuristic scan
- workspace path guard

## v0.2.0 – Static analysis (delivered in v0.3.0)
- Magento Coding Standard / PHPCS adapter
- PHPStan adapter
- PHPMD adapter
- normalized finding schema
- command allowlist, timeout and output limits

## v0.3.0 – Magento-aware review (delivered)
- DI / preference / plugin / observer checks
- declarative schema and patch checks
- API and GraphQL review
- MSI and salability review
- EAV and collection performance patterns

## v0.4.0 – Change review (delivered in v0.3.0)
- Git diff inspection
- introduced-by-change attribution
- cross-file context
- finding deduplication and reports (four-section Markdown report, severity sorting and duplicate merging delivered early in v0.1.x)

## v0.3.0 – Full review checklist (delivered)
- 30-category checklist (755 checks) as MCP resources, mapped to 259 rules
- parser-based Magento XML review for 30 file types, optional XSD validation
- phtml escaping/CSP, JavaScript/RequireJS, Hyvä/Alpine, LESS/CSS, GraphQL, composer and infrastructure analyzers
- Hyvä / Luma / Breeze / PWA detection per theme and per file
- secrets never read or printed

## v0.4.0 – Fast one-call review (delivered)
- `review_path` / `review_git_diff` return project context, frontend stack, grouped findings with evidence lines, external analyzers and the relevant AI-guided checks in one compact response (about 4x less output)
- external analyzers run in parallel and by default for module, directory and diff scopes; runners with no matching files are skipped
- XSD validation falls back to PHP ext-dom when xmllint is not installed
- `composer audit` parsing fixed; global composer preferred over an old vendor/bin/composer
- server instructions and skills describe the fast path (one evidence call, one read batch, one report)

## Next
- PHP AST (nikic/php-parser via a PHP runner) for data-flow checks such as N+1 across methods
- version-specific rule sets (2.4.4 to 2.4.8)
- SARIF output

## v1.0.0 – Stable release
- version-specific rules
- comprehensive automated tests
- documented security model
- npm release and version pinning

## v0.5.0 – Plugin packaging and skill references (delivered)
- one repository installs as a Claude Code plugin (with marketplace) and as a Cursor plugin
- MCP server bundled into a single file, so no install or build step for users
- every skill has `name` / `description` frontmatter so it loads on matching requests
- Cursor rule for the review workflow; install steps for both editors in README
- `references/` folder for every skill, checked against the official Adobe Commerce and Hyvä docs

## v0.6.0 – Project root and report footer (delivered)
- the open folder is the project root; a subfolder walks up to the folder holding `bin/magento` or `app/etc/di.xml`
- an unexpanded `${...}` or missing `MAGENTO_PROJECT_ROOT` is ignored instead of breaking the server
- every tool result names the project root it used, so agents never search for it
- every report ends with a closing footer, which replaces the old analyzer notes block

## v0.6.1 – Agents call the tools directly (delivered)
- every tool description and the server instructions say the root is already resolved, so agents never inspect processes or env vars
- the Cursor rule is always applied

## v0.6.2 – Project root from the editor (delivered)
- the server asks the editor for its workspace folders (MCP roots) and follows changes, so Cursor plugins review the open project
- every tool accepts an optional `projectRoot`, and absolute paths point the server at their Magento project
- the server's own folder is used only when it is inside a Magento project; errors say which root was used and how to correct it

## v0.6.3 – Review time in the report (delivered)
- the report shows how long the review took, after Next Steps: seconds under a minute, minutes and seconds above
- the server measures it from the first tool call of the review to `format_review_report`

## v0.6.4 – Readable findings (delivered)
- Review Findings is a list instead of a wide table: each finding has a numbered title, then Severity, File, Issue / Gap, Impact and Recommended Fix on their own lines
- findings take an optional short `title`; without one, the first sentence of the issue is used
- `get_server_info` tool shows the running version, server file, Node.js version and project root
