/** Merged events.xml, routes.xml and config.xml / system.xml for one area. */
import fs from "node:fs/promises";
import path from "node:path";
import { childrenNamed, walk, type XmlElement } from "../analyzers/xml/parser.js";
import type { DiConfig } from "./di.js";
import type { PhpArray } from "./php-array.js";
import type { Area, ProjectIndex } from "./project-index.js";

// ---------- Observers ----------
export interface EffectiveObserver {
  name: string;
  instance?: string;
  disabled: boolean;
  declarations: Array<{ module?: string; area: Area; file: string; line: number }>;
  classFound?: boolean;
}

export async function observersFor(index: ProjectIndex, area: Area, event: string): Promise<EffectiveObserver[]> {
  const merged = new Map<string, EffectiveObserver>();
  for (const f of await index.configFiles("events.xml", area)) {
    for (const e of childrenNamed(f.doc.root!, "event")) {
      if ((e.attrs.name ?? "").toLowerCase() !== event.toLowerCase()) continue;
      for (const o of childrenNamed(e, "observer")) {
        const key = o.attrs.name ?? "";
        const m = merged.get(key) ?? { name: key, disabled: false, declarations: [] };
        if (o.attrs.instance) m.instance = o.attrs.instance.trim().replace(/^\\/, "");
        if (o.attrs.disabled !== undefined) m.disabled = o.attrs.disabled === "true" || o.attrs.disabled === "1";
        m.declarations.push({ module: f.module, area: f.area, file: index.rel(f.file), line: o.line });
        merged.set(key, m);
      }
    }
  }
  return [...merged.values()];
}

/** Event names containing `part`, to suggest alternatives for a name without observers. */
export async function similarEvents(index: ProjectIndex, area: Area, part: string): Promise<string[]> {
  const names = new Set<string>();
  const words = part.toLowerCase().split("_").filter(w => w.length > 3);
  for (const f of await index.configFiles("events.xml", area)) for (const e of childrenNamed(f.doc.root!, "event")) {
    const n = e.attrs.name ?? "";
    if (words.length && words.filter(w => n.toLowerCase().includes(w)).length >= Math.min(2, words.length)) names.add(n);
  }
  return [...names].sort().slice(0, 15);
}

// ---------- Routes ----------
export interface EffectiveRoute {
  router: string;
  id: string;
  frontName: string;
  /** Order in which modules are searched for a controller. */
  modules: string[];
  declarations: Array<{ module?: string; file: string; line: number }>;
}

export interface RouteConflicts {
  routes: EffectiveRoute[];
  /** Two route ids claim one frontName: only the first is ever matched. */
  frontNameConflicts: Array<{ router: string; frontName: string; reachable: string; unreachable: string[]; routes: EffectiveRoute[] }>;
  /** The same action exists in several modules of one route: the first module wins. Often deliberate. */
  controllerOverrides: Array<{ route: string; action: string; used: string; shadowed: string[] }>;
}

export async function routes(index: ProjectIndex, area: "frontend" | "adminhtml", frontName?: string): Promise<RouteConflicts> {
  const merged = new Map<string, EffectiveRoute & { list: Array<{ name: string; before?: string; after?: string }> }>();
  for (const f of await index.configFiles("routes.xml", area)) {
    for (const router of childrenNamed(f.doc.root!, "router")) for (const r of childrenNamed(router, "route")) {
      const key = `${router.attrs.id}|${r.attrs.id}`;
      const m = merged.get(key) ?? { router: router.attrs.id ?? "", id: r.attrs.id ?? "", frontName: "", modules: [], declarations: [], list: [] };
      if (r.attrs.frontName) m.frontName = r.attrs.frontName;
      for (const mod of childrenNamed(r, "module")) {
        const entry = { name: mod.attrs.name ?? "", before: mod.attrs.before, after: mod.attrs.after };
        const at = m.list.findIndex(x => x.name === entry.name);
        if (at >= 0) m.list[at] = { ...m.list[at], ...Object.fromEntries(Object.entries(entry).filter(([, v]) => v !== undefined)) };
        else m.list.push(entry);
      }
      m.declarations.push({ module: f.module, file: index.rel(f.file), line: r.line });
      merged.set(key, m);
    }
  }
  const all: EffectiveRoute[] = [...merged.values()].map(({ list, ...r }) => ({ ...r, modules: orderModules(list) }));
  const wanted = frontName ? all.filter(r => r.frontName === frontName || r.id === frontName) : all;

  const byFront = new Map<string, EffectiveRoute[]>();
  for (const r of all) if (r.frontName) byFront.set(`${r.router}|${r.frontName}`, [...(byFront.get(`${r.router}|${r.frontName}`) ?? []), r]);
  const frontNameConflicts: RouteConflicts["frontNameConflicts"] = [];
  for (const list of byFront.values()) if (list.length > 1 && list.some(r => wanted.includes(r))) {
    frontNameConflicts.push({ router: list[0].router, frontName: list[0].frontName, reachable: list[0].id, unreachable: list.slice(1).map(r => r.id), routes: list });
  }

  const controllerOverrides: RouteConflicts["controllerOverrides"] = [];
  for (const r of wanted) {
    if (r.modules.length < 2) continue;
    const owners = new Map<string, string[]>();
    for (const name of r.modules) {
      const mod = index.module(name);
      if (!mod) continue;
      const base = path.join(mod.dir, "Controller", ...(area === "adminhtml" ? ["Adminhtml"] : []));
      for (const file of await phpFiles(base)) {
        const action = path.relative(base, file).split(path.sep).join("/").replace(/\.php$/, "");
        // Front controllers in Controller/Adminhtml belong to the admin routes.
        if (area === "frontend" && action.startsWith("Adminhtml/")) continue;
        // <Path>/<Action>.php is an action; files directly in the folder are helpers and base classes.
        if (action.includes("/")) owners.set(action, [...(owners.get(action) ?? []), index.rel(file)]);
      }
    }
    for (const [action, files] of owners) if (files.length > 1) controllerOverrides.push({ route: r.id, action, used: files[0], shadowed: files.slice(1) });
  }
  return { routes: wanted, frontNameConflicts, controllerOverrides };
}

function orderModules(list: Array<{ name: string; before?: string; after?: string }>): string[] {
  const out = list.filter(m => !m.before && !m.after).map(m => m.name);
  for (const m of list) {
    if (m.before) {
      const at = out.indexOf(m.before);
      out.splice(at < 0 ? 0 : at, 0, m.name);
    } else if (m.after) {
      const at = out.indexOf(m.after);
      out.splice(at < 0 ? out.length : at + 1, 0, m.name);
    }
  }
  return out;
}

async function phpFiles(dir: string, depth = 0): Promise<string[]> {
  if (depth > 6) return [];
  const entries = await fs.readdir(dir, { withFileTypes: true }).catch(() => []);
  const out: string[] = [];
  for (const e of entries) {
    if (e.isDirectory()) out.push(...(await phpFiles(path.join(dir, e.name), depth + 1)));
    else if (e.name.endsWith(".php")) out.push(path.join(dir, e.name));
  }
  return out;
}

// ---------- Store configuration ----------
export interface ConfigValue {
  path: string;
  scope: string;
  /** Last file value; a locked env.php value or a saved admin value can still replace it. */
  value: string;
  source: string;
  overridden: Array<{ value: string; source: string }>;
}

export interface ConfigField {
  path: string;
  type?: string;
  label?: string;
  backendModel?: string;
  sensitive: boolean;
  source: string;
}

/** Last path part names a credential (api_key, clientSecret, password_live), not a setting about one (password_lifetime). */
const SECRET_NAME = /(^|[_/])(password|passwd|passphrase|secret|token|api_?key|private_?key|access_?key|secret_?key|merchant_?key|encryption_?key|signature_?key|credentials?|license_?key)(_(live|test|sandbox|prod|production|staging|dev|\d+))?$/i;
const isSecretName = (p: string) => SECRET_NAME.test(p.replace(/([a-z0-9])([A-Z])/g, "$1_$2"));
const MASKED = "(sensitive: not shown)";

export async function storeConfig(index: ProjectIndex, di: DiConfig, wanted: string): Promise<{ values: ConfigValue[]; fields: ConfigField[]; locked: boolean }> {
  const inside = (p: string) => p === wanted || p.startsWith(`${wanted}/`);
  const fields = new Map<string, ConfigField>();
  for (const f of await index.configFiles("system.xml", "adminhtml")) {
    for (const el of walk(f.doc.root)) {
      if (el.name !== "field" || !el.attrs.id) continue;
      const own = childrenNamed(el, "config_path")[0]?.text.trim() || idPath(el);
      if (!inside(own)) continue;
      const prev = fields.get(own);
      const text = (n: string) => childrenNamed(el, n)[0]?.text.trim() || undefined;
      const type = el.attrs.type ?? prev?.type;
      const backendModel = text("backend_model")?.replace(/^\\/, "") ?? prev?.backendModel;
      fields.set(own, {
        path: own,
        type,
        label: text("label") ?? prev?.label,
        backendModel,
        sensitive: Boolean(prev?.sensitive) || /^(obscure|password)$/.test(type ?? "") || /Encrypted$/.test(backendModel ?? ""),
        source: `${index.rel(f.file)}:${el.line}`
      });
    }
  }
  const declaredSensitive = new Set(
    Object.entries((await di.argumentsFor("Magento\\Config\\Model\\Config\\TypePool")).get("sensitive")?.items ?? {}).filter(([, v]) => v.value === "1" || v.value === "true").map(([k]) => k)
  );
  for (const f of fields.values()) if (declaredSensitive.has(f.path)) f.sensitive = true;
  const show = (p: string, v: string) => (v && (fields.get(p)?.sensitive || declaredSensitive.has(p) || isSecretName(p)) ? MASKED : v);

  const values = new Map<string, ConfigValue>();
  const put = (scope: string, p: string, raw: string, source: string) => {
    if (!inside(p)) return;
    const value = show(p, raw);
    const key = `${scope}|${p}`;
    const prev = values.get(key);
    values.set(key, { path: p, scope, value, source, overridden: prev ? [...prev.overridden, { value: prev.value, source: prev.source }] : [] });
  };
  for (const f of await index.configFiles("config.xml", "global")) {
    for (const top of f.doc.root!.children) {
      const scopes = top.name === "default" ? [{ scope: "default", el: top }] : top.name === "websites" || top.name === "stores" ? top.children.map(el => ({ scope: `${top.name}/${el.name}`, el })) : [];
      for (const { scope, el } of scopes) for (const [p, leaf] of leaves(el)) put(scope, p, leaf.text.trim(), `${index.rel(f.file)}:${leaf.line}`);
    }
  }
  // Cron group settings get their defaults from cron_groups.xml, not config.xml.
  for (const f of await index.configFiles("cron_groups.xml", "global")) {
    for (const g of childrenNamed(f.doc.root!, "group")) for (const c of g.children) put("default", `system/cron/${g.attrs.id}/${c.name}`, c.text.trim(), `${index.rel(f.file)}:${c.line}`);
  }
  let locked = false;
  const system = index.configPhp?.get("system");
  if (system instanceof Map) {
    const dump = (scope: string, tree: PhpArray, prefix = "") => {
      for (const [k, v] of tree) {
        const p = prefix ? `${prefix}/${k}` : k;
        if (v instanceof Map) dump(scope, v, p);
        else {
          if (inside(p)) locked = true;
          put(scope, p, v === null ? "" : v === true ? "1" : v === false ? "0" : String(v), "app/etc/config.php (locked)");
        }
      }
    };
    for (const [k, v] of system) {
      if (!(v instanceof Map)) continue;
      if (k === "default") dump("default", v);
      else if (k === "websites" || k === "stores") for (const [code, tree] of v) if (tree instanceof Map) dump(`${k}/${code}`, tree);
    }
  }
  return { values: [...values.values()], fields: [...fields.values()], locked };
}

/** section/group/field from the element's ancestors (groups can be nested). */
function idPath(el: XmlElement): string {
  const ids: string[] = [];
  for (let e: XmlElement | undefined = el; e; e = e.parent) if (["field", "group", "section"].includes(e.name) && e.attrs.id) ids.unshift(e.attrs.id);
  return ids.join("/");
}

function* leaves(el: XmlElement, prefix = ""): Generator<[string, XmlElement]> {
  for (const c of el.children) {
    const p = prefix ? `${prefix}/${c.name}` : c.name;
    if (c.children.length) yield* leaves(c, p);
    else yield [p, c];
  }
}
