/**
 * Compact evidence output for review_path / review_git_diff / review_file.
 *
 * One response carries everything the model needs for the final report, so a
 * module review is a single tool call followed by targeted reads:
 *   - project context (edition, version, PHP, frontend stack, MSI)
 *   - candidate findings grouped by rule + file (one row, all line numbers,
 *     the offending line as evidence), with each rule's impact/fix listed once
 *   - external analyzer status
 *   - only the AI-guided checklist items relevant to what the scope contains
 */
import { CHECKLIST, type ChecklistCategory } from "../checklist/catalog.js";
import type { ProjectSummary } from "../core/project.js";
import type { ReviewFinding } from "../analyzers/types.js";
import type { ReviewResult } from "../engine.js";
import { cell } from "./format.js";
import { TOPICS, mandatoryTopics, type ReviewTopic } from "../checklist/topics.js";

const SEVERITY_RANK: Record<string, number> = { critical: 0, high: 1, medium: 2, low: 3, info: 4 };
const SEVERITY_ICON: Record<string, string> = { critical: "🔴", high: "🟠", medium: "🟡", low: "🔵", info: "🔵" };

export interface FindingGroup {
  severity: ReviewFinding["severity"];
  ruleId: string;
  source: string;
  file: string;
  lines: number[];
  title: string;
  evidence: string;
  verify: boolean;
  count: number;
}

/**
 * Merge findings of the same rule and message in the same file into one row
 * with all line numbers. Distinct messages (e.g. naming different classes or
 * different phpstan errors) stay separate.
 */
export function groupFindings(findings: ReviewFinding[]): FindingGroup[] {
  const groups = new Map<string, FindingGroup>();
  for (const f of findings) {
    const source = f.source ?? "built-in";
    const file = f.file ?? "";
    // Numbers are normalised so "Line exceeds 120 characters; contains 131/140/…" collapse into one row.
    const key = `${f.ruleId}|${file}|${f.title.replace(/\d+/g, "#")}`;
    const g = groups.get(key);
    if (!g) {
      groups.set(key, { severity: f.severity, ruleId: f.ruleId, source, file, lines: [f.line], title: f.title, evidence: f.evidence, verify: f.requiresManualVerification, count: 1 });
      continue;
    }
    g.count++;
    if (!g.lines.includes(f.line)) g.lines.push(f.line);
    if (SEVERITY_RANK[f.severity] < SEVERITY_RANK[g.severity]) g.severity = f.severity;
    if (!g.evidence && f.evidence) g.evidence = f.evidence;
  }
  const out = [...groups.values()];
  for (const g of out) g.lines.sort((a, b) => a - b);
  return out.sort((a, b) => SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity] || a.file.localeCompare(b.file) || a.lines[0] - b.lines[0]);
}

function lineList(lines: number[]): string {
  return lines.length > 12 ? `${lines.slice(0, 12).join(",")},…(+${lines.length - 12})` : lines.join(",");
}

// ---------- Relevant AI-guided checks ----------

/** Facets a category (or one of its sections) needs before its AI-guided checks are listed. */
const CATEGORY_FACETS: Record<string, string[]> = {
  C09: ["cron", "queue"],
  C10: ["api", "graphql"],
  C16: ["layout", "ui"],
  C20: ["ui"],
  C23: ["hyva-frontend"],
  C26: ["theme", "layout"],
  C27: ["db-schema"]
};
const SECTION_FACETS: Record<string, string[]> = {
  Indexers: ["indexer"],
  "Product and catalog": ["catalog"],
  "MSI (Multi-Source Inventory)": ["msi"],
  "Cart and checkout": ["checkout", "sales"],
  Customer: ["customer"],
  Integrations: ["integration"]
};
/** RequireJS / Knockout categories never apply to Hyvä (Alpine.js) code. */
const LUMA_ONLY = new Set(["C19", "C20"]);

export interface RelevantChecks {
  categories: Array<{ category: ChecklistCategory; items: Array<{ id: string; text: string }> }>;
  skipped: string[];
}

export function relevantAiChecks(r: Pick<ReviewResult, "kinds" | "facets" | "frontend">, topic?: ReviewTopic): RelevantChecks {
  const kinds = new Set(Object.keys(r.kinds));
  if (kinds.has("xml")) kinds.add("php");
  const facets = new Set(r.facets);
  const hyvaOnly = facets.has("hyva-frontend") && !facets.has("luma-frontend");
  const skipped: string[] = [];
  const categories: RelevantChecks["categories"] = [];
  for (const c of CHECKLIST) {
    if (!c.kinds.some(k => kinds.has(k))) continue;
    if (topic && !topic.categories.includes(c.id)) continue;
    if (hyvaOnly && LUMA_ONLY.has(c.id)) {
      skipped.push(`${c.id} ${c.title} (Hyvä frontend: no RequireJS/Knockout rules)`);
      continue;
    }
    const need = CATEGORY_FACETS[c.id];
    if (need && !need.some(f => facets.has(f))) continue;
    const items = c.items
      .filter(i => i.mode === "ai")
      .filter(i => {
        const s = i.section && SECTION_FACETS[i.section];
        return !s || s.some(f => facets.has(f));
      })
      .map(i => ({ id: i.id.slice(4), text: i.text.replace(/\.$/, "") }));
    if (items.length) categories.push({ category: c, items });
  }
  return { categories, skipped };
}

// ---------- Mandatory topic checks (DB01–DB21, ...) ----------

/** Topics whose mandatory checks this review must answer (the focus topic, or every full-review topic that applies). */
export function requiredTopics(r: Pick<ReviewResult, "kinds"> & { facets?: string[] }, opts: { topic?: ReviewTopic; databaseChecks?: boolean } = {}): ReviewTopic[] {
  if (opts.databaseChecks === false) return [];
  return mandatoryTopics(Object.keys(r.kinds), opts.topic, r.facets ?? []);
}

/** Whether a review result must carry the mandatory database checks. */
export function needsDatabaseChecks(r: Pick<ReviewResult, "kinds">, enabled = true): boolean {
  return requiredTopics(r, { databaseChecks: enabled }).some(t => t.id === "database");
}

/** Every check of a topic with the rule hits found in this scope. */
export function topicCheckStatus(topic: ReviewTopic, r: Pick<ReviewResult, "findings">) {
  const counts = new Map<string, number>();
  for (const f of r.findings) counts.set(f.ruleId, (counts.get(f.ruleId) ?? 0) + 1);
  return topic.checks.map(c => ({
    id: c.id,
    text: c.text,
    verify: c.verify,
    hits: Object.fromEntries(c.rules.filter(id => counts.has(id)).map(id => [id, counts.get(id)!])) as Record<string, number>
  }));
}

/** Database checks with their rule hits (kept for callers that only need DB01–DB21). */
export function databaseCheckStatus(r: Pick<ReviewResult, "findings">) {
  return topicCheckStatus(TOPICS.find(t => t.id === "database")!, r);
}

function renderTopicChecks(topic: ReviewTopic, r: ReviewResult): string[] {
  const first = topic.checks[0]?.id ?? "";
  const last = topic.checks[topic.checks.length - 1]?.id ?? "";
  const out = [
    `## ${topic.icon} Mandatory ${topic.label.toLowerCase()} (${topic.checks.length}) — check every one`,
    "",
    `Highest priority. Rule hits are only candidates: read the code in scope for each check, report every violation as a finding, then pass \`mandatoryChecks\` with a verdict for ALL ids ${first}–${last} (pass | issue | not-applicable) to format_review_report. The report is refused while any id is missing.`,
    ""
  ];
  for (const c of topicCheckStatus(topic, r)) {
    const hits = Object.entries(c.hits);
    const n = hits.reduce((a, [, x]) => a + x, 0);
    const flag = n ? `🔎 ${n} rule hit${n > 1 ? "s" : ""} (${hits.map(([id, x]) => `${id} ×${x}`).join(", ")})` : "no rule hit";
    out.push(`- **${c.id}** ${c.text}. ${flag}. Verify: ${c.verify}`);
  }
  out.push("");
  return out;
}

// ---------- Renderers ----------

function contextLine(r: ReviewResult, project?: ProjectSummary): string {
  const fe = r.frontend;
  const parts = [
    project ? `**Project:** ${project.edition}${project.version ? ` ${project.version}` : ""}${project.php ? ` · PHP ${project.php}` : ""}` : "",
    `**Frontend:** ${fe.projectStack}${fe.hyvaVersion ? ` (Hyvä ${fe.hyvaVersion})` : ""}${fe.themes.length ? ` · themes: ${fe.themes.map(t => `${t.code}=${t.stack}`).join(", ")}` : ""}`,
    `**MSI:** ${fe.msiInstalled ? "installed" : "not detected"}`
  ].filter(Boolean);
  return parts.join(" · ");
}

export interface EvidenceOptions {
  maxRows: number;
  checklist: boolean;
  /** List the mandatory checks (default true whenever PHP/PHTML/XML is in scope). */
  databaseChecks?: boolean;
  /** Focused review: only this topic's findings, checklist and mandatory checks. */
  topic?: ReviewTopic;
  project?: ProjectSummary;
  note: string;
}

export function renderEvidence(r: ReviewResult, opts: EvidenceOptions): string {
  const out: string[] = ["# Automated Review Evidence", "", `**Scope:** ${r.scope}`, contextLine(r, opts.project)];
  if (opts.topic) out.push(`**Focus:** ${opts.topic.title} only (topic \`${opts.topic.id}\`). Findings and checks of other areas are left out; title the report and its scope accordingly and mark unrelated assessment metrics not-assessed.`);
  const kinds = Object.entries(r.kinds).map(([k, n]) => `${k} ${n}`).join(" · ");
  out.push(`**Files:** ${kinds || "none"}${r.facets.length ? ` · **Contains:** ${r.facets.join(", ")}` : ""}`);
  if (r.runnerResults.length) out.push(`**External analyzers:** ${r.runnerResults.map(x => `${x.tool} ${x.status === "ok" ? `✓ ${x.findings.length}` : `— ${x.status}`}`).join(" · ")}`);
  out.push("");

  const groups = groupFindings(r.findings);
  const shown = groups.slice(0, opts.maxRows);
  const totals = Object.entries(
    r.findings.reduce<Record<string, number>>((acc, f) => ((acc[f.severity] = (acc[f.severity] ?? 0) + 1), acc), {})
  )
    .sort((a, b) => SEVERITY_RANK[a[0]] - SEVERITY_RANK[b[0]])
    .map(([s, n]) => `${SEVERITY_ICON[s]} ${s} ${n}`)
    .join(" · ");
  out.push(`## Candidate findings (${r.findings.length} hits in ${groups.length} groups${totals ? `: ${totals}` : ""})`, "");
  if (shown.length) {
    out.push("| # | Sev | Where | Rule · Finding | Evidence |", "|---|-----|-------|----------------|----------|");
    shown.forEach((g, i) => {
      const src = g.source !== "built-in" ? `[${g.source}] ` : "";
      const title = `${src}\`${g.ruleId}\` ${g.title}${g.verify ? " (verify)" : ""}${g.count > g.lines.length ? ` ×${g.count}` : ""}`;
      const ev = g.evidence ? `\`${g.evidence.replace(/`/g, "'").slice(0, 110)}\`` : "";
      out.push(`| ${i + 1} | ${SEVERITY_ICON[g.severity]} | \`${g.file}:${lineList(g.lines)}\` | ${cell(title)} | ${cell(ev)} |`);
    });
    out.push("");
  } else out.push("_No candidate findings from rules or analyzers._", "");
  if (groups.length > shown.length) out.push(`> ${groups.length - shown.length} lower-severity group(s) not shown; raise maxFindings or narrow the path.`, "");

  // Impact / fix once per built-in rule shown, instead of on every row.
  const seen = new Map<string, ReviewFinding>();
  for (const g of shown) {
    if (g.source !== "built-in" || seen.has(g.ruleId)) continue;
    const f = r.findings.find(x => x.ruleId === g.ruleId);
    if (f) seen.set(g.ruleId, f);
  }
  if (seen.size) {
    out.push("### Rule impact → fix", "");
    for (const [id, f] of seen) out.push(`- \`${id}\`: ${f.explanation} → ${f.recommendation}`);
    out.push("");
  }

  for (const t of requiredTopics(r, opts)) out.push(...renderTopicChecks(t, r));

  if (opts.checklist) {
    const rc = relevantAiChecks(r, opts.topic);
    if (rc.categories.length) {
      const n = rc.categories.reduce((a, c) => a + c.items.length, 0);
      out.push(
        `## AI-guided checks for this scope (${n})`,
        "",
        "Rule- and tool-covered checks already ran above. Verify these by reading the code that the findings point to; do not call `get_review_checklist` again unless you need the full list.",
        ""
      );
      for (const { category, items } of rc.categories) out.push(`- **${category.id} ${category.title}:** ${items.map(i => `${i.id} ${i.text}`).join(" · ")}`);
      out.push("");
    }
    for (const s of rc.skipped) out.push(`> Skipped ${s}.`);
  }

  for (const x of r.runnerResults) if (x.status !== "ok") out.push(`> ${x.tool}: ${x.message}`);
  for (const n of r.notes) out.push(`> ${n}`);
  out.push(`> ${opts.note}`, "");
  return out.join("\n");
}

export function jsonEvidence(r: ReviewResult, opts: EvidenceOptions) {
  const groups = groupFindings(r.findings);
  const shown = groups.slice(0, opts.maxRows);
  const rules: Record<string, { impact: string; fix: string }> = {};
  for (const g of shown) {
    if (g.source !== "built-in" || rules[g.ruleId]) continue;
    const f = r.findings.find(x => x.ruleId === g.ruleId);
    if (f) rules[g.ruleId] = { impact: f.explanation, fix: f.recommendation };
  }
  const rc = opts.checklist ? relevantAiChecks(r, opts.topic) : undefined;
  return {
    scope: r.scope,
    project: opts.project,
    frontend: { stack: r.frontend.projectStack, hyvaVersion: r.frontend.hyvaVersion, msi: r.frontend.msiInstalled, themes: r.frontend.themes.map(t => `${t.code}=${t.stack}`) },
    kinds: r.kinds,
    contains: r.facets,
    findings: shown.map(g => ({ sev: g.severity, rule: g.ruleId, src: g.source, file: g.file, lines: g.lines, title: g.title, evidence: g.evidence || undefined, verify: g.verify || undefined })),
    totalFindings: r.findings.length,
    hiddenGroups: groups.length - shown.length,
    rules,
    runners: r.runnerResults.map(x => ({ tool: x.tool, status: x.status, findings: x.findings.length, ...(x.status === "ok" ? {} : { message: x.message }) })),
    focus: opts.topic ? { topic: opts.topic.id, title: opts.topic.title, note: "Only this topic was reviewed." } : undefined,
    mandatoryChecks: requiredTopics(r, opts).map(t => ({
      topic: t.id,
      label: t.label,
      instruction: "Check every id; pass mandatoryChecks with a verdict for all of them to format_review_report.",
      checks: topicCheckStatus(t, r)
    })),
    aiChecks: rc?.categories.map(c => ({ category: `${c.category.id} ${c.category.title}`, items: c.items.map(i => `${i.id} ${i.text}`) })),
    skippedCategories: rc?.skipped,
    notes: [...r.notes, opts.note]
  };
}
