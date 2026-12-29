---
name: magento-review-report
description: >-
  Formats the final answer of every Magento review done with the magento-review MCP as the fixed 4-section report (Review Findings, Overall Assessment, Roadmap Recommendations, Next Steps) through format_review_report. Use when finishing any Magento project, module, file or diff review, or when the user asks for the review report, a findings table, severity ratings or next steps. Explains how to choose severity, ratings, P0-P3 priorities and Implemented/Partial/Missing. Not for collecting evidence (use magento-code-review). Verified findings only, one row per issue with path:line, at most 5 next steps, never prints secret values.
---

# Magento Review Report Skill

Use this format for the FINAL answer of every review made with this MCP (project, module, file or Git diff).

## Rules

- Inspect actual repository files; never assume an implementation exists.
- Report only verified findings. Mark pattern-only risks "(verify manually)".
- Distinguish **Implemented**, **Partial** and **Missing** features.
- Give exact file paths and line numbers (`path/to/File.php:42`).
- Prioritize security, reliability and production readiness.
- Be concise: one row per issue, no duplicates (merge repeated occurrences into one row).
- Do not modify files during a review unless the user asks for fixes.
- Never print secrets (env.php, auth.json, .env, keys): name the file and line only.
- Findings from external tools keep their `[phpcs]`, `[phpstan]`... prefix.

## Severity

🔴 Critical · 🟠 High · 🟡 Medium · 🔵 Low · 🟢 Good

Assessment ratings: 🟢 Good · 🟡 Fair · 🟠 Weak · 🔴 Poor. Roadmap priorities: P0 (now) to P3 (later).

## How

1. Collect evidence with one `review_path`, `review_git_diff` or `review_file` call: it includes project context, frontend stack, analyzer results and the relevant AI-guided checks.
2. Verify the candidates and walk those checks by reading the flagged files in one batch.
3. Call `format_review_report` with findings (each with a short `title`), assessment, roadmap, next steps (max 5) and `mandatoryChecks`: a verdict (`pass`, `issue`, `not-applicable`) for every mandatory database check DB01–DB21 listed in the evidence. After a PHP/PHTML/XML review the tool refuses the report until all 21 are present; it then prints one "Database query checks" summary line before the review time.
4. Return its Markdown unchanged. After Next Steps it shows the review time (measured by the server from the first tool call), the path of the PDF copy and then the closing "Thanks for using" footer: keep all of them word for word as the last lines, never estimate or edit the time, and do not add analyzer notes or any other text after Next Steps. Without the tool, leave out the PDF line and write exactly this layout:

```markdown
# <Title> Review Report

**Scope:** <what was reviewed>

**Legend:** 🔴 Critical · 🟠 High · 🟡 Medium · 🔵 Low · 🟢 Good

## 1. Review Findings

### 1. <Short issue title>

**Severity :** 🔴 Critical  
**File :** `path/to/File.php:42`  
**Issue / Gap :** **Missing:** <issue>  
**Impact :** <impact>  
**Recommended Fix :** <fix>

**Totals:** 🔴 Critical: n · 🟠 High: n · ...

## 2. Overall Assessment

| Metric | Result |
|--------|--------|
| Architecture | 🟢 Good / 🟡 Fair / 🟠 Weak / 🔴 Poor — <one line> |
| Security | ... |
| Code Quality | ... |
| Test Coverage | ... |
| Documentation | ... |
| Production Readiness | ... |

## 3. Roadmap Recommendations

| Priority | Feature / Improvement | Expected Benefit |
|----------|-----------------------|------------------|
| 🔴 P0 | <item> _(Missing)_ | <benefit> |

## 4. Next Steps

1. <top action, in implementation order>
2. ...
(maximum 5)

🛢️ **Database query checks:** 21/21 checked · <n> with issues (<ids>) · <n> not applicable

⏱️ **Review time:** <42s, or 1m 25s above a minute>

📄 **PDF report:** `<path printed by the tool>`

---

🛡️ **Thanks for using [Rohan Hapani](https://rohanhapani.com/)'s Magento 2 Code Review Agent MCP!**  
_Clean code. Secure checkout. Happy customers._ 🛒✨
```

## PDF copy

`format_review_report` also saves the full report as a PDF, so do not generate one yourself. A Magento project gets it in `var/code-review/`; without a Magento root, or when `var/` is not writable, it goes to `~/magento-code-reviews/`. Pass `pdf: false` only when the user does not want one. If the line says "not saved", tell the user the reason it gives.

## References

Read a file only when the review needs it:

- [references/severity-and-ratings.md](references/severity-and-ratings.md): when deciding severities, ratings, priorities or status labels.
- [references/example-report.md](references/example-report.md): when checking what a finished report looks like.
