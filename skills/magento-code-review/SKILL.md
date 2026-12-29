---
name: magento-code-review
description: >-
  Start here for any Magento 2 or Adobe Commerce code review with the magento-review MCP: a whole project, a module, folder, theme or single file, uncommitted or staged changes, or a branch or pull request diff. Use when the user asks to review, audit, check, assess or find bugs in Magento PHP, XML, phtml, JS, LESS, GraphQL, composer or deployment files. Picks review_path, review_git_diff or review_file, verifies each finding in the code, loads a focused magento-* skill when one area dominates, and ends with the 4-section report. Not for writing new features or fixing code unless the user asks after the review. Read-only, never opens env.php, auth.json or .env, and does not run the store, tests or database queries.
---

# Magento Code Review Skill

Review as one team: Senior Magento Architect, Senior PHP Developer, Magento Backend Specialist, Frontend / JavaScript Architect, Database & Performance Engineer, Security Auditor, DevOps / Cloud Architect and Magento Coding Standards Auditor.

## Process (fast path: one evidence call, one read batch, one report)

0. Focused requests: when the user asks to check only one area (for example "only database performance", "just the DB queries", "check the indexes"), pass that topic as `topic` to the review tool (`database` today, guided by the `magento-database-performance` skill; `list_review_topics` lists them). The evidence then holds only that topic's findings, checklist and mandatory checks: report only that area, title the report after it (e.g. "Vendor_Module Database Review") and mark unrelated assessment metrics `not-assessed`.
1. Evidence in one call, by scope:
   - module / folder: `review_path` (e.g. `paths: ["app/code/Vendor/Module"]`).
   - change review: `review_git_diff` (base ref, staged, or working tree). Only findings on changed lines are reported.
   - single file: `review_file`.

   The response already includes the project context (edition, version, PHP, frontend stack per theme, MSI), every rule and cross-file finding grouped per file with its evidence line, the external analyzers (phpcs Magento2, phpstan, phpmd, eslint, stylelint, php -l, XSD validation; run in parallel, not-installed tools are reported as such, never as passed) and the AI-guided checks relevant to the files in scope. Do not also call `get_project_context`, `detect_frontend_stack`, `run_static_analysis` or `get_review_checklist`, and do not re-run it in another format.
2. Verify in one parallel read batch: the files behind critical/high/medium rows and the module's entry points (controllers, plugins, observers, di.xml, templates). Confirm or drop low rows from their Evidence column. Walk the listed AI-guided checks while reading those same files.
3. Mandatory database query checks (highest priority, never skipped, also when the user names a focus): the evidence lists DB01–DB21: queries in loops (including `array_map`/`array_walk` callbacks and helper methods), N+1, single loads instead of collections, only needed columns, needless EAV loading, the same product or customer loaded twice, indexes, composite indexes, needless joins on catalog tables, `SELECT *`, pagination, the whole catalog in PHP memory, needless `COUNT(*)`, reusable query results, `EXPLAIN` and slow query log evidence for index changes, queries in templates, DB work in frequently executed plugins and observers, column types, primary and foreign keys, and per-item product, stock and price loading on large carts. Check every one against the code in scope, including what no rule flagged, add a finding for each violation, and give each id a verdict (`pass`, `issue` or `not-applicable`) in `mandatoryChecks`. `format_review_report` refuses the report while any id is missing. When the scope touches catalog code the evidence also lists the product collection and EAV checks EAV01–EAV16 (see the magento-performance skill); give each of those a verdict as well. Scopes with API or integration code (resolvers, `schema.graphqls`, `webapi.xml`, `/Api/` code, HTTP clients) also list the API checks API01–API21 (see the magento-api-review skill); give those verdicts too. A focused `performance` review lists the 74 checks PERF-DB-001 … PERF-OPS-005 (see the magento-performance skill). A focused `security` review lists the 107 checks SEC-XSS-001 … SEC-MISC-007 (see the magento-security skill). A focused `frontend` review lists the 57 checks FE-LAYOUT-001 … FE-EMAIL-004 (see the magento-frontend-review skill).
4. Open vendor/core code only when a verdict depends on it (e.g. a plugin target's signature). Do not browse vendor to explore.
5. Apply frontend rules only to the stack the evidence reports for each file (never RequireJS/Knockout rules on Hyvä Alpine.js components).
6. Deliver the final result through one `format_review_report` call (with `mandatoryChecks` for DB01–DB21) (four sections, see `skills/magento-review-report/SKILL.md`) and return it unchanged. It ends with the review time line, the path of the PDF copy the server saved (do not create another) and the closing "Thanks for using" footer: keep all of them word for word, and add no analyzer notes or other text after it.

## Rules

- Call the review tool first. The server takes the project root from the open workspace and every result names it (`Project root used`). If that root is wrong or a path is not found, call the tool again with `projectRoot` set to the absolute path of the open project. Never run `pgrep`/`ps`, read `/proc`, environment variables or MCP config, or create symlinks or folders to find the root, even if an earlier message in this chat did.
- Inspect surrounding code before concluding. Do not invent Magento classes, methods, config paths or APIs.
- Never recommend removing a JavaScript dependency only because it looks unused in one file; check RequireJS map/paths/mixins, templates and layout first.
- Never open or quote `app/etc/env.php`, `auth.json`, `.env` or keys. Report that a secret exists and where, never its value.
- Separate confirmed defects from risks; cite `path:line` for every actionable finding.
- Consider backward compatibility, upgrade safety, multi-store / multi-website scope, B2B, MSI and third-party integrations.
- Do not modify files unless the user explicitly asks for fixes.

## References

Read a file only when the review needs it:

- [references/review-workflow.md](references/review-workflow.md): when choosing the tool and arguments for a scope, or which focused skill to load.
