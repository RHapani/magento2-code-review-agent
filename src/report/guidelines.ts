import type { ReviewTopic } from "../checklist/topics.js";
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

🛢️ **Database query checks:** 21/21 checked · <n> with issues (<ids>) · <n> not applicable

${REPORT_FOOTER}`;

export const PERSONA_LINE =
  "Review as a combined Senior Magento Architect, Senior PHP Developer, Magento Backend Specialist, Frontend / JavaScript Architect, Database & Performance Engineer, Security Auditor, DevOps / Cloud Architect and Magento Coding Standards Auditor.";

export const REVIEW_PROCESS = [
  "0. Focused requests: when the user asks to check only one area (e.g. \"only database performance\", \"just the DB queries\"), pass that topic's id as `topic` to the review tool (list_review_topics shows the topics and the words users use for them). The evidence then holds only that topic's findings, checklist and mandatory checks: report only that area, title the report after it (e.g. \"Vendor_Module Database Review\") and mark unrelated assessment metrics not-assessed. Without such a request, run the full review.",
  "1. Evidence in ONE call: `review_path` for a module/directory, `review_git_diff` for a change set, `review_file` for one file. The response already contains the project context (edition, version, frontend stack per theme, MSI), every built-in rule and cross-file finding grouped per file with the offending line, the external analyzers (phpcs, phpstan, phpmd, eslint, stylelint, php -l, XSD validation; run in parallel) and the AI-guided checks relevant to this scope. Do not also call get_project_context, detect_frontend_stack, detect_magento_project, run_static_analysis or get_review_checklist; do not page through the output or re-run it in JSON.",
  "2. Frontend: apply frontend checks only to the stack the evidence reports per file. Never apply RequireJS/Knockout rules to Hyvä Alpine.js code.",
  "3. Verify in one batch: read, in a single parallel batch, the files behind critical/high/medium candidates plus the module's entry points (controllers, plugins, observers, di.xml, templates). Use the Evidence column to confirm or drop low-severity rows without opening the file. Walk the listed AI-guided checks while reading those same files.",
  "4. Mandatory database query checks DB01–DB21 (highest priority, every PHP/PHTML/XML review, also when a focus is given): the evidence lists all 21 with their rule hits. Check each one against the code in scope, including what no rule flagged (queries in loops and array_map callbacks, N+1, single loads instead of collections, unneeded columns/EAV attributes, repeated loads, missing or composite indexes, unneeded joins, SELECT *, pagination, whole catalog in memory, needless COUNT(*), reusable results, EXPLAIN/slow-log evidence for index changes, queries in templates, DB work in hot plugins/observers, column types, primary/foreign keys, and per-item product/stock/price loading on large carts). Every violation becomes a finding; pass mandatoryChecks with pass | issue | not-applicable for every id the evidence lists. When the scope touches catalog code (or topic is catalog-eav) the evidence also lists the product collection and EAV checks EAV01–EAV16 (attribute selection, per-product loads, gallery/category/configurable-children lookups, stock and price per product, paging, getSize(), single-SKU scans, indexed data, custom attribute models, EAV joins, no per-product queries on a PLP): give each a verdict too. When the scope has API or integration code (or topic is api) the evidence also lists API01–API21 (response fields, pagination, N+1/batch resolvers, nesting limits, external calls per product, validation, auth, rate limiting, data exposure, payload logging, status codes, timeouts, retries, idempotency): give each a verdict too. A focused performance review (topic: performance) lists the 74 performance checks PERF-DB-001 … PERF-OPS-005: give each a verdict, not-applicable for file types not in scope. A focused security review (topic: security) lists the 107 security checks SEC-XSS-001 … SEC-MISC-007: trace each rule hit from untrusted source to sink, check what no rule flags, and give every id a verdict. A focused frontend review (topic: frontend) lists the 57 frontend checks FE-LAYOUT-001 … FE-EMAIL-004: judge each file by its own stack (Luma rules never on Hyvä) and give every id a verdict.",
  "5. Stay in scope: open Magento core/vendor code only when a candidate's verdict depends on it (e.g. a plugin target signature); never browse vendor to explore. Business-critical code (pricing, inventory/MSI, quote/checkout, orders, customers): check the callers and plugins inside the module and the di.xml/events.xml that wire it.",
  "6. Report tools that were not installed as a Partial/Missing roadmap item instead of guessing their results. Drop anything you could not verify; never remove a JS dependency only because it looks unused in one file.",
  "7. Call `format_review_report` once with verified findings, mandatoryChecks for every listed check id, the six-metric assessment, roadmap (Implemented/Partial/Missing) and max 5 next steps; return its Markdown unchanged, including the review time line, the PDF report line (the server saves the PDF itself; do not create another) and the closing \"Thanks for using\" footer: do not drop, reword or add analyzer notes or any other text after it. Never open or print secrets (env.php, auth.json, .env, keys)."
];

export const SERVER_INSTRUCTIONS = [
  "Magento 2 / Adobe Commerce code review MCP server (local; it never changes source files and only writes the PDF copy of the report).",
  "",
  "START BY CALLING A REVIEW TOOL. The server takes the project root from the editor's open workspace and prints it in every result (\"Project root used\"). If that root is wrong or a path is not found, call the tool again with projectRoot set to the absolute path of the open project (or pass absolute paths). Never run pgrep/ps, read /proc, environment variables or MCP config, or create symlinks to check it, even if an earlier message in the chat did.",
  "",
  "Questions about how Magento is configured, without a review request (which class is injected, which plugins or observers run and in what order, where a block, template, route or config default comes from): call resolve_di_preference, find_class_plugins, resolve_virtual_type, trace_class_dependencies, find_event_observers, find_route_conflicts, get_effective_config, find_layout_blocks or find_template_override and answer directly. No review, checklist or report is needed.",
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

export function buildReviewPrompt(target: string, focus?: string, topic?: ReviewTopic): string {
  return [
    PERSONA_LINE,
    "",
    `Review: ${target}`,
    topic
      ? `Topic: ${topic.title} only. Call the review tool with topic: "${topic.id}", review only this area (${topic.description}) and answer every mandatory check ${topic.checks[0].id}–${topic.checks[topic.checks.length - 1].id}.`
      : focus
      ? `Focus areas: ${focus} (still run the full automated scan and all mandatory database checks DB01–DB21; prioritise these categories in the checklist walk).`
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
