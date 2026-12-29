import fs from "node:fs/promises";
import path from "node:path";
import { ResourceTemplate, type McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { setProjectRoot, type AppConfig } from "../core/config.js";
import { detectProject, listCustomModules, projectSummary, resolveProjectPath } from "../core/project.js";
import { detectFrontend } from "../core/frontend.js";
import { RUNNERS, type RunnerName } from "../core/runners.js";
import { fileKind } from "../core/files.js";
import type { FileKind, ReviewFinding } from "../analyzers/types.js";
import { DEFAULT_SCOPED_RUNNERS, NEVER_READ, runReview, type ReviewResult } from "../engine.js";
import { jsonEvidence, renderEvidence, requiredTopics } from "../report/evidence.js";
import { TOPICS, TOPIC_IDS, findTopic, renderTopics, topicRules, type ReviewTopic } from "../checklist/topics.js";
import { CHECKLIST, coverageStats, findCategory, renderChecklist, renderRules } from "../checklist/catalog.js";
import { renderReviewReport, type RenderOptions, type ReportFinding } from "../report/format.js";
import { savePdfReport } from "../report/save-pdf.js";
import { buildReviewPrompt } from "../report/guidelines.js";
import { registerIntelligenceTools } from "../intelligence/tools.js";
import { reviewReportShape } from "../report/schema.js";
import { VERSION } from "../version.js";

function result(data: unknown) {
  // Compact JSON: indentation roughly doubles the tokens the model has to read.
  return { content: [{ type: "text" as const, text: JSON.stringify(data) }] };
}

function markdown(text: string) {
  return { content: [{ type: "text" as const, text }] };
}

const HEURISTIC_NOTE =
  "Automated evidence only: rule-flagged items marked (verify manually) are candidates. Confirm each in context, walk the AI-guided checklist items, then call format_review_report.";


export function toReportFinding(file: string, f: ReviewFinding): ReportFinding {
  const prefix = f.source && f.source !== "built-in" ? `[${f.source}] ` : "";
  return {
    severity: f.severity === "info" ? "low" : f.severity,
    file: f.file ?? file,
    line: f.line,
    issue: `${prefix}${f.requiresManualVerification ? `${f.title} (verify manually)` : f.title}`,
    impact: f.explanation,
    fix: f.recommendation
  };
}

const FILE_TYPES = ["php", "phtml", "xml", "js", "requirejs-config", "html", "email", "less", "css", "graphqls", "composer", "json", "dockerfile", "compose", "workflow", "shell", "nginx", "htaccess", "gitignore", "other"] as const;

/**
 * Remembers which topics' mandatory checks the current review listed (DB01–DB21 for
 * every PHP/PHTML/XML review, or the focus topic's checks), so format_review_report
 * insists on a verdict for every one of them.
 */
export class MandatoryCheckGate {
  topics: ReviewTopic[] = [];
  get required(): boolean {
    return this.topics.length > 0;
  }
  set required(on: boolean) {
    if (!on) this.topics = [];
  }
  add(topics: ReviewTopic[]) {
    for (const t of topics) if (!this.topics.includes(t)) this.topics.push(t);
  }
  /** Ids still missing from the given verdicts, or [] when the report may be rendered. */
  missing(checks: Array<{ id: string }> | undefined): string[] {
    const given = new Set((checks ?? []).map(c => c.id));
    return this.topics.flatMap(t => t.checks.map(c => c.id)).filter(id => !given.has(id));
  }
}
/** Older name of MandatoryCheckGate. */
export const DatabaseCheckGate = MandatoryCheckGate;

async function evidence(root: string, r: ReviewResult, format: "markdown" | "json", maxRows: number, checklist = true, gate?: MandatoryCheckGate, databaseChecks = true, topic?: ReviewTopic) {
  if (topic) {
    const rules = topicRules(topic);
    r = { ...r, findings: r.findings.filter(f => rules.has(f.ruleId)) };
  }
  const opts = { maxRows, checklist, databaseChecks, topic, project: await projectSummary(root), note: HEURISTIC_NOTE };
  gate?.add(requiredTopics(r, opts));
  return format === "json" ? result(jsonEvidence(r, opts)) : markdown(renderEvidence(r, opts));
}

const topicArg = z
  .preprocess(v => (typeof v === "string" ? findTopic(v)?.id ?? v : v), z.enum(TOPIC_IDS).optional())
  .describe(
    `Focused review of one topic only: its rules, checklist and mandatory checks; other findings are left out. Use when the user asks to check only one area. Topics: ${TOPICS.map(t => `${t.id} (${t.aliases.slice(0, 6).join(", ")})`).join("; ")}. Omit for a full review.`
  );

const runnerEnum = z.enum(RUNNERS as [RunnerName, ...RunnerName[]]);
const formatArg = z.enum(["markdown", "json"]).default("markdown").describe("markdown: evidence report with candidate findings and checklist coverage; json: raw findings");
const maxFindingsArg = z.number().int().positive().max(5000).default(300).describe("Maximum findings to include (highest severity first)");

type ToolResult = { content: Array<{ type: string; text?: string }>; isError?: boolean };

/** Tools whose output is the user's final report and must stay exactly as rendered. */
const NO_ROOT_LINE = new Set(["format_review_report"]);

/** Added to every tool description, which the agent always sees, so it never hunts for the root itself. */
export const ROOT_HINT =
  "Project root: the server takes it from the editor's open workspace (or its nearest parent with bin/magento or app/etc/di.xml) and prints it in the result. Call this tool directly. If the printed root is wrong or a path is not found, call again with projectRoot set to the absolute path of the open project, or pass absolute file paths. Never run pgrep/ps, read /proc, environment variables or MCP config, or create symlinks to find the root.";

const projectRootArg = z
  .string()
  .optional()
  .describe("Absolute path of the Magento project open in the editor. Only needed when a result shows a wrong 'Project root used' or a path is not found.");

function rootLine(config: AppConfig) {
  const note = config.rootSource === "unresolved"
    ? " (not a Magento project: the editor did not share its workspace. Call again with projectRoot set to the absolute path of the open project.)"
    : ` (from ${config.rootSource})`;
  return { type: "text" as const, text: `Project root used: ${config.projectRoot}${note}` };
}

/** Absolute paths the agent passed (filePath / paths), used to find the project when the root is not known. */
function absolutePaths(args: Record<string, unknown>): string[] {
  const out: string[] = [];
  if (typeof args.filePath === "string") out.push(args.filePath);
  if (Array.isArray(args.paths)) out.push(...args.paths.filter((p): p is string => typeof p === "string"));
  return out.filter(p => path.isAbsolute(p));
}

/**
 * Wraps registerTool so that every tool:
 * - waits briefly for the editor's workspace roots,
 * - accepts an optional projectRoot argument and absolute paths, which re-point the project root,
 * - names the project root it used in its result and in any error, with what to do when it is wrong.
 */
/** A gap longer than this between tool calls starts a new review. */
const IDLE_RESET_MS = 15 * 60 * 1000;

/**
 * Measures one review: from the first tool call (detect, review, analysis) to format_review_report.
 * The clock restarts after each report, or after a long idle gap.
 */
export class ReviewClock {
  private start?: number;
  private last?: number;
  /** Called when a tool call starts a new review (first call, or after a long idle gap). */
  onNewReview?: () => void;
  constructor(private now: () => number = Date.now) {}
  touch() {
    const t = this.now();
    if (this.start === undefined || this.last === undefined || t - this.last > IDLE_RESET_MS) {
      this.start = t;
      this.onNewReview?.();
    }
    this.last = t;
  }
  /** Elapsed ms for the current review (undefined when no tool ran first), then reset. */
  finish(): number | undefined {
    const elapsed = this.start === undefined ? undefined : this.now() - this.start;
    this.start = this.last = undefined;
    return elapsed;
  }
}

export function withProjectRoot(server: McpServer, config: AppConfig, ready: () => Promise<void> = async () => {}, clock?: ReviewClock): McpServer {
  const original = server.registerTool.bind(server) as (...args: unknown[]) => unknown;
  const wrapped = (name: string, meta: { description?: string; inputSchema?: Record<string, unknown> }, cb: (...a: unknown[]) => Promise<ToolResult> | ToolResult) => {
    if (NO_ROOT_LINE.has(name)) return original(name, meta, cb);
    const hadSchema = Boolean(meta.inputSchema);
    const described = {
      ...meta,
      description: `${meta.description ?? ""} ${ROOT_HINT}`.trim(),
      inputSchema: { ...(meta.inputSchema ?? {}), projectRoot: projectRootArg }
    };
    return original(name, described, async (rawArgs: Record<string, unknown> = {}, extra: unknown) => {
      clock?.touch();
      await ready();
      const { projectRoot, ...args } = rawArgs;
      if (typeof projectRoot === "string" && projectRoot.trim()) {
        const problem = setProjectRoot(config, projectRoot, "projectRoot argument");
        if (problem) return { isError: true, content: [{ type: "text" as const, text: problem }, rootLine(config)] };
      } else {
        const outside = absolutePaths(args).find(p => path.relative(config.projectRoot, p).startsWith(".."));
        if (outside) setProjectRoot(config, outside, "absolute path", true);
      }
      try {
        const r = hadSchema ? await cb(args, extra) : await cb(extra);
        return { ...r, content: [...r.content, rootLine(config)] };
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        const hint = "If this project root is not the open project, call again with projectRoot set to its absolute path, or pass absolute file paths. Do not inspect processes or environment variables.";
        return { isError: true, content: [{ type: "text" as const, text: `${message} ${hint}` }, rootLine(config)] };
      }
    });
  };
  return new Proxy(server, {
    get: (target, prop, receiver) => (prop === "registerTool" ? wrapped : Reflect.get(target, prop, receiver))
  });
}

export function registerTools(rawServer: McpServer, config: AppConfig, ready?: () => Promise<void>) {
  const clock = new ReviewClock();
  const gate = new MandatoryCheckGate();
  clock.onNewReview = () => (gate.required = false);
  const server = withProjectRoot(rawServer, config, ready, clock);
  server.registerTool(
    "get_server_info",
    {
      title: "Get Server Info",
      description: "Show which magento-review MCP server is running: its version, the server file it runs from, the Node.js version and the project root. Use when the user asks which version is running."
    },
    async () => result({
      name: "magento2-code-review-agent",
      version: VERSION,
      serverFile: process.argv[1] ?? "unknown",
      node: process.version,
      projectRoot: config.projectRoot,
      rootSource: config.rootSource
    })
  );
  server.registerTool(
    "detect_magento_project",
    {
      title: "Detect Magento Project",
      description: "Detect Magento edition hints, PHP constraints, Composer packages and project markers. Does not read env.php contents."
    },
    async () => result(await detectProject(config))
  );

  server.registerTool(
    "get_project_context",
    {
      title: "Get Magento Project Context",
      description: "Return safe, high-level project context from composer.json, known project markers and the detected frontend stack. Not needed before review_path / review_git_diff / review_file: their output already includes this context."
    },
    async () => {
      const detected = await detectProject(config);
      const frontend = await detectFrontend(config.projectRoot);
      return result({
        ...detected,
        frontend,
        reviewProfile: config.reviewProfile,
        checklist: coverageStats(),
        reviewScope: "Local source inspection; no production database or remote service access."
      });
    }
  );

  server.registerTool(
    "list_custom_modules",
    {
      title: "List Custom Magento Modules",
      description: "List modules under app/code that contain registration.php."
    },
    async () => result(await listCustomModules(config))
  );

  server.registerTool(
    "detect_frontend_stack",
    {
      title: "Detect Frontend Stack",
      description: "Detect Hyvä/Alpine.js vs Luma (RequireJS/Knockout), Breeze or PWA Studio per theme, plus Hyvä version and MSI presence. review_path / review_git_diff / review_file already include this; call it only for a standalone question."
    },
    async () => result(await detectFrontend(config.projectRoot))
  );

  server.registerTool(
    "review_file",
    {
      title: "Review File",
      description:
        "Run the built-in rules for one file: PHP, PHTML, XML (di/events/routes/webapi/acl/db_schema/layout/ui_component/system/crontab/queue/... parser-based), JS, requirejs-config, LESS/CSS, GraphQL schema, composer.json, Dockerfile/compose/CI/shell/nginx. Includes cross-file checks for that file (class/plugin resolution, conflicts, ACL refs).",
      inputSchema: {
        filePath: z.string().min(1).describe("Path relative to the Magento project root"),
        format: formatArg,
        projectChecks: z.boolean().default(true).describe("Also run cross-file checks for this file"),
        topic: topicArg
      }
    },
    async ({ filePath, format, projectChecks, topic }) => {
      const absolute = resolveProjectPath(config, filePath);
      const relative = path.relative(config.projectRoot, absolute).split(path.sep).join("/");
      if (NEVER_READ.test(relative)) throw new Error("This file holds secrets and is never read by the review server.");
      if (!fileKind(relative)) throw new Error("Unsupported file type for review_file.");
      const stat = await fs.stat(absolute);
      if (!stat.isFile()) throw new Error("Requested path is not a file.");
      if (stat.size > config.maxFileBytes) throw new Error(`File exceeds configured size limit (${config.maxFileBytes} bytes).`);
      const r = await runReview(config, { paths: [relative], projectChecks });
      return evidence(config.projectRoot, r, format, 500, false, gate, true, findTopic(topic));
    }
  );

  server.registerTool(
    "review_path",
    {
      title: "Review Module / Directory / Project",
      description:
        "One-call review of a module (e.g. app/code/Vendor/Module), theme, directory or the whole project ('.' = app/code, app/design, config and infrastructure files). Returns project context (edition, version, frontend stack, MSI), all built-in rule and cross-file findings grouped per file with evidence lines, external analyzer results (run in parallel by default for module/directory scopes) and the AI-guided checklist items relevant to this scope. No need to call get_project_context, detect_frontend_stack, run_static_analysis or get_review_checklist separately.",
      inputSchema: {
        paths: z.array(z.string().min(1)).default(["."]).describe("Paths relative to the project root"),
        runners: z
          .array(runnerEnum)
          .optional()
          .describe("External analyzers. Default: phpcs, phpstan, phpmd, eslint, stylelint, php-lint, xmllint (XSD) for module/directory scopes, none for the whole project. Pass [] to skip."),
        checklist: z.boolean().default(true).describe("Append the AI-guided checks relevant to this scope"),
        maxFiles: z.number().int().positive().max(20000).default(3000),
        includeVendor: z.boolean().default(false).describe("Also scan vendor/ when a path includes it"),
        maxFindings: maxFindingsArg,
        format: formatArg,
        topic: topicArg
      }
    },
    async ({ paths, runners, checklist, maxFiles, includeVendor, maxFindings, format, topic }) => {
      const focus = findTopic(topic);
      const wholeProject = paths.length === 0 || paths.some(p => p === "." || p === "./" || p === "");
      const r = await runReview(config, { paths, runners: runners ?? (wholeProject ? [] : focus ? focus.runners : DEFAULT_SCOPED_RUNNERS), maxFiles, includeVendor });
      return evidence(config.projectRoot, r, format, maxFindings, checklist, gate, true, focus);
    }
  );

  server.registerTool(
    "review_git_diff",
    {
      title: "Review Git Diff",
      description:
        "Review only what changed: working tree (default), staged changes, or against a base ref (e.g. origin/main...HEAD). Findings are limited to added/changed lines (and new files) unless onlyChangedLines=false.",
      inputSchema: {
        base: z.string().optional().describe("Base ref/range, e.g. origin/develop or origin/main...HEAD"),
        staged: z.boolean().default(false),
        includeUntracked: z.boolean().default(true).describe("Include untracked files (working-tree mode only)"),
        onlyChangedLines: z.boolean().default(true),
        paths: z.array(z.string()).default([]).describe("Limit to these paths"),
        runners: z.array(runnerEnum).optional().describe("External analyzers on the changed files. Default: phpcs, phpstan, phpmd, eslint, stylelint, php-lint, xmllint. Pass [] to skip."),
        checklist: z.boolean().default(true).describe("Append the AI-guided checks relevant to the changed files"),
        maxFindings: maxFindingsArg,
        format: formatArg,
        topic: topicArg
      }
    },
    async ({ base, staged, includeUntracked, onlyChangedLines, paths, runners, checklist, maxFindings, format, topic }) => {
      const focus = findTopic(topic);
      const r = await runReview(config, { paths, runners: runners ?? (focus ? focus.runners : DEFAULT_SCOPED_RUNNERS), diff: { base, staged, includeUntracked, onlyChangedLines } });
      return evidence(config.projectRoot, r, format, maxFindings, checklist, gate, true, focus);
    }
  );

  server.registerTool(
    "run_static_analysis",
    {
      title: "Run Static Analysis Tools",
      description:
        "Run installed external analyzers (in parallel) and normalise their output. review_path / review_git_diff already run these by default for module scopes, so only call this for a different tool set: phpcs (Magento2 coding standard), phpstan, phpmd, eslint, stylelint, composer-audit (vulnerable/abandoned packages), php-lint (php -l) and xmllint (validates Magento XML against the real XSDs from vendor/magento; falls back to PHP ext-dom when xmllint is missing). Tools that are not installed are reported as not-installed.",
      inputSchema: {
        tools: z.array(runnerEnum).default(["phpcs", "phpstan", "phpmd", "eslint", "composer-audit", "php-lint", "xmllint"]),
        paths: z.array(z.string().min(1)).default(["."]),
        phpstanLevel: z.number().int().min(0).max(10).optional(),
        maxFindings: maxFindingsArg,
        format: formatArg
      }
    },
    async ({ tools, paths, phpstanLevel, maxFindings, format }) => {
      const r = await runReview(config, { paths, runners: tools, phpstanLevel, projectChecks: false });
      const onlyRunner = { ...r, findings: r.findings.filter(f => f.source && f.source !== "built-in") };
      return evidence(config.projectRoot, onlyRunner, format, maxFindings, false, gate, false);
    }
  );

  server.registerTool(
    "get_review_checklist",
    {
      title: "Get Review Checklist",
      description:
        "Return the 30-category Magento review checklist (PHP, architecture, DI, DB, models, controllers/APIs, logging, plugins/observers, cron/queues, GraphQL/REST, security, XML types, JS/RequireJS/Knockout, Hyvä/Alpine, LESS/CSS, PHTML, themes, schema, indexing/cache/performance, business logic/MSI/checkout, composer/infra/tests). Each check shows whether a built-in rule, an external tool or AI review covers it. review_path / review_git_diff already list the AI-guided checks relevant to the reviewed files; use this only to look up a specific category.",
      inputSchema: {
        category: z.string().optional().describe("C01–C30, the number or part of the title (e.g. 'security', 'di.xml', 'Hyvä')"),
        fileTypes: z.array(z.enum(FILE_TYPES)).optional().describe("Only categories that apply to these file types"),
        mode: z.enum(["automated", "tool", "ai"]).optional().describe("Only checks of this coverage mode")
      }
    },
    async ({ category, fileTypes, mode }) => markdown(renderChecklist({ category, fileKinds: fileTypes as FileKind[] | undefined, mode }))
  );

  server.registerTool(
    "list_review_topics",
    {
      title: "List Review Topics",
      description:
        "List the topics available for a focused review (e.g. database), with the words users use for them, their checklist categories, rule counts and mandatory checks. Pass a topic id as `topic` to review_path, review_git_diff or review_file when the user asks to check only one area."
    },
    async () => markdown(renderTopics())
  );

  server.registerTool(
    "list_review_rules",
    {
      title: "List Built-in Review Rules",
      description: "List every built-in rule (id, severity, file types, checklist items it covers).",
      inputSchema: { fileType: z.enum(FILE_TYPES).optional() }
    },
    async ({ fileType }) => markdown(renderRules(fileType as FileKind | undefined))
  );

  server.registerTool(
    "format_review_report",
    {
      title: "Format Review Report",
      description:
        "Render the final review as Markdown in the standard four-section layout: 1. Review Findings, 2. Overall Assessment, 3. Roadmap Recommendations, 4. Next Steps. Sorts by severity, merges duplicates and caps Next Steps at 5. Pass verified findings only, each with a short title, plus mandatoryChecks with a verdict for every mandatory check the evidence listed (DB01–DB21 after any PHP/PHTML/XML review, or the focus topic's checks; the report is refused otherwise), then return the output unchanged as the final answer, including the review time line, the PDF report line and its closing footer, with nothing added after it. The same report is also saved as a PDF (in the project's var/code-review folder); do not create another one.",
      inputSchema: reviewReportShape
    },
    async ({ pdf, ...report }) => {
      const verdicts = [...(report.mandatoryChecks ?? []), ...(report.databaseChecks ?? [])];
      const missing = gate.missing(verdicts);
      if (missing.length) {
        const all = gate.topics.flatMap(t => t.checks);
        const list = all.filter(c => missing.includes(c.id)).map(c => `${c.id} ${c.text}`).join("; ");
        const names = gate.topics.map(t => `${t.label} ${t.checks[0].id}–${t.checks[t.checks.length - 1].id}`).join(", ");
        return {
          isError: true,
          content: [{ type: "text" as const, text: `Report not rendered: the mandatory checks are incomplete (${names}). Check these in the reviewed code, add a finding for every violation, then call format_review_report again with mandatoryChecks giving a verdict for every id. Missing: ${list}.` }]
        };
      }
      // Topics to summarise: those this review listed, else any whose ids the verdicts name.
      const topics = gate.topics.length ? gate.topics : TOPICS.filter(t => t.checks.some(c => verdicts.some(v => v.id === c.id)));
      gate.required = false;
      const options: RenderOptions = { durationMs: clock.finish(), checkGroups: topics.map(t => ({ icon: t.icon, label: t.label, ids: t.checks.map(c => c.id) })) };
      if (pdf) {
        await ready?.();
        options.pdf = await savePdfReport(report, options, config.projectRoot);
      }
      return markdown(renderReviewReport(report, options));
    }
  );

  // Lookup tools are not part of a review, so they do not start the review clock.
  registerIntelligenceTools(withProjectRoot(rawServer, config, ready), config);

  // ---------- Resources ----------
  server.registerResource(
    "review-checklist",
    "magento-review://checklist",
    { title: "Magento review checklist (all 30 categories)", mimeType: "text/markdown" },
    async uri => ({ contents: [{ uri: uri.href, mimeType: "text/markdown", text: renderChecklist() }] })
  );
  server.registerResource(
    "review-checklist-category",
    new ResourceTemplate("magento-review://checklist/{category}", {
      list: async () => ({
        resources: CHECKLIST.map(c => ({ uri: `magento-review://checklist/${c.id}`, name: `${c.id} ${c.title}`, mimeType: "text/markdown" }))
      })
    }),
    { title: "Magento review checklist category", mimeType: "text/markdown" },
    async (uri, vars) => {
      const key = String(vars.category ?? "");
      const c = findCategory(key);
      return { contents: [{ uri: uri.href, mimeType: "text/markdown", text: renderChecklist({ category: c?.id ?? key }) }] };
    }
  );
  server.registerResource(
    "review-rules",
    "magento-review://rules",
    { title: "Built-in review rules", mimeType: "text/markdown" },
    async uri => ({ contents: [{ uri: uri.href, mimeType: "text/markdown", text: renderRules() }] })
  );

  // ---------- Prompt ----------
  server.registerPrompt(
    "magento_code_review",
    {
      title: "Magento Code Review (structured report)",
      description:
        "Full Magento 2 / Adobe Commerce review of a project, module, file or Git diff across all 30 checklist categories, answered in the standard four-section report format.",
      argsSchema: {
        target: z.string().optional().describe("What to review, e.g. app/code/Vendor/Module, a file path or 'current git diff'. Defaults to the whole project."),
        focus: z.string().optional().describe("Optional focus areas, e.g. 'security, MSI'"),
        topic: z.string().optional().describe(`Review only one topic: ${TOPICS.map(t => t.id).join(", ")}`)
      }
    },
    ({ target, focus, topic }) => ({
      messages: [
        {
          role: "user" as const,
          content: { type: "text" as const, text: buildReviewPrompt(target?.trim() || "the entire project", focus?.trim() || undefined, findTopic(topic)) }
        }
      ]
    })
  );
}
