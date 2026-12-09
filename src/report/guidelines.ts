import { REPORT_FOOTER } from "./format.js";
/**
 * Shared review rules and output template. Used by the server instructions,
 * the `magento_code_review` prompt and skills/magento-review-report/SKILL.md.
 */

export const REVIEW_RULES = [
  "Inspect actual repository files before every conclusion; never assume an implementation exists.",
  "Report only verified findings. Mark pattern-only or context-dependent risks as requiring manual verification instead of stating them as defects.",
  "Distinguish Implemented, Partial (partially implemented) and Missing features.",
  "Include exact file paths (relative to the project root) and line numbers wherever possible.",
  "Prioritize security, reliability and production readiness.",
  "Be concise: one row per issue, no lengthy explanations, no duplicate findings (merge repeated occurrences of the same issue into one row).",
  "Do not modify files during a review unless the user explicitly asks for fixes."
] as const;

export const REPORT_TEMPLATE = `# <Title> Review Report

**Scope:** <what was reviewed>

**Legend:** 🔴 Critical · 🟠 High · 🟡 Medium · 🔵 Low · 🟢 Good

## 1. Review Findings

### 1. <Short issue title>

**Severity :** 🔴 Critical  
**File :** \`path/to/File.php:42\`  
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

${REPORT_FOOTER}`;

export const PERSONA_LINE =
  "Review as a combined Senior Magento Architect, Senior PHP Developer, Magento Backend Specialist, Frontend / JavaScript Architect, Database & Performance Engineer, Security Auditor, DevOps / Cloud Architect and Magento Coding Standards Auditor.";

export const REVIEW_PROCESS = [
  "1. Evidence in ONE call: `review_path` for a module/directory, `review_git_diff` for a change set, `review_file` for one file. The response already contains the project context (edition, version, frontend stack per theme, MSI), every built-in rule and cross-file finding grouped per file with the offending line, the external analyzers (phpcs, phpstan, phpmd, eslint, stylelint, php -l, XSD validation; run in parallel) and the AI-guided checks relevant to this scope. Do not also call get_project_context, detect_frontend_stack, detect_magento_project, run_static_analysis or get_review_checklist; do not page through the output or re-run it in JSON.",
  "2. Frontend: apply frontend checks only to the stack the evidence reports per file. Never apply RequireJS/Knockout rules to Hyvä Alpine.js code.",
  "3. Verify in one batch: read, in a single parallel batch, the files behind critical/high/medium candidates plus the module's entry points (controllers, plugins, observers, di.xml, templates). Use the Evidence column to confirm or drop low-severity rows without opening the file. Walk the listed AI-guided checks while reading those same files.",
  "4. Stay in scope: open Magento core/vendor code only when a candidate's verdict depends on it (e.g. a plugin target signature); never browse vendor to explore. Business-critical code (pricing, inventory/MSI, quote/checkout, orders, customers): check the callers and plugins inside the module and the di.xml/events.xml that wire it.",
  "5. Report tools that were not installed as a Partial/Missing roadmap item instead of guessing their results. Drop anything you could not verify; never remove a JS dependency only because it looks unused in one file.",
  "6. Call `format_review_report` once with verified findings, the six-metric assessment, roadmap (Implemented/Partial/Missing) and max 5 next steps; return its Markdown unchanged, including the review time line and the closing \"Thanks for using\" footer: do not drop, reword or add analyzer notes or any other text after it. Never open or print secrets (env.php, auth.json, .env, keys)."
];

export const SERVER_INSTRUCTIONS = [
  "Magento 2 / Adobe Commerce code review MCP server (read-only, local).",
  "",
  "START BY CALLING A REVIEW TOOL. The server takes the project root from the editor's open workspace and prints it in every result (\"Project root used\"). If that root is wrong or a path is not found, call the tool again with projectRoot set to the absolute path of the open project (or pass absolute paths). Never run pgrep/ps, read /proc, environment variables or MCP config, or create symlinks to check it, even if an earlier message in the chat did.",
  "",
  PERSONA_LINE,
  "",
  "Whenever you deliver a review based on this server's tools, the FINAL answer MUST use the standard four-section report:",
  "1. Review Findings, one block per finding: \"### N. <title>\" then Severity, File, Issue / Gap, Impact, Recommended Fix lines",
  "2. Overall Assessment table (Architecture, Security, Code Quality, Test Coverage, Documentation, Production Readiness)",
  "3. Roadmap Recommendations table (Priority, Feature / Improvement, Expected Benefit)",
  "4. Next Steps (top 5 actions in implementation order)",
  "Severity: 🔴 Critical · 🟠 High · 🟡 Medium · 🔵 Low · 🟢 Good.",
  "",
  "Project root: the server already uses the folder the editor opened (or the nearest parent holding bin/magento or app/etc/di.xml) and names it in every tool result. Do not inspect processes, environment variables or MCP config, and do not create symlinks or folders to find or change the root: just call the tools.",
  "",
  "Review process:",
  ...REVIEW_PROCESS,
  "",
  "Rules:",
  ...REVIEW_RULES.map(r => `- ${r}`)
].join("\n");

export function buildReviewPrompt(target: string, focus?: string): string {
  return [
    PERSONA_LINE,
    "",
    `Review: ${target}`,
    focus
      ? `Focus areas: ${focus} (still run the full automated scan; prioritise these categories in the checklist walk).`
      : "Scope: all 30 checklist categories — PHP standards, Magento architecture, DI, database, models/repositories, controllers/APIs, exceptions/logging, plugins/observers, cron/queues, GraphQL/REST, security, XML (all Magento XML types), JavaScript/RequireJS/Knockout, Hyvä/Alpine, LESS/CSS, PHTML, themes, db_schema, indexing/cache/performance, business logic (catalog, MSI, checkout, customer, integrations), composer/infrastructure and tests.",
    "",
    "Objective: identify bugs, security risks, missing features, incomplete implementations and improvement opportunities, covering every corner case in the checklist.",
    "",
    "Rules:",
    ...REVIEW_RULES.map(r => `- ${r}`),
    "",
    "Process:",
    ...REVIEW_PROCESS,
    "",
    "If `format_review_report` is unavailable, produce exactly this layout:",
    "",
    REPORT_TEMPLATE
  ].join("\n");
}
