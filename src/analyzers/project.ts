/**
 * Cross-file checks that need the whole project: class/method resolution for XML
 * references, plugin interceptability, preference conflicts, duplicate routes /
 * observers / Web API routes, ACL references, db_schema whitelist, module
 * registration and dependencies, templates/JS components, RequireJS conflicts,
 * theme inheritance and overrides, and secrets tracked in Git.
 */
import fs from "node:fs/promises";
import path from "node:path";
import { ClassResolver } from "../core/classes.js";
import { isGitRepo, isTracked } from "../core/git.js";
import { exists } from "../core/project.js";
import { parseRequireJsConfig } from "./javascript.js";
import { graphqlResolvers } from "./graphql.js";
import { ProjectIndex } from "../intelligence/project-index.js";
import { makeFinding, ruleMap, type ReviewFinding } from "./types.js";
import { analyzeXml, XML_RULES, xmlTypeOf, type XmlFacts } from "./xml/magento-xml.js";

const R = ruleMap([
  { id: "XREF.CLASS_NOT_FOUND", category: "di", severity: "high", confidence: "high", title: "Referenced class does not exist", explanation: "Magento throws 'Class does not exist' at runtime/di:compile.", recommendation: "Fix the class name/namespace or add the missing class/module dependency.", kinds: ["xml", "graphqls"] },
  { id: "XREF.METHOD_NOT_FOUND", category: "di", severity: "high", confidence: "high", title: "Referenced method does not exist", explanation: "The configured callback (cron/web API/consumer/handler) fails at runtime.", recommendation: "Point the configuration to an existing public method.", kinds: ["xml"] },
  { id: "XREF.NOT_INSTANTIABLE", category: "di", severity: "high", confidence: "high", title: "Interface/abstract class configured where a concrete class is required", explanation: "The ObjectManager cannot instantiate it.", recommendation: "Reference a concrete class (or add a preference for the interface).", kinds: ["xml"] },
  { id: "OBSERVER.NOT_OBSERVER_INTERFACE", category: "events", severity: "high", confidence: "high", title: "Observer instance does not implement ObserverInterface", explanation: "Magento throws when dispatching the event to this observer.", recommendation: "Implement Magento\\Framework\\Event\\ObserverInterface.", kinds: ["xml"] },
  { id: "PLUGIN.TARGET_FINAL", category: "plugins", severity: "critical", confidence: "high", title: "Plugin declared on a final class", explanation: "Interceptors cannot extend final classes; di:compile fails.", recommendation: "Plug into the interface or a non-final collaborator instead.", kinds: ["xml"] },
  { id: "PLUGIN.METHOD_TARGET_MISSING", category: "plugins", severity: "high", confidence: "high", title: "Plugin method intercepts a method that does not exist on the target", explanation: "The plugin never runs (typo or wrong target).", recommendation: "Match the target's public method name (before/after/around + MethodName).", kinds: ["php", "xml"] },
  { id: "PLUGIN.METHOD_NOT_INTERCEPTABLE", category: "plugins", severity: "high", confidence: "high", title: "Plugin targets a final/static/non-public method or constructor", explanation: "Plugins only work on public, non-final, non-static instance methods (not __construct).", recommendation: "Intercept a public method, use a preference, or an observer.", kinds: ["php", "xml"] },
  { id: "PLUGIN.NO_METHODS", category: "plugins", severity: "medium", confidence: "high", title: "Plugin class has no before/after/around methods", explanation: "The plugin is registered but does nothing.", recommendation: "Add the interceptor methods or remove the plugin.", kinds: ["php", "xml"] },
  { id: "PLUGIN.NOT_PUBLIC", category: "plugins", severity: "medium", confidence: "high", title: "Plugin interceptor method is not public", explanation: "Non-public interceptor methods are ignored.", recommendation: "Make before/after/around methods public.", kinds: ["php"] },
  { id: "PLUGIN.SORT_ORDER_CONFLICT", category: "plugins", severity: "low", confidence: "medium", title: "Plugins from different modules share the same sortOrder on one target", explanation: "Relative order is then decided by module load order and may change.", recommendation: "Use distinct sortOrder values.", manual: true, kinds: ["xml"] },
  { id: "PLUGIN.NAME_OVERRIDE", category: "plugins", severity: "medium", confidence: "medium", title: "Plugin name reused by another module on the same target", explanation: "The later module silently replaces the earlier plugin definition.", recommendation: "Use a unique, vendor-prefixed plugin name unless overriding on purpose.", manual: true, kinds: ["xml"] },
  { id: "DI.PREFERENCE_CONFLICT", category: "di", severity: "high", confidence: "high", title: "Conflicting preferences for the same type", explanation: "Only one preference wins (module load order); the other module silently breaks.", recommendation: "Keep a single preference or replace one with plugins.", kinds: ["xml"] },
  { id: "DI.PREFERENCE_TYPE_MISMATCH", category: "di", severity: "high", confidence: "high", title: "Preference type does not implement/extend the preferred type", explanation: "Type errors occur wherever the dependency is injected.", recommendation: "Make the implementation implement the interface (or extend the class).", kinds: ["xml"] },
  { id: "ROUTE.FRONTNAME_CONFLICT", category: "routing", severity: "high", confidence: "high", title: "frontName used by more than one route", explanation: "Controllers from one module become unreachable.", recommendation: "Use a unique frontName, or add your module to the existing route with before/after.", kinds: ["xml"] },
  { id: "EVT.OBSERVER_NAME_CONFLICT", category: "events", severity: "medium", confidence: "medium", title: "Observer name reused for the same event in another module", explanation: "The later declaration overrides the earlier observer.", recommendation: "Use unique, vendor-prefixed observer names unless overriding deliberately.", manual: true, kinds: ["xml"] },
  { id: "WEBAPI.ROUTE_CONFLICT", category: "api", severity: "high", confidence: "high", title: "Same Web API route declared by several modules", explanation: "One definition silently overrides the other.", recommendation: "Use unique URLs or remove the duplicate.", kinds: ["xml"] },
  { id: "ACL.UNDEFINED_RESOURCE", category: "security", severity: "medium", confidence: "medium", title: "ACL resource referenced but not defined in any acl.xml", explanation: "Undefined resources deny everyone (or are unassignable in roles).", recommendation: "Define the resource in etc/acl.xml.", kinds: ["xml", "php"] },
  { id: "DB.WHITELIST_MISSING", category: "database", severity: "medium", confidence: "high", title: "db_schema.xml without db_schema_whitelist.json", explanation: "Without the whitelist, removed columns/tables are not dropped and upgrades are unsafe.", recommendation: "Run bin/magento setup:db-declaration:generate-whitelist --module-name=Vendor_Module.", kinds: ["xml"] },
  { id: "DB.WHITELIST_OUTDATED", category: "database", severity: "medium", confidence: "high", title: "db_schema.xml element missing from db_schema_whitelist.json", explanation: "Future removals of this element won't be applied.", recommendation: "Regenerate the whitelist.", kinds: ["xml"] },
  { id: "MODULE.REGISTRATION_MISMATCH", category: "module", severity: "high", confidence: "high", title: "Module name mismatch between registration.php, module.xml and directory", explanation: "Magento registers a different module than the one configured.", recommendation: "Use the same Vendor_Module name in registration.php, etc/module.xml and the directory path.", kinds: ["php", "xml"] },
  { id: "MODULE.MISSING_FILES", category: "module", severity: "high", confidence: "high", title: "Module missing registration.php or etc/module.xml", explanation: "The module will not be registered/enabled.", recommendation: "Add both registration.php and etc/module.xml.", kinds: ["php", "xml"] },
  { id: "MODULE.UNDECLARED_DEPENDENCY", category: "module", severity: "low", confidence: "medium", title: "Module uses other Magento modules without declaring them", explanation: "Undeclared dependencies break load order (sequence) and Composer installs.", recommendation: "Add the modules to <sequence> and composer.json require.", manual: true, kinds: ["xml", "composer"] },
  { id: "MODULE.NO_COMPOSER", category: "composer", severity: "low", confidence: "high", title: "Module without composer.json", explanation: "Dependencies and PHP/Magento compatibility are undocumented.", recommendation: "Add a composer.json with type magento2-module, autoload and requirements.", kinds: ["composer"] },
  { id: "MODULE.NO_TESTS", category: "testing", severity: "low", confidence: "high", title: "Module with business logic but no tests", explanation: "Regressions in models/plugins/observers/controllers go unnoticed.", recommendation: "Add PHPUnit unit tests (Test/Unit) and integration/API tests for critical flows.", kinds: ["php"] },
  { id: "LAYOUT.TEMPLATE_NOT_FOUND", category: "layout", severity: "medium", confidence: "high", title: "Layout references a template that does not exist", explanation: "The block renders nothing and logs an error.", recommendation: "Fix the Vendor_Module::path.phtml reference or add the template.", kinds: ["xml"] },
  { id: "UI.JS_COMPONENT_NOT_FOUND", category: "frontend", severity: "medium", confidence: "high", title: "JS component path does not exist", explanation: "RequireJS fails to load the component (404) and the UI breaks.", recommendation: "Fix the Vendor_Module/js/... path or add the file under view/<area>/web/js.", kinds: ["xml", "requirejs-config"] },
  { id: "RJS.MAP_CONFLICT", category: "requirejs", severity: "medium", confidence: "high", title: "Same RequireJS alias mapped by several modules/themes", explanation: "Only one mapping wins; the other module's override is silently lost.", recommendation: "Use mixins or a single mapping; coordinate overrides.", kinds: ["requirejs-config"] },
  { id: "THEME.PARENT_NOT_FOUND", category: "frontend", severity: "high", confidence: "medium", title: "Theme parent not found", explanation: "Theme fallback breaks and static deploy fails.", recommendation: "Fix <parent> in theme.xml or install the parent theme.", kinds: ["xml"] },
  { id: "THEME.CORE_TEMPLATE_OVERRIDE", category: "frontend", severity: "low", confidence: "high", title: "Theme overrides core module templates", explanation: "Overridden templates miss security/bug fixes from Magento upgrades.", recommendation: "Prefer layout/ViewModel changes; diff overrides against core on every upgrade.", manual: true, kinds: ["phtml"] },
  { id: "THEME.IDENTICAL_OVERRIDE", category: "frontend", severity: "low", confidence: "high", title: "Template override identical to the original", explanation: "The copy adds maintenance cost and freezes the template at an old version.", recommendation: "Delete the override to inherit the original.", kinds: ["phtml"] },
  { id: "QUEUE.TOPIC_UNDECLARED", category: "queue", severity: "low", confidence: "low", title: "Queue topic not declared in communication.xml", explanation: "Publishing to an undeclared topic throws at runtime.", recommendation: "Declare the topic in etc/communication.xml.", manual: true, kinds: ["xml"] },
  { id: "SECURITY.SECRET_FILE_TRACKED", category: "security", severity: "critical", confidence: "high", title: "Secrets file tracked in Git", explanation: "env.php / auth.json / .env contain DB credentials, crypt keys or Marketplace keys.", recommendation: "Remove it from the repository (git rm --cached), add it to .gitignore and rotate every secret it contained.", kinds: ["gitignore"] }
]);

export interface ModuleInfo {
  name: string;
  dir: string;
  inAppCode: boolean;
}

/** Discover modules (name → dir) in app/code, vendor (when present) and a module-repo root. */
export async function discoverModules(root: string, includeVendor: boolean): Promise<Map<string, ModuleInfo>> {
  const out = new Map<string, ModuleInfo>();
  const tryDir = async (dir: string, inAppCode: boolean) => {
    try {
      const reg = await fs.readFile(path.join(dir, "registration.php"), "utf8");
      const name = /ComponentRegistrar::MODULE\s*,\s*['"]([A-Za-z0-9]+_[A-Za-z0-9]+)['"]/.exec(reg)?.[1];
      if (name && !out.has(name)) out.set(name, { name, dir, inAppCode });
    } catch {
      /* not a module */
    }
  };
  await tryDir(root, true);
  for (const [base, inApp] of [[path.join(root, "app", "code"), true], ...(includeVendor ? [[path.join(root, "vendor"), false]] : [])] as Array<[string, boolean]>) {
    try {
      for (const v of await fs.readdir(base, { withFileTypes: true })) {
        if (!v.isDirectory()) continue;
        try {
          for (const m of await fs.readdir(path.join(base, v.name), { withFileTypes: true })) if (m.isDirectory()) await tryDir(path.join(base, v.name, m.name), inApp);
        } catch {
          /* ignore */
        }
      }
    } catch {
      /* ignore */
    }
  }
  return out;
}

async function listFiles(dir: string, re: RegExp, out: string[] = [], depth = 0): Promise<string[]> {
  if (depth > 8) return out;
  let entries;
  try {
    entries = await fs.readdir(dir, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const e of entries) {
    const p = path.join(dir, e.name);
    if (e.isDirectory() && !/^(node_modules|Test|\.git)$/.test(e.name)) await listFiles(p, re, out, depth + 1);
    else if (e.isFile() && re.test(p)) out.push(p);
  }
  return out;
}

export interface ProjectInput {
  root: string;
  resolver: ClassResolver;
  /** Files in the review scope (project-relative). */
  scope: Set<string>;
  xmlFacts: Map<string, XmlFacts>;
  sources: Map<string, string>;
  /** The whole project is reviewed: also report clashes between two Composer modules. */
  wholeProject?: boolean;
}

const INDEXED_TYPES = ["di", "events", "routes", "webapi", "acl", "communication"];
/** Facts of unchanged Composer module files, so repeated reviews do not parse vendor/ again. */
const vendorFacts = new Map<string, { stamp: string; facts: XmlFacts }>();

async function readVendorFacts(file: string, rel: string): Promise<XmlFacts> {
  const st = await fs.stat(file);
  const stamp = `${st.size}:${st.mtimeMs}`;
  const hit = vendorFacts.get(file);
  if (hit?.stamp === stamp) return hit.facts;
  const facts = analyzeXml(await fs.readFile(file, "utf8"), { path: rel, kind: "xml" }).facts;
  vendorFacts.set(file, { stamp, facts });
  return facts;
}

export async function projectChecks(input: ProjectInput): Promise<{ findings: ReviewFinding[]; notes: string[] }> {
  const { root, resolver, scope, xmlFacts, sources } = input;
  const out: ReviewFinding[] = [];
  const notes: string[] = [];
  const relOf = (abs: string) => path.relative(root, abs).split(path.sep).join("/");
  const add = (rule: keyof typeof R | string, file: string, line: number, overrides: Partial<ReviewFinding> = {}) => {
    const meta = R[rule] ?? XML_RULES[rule];
    const src = sources.get(file);
    const evidence = src ? (src.split(/\r?\n/)[line - 1] ?? "") : "";
    out.push(makeFinding(meta, line, evidence, { file, ...overrides }));
  };

  await resolver.init();
  if (!resolver.vendorAvailable) notes.push("vendor/ not found: references to Magento core classes were not verified (only custom code).");
  const modules = await discoverModules(root, resolver.vendorAvailable);

  // Composer registers modules in any folder (vendor/x/y/src too), so add what the folder scan missed.
  const enabled = await ProjectIndex.load(root);
  for (const m of enabled.modules) if (!modules.has(m.name)) modules.set(m.name, { ...m, inAppCode: false });
  const enabledNames = new Set(enabled.modules.map(m => m.name));

  // ---------- Project-wide index of XML facts: app/code and enabled Composer modules (for conflicts) ----------
  const index = new Map<string, XmlFacts>(xmlFacts);
  for (const m of modules.values()) {
    if (!m.inAppCode && !enabledNames.has(m.name)) continue;
    for (const f of await listFiles(path.join(m.dir, "etc"), /\.xml$/)) {
      const rel = relOf(f);
      if (index.has(rel)) continue;
      const t = xmlTypeOf(rel);
      if (!INDEXED_TYPES.includes(t)) continue;
      try {
        index.set(rel, m.inAppCode ? analyzeXml(await fs.readFile(f, "utf8"), { path: rel, kind: "xml" }).facts : await readVendorFacts(f, rel));
      } catch {
        /* ignore */
      }
    }
  }
  const moduleOf = (rel: string) => {
    const abs = path.join(root, rel);
    let best: ModuleInfo | undefined;
    for (const m of modules.values()) if (abs.startsWith(m.dir + path.sep) && (!best || m.dir.length > best.dir.length)) best = m;
    return best;
  };
  const virtualTypes = new Set<string>();
  for (const f of index.values()) for (const v of f.virtualTypes) virtualTypes.add(v.replace(/^\\/, ""));

  // ---------- Class / method references ----------
  for (const [file, facts] of xmlFacts) {
    for (const ref of facts.classRefs) {
      if (virtualTypes.has(ref.className)) continue;
      const c = await resolver.find(ref.className);
      if (c === "missing") {
        add("XREF.CLASS_NOT_FOUND", file, ref.line, { title: `${ref.context}: class ${ref.className} not found` });
        continue;
      }
      if (typeof c !== "object") continue;
      if (!ref.allowInterface && (c.kind === "interface" || c.abstract) && /plugin type|observer instance|cron instance|consumer handler|virtualType type|indexer class/.test(ref.context)) {
        add("XREF.NOT_INSTANTIABLE", file, ref.line, { title: `${ref.context}: ${ref.className} is ${c.kind === "interface" ? "an interface" : "abstract"}` });
      }
      if (ref.method) {
        const m = await resolver.findMethod(ref.className, ref.method);
        if (m === "missing") add("XREF.METHOD_NOT_FOUND", file, ref.line, { title: `${ref.context}: ${ref.className}::${ref.method}() not found` });
        else if (typeof m === "object" && m.info.visibility !== "public") add("XREF.METHOD_NOT_FOUND", file, ref.line, { title: `${ref.context}: ${ref.className}::${ref.method}() is ${m.info.visibility}` });
      }
      if (ref.context === "observer instance") {
        const ok = await resolver.isA(ref.className, "Magento\\Framework\\Event\\ObserverInterface");
        if (ok === false) add("OBSERVER.NOT_OBSERVER_INTERFACE", file, ref.line, { title: `Observer ${ref.className} does not implement ObserverInterface` });
      }
    }

    // Plugins
    for (const p of facts.plugins) {
      if (p.disabled || !p.type || !p.target || virtualTypes.has(p.target)) continue;
      const target = await resolver.find(p.target);
      if (target === "missing") {
        add("XREF.CLASS_NOT_FOUND", file, p.line, { title: `Plugin target ${p.target} not found` });
        continue;
      }
      if (typeof target === "object" && target.final) add("PLUGIN.TARGET_FINAL", file, p.line, { title: `Plugin ${p.name} on final class ${p.target}` });
      const plugin = await resolver.find(p.type);
      if (typeof plugin !== "object") continue;
      const interceptors = [...plugin.methods.values()].filter(m => /^(before|after|around)[A-Z_]/.test(m.name));
      const pluginRel = relOf(plugin.file);
      if (interceptors.length === 0) add("PLUGIN.NO_METHODS", file, p.line, { title: `Plugin ${p.type} has no before/after/around methods` });
      for (const m of interceptors) {
        const targetMethod = m.name.replace(/^(before|after|around)/, "");
        const tm = targetMethod.charAt(0).toLowerCase() + targetMethod.slice(1);
        const where = scope.has(pluginRel) ? { file: pluginRel, line: m.line } : { file, line: p.line };
        if (m.visibility !== "public") add("PLUGIN.NOT_PUBLIC", where.file, where.line, { title: `${p.type}::${m.name}() is ${m.visibility}` });
        if (typeof target !== "object") continue;
        if (tm === "__construct" || targetMethod === "Construct") {
          add("PLUGIN.METHOD_NOT_INTERCEPTABLE", where.file, where.line, { title: `${m.name}() targets the constructor of ${p.target}` });
          continue;
        }
        const found = await resolver.findMethod(p.target, tm);
        if (found === "missing") add("PLUGIN.METHOD_TARGET_MISSING", where.file, where.line, { title: `${p.type}::${m.name}() — ${p.target}::${tm}() does not exist` });
        else if (typeof found === "object" && (found.info.final || found.info.static || found.info.visibility !== "public")) {
          const why = found.info.final ? "final" : found.info.static ? "static" : found.info.visibility;
          add("PLUGIN.METHOD_NOT_INTERCEPTABLE", where.file, where.line, { title: `${p.type}::${m.name}() — ${p.target}::${tm}() is ${why}` });
        }
      }
    }

    // Preferences: type must implement/extend "for"
    for (const pref of facts.preferences) {
      if (virtualTypes.has(pref.type)) continue;
      const ok = await resolver.isA(pref.type, pref.for);
      if (ok === false) add("DI.PREFERENCE_TYPE_MISMATCH", file, pref.line, { title: `${pref.type} does not implement/extend ${pref.for}` });
    }

    // Templates & JS components
    for (const t of facts.templates) {
      const m = /^([A-Za-z0-9]+_[A-Za-z0-9]+)::(.+)$/.exec(t.template);
      if (!m) continue;
      const mod = modules.get(m[1]);
      if (!mod) continue;
      const area = /\/view\/adminhtml\/|\/adminhtml\//.test(file) ? "adminhtml" : "frontend";
      const candidates = [area, "base"].map(a => path.join(mod.dir, "view", a, "templates", m[2]));
      const themeOverride = /^app\/design\//.test(file);
      let found = false;
      for (const c of candidates) if (await exists(c)) found = true;
      if (!found && !themeOverride) add("LAYOUT.TEMPLATE_NOT_FOUND", file, t.line, { title: `Template ${t.template} not found in ${m[1]}` });
    }
    for (const j of facts.jsComponents) {
      const m = /^([A-Za-z0-9]+_[A-Za-z0-9]+)\/(.+)$/.exec(j.component);
      if (!m) continue;
      const mod = modules.get(m[1]);
      if (!mod) continue;
      const rel = m[2].endsWith(".js") ? m[2] : `${m[2]}.js`;
      let found = false;
      for (const a of ["frontend", "adminhtml", "base"]) if (await exists(path.join(mod.dir, "view", a, "web", rel))) found = true;
      if (!found) add("UI.JS_COMPONENT_NOT_FOUND", file, j.line, { title: `JS component ${j.component} not found` });
    }

    // Theme parent
    if (facts.type === "theme" && facts.themeParent) {
      const parent = facts.themeParent;
      const local = await exists(path.join(root, "app", "design", "frontend", ...parent.split("/")));
      const known = /^(Magento\/(blank|luma)|Hyva\/(default|reset|default-csp)|Swissup\/breeze-(blank|evolution))$/.test(parent);
      if (!local && !known && resolver.vendorAvailable) {
        let inVendor = false;
        for (const f of await listFiles(path.join(root, "vendor"), /theme\.xml$/).catch(() => [])) {
          if (inVendor) break;
          const reg = await fs.readFile(path.join(path.dirname(f), "registration.php"), "utf8").catch(() => "");
          if (reg.includes(`frontend/${parent}`)) inVendor = true;
        }
        if (!inVendor) add("THEME.PARENT_NOT_FOUND", file, 1, { title: `Parent theme ${parent} not found` });
      }
    }
  }

  // ---------- Graph QL resolvers ----------
  for (const [file, src] of sources) {
    if (!file.endsWith(".graphqls")) continue;
    for (const r of graphqlResolvers(src)) {
      const c = await resolver.find(r.className);
      if (c === "missing") add("XREF.CLASS_NOT_FOUND", file, r.line, { title: `GraphQL resolver ${r.className} not found` });
    }
  }

  // ---------- Conflicts across modules ----------
  const inScope = (f: string) => xmlFacts.has(f);
  const group = <T>(items: Array<{ file: string; area: string; item: T }>, key: (i: T) => string) => {
    const g = new Map<string, Array<{ file: string; area: string; item: T }>>();
    for (const it of items) {
      const k = `${it.area}|${key(it.item)}`;
      if (!g.has(k)) g.set(k, []);
      g.get(k)!.push(it);
    }
    return g;
  };
  // Modules load in app/etc/config.php order: the last one wins a preference, plugin or observer name; the first one wins a route.
  const rank = new Map(enabled.modules.map((m, i) => [m.name, i]));
  const exactOrder = enabled.configPhp?.get("modules") instanceof Map;
  const position = new Map([...index.keys()].map(f => [f, rank.get(moduleOf(f)?.name ?? "") ?? -1]));
  const all = [...index.entries()].sort(([a], [b]) => position.get(a)! - position.get(b)!);
  type Entry<T> = { file: string; area: string; item: T };
  const owner = (f: string) => moduleOf(f)?.name ?? f;
  const isCore = (f: string) => {
    const m = moduleOf(f);
    return Boolean(m && !m.inAppCode && m.name.startsWith("Magento_"));
  };
  const byLoad = <T>(list: Entry<T>[]) => list.filter(l => rank.has(owner(l.file))).sort((x, y) => rank.get(owner(x.file))! - rank.get(owner(y.file))!);
  const at = (l: Entry<{ line: number }>) => `${l.file}:${l.item.line}`;
  const wins = <T>(l: Entry<T> | undefined) => (l ? `. Wins: ${owner(l.file)}${exactOrder ? "" : " (load order estimated, no readable app/etc/config.php)"}` : "");
  /** Entries to report on: those in the review scope, or in a whole-project review one entry for a clash between Composer modules. */
  const reportOn = <T>(list: Entry<T>[]) => {
    const own = list.filter(l => inScope(l.file));
    return own.length || !input.wholeProject ? own : list.filter(l => !isCore(l.file)).slice(-1);
  };

  const prefs = group(all.flatMap(([file, f]) => f.preferences.map(item => ({ file, area: f.area, item }))), p => p.for);
  for (const list of prefs.values()) {
    // Replacing a core default is what preferences are for (DI.PREFERENCE_CORE covers it); a clash needs two other modules.
    const rivals = list.filter(l => !isCore(l.file));
    if (new Set(rivals.map(l => l.item.type)).size < 2 || new Set(rivals.map(l => l.file)).size < 2) continue;
    const core = list.filter(l => isCore(l.file)).map(l => l.item.type);
    const names = rivals.map(l => `${owner(l.file)} → ${l.item.type} (${at(l)})`).join(" vs ");
    for (const l of reportOn(rivals)) add("DI.PREFERENCE_CONFLICT", l.file, l.item.line, { title: `Preference for ${l.item.for} conflicts: ${names}${core.length ? `. Magento default: ${core.join(", ")}` : ""}${wins(byLoad(rivals).at(-1))}` });
  }
  const plugins = group(all.flatMap(([file, f]) => f.plugins.filter(p => !p.disabled).map(item => ({ file, area: f.area, item }))), p => p.target);
  for (const list of plugins.values()) {
    const byName = new Map<string, typeof list>();
    const byOrder = new Map<number, typeof list>();
    for (const l of list) {
      byName.set(l.item.name, [...(byName.get(l.item.name) ?? []), l]);
      // Many core plugins share sortOrder 10; only clashes between other modules matter.
      if (l.item.sortOrder !== undefined && !isCore(l.file)) byOrder.set(l.item.sortOrder, [...(byOrder.get(l.item.sortOrder) ?? []), l]);
    }
    for (const same of byName.values()) {
      if (new Set(same.map(l => l.file)).size < 2 || same.every(l => isCore(l.file))) continue;
      const names = same.map(l => `${owner(l.file)} → ${l.item.type ?? "no type"} (${at(l)})`).join(" vs ");
      for (const l of reportOn(same)) add("PLUGIN.NAME_OVERRIDE", l.file, l.item.line, { title: `Plugin name ${l.item.name} on ${l.item.target} is declared by several modules: ${names}${wins(byLoad(same).at(-1))}` });
    }
    for (const same of byOrder.values()) {
      if (new Set(same.map(l => owner(l.file))).size < 2) continue;
      const names = same.map(l => `${owner(l.file)} ${l.item.name} (${at(l)})`).join(", ");
      for (const l of reportOn(same)) add("PLUGIN.SORT_ORDER_CONFLICT", l.file, l.item.line, { title: `sortOrder ${l.item.sortOrder} on ${l.item.target} shared by ${names}` });
    }
  }
  const routes = group(all.flatMap(([file, f]) => f.routes.map(item => ({ file, area: f.area, item }))), r => `${r.router}|${r.frontName}`);
  for (const list of routes.values()) {
    if (new Set(list.map(l => l.item.id)).size < 2 || list.every(l => isCore(l.file))) continue;
    const names = list.map(l => `${owner(l.file)} route ${l.item.id} (${at(l)})`).join(" vs ");
    for (const l of reportOn(list)) add("ROUTE.FRONTNAME_CONFLICT", l.file, l.item.line, { title: `frontName "${l.item.frontName}" is used by several routes: ${names}${wins(byLoad(list)[0])}` });
  }
  const observers = group(all.flatMap(([file, f]) => f.observers.map(item => ({ file, area: f.area, item }))), o => `${o.event}|${o.name}`);
  for (const list of observers.values()) {
    if (new Set(list.map(l => l.file)).size < 2 || list.every(l => isCore(l.file))) continue;
    // Repeating a Composer module's observer with disabled="true" is how it is switched off on purpose.
    const targets = reportOn(list).filter(l => !(l.item.disabled && list.some(o => o !== l && moduleOf(o.file)?.inAppCode === false)));
    const names = list.map(l => `${owner(l.file)} → ${l.item.instance ?? "no instance"}${l.item.disabled ? " disabled" : ""} (${at(l)})`).join(" vs ");
    for (const l of targets) add("EVT.OBSERVER_NAME_CONFLICT", l.file, l.item.line, { title: `Observer "${l.item.name}" for ${l.item.event} is declared by several modules: ${names}${wins(byLoad(list).at(-1))}` });
  }
  const webapi = group(all.flatMap(([file, f]) => f.webapiRoutes.map(item => ({ file, area: "global", item }))), r => `${r.method} ${r.url}`);
  for (const list of webapi.values()) {
    if (new Set(list.map(l => l.file)).size < 2 || list.every(l => isCore(l.file))) continue;
    const names = list.map(l => `${owner(l.file)} → ${l.item.service ?? "no service"}::${l.item.serviceMethod ?? "?"} (${at(l)})`).join(" vs ");
    for (const l of reportOn(list)) add("WEBAPI.ROUTE_CONFLICT", l.file, l.item.line, { title: `${l.item.method} ${l.item.url} is declared by several modules: ${names}${wins(byLoad(list).at(-1))}` });
  }

  // ---------- ACL references ----------
  const aclIds = new Set(all.flatMap(([, f]) => f.aclIds.map(a => a.id)));
  const customVendors = new Set([...modules.values()].filter(m => m.inAppCode).map(m => m.name));
  const checkAcl = (id: string, file: string, line: number) => {
    const mod = id.split("::")[0];
    if (customVendors.has(mod) && !aclIds.has(id)) add("ACL.UNDEFINED_RESOURCE", file, line, { title: `ACL resource ${id} is not defined in any acl.xml` });
  };
  for (const [file, f] of xmlFacts) for (const r of f.aclRefs) checkAcl(r.id, file, r.line);
  for (const [file, src] of sources) {
    if (!file.endsWith(".php")) continue;
    const m = /ADMIN_RESOURCE\s*=\s*['"]([^'"]+)['"]/.exec(src);
    if (m) checkAcl(m[1], file, src.slice(0, m.index).split("\n").length);
  }

  // ---------- Topics ----------
  const declaredTopics = new Set(all.flatMap(([, f]) => f.topics.declared.map(t => t.name)));
  for (const [file, f] of xmlFacts) {
    for (const t of f.topics.used) if (declaredTopics.size > 0 && !declaredTopics.has(t.name) && !/^(async\.|magento\.|inventory\.|product_action_attribute|codegenerator|export|import|media\.|sales\.|quote\.|catalog|customer|saveConfigProcessor|exportProcessor)/.test(t.name)) add("QUEUE.TOPIC_UNDECLARED", file, t.line, { title: `Topic ${t.name} not declared in communication.xml` });
  }

  // ---------- Module-level checks for modules touched by the scope ----------
  const touched = new Map<string, ModuleInfo>();
  for (const f of scope) {
    const m = moduleOf(f);
    if (m && m.inAppCode) touched.set(m.name, m);
  }
  for (const m of touched.values()) {
    const relDir = relOf(m.dir);
    const prefix = relDir ? `${relDir}/` : "";
    const regRel = `${prefix}registration.php`;
    const modXmlRel = `${prefix}etc/module.xml`;
    const hasReg = await exists(path.join(m.dir, "registration.php"));
    const hasXml = await exists(path.join(m.dir, "etc", "module.xml"));
    if (!hasReg || !hasXml) add("MODULE.MISSING_FILES", hasReg ? regRel : modXmlRel, 1, { title: `${m.name} is missing ${!hasReg ? "registration.php" : "etc/module.xml"}` });
    let xmlName: string | undefined;
    let sequence: string[] = [];
    if (hasXml) {
      const src = await fs.readFile(path.join(m.dir, "etc", "module.xml"), "utf8");
      const facts = analyzeXml(src, { path: modXmlRel, kind: "xml" }).facts;
      xmlName = facts.moduleName;
      sequence = facts.sequence;
      if (xmlName && xmlName !== m.name) add("MODULE.REGISTRATION_MISMATCH", modXmlRel, 1, { title: `module.xml declares ${xmlName} but registration.php registers ${m.name}` });
    }
    const dirName = /app\/code\/([^/]+)\/([^/]+)$/.exec(relDir);
    if (dirName && `${dirName[1]}_${dirName[2]}` !== m.name) add("MODULE.REGISTRATION_MISMATCH", regRel, 1, { title: `Directory ${dirName[1]}/${dirName[2]} registers ${m.name}` });

    let composer: Record<string, unknown> | null = null;
    try {
      composer = JSON.parse(await fs.readFile(path.join(m.dir, "composer.json"), "utf8"));
    } catch {
      if (!(await exists(path.join(m.dir, "composer.json")))) add("MODULE.NO_COMPOSER", regRel, 1, { title: `${m.name} has no composer.json` });
    }
    // Undeclared Magento dependencies (based on files in scope of this module)
    const used = new Set<string>();
    for (const [file, src] of sources) {
      if (!file.startsWith(prefix)) continue;
      const re = /\\?Magento\\([A-Z][A-Za-z0-9]+)\\/g;
      let mm: RegExpExecArray | null;
      while ((mm = re.exec(src))) if (!/^(Framework|TestFramework|Setup)$/.test(mm[1])) used.add(`Magento_${mm[1]}`);
    }
    const requires = Object.keys(((composer?.require ?? {}) as Record<string, string>));
    const declared = (mod: string) => sequence.includes(mod) || requires.includes(`magento/module-${mod.slice(8).replace(/([a-z0-9])([A-Z])/g, "$1-$2").toLowerCase()}`);
    const missing = [...used].filter(u => u !== m.name && !declared(u));
    if (missing.length > 0 && hasXml) add("MODULE.UNDECLARED_DEPENDENCY", modXmlRel, 1, { title: `${m.name} uses ${missing.slice(0, 8).join(", ")}${missing.length > 8 ? "…" : ""} without <sequence>/composer require` });

    // Tests
    const logicDirs = ["Model", "Plugin", "Observer", "Controller", "Api", "Service", "Cron"];
    let hasLogic = false;
    for (const d of logicDirs) if (await exists(path.join(m.dir, d))) hasLogic = true;
    const hasTests = (await exists(path.join(m.dir, "Test"))) || (await exists(path.join(m.dir, "Tests"))) || (await exists(path.join(m.dir, "tests")));
    if (hasLogic && !hasTests) add("MODULE.NO_TESTS", regRel, 1, { title: `${m.name} has business logic but no Test/ directory` });

    // db_schema whitelist
    const schemaAbs = path.join(m.dir, "etc", "db_schema.xml");
    if (await exists(schemaAbs)) {
      const schemaRel = `${prefix}etc/db_schema.xml`;
      const wlAbs = path.join(m.dir, "etc", "db_schema_whitelist.json");
      if (!(await exists(wlAbs))) add("DB.WHITELIST_MISSING", schemaRel, 1);
      else {
        try {
          const wl = JSON.parse(await fs.readFile(wlAbs, "utf8")) as Record<string, { column?: Record<string, boolean>; index?: Record<string, boolean>; constraint?: Record<string, boolean> }>;
          const facts = xmlFacts.get(schemaRel) ?? analyzeXml(await fs.readFile(schemaAbs, "utf8"), { path: schemaRel, kind: "xml" }).facts;
          for (const t of facts.tables) {
            const entry = wl[t.name];
            const missingItems = [
              ...(!entry ? [`table ${t.name}`] : []),
              ...t.columns.filter(c => !entry?.column?.[c]).map(c => `column ${c}`),
              ...t.indexes.filter(i => !entry?.index?.[i]).map(i => `index ${i}`),
              ...t.constraints.filter(c => !entry?.constraint?.[c]).map(c => `constraint ${c}`)
            ];
            if (missingItems.length) add("DB.WHITELIST_OUTDATED", schemaRel, t.line, { title: `Whitelist missing for ${t.name}: ${missingItems.slice(0, 6).join(", ")}${missingItems.length > 6 ? "…" : ""}` });
          }
        } catch {
          add("DB.WHITELIST_OUTDATED", schemaRel, 1, { title: "db_schema_whitelist.json is not valid JSON" });
        }
      }
    }

    // Indexer without mview
    const indexerAbs = path.join(m.dir, "etc", "indexer.xml");
    if (await exists(indexerAbs)) {
      const src = await fs.readFile(indexerAbs, "utf8");
      const viewIds = [...src.matchAll(/view_id\s*=\s*"([^"]+)"/g)].map(x => x[1]);
      const mview = await fs.readFile(path.join(m.dir, "etc", "mview.xml"), "utf8").catch(() => "");
      for (const v of viewIds) if (!mview.includes(`id="${v}"`)) add("INDEXER.MVIEW", `${prefix}etc/indexer.xml`, 1, { title: `Indexer view_id ${v} has no mview.xml subscription` });
    }
  }

  // ---------- RequireJS conflicts ----------
  const rjsFiles: string[] = [];
  for (const m of modules.values()) if (m.inAppCode || (enabledNames.has(m.name) && !m.name.startsWith("Magento_"))) rjsFiles.push(...(await listFiles(path.join(m.dir, "view"), /requirejs-config\.js$/)));
  rjsFiles.push(...(await listFiles(path.join(root, "app", "design"), /requirejs-config\.js$/)));
  const maps = new Map<string, Array<{ file: string; value: string; line: number }>>();
  for (const abs of rjsFiles) {
    const rel = relOf(abs);
    const area = /\/(adminhtml)\//.test(rel) ? "adminhtml" : "frontend";
    let cfg;
    try {
      cfg = parseRequireJsConfig(await fs.readFile(abs, "utf8"));
    } catch {
      continue;
    }
    for (const e of [...cfg.map, ...cfg.paths]) {
      const k = `${area}|${e.key}`;
      if (!maps.has(k)) maps.set(k, []);
      maps.get(k)!.push({ file: rel, value: e.value, line: e.line });
    }
    if (scope.has(rel)) {
      for (const e of [...cfg.map, ...cfg.paths, ...cfg.mixins.map(x => ({ key: x.target, value: x.mixin, line: x.line }))]) {
        const mm = /^([A-Za-z0-9]+_[A-Za-z0-9]+)\/(.+)$/.exec(e.value);
        const mod = mm && modules.get(mm[1]);
        if (!mm || !mod) continue;
        const fileRel = mm[2].endsWith(".js") ? mm[2] : `${mm[2]}.js`;
        let found = false;
        for (const a of ["frontend", "adminhtml", "base"]) if (await exists(path.join(mod.dir, "view", a, "web", fileRel))) found = true;
        if (!found) add("UI.JS_COMPONENT_NOT_FOUND", rel, e.line, { title: `RequireJS target ${e.value} not found` });
      }
    }
  }
  for (const [key, list] of maps) {
    const values = new Set(list.map(l => l.value));
    const isTheme = (f: string) => f.startsWith("app/design/");
    if (values.size > 1 && list.filter(l => !isTheme(l.file)).length > 1) {
      for (const l of list.filter(x => scope.has(x.file))) add("RJS.MAP_CONFLICT", l.file, l.line, { title: `RequireJS alias ${key.split("|")[1]} mapped differently in ${list.filter(x => x.file !== l.file).map(x => x.file).join(", ")}` });
    }
  }

  // ---------- Theme template overrides ----------
  const overrideCounts = new Map<string, { count: number; first: string }>();
  for (const f of scope) {
    const m = /^app\/design\/frontend\/[^/]+\/[^/]+\/(Magento_[A-Za-z0-9]+)\/templates\/(.+\.phtml)$/.exec(f);
    if (!m) continue;
    const key = f.split("/").slice(0, 5).join("/");
    const mod = modules.get(m[1]);
    if (mod) {
      for (const a of ["frontend", "base"]) {
        const orig = await fs.readFile(path.join(mod.dir, "view", a, "templates", m[2]), "utf8").catch(() => null);
        if (orig !== null) {
          if (orig.trim() === (sources.get(f) ?? "").trim()) add("THEME.IDENTICAL_OVERRIDE", f, 1);
          break;
        }
      }
    }
    const c = overrideCounts.get(key) ?? { count: 0, first: f };
    c.count++;
    overrideCounts.set(key, c);
  }
  for (const [theme, c] of overrideCounts) add("THEME.CORE_TEMPLATE_OVERRIDE", c.first, 1, { title: `${theme} overrides ${c.count} core Magento template(s)` });

  // ---------- Secrets tracked in git ----------
  if (await isGitRepo(root)) {
    for (const f of ["app/etc/env.php", "auth.json", ".env", "app/etc/env.php.bak"]) {
      if ((await exists(path.join(root, f))) && (await isTracked(root, f))) add("SECURITY.SECRET_FILE_TRACKED", f, 1, { title: `${f} is tracked in Git`, evidence: "(contents not read)" });
    }
  }

  return { findings: out, notes };
}
