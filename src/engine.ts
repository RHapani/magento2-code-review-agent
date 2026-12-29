/**
 * Review engine: discovers files, dispatches them to the right analyzer, runs
 * cross-file project checks and optional external runners, filters to changed
 * lines for Git diff reviews, and summarises checklist coverage.
 */
import fs from "node:fs/promises";
import path from "node:path";
import type { AppConfig } from "./core/config.js";
import { ClassResolver } from "./core/classes.js";
import { fileKind, MAGENTO_ROOT_SCOPE, walk } from "./core/files.js";
import { detectFrontend, fileFrontend, type FrontendProfile } from "./core/frontend.js";
import { changedFiles, inChangedRanges, isGitRepo, type ChangedFile } from "./core/git.js";
import { exists, resolveProjectPath } from "./core/project.js";
import { runRunner, type RunnerName, type RunnerResult } from "./core/runners.js";
import { analyzeComposer, analyzeInfra } from "./analyzers/project-files.js";
import { analyzeGraphql } from "./analyzers/graphql.js";
import { analyzeJs } from "./analyzers/javascript.js";
import { analyzePhp } from "./analyzers/php-heuristics.js";
import { projectChecks } from "./analyzers/project.js";
import { analyzeStyles } from "./analyzers/styles.js";
import { analyzeEmailTemplate, analyzeTemplate } from "./analyzers/templates.js";
import type { FileContext, FileKind, ReviewFinding } from "./analyzers/types.js";
import { analyzeXml, type XmlFacts } from "./analyzers/xml/magento-xml.js";
import { categoriesForKinds, ruleToItems, type ChecklistCategory } from "./checklist/catalog.js";

/** Files whose contents are never read or returned. */
export const NEVER_READ = /(^|\/)(app\/etc\/env\.php|auth\.json|\.env(\.[\w.-]+)?|[\w.-]*\.(pem|key|p12|pfx))$/;

/** File kinds a runner needs in scope; runners with none of them are skipped instantly. */
const RUNNER_KINDS: Partial<Record<RunnerName, FileKind[]>> = {
  phpcs: ["php", "phtml"],
  phpstan: ["php"],
  phpmd: ["php"],
  "php-lint": ["php", "phtml"],
  eslint: ["js", "requirejs-config"],
  stylelint: ["less", "css"],
  xmllint: ["xml"]
};

/** Runners used by default for a module / directory / diff review (fast, file-scoped; composer-audit is project-wide). */
export const DEFAULT_SCOPED_RUNNERS: RunnerName[] = ["phpcs", "phpstan", "phpmd", "eslint", "stylelint", "php-lint", "xmllint"];

export interface ReviewOptions {
  paths: string[];
  diff?: { base?: string; staged?: boolean; includeUntracked?: boolean; onlyChangedLines?: boolean };
  runners?: RunnerName[];
  maxFiles?: number;
  includeVendor?: boolean;
  projectChecks?: boolean;
  phpstanLevel?: number;
}

export interface ReviewResult {
  scope: string;
  files: string[];
  kinds: Partial<Record<FileKind, number>>;
  frontend: FrontendProfile;
  findings: ReviewFinding[];
  runnerResults: RunnerResult[];
  notes: string[];
  truncated: boolean;
  changed?: ChangedFile[];
  preExistingInChangedFiles?: number;
  /** What the scope contains (cron, api, layout, checkout, hyva-frontend, ...); selects the relevant AI-guided checks. */
  facets: string[];
}

const PATH_FACETS: Array<[string, RegExp]> = [
  ["cron", /(^|\/)(etc\/crontab\.xml|Cron\/)/],
  ["queue", /(^|\/)etc\/(queue[\w_]*|communication)\.xml$|\/(Consumer|MessageQueue)\//],
  ["api", /(^|\/)etc\/webapi\.xml$|\/Api\//],
  ["graphql", /\.graphqls$|\/Model\/Resolver\//],
  ["layout", /\/layout\/[^/]+\.xml$|\/page_layout\//],
  ["ui", /\/ui_component\/|\/web\/template\/.+\.html$/],
  ["db-schema", /(^|\/)etc\/db_schema\.xml$|\/Setup\//],
  ["indexer", /(^|\/)etc\/(indexer|mview)\.xml$/],
  ["admin", /\/adminhtml\/|(^|\/)etc\/(acl|adminhtml\/system)\.xml$/],
  ["theme", /^app\/design\//]
];
const SOURCE_FACETS: Array<[string, RegExp]> = [
  ["catalog", /Magento\\Catalog\\|ProductRepositoryInterface|\bcatalog_(product|category)|[pP]roductCollectionFactory|[cC]ategoryCollectionFactory/],
  ["msi", /Magento\\Inventory|StockRegistryInterface|SourceItem|Salable|CatalogInventory/],
  ["checkout", /Magento\\(Quote|Checkout)\\|\bquote_|\bcart\b/i],
  ["customer", /Magento\\Customer\\/],
  ["sales", /Magento\\Sales\\|OrderRepositoryInterface/],
  ["api", /\bResolverInterface\b|GraphQl\\Query\\Resolver/],
  ["integration", /\\(Curl|ClientInterface|Client\\Curl)\b|GuzzleHttp|curl_init|webhook|api[_-]?key/i]
];

export async function isMagentoRoot(root: string): Promise<boolean> {
  return (await exists(path.join(root, "app", "etc", "di.xml"))) || (await exists(path.join(root, "bin", "magento"))) || (await exists(path.join(root, "app", "bootstrap.php")));
}

async function collectFiles(config: AppConfig, paths: string[], maxFiles: number, includeVendor: boolean): Promise<{ files: string[]; truncated: boolean }> {
  const root = config.projectRoot;
  const set = new Set<string>();
  let truncated = false;
  const magento = await isMagentoRoot(root);
  for (const p of paths.length ? paths : ["."]) {
    const abs = resolveProjectPath(config, p);
    const rel = path.relative(root, abs).split(path.sep).join("/") || ".";
    let st;
    try {
      st = await fs.stat(abs);
    } catch {
      throw new Error(`Path not found: ${p}`);
    }
    const starts = st.isDirectory() && rel === "." && magento ? MAGENTO_ROOT_SCOPE : [rel];
    for (const s of starts) {
      const sAbs = path.join(root, s);
      let sst;
      try {
        sst = await fs.stat(sAbs);
      } catch {
        continue;
      }
      if (sst.isFile()) {
        if (fileKind(s)) set.add(s);
        continue;
      }
      const res = await walk(root, s, { maxFiles: maxFiles - set.size, includeVendor: includeVendor || s.startsWith("vendor/") });
      res.files.forEach(f => set.add(f));
      if (res.truncated) truncated = true;
    }
  }
  return { files: [...set].sort(), truncated };
}

function analyzeOne(source: string, ctx: FileContext, extra: { root: string; lock: string | null | undefined; isRootComposer: boolean }): { findings: ReviewFinding[]; facts?: XmlFacts } {
  switch (ctx.kind) {
    case "php":
      if (/(^|\/)app\/etc\/config\.php$/.test(ctx.path)) return { findings: analyzeInfra(source, { ...ctx, kind: "other" }) };
      return { findings: analyzePhp(source, ctx) };
    case "phtml":
    case "html":
      return { findings: analyzeTemplate(source, ctx) };
    case "email":
      return { findings: analyzeEmailTemplate(source, ctx) };
    case "xml": {
      const r = analyzeXml(source, ctx);
      return { findings: r.findings, facts: r.facts };
    }
    case "js":
    case "requirejs-config":
      return { findings: analyzeJs(source, ctx) };
    case "less":
    case "css":
      return { findings: analyzeStyles(source, ctx) };
    case "graphqls":
      return { findings: analyzeGraphql(source, ctx) };
    case "composer":
      return { findings: analyzeComposer(source, ctx, { isRoot: extra.isRootComposer, lock: extra.isRootComposer ? extra.lock : undefined }) };
    case "json":
      return { findings: [] };
    default:
      return { findings: analyzeInfra(source, ctx) };
  }
}

export async function runReview(config: AppConfig, opts: ReviewOptions): Promise<ReviewResult> {
  const root = config.projectRoot;
  const notes: string[] = [];
  const maxFiles = opts.maxFiles ?? 3000;
  let files: string[];
  let truncated = false;
  let changed: ChangedFile[] | undefined;

  if (opts.diff) {
    if (!(await isGitRepo(root))) throw new Error(`Project root ${root} is not a Git repository.`);
    changed = await changedFiles(root, opts.diff);
    const prefixes = (opts.paths.length ? opts.paths : ["."]).map(p => path.relative(root, resolveProjectPath(config, p)).split(path.sep).join("/"));
    changed = changed.filter(c => fileKind(c.path) && prefixes.some(p => p === "" || c.path === p || c.path.startsWith(p + "/")));
    files = changed.map(c => c.path);
    if (files.length > maxFiles) {
      files = files.slice(0, maxFiles);
      truncated = true;
    }
  } else {
    const r = await collectFiles(config, opts.paths, maxFiles, Boolean(opts.includeVendor));
    files = r.files;
    truncated = r.truncated;
  }

  const frontend = await detectFrontend(root);
  const kinds: Partial<Record<FileKind, number>> = {};
  const findings: ReviewFinding[] = [];
  const xmlFacts = new Map<string, XmlFacts>();
  const sources = new Map<string, string>();
  const lock = await fs.readFile(path.join(root, "composer.lock"), "utf8").catch(() => null);
  let skippedLarge = 0;
  let skippedSecret = 0;
  const reviewed: string[] = [];
  const facets = new Set<string>();

  for (const rel of files) {
    if (NEVER_READ.test(rel)) {
      skippedSecret++;
      continue;
    }
    const kind = fileKind(rel);
    if (!kind) continue;
    const abs = path.join(root, rel);
    let st;
    try {
      st = await fs.stat(abs);
    } catch {
      continue;
    }
    if (!st.isFile()) continue;
    if (st.size > config.maxFileBytes) {
      skippedLarge++;
      continue;
    }
    const source = await fs.readFile(abs, "utf8");
    reviewed.push(rel);
    kinds[kind] = (kinds[kind] ?? 0) + 1;
    const ctx: FileContext = {
      path: rel,
      kind,
      frontend: ["phtml", "html", "js", "requirejs-config", "less", "css"].includes(kind) ? fileFrontend(rel, source, frontend) : undefined,
      msiInstalled: frontend.msiInstalled,
      hyvaInstalled: frontend.hyvaInstalled
    };
    const r = analyzeOne(source, ctx, { root, lock, isRootComposer: rel === "composer.json" && (await isMagentoRoot(root)) });
    for (const f of r.findings) findings.push({ ...f, file: f.file ?? rel });
    if (r.facts) xmlFacts.set(rel, r.facts);
    if (["php", "xml", "graphqls", "phtml"].includes(kind)) sources.set(rel, source);
    for (const [name, re] of PATH_FACETS) if (re.test(rel)) facets.add(name);
    if (kind === "php" || kind === "xml" || kind === "phtml") for (const [name, re] of SOURCE_FACETS) if (!facets.has(name) && re.test(source)) facets.add(name);
    if (ctx.frontend && ctx.frontend !== "unknown" && /\/view\/(frontend|base)\/|^app\/design\/frontend\//.test(rel)) facets.add(`${ctx.frontend}-frontend`);
  }
  if (skippedLarge) notes.push(`${skippedLarge} file(s) above MAGENTO_MAX_FILE_BYTES were skipped.`);
  if (skippedSecret) notes.push(`${skippedSecret} secrets file(s) (env.php, auth.json, .env, keys) were not read.`);
  if (truncated) notes.push(`File limit reached (${maxFiles}); narrow the path for a complete review.`);

  if (opts.projectChecks !== false) {
    const resolver = new ClassResolver(root);
    const pc = await projectChecks({ root, resolver, scope: new Set(reviewed), xmlFacts, sources, wholeProject: !opts.diff && (opts.paths.length ? opts.paths : ["."]).some(p => resolveProjectPath(config, p) === path.resolve(root)) });
    findings.push(...pc.findings);
    notes.push(...pc.notes);
  }

  const runnerResults: RunnerResult[] = [];
  if (opts.runners?.length) {
    const targets = opts.diff ? reviewed : (opts.paths.length ? opts.paths : ["."]).map(p => path.relative(root, resolveProjectPath(config, p)) || ".");
    const runnerTargets = targets.length === 1 && targets[0] === "." && (await isMagentoRoot(root)) ? ["app/code", "app/design"].filter(Boolean) : targets;
    // External tools are independent processes: run them all at once.
    const settled = await Promise.all(
      [...new Set(opts.runners)].map(async tool => {
        const needs = RUNNER_KINDS[tool];
        if (needs && !needs.some(k => kinds[k])) return { tool, status: "skipped", message: `No ${needs.join("/")} files in scope.`, findings: [] } satisfies RunnerResult;
        const kindTargets = tool === "eslint" ? runnerTargets.filter(t => !/\.(php|phtml|xml|less|css)$/.test(t)) : runnerTargets;
        return runRunner(tool, root, kindTargets, reviewed, { phpstanLevel: opts.phpstanLevel });
      })
    );
    for (const r of settled) {
      runnerResults.push(r);
      findings.push(...r.findings);
    }
  }

  let preExisting = 0;
  let result = findings;
  if (opts.diff && changed && opts.diff.onlyChangedLines !== false) {
    const byPath = new Map(changed.map(c => [c.path, c]));
    result = [];
    for (const f of findings) {
      const c = f.file ? byPath.get(f.file) : undefined;
      if (!c) {
        // Cross-file finding attached to an unchanged file: keep only security-critical ones.
        if (f.severity === "critical") result.push(f);
        else preExisting++;
        continue;
      }
      if (c.status === "added" || c.status === "untracked" || inChangedRanges(f.line, c.ranges)) result.push({ ...f, introducedByChange: true });
      else preExisting++;
    }
    if (preExisting) notes.push(`${preExisting} pre-existing finding(s) on unchanged lines of the changed files were hidden (set onlyChangedLines=false to include them).`);
  }

  const scope = opts.diff ? `Git diff${opts.diff.base ? ` against ${opts.diff.base}` : opts.diff.staged ? " (staged)" : " (working tree)"}: ${reviewed.length} changed file(s)` : `${(opts.paths.length ? opts.paths : ["."]).join(", ")}: ${reviewed.length} file(s)`;
  return { scope, files: reviewed, kinds, frontend, findings: result, runnerResults, notes, truncated, changed, preExistingInChangedFiles: preExisting, facets: [...facets].sort() };
}

/** Checklist categories relevant to the reviewed file kinds, with rule hit counts. */
export function coverageFor(result: ReviewResult): Array<{ category: ChecklistCategory; findings: number; aiItems: number; ruleItems: number; toolItems: number }> {
  const kinds = new Set(Object.keys(result.kinds) as FileKind[]);
  if (kinds.has("php") || kinds.has("xml")) kinds.add("php");
  const r2i = ruleToItems();
  const counts = new Map<string, number>();
  for (const f of result.findings) for (const item of r2i.get(f.ruleId) ?? []) counts.set(item.slice(0, 3), (counts.get(item.slice(0, 3)) ?? 0) + 1);
  return categoriesForKinds(kinds).map(category => ({
    category,
    findings: counts.get(category.id) ?? 0,
    aiItems: category.items.filter(i => i.mode === "ai").length,
    ruleItems: category.items.filter(i => i.mode === "automated").length,
    toolItems: category.items.filter(i => i.tools.length > 0).length
  }));
}
