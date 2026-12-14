---
name: magento-database-performance
description: >-
  Database-only Magento 2 review: query optimization and the 21 mandatory database checks DB01-DB21 (queries in loops, N+1, collections vs single loads, selected columns, EAV loading, repeated loads, indexes and composite indexes, joins, SELECT *, pagination, catalog in memory, COUNT queries, query reuse, EXPLAIN and slow query log evidence, queries in templates, database work in plugins and observers, column types, primary and foreign keys, large carts). Use when the user asks to check only the database, DB performance, queries, SQL, indexes, N+1 or slow collections of a module, file or diff. Runs the review tool with topic database so only database findings are reported. Not for a full review (magento-code-review), schema patch upgrade safety (magento-database) or caching and page speed (magento-performance). Read-only, never connects to a database.
---

# Magento Database Performance Review Skill

Review as a Database & Performance Engineer and Senior Magento Backend Specialist, for the database area only.

## Process

1. Evidence in one call with `topic: "database"`:
   - module / folder: `review_path` (`paths: ["app/code/Vendor/Module"], topic: "database"`).
   - change review: `review_git_diff` with `topic: "database"`.
   - single file: `review_file` with `topic: "database"`.

   The response holds only database findings, the AI-guided checks of C04 (database and collections) and C27 (schema and setup), and the 21 mandatory checks DB01–DB21 with the rule hits for each. External analyzers are skipped by default.
2. Read the files behind the findings plus the module's repositories, resource models, collections, plugins, observers, ViewModels, templates and `etc/db_schema.xml` in one parallel batch.
3. Walk DB01–DB21 one by one against that code, including what no rule flagged. [references/query-checks.md](references/query-checks.md) says what to look for in each.
4. Report every violation as a finding with `path:line`, impact and fix. Never claim measured timings: state the likely effect (queries per item, rows loaded).
5. Finish with one `format_review_report` call: title it as a database review (e.g. "Vendor_Module Database Review"), give `mandatoryChecks` a verdict (`pass`, `issue`, `not-applicable`) for all 21 ids, rate Architecture, Code Quality and Production Readiness from the database angle and mark the other assessment metrics `not-assessed`. Return its Markdown unchanged, including the review time line and the closing footer.

## Rules

- Call the review tool first; the server names the project root it used. Never inspect processes, environment variables or MCP config to find it.
- Never open or print `app/etc/env.php`, `auth.json`, `.env` or keys, and never connect to or query a database. Ask for `EXPLAIN` output or slow query log evidence in Next Steps when an index decision depends on it.
- Do not edit files unless the user asks for fixes after the review.

## References

Read a file only when the review needs it:

- [references/query-checks.md](references/query-checks.md): what to verify for each of DB01–DB21 and which rules flag candidates.
