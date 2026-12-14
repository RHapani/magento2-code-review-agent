---
name: magento-database
description: >-
  Magento 2 database review: declarative schema (db_schema.xml, column types, constraints, indexes), db_schema_whitelist.json, table and column renames, data and schema patches (dependencies, aliases, revert), query building, transactions and EAV usage. Use when the user asks about Magento tables, patches, setup:upgrade failures, upgrade safety or schema changes in a module. Checklist categories C04, C27. Not for slow-page analysis (magento-performance) or a database-only query and index review (magento-database-performance). Does not connect to or query a database; recommends setup:upgrade --dry-run=1 output when a change is risky.
---

# Magento Database Review Skill

Review declarative schema, schema/data patches, query construction, indexes, joins, transactions, locking, pagination, batch processing and EAV usage. Consider data volume and upgrade safety.

Checklist categories: C04,C27 (`get_review_checklist`). Use `review_path` / `review_git_diff` for rule evidence and verify each finding in the code before reporting it.

The mandatory database query checks DB01–DB21 listed in every review's evidence (indexes, composite indexes, joins, column types, primary and foreign keys, pagination, query reuse) must each get a verdict in `format_review_report`'s `mandatoryChecks`.

For a database-only request ("check only the DB queries / indexes / db performance"), follow the `magento-database-performance` skill: it calls the review tool with `topic: "database"`, so the evidence holds only database findings, C04/C27 checks and DB01–DB21.

## References

Read a file only when the review needs it:

- [references/declarative-schema.md](references/declarative-schema.md): when db_schema.xml, the whitelist, renames or setup:upgrade options.
- [references/data-and-schema-patches.md](references/data-and-schema-patches.md): when files under Setup/Patch.

Finish with one `format_review_report` call so the answer uses the 4-section report (see the magento-review-report skill).
