/**
 * Structured review report renderer.
 *
 * Every review produced through this MCP ends in the same four sections:
 *   1. Review Findings        (#, Severity, File, Issue / Gap, Impact, Recommended Fix)
 *   2. Overall Assessment     (Architecture, Security, Code Quality, Test Coverage,
 *                              Documentation, Production Readiness)
 *   3. Roadmap Recommendations (Priority, Feature / Improvement, Expected Benefit)
 *   4. Next Steps             (top 5 actions in implementation order)
 */

export type Severity = "critical" | "high" | "medium" | "low" | "good";
export type ImplementationStatus = "implemented" | "partial" | "missing";
export type Rating = "good" | "fair" | "weak" | "poor" | "not-assessed";
export type Priority = "P0" | "P1" | "P2" | "P3";

export interface ReportFinding {
  severity: Severity;
  /** Path relative to the reviewed root. */
  file: string;
  line?: number;
  endLine?: number;
  /** Additional line numbers when the same issue occurs several times in one file. */
  lines?: number[];
  status?: ImplementationStatus;
  /** Short heading for the finding; derived from `issue` when omitted. */
  title?: string;
  issue: string;
  impact: string;
  fix: string;
}

export interface AssessmentEntry {
  rating: Rating;
  summary: string;
}

export const ASSESSMENT_METRICS = [
  ["architecture", "Architecture"],
  ["security", "Security"],
  ["codeQuality", "Code Quality"],
  ["testCoverage", "Test Coverage"],
  ["documentation", "Documentation"],
  ["productionReadiness", "Production Readiness"]
] as const;

export type AssessmentKey = (typeof ASSESSMENT_METRICS)[number][0];
export type Assessment = Partial<Record<AssessmentKey, AssessmentEntry>>;

export interface RoadmapItem {
  priority: Priority;
  item: string;
  benefit: string;
  status?: ImplementationStatus;
}

export interface ReviewReport {
  title?: string;
  scope?: string;
  findings: ReportFinding[];
  assessment?: Assessment;
  roadmap?: RoadmapItem[];
  nextSteps?: string[];
  /** Verdict for every mandatory check of the review's topics (DB01–DB21, ...). */
  mandatoryChecks?: CheckVerdict[];
  /** Older name for mandatoryChecks; both are read. */
  databaseChecks?: CheckVerdict[];
}

export interface CheckVerdict {
  id: string;
  status: "pass" | "issue" | "not-applicable";
  note?: string;
}
export type DatabaseCheckVerdict = CheckVerdict;

/** A group of mandatory checks shown as one summary line (one per topic). */
export interface CheckGroup {
  icon: string;
  label: string;
  ids: string[];
}

/** One line per topic, e.g. "🛢️ **Database query checks:** 21/21 checked · 2 with issues (DB01, DB18) · 3 not applicable". */
export function checkSummaryLine(group: CheckGroup, verdicts: CheckVerdict[]): string | undefined {
  const own = verdicts.filter(v => group.ids.includes(v.id));
  if (!own.length) return undefined;
  const checked = new Set(own.map(c => c.id)).size;
  const issues = [...new Set(own.filter(c => c.status === "issue").map(c => c.id))].sort();
  const na = new Set(own.filter(c => c.status === "not-applicable").map(c => c.id)).size;
  const parts = [`${checked}/${group.ids.length} checked`, issues.length ? `${issues.length} with issues (${issues.join(", ")})` : "no issues"];
  if (na) parts.push(`${na} not applicable`);
  return `${group.icon} **${group.label}:** ${parts.join(" · ")}`;
}

export const SEVERITY_LABEL: Record<Severity, string> = {
  critical: "🔴 Critical",
  high: "🟠 High",
  medium: "🟡 Medium",
  low: "🔵 Low",
  good: "🟢 Good"
};

const SEVERITY_ORDER: Record<Severity, number> = { critical: 0, high: 1, medium: 2, low: 3, good: 4 };

export const STATUS_LABEL: Record<ImplementationStatus, string> = {
  implemented: "Implemented",
  partial: "Partial",
  missing: "Missing"
};

export const RATING_LABEL: Record<Rating, string> = {
  good: "🟢 Good",
  fair: "🟡 Fair",
  weak: "🟠 Weak",
  poor: "🔴 Poor",
  "not-assessed": "⚪ Not assessed"
};

export const PRIORITY_LABEL: Record<Priority, string> = {
  P0: "🔴 P0",
  P1: "🟠 P1",
  P2: "🟡 P2",
  P3: "🔵 P3"
};

const MAX_NEXT_STEPS = 5;

/** Escape a value for a single Markdown table cell. */
export function cell(value: string | undefined): string {
  const text = (value ?? "").replace(/\r?\n+/g, " ").replace(/\s+/g, " ").trim();
  return text.length === 0 ? "—" : text.replace(/\|/g, "\\|");
}

export function formatLocation(f: Pick<ReportFinding, "file" | "line" | "endLine" | "lines">): string {
  const file = f.file.replace(/\\/g, "/");
  if (f.lines && f.lines.length > 1) return `\`${file}:${f.lines.join(",")}\``;
  if (!f.line) return `\`${file}\``;
  const range = f.endLine && f.endLine > f.line ? `${f.line}-${f.endLine}` : `${f.line}`;
  return `\`${file}:${range}\``;
}

function normalizeKey(f: ReportFinding): string {
  const issue = f.issue.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  return `${f.file.replace(/\\/g, "/")}|${f.line ?? ""}|${issue}`;
}

/**
 * Remove exact duplicates (same file, line and issue text) and merge findings that
 * share the same issue in the same file into one row with combined line references.
 * The highest severity among merged findings wins.
 */
export function dedupeFindings(findings: ReportFinding[]): ReportFinding[] {
  const exact = new Map<string, ReportFinding>();
  for (const f of findings) {
    const key = normalizeKey(f);
    const prev = exact.get(key);
    if (!prev || SEVERITY_ORDER[f.severity] < SEVERITY_ORDER[prev.severity]) exact.set(key, f);
  }

  const grouped = new Map<string, { base: ReportFinding; lines: number[] }>();
  for (const f of exact.values()) {
    const key = `${f.file.replace(/\\/g, "/")}|${f.issue.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim()}`;
    const g = grouped.get(key);
    if (!g) {
      grouped.set(key, { base: { ...f }, lines: f.line ? [f.line] : [] });
      continue;
    }
    if (f.line) g.lines.push(f.line);
    if (SEVERITY_ORDER[f.severity] < SEVERITY_ORDER[g.base.severity]) g.base.severity = f.severity;
  }

  return [...grouped.values()].map(({ base, lines }) => {
    if (lines.length <= 1) return base;
    const sorted = [...new Set(lines)].sort((a, b) => a - b);
    return { ...base, line: sorted[0], endLine: undefined, lines: sorted };
  });
}

export function sortFindings(findings: ReportFinding[]): ReportFinding[] {
  return [...findings].sort(
    (a, b) =>
      SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity] ||
      a.file.localeCompare(b.file) ||
      (a.line ?? 0) - (b.line ?? 0)
  );
}

export function oneLine(text: string): string {
  const t = text.replace(/\r?\n+/g, " ").trim();
  return t.length === 0 ? "—" : t;
}

/** The finding's title, or the first sentence of its issue, kept short. */
export function findingTitle(f: Pick<ReportFinding, "title" | "issue">): string {
  const given = f.title?.replace(/\r?\n+/g, " ").trim();
  if (given) return given;
  const first = oneLine(f.issue).split(/(?<=[.!?])\s/)[0].replace(/[.!?]$/, "");
  return first.length <= 90 ? first : `${first.slice(0, 87).replace(/\s+\S*$/, "")}…`;
}

/** Number of findings per severity, most severe first, without zero counts. */
export function severityCounts(findings: ReportFinding[]): Array<[Severity, number]> {
  return (Object.keys(SEVERITY_LABEL) as Severity[])
    .map((s): [Severity, number] => [s, findings.filter(f => f.severity === s).length])
    .filter(([, n]) => n > 0);
}

/** Roadmap items by priority, duplicates dropped. */
export function sortRoadmap(roadmap: RoadmapItem[] | undefined): RoadmapItem[] {
  const order: Record<Priority, number> = { P0: 0, P1: 1, P2: 2, P3: 3 };
  const seen = new Set<string>();
  return [...(roadmap ?? [])]
    .sort((a, b) => order[a.priority] - order[b.priority])
    .filter(r => {
      const k = r.item.toLowerCase().trim();
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
}

/** The first five distinct next steps, each on one line. */
export function topNextSteps(steps: string[] | undefined): string[] {
  return [...new Set((steps ?? []).map(s => s.trim()).filter(Boolean))].slice(0, MAX_NEXT_STEPS).map(s => s.replace(/\r?\n+/g, " "));
}

function renderFindings(findings: ReportFinding[]): string[] {
  const out = ["## 1. Review Findings", ""];
  if (findings.length === 0) {
    out.push("_No verified findings._", "");
    return out;
  }
  findings.forEach((f, i) => {
    const issue = f.status ? `**${STATUS_LABEL[f.status]}:** ${oneLine(f.issue)}` : oneLine(f.issue);
    out.push(
      `### ${i + 1}. ${findingTitle(f)}`,
      "",
      `**Severity :** ${SEVERITY_LABEL[f.severity]}  `,
      `**File :** ${formatLocation(f)}  `,
      `**Issue / Gap :** ${issue}  `,
      `**Impact :** ${oneLine(f.impact)}  `,
      `**Recommended Fix :** ${oneLine(f.fix)}`,
      ""
    );
  });
  const counts = severityCounts(findings).map(([s, n]) => `${SEVERITY_LABEL[s]}: ${n}`);
  out.push(`**Totals:** ${counts.join(" · ")}`, "");
  return out;
}

function renderAssessment(assessment: Assessment | undefined): string[] {
  const out = ["## 2. Overall Assessment", "", "| Metric | Result |", "|--------|--------|"];
  for (const [key, label] of ASSESSMENT_METRICS) {
    const entry = assessment?.[key];
    const result = entry ? `${RATING_LABEL[entry.rating]} — ${cell(entry.summary)}` : RATING_LABEL["not-assessed"];
    out.push(`| ${label} | ${result} |`);
  }
  out.push("");
  return out;
}

function renderRoadmap(roadmap: RoadmapItem[] | undefined): string[] {
  const out = ["## 3. Roadmap Recommendations", ""];
  const items = sortRoadmap(roadmap);
  if (items.length === 0) {
    out.push("_No roadmap recommendations._", "");
    return out;
  }
  out.push("| Priority | Feature / Improvement | Expected Benefit |", "|----------|-----------------------|------------------|");
  for (const r of items) {
    const item = r.status ? `${cell(r.item)} _(${STATUS_LABEL[r.status]})_` : cell(r.item);
    out.push(`| ${PRIORITY_LABEL[r.priority]} | ${item} | ${cell(r.benefit)} |`);
  }
  out.push("");
  return out;
}

function renderNextSteps(steps: string[] | undefined): string[] {
  const out = ["## 4. Next Steps", ""];
  const unique = topNextSteps(steps);
  if (unique.length === 0) {
    out.push("_No next steps._", "");
    return out;
  }
  unique.forEach((s, i) => out.push(`${i + 1}. ${s}`));
  out.push("");
  return out;
}

/**
 * Closing footer printed after Next Steps on every report (it replaces the old notes block).
 * Agents must return it unchanged.
 */
export const REPORT_FOOTER = [
  "---",
  "",
  "🛡️ **Thanks for using [Rohan Hapani](https://rohanhapani.com/)'s Magento 2 Code Review Agent MCP!**  ",
  "_Clean code. Secure checkout. Happy customers._ 🛒✨"
].join("\n");

/** Render a complete review report as Markdown in the standard four-section layout. */
/** 42s under a minute, 1m 25s from a minute up. */
export function formatDuration(ms: number): string {
  const total = Math.max(0, Math.round(ms / 1000));
  if (total < 60) return total === 0 ? "<1s" : `${total}s`;
  return `${Math.floor(total / 60)}m ${total % 60}s`;
}

export interface RenderOptions {
  /** Time from the first review tool call to the report, in milliseconds. Omitted when unknown. */
  durationMs?: number;
  /** Mandatory check groups (one per topic) for the summary lines; verdicts for other ids are not shown. */
  checkGroups?: CheckGroup[];
  /** Where the PDF copy was saved, or why it was not. Omitted when no PDF was asked for. */
  pdf?: { path: string } | { error: string };
}

/** Mandatory check summaries and the review time, shown after Next Steps. */
export function closingLines(report: ReviewReport, options: RenderOptions): string[] {
  const verdicts = [...(report.mandatoryChecks ?? []), ...(report.databaseChecks ?? [])];
  const lines = (options.checkGroups ?? []).map(g => checkSummaryLine(g, verdicts)).filter((l): l is string => Boolean(l));
  if (options.durationMs !== undefined && Number.isFinite(options.durationMs)) {
    lines.push(`⏱️ **Review time:** ${formatDuration(options.durationMs)}`);
  }
  return lines;
}

export function renderReviewReport(report: ReviewReport, options: RenderOptions = {}): string {
  const findings = sortFindings(dedupeFindings(report.findings));
  const out: string[] = [];
  out.push(`# ${report.title?.trim() || "Code Review Report"}`, "");
  if (report.scope) out.push(`**Scope:** ${report.scope.replace(/\r?\n+/g, " ")}`, "");
  out.push("**Legend:** 🔴 Critical · 🟠 High · 🟡 Medium · 🔵 Low · 🟢 Good", "");
  out.push(...renderFindings(findings));
  out.push(...renderAssessment(report.assessment));
  out.push(...renderRoadmap(report.roadmap));
  out.push(...renderNextSteps(report.nextSteps));
  for (const line of closingLines(report, options)) out.push(line, "");
  if (options.pdf) {
    out.push(`📄 **PDF report:** ${"path" in options.pdf ? `\`${options.pdf.path}\`` : `not saved (${oneLine(options.pdf.error)})`}`, "");
  }
  out.push(REPORT_FOOTER);
  return out.join("\n").trimEnd() + "\n";
}

/** Render only the Review Findings table (used by single-file tool output). */
export function renderFindingsTable(findings: ReportFinding[]): string {
  return renderFindings(sortFindings(dedupeFindings(findings))).join("\n").trimEnd() + "\n";
}
