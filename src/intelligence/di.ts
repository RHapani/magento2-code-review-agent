/**
 * Effective dependency injection configuration for one area: preferences,
 * plugins, virtual types and constructor arguments, merged the way Magento's
 * ObjectManager and Interception\PluginList merge them.
 */
import fs from "node:fs/promises";
import { mask } from "../analyzers/source.js";
import { childrenNamed, type XmlElement } from "../analyzers/xml/parser.js";
import { ClassResolver, resolveName, type ClassInfo } from "../core/classes.js";
import type { Area, ProjectIndex } from "./project-index.js";

export interface Declaration {
  value?: string;
  module?: string;
  area: Area;
  file: string;
  line: number;
}

export interface DiArgument {
  type: string;
  value?: string;
  items?: Record<string, DiArgument>;
  source: string;
}

interface PluginEntry {
  name: string;
  type?: string;
  sortOrder?: number;
  /** The sortOrder is Magento's default 0, not a declared number. */
  sortOrderDefaulted?: boolean;
  /** An earlier sortOrder lost because another scope or a child class repeats the plugin without one. */
  sortOrderReset?: { from: number; by: string };
  /** Undefined when no declaration sets it, so inheritance can tell it from "false". */
  disabled?: boolean;
  declaredOn: string;
  declarations: Declaration[];
}

export type PluginListener = "before" | "around" | "after";

export interface EffectivePlugin extends PluginEntry {
  sortOrder: number;
  disabled: boolean;
  methods: Array<{ listener: PluginListener; method: string; line?: number }>;
  classFound: boolean;
}

const norm = (s: string | undefined) => (s ?? "").trim().replace(/^\\/, "");
const isTrue = (s: string | undefined) => s === "true" || s === "1";
const GENERATED_SUFFIX = /(Factory|\\Proxy|\\Interceptor)$/;

export class DiConfig {
  readonly preferences = new Map<string, Declaration[]>();
  readonly virtualTypes = new Map<string, { type?: string; declarations: Declaration[] }>();
  private readonly plugins = new Map<string, Map<string, PluginEntry>>();
  private readonly args = new Map<string, Map<string, DiArgument>>();
  /** Classes whose parents could not be read, so inherited configuration may be missing. */
  readonly unresolved = new Set<string>();

  private constructor(readonly area: Area, readonly classes: ClassResolver, private readonly index: ProjectIndex) {}

  static async load(index: ProjectIndex, area: Area, classes = new ClassResolver(index.root)): Promise<DiConfig> {
    const di = new DiConfig(area, classes, index);
    await classes.init();
    // Magento merges array items only between files of one scope (app/etc, global, area).
    // The next scope replaces the whole argument.
    let scope = "";
    let scopeArgs = new Map<string, Map<string, DiArgument>>();
    let scopePlugins = new Map<string, Map<string, PluginEntry>>();
    const closeScope = () => {
      for (const [type, list] of scopeArgs) di.args.set(type, new Map([...(di.args.get(type) ?? []), ...list]));
      for (const [type, list] of scopePlugins) {
        const merged = di.plugins.get(type) ?? new Map<string, PluginEntry>();
        // Magento gives a plugin without a sortOrder 0 at the end of every scope, which overwrites an earlier number.
        for (const [name, p] of list) merged.set(name, mergePlugin(merged.get(name), { ...p, sortOrder: p.sortOrder ?? 0, sortOrderDefaulted: p.sortOrder === undefined }));
        di.plugins.set(type, merged);
      }
      scopeArgs = new Map();
      scopePlugins = new Map();
    };
    for (const f of await index.configFiles("di.xml", area)) {
      const fileScope = f.module ? f.area : "primary";
      if (fileScope !== scope) closeScope();
      scope = fileScope;
      const at = (el: XmlElement, value?: string): Declaration => ({ value, module: f.module, area: f.area, file: index.rel(f.file), line: el.line });
      for (const el of f.doc.root!.children) {
        if (el.name === "preference") {
          const key = norm(el.attrs.for);
          if (key) di.preferences.set(key, [...(di.preferences.get(key) ?? []), at(el, norm(el.attrs.type))]);
          continue;
        }
        if (el.name !== "type" && el.name !== "virtualType") continue;
        const name = norm(el.attrs.name);
        if (!name) continue;
        if (el.name === "virtualType") {
          const v = di.virtualTypes.get(name) ?? { declarations: [] };
          if (el.attrs.type) v.type = norm(el.attrs.type);
          v.declarations.push(at(el, norm(el.attrs.type) || undefined));
          di.virtualTypes.set(name, v);
        }
        for (const p of childrenNamed(el, "plugin")) {
          const byName = scopePlugins.get(name) ?? new Map<string, PluginEntry>();
          scopePlugins.set(name, byName);
          const key = p.attrs.name ?? "";
          const e = byName.get(key) ?? { name: key, declaredOn: name, declarations: [] };
          // Attributes merge one by one: a later <plugin name="x" disabled="true"/> keeps the earlier type.
          if (p.attrs.type) e.type = norm(p.attrs.type);
          if (p.attrs.sortOrder !== undefined) e.sortOrder = Number.parseInt(p.attrs.sortOrder, 10) || 0;
          if (p.attrs.disabled !== undefined) e.disabled = isTrue(p.attrs.disabled);
          e.declarations.push(at(p, norm(p.attrs.type) || undefined));
          byName.set(key, e);
        }
        for (const list of childrenNamed(el, "arguments")) {
          const merged = scopeArgs.get(name) ?? new Map<string, DiArgument>();
          scopeArgs.set(name, merged);
          for (const a of childrenNamed(list, "argument")) {
            const key = a.attrs.name ?? "";
            merged.set(key, mergeArgument(merged.get(key), readArgument(a, index.rel(f.file))));
          }
        }
      }
    }
    closeScope();
    return di;
  }

  /** Follows preferences until a type without one; Magento does the same on every injection. */
  resolvePreference(type: string): { type: string; chain: string[]; circular: boolean } {
    const chain = [norm(type)];
    for (;;) {
      const next = this.preferences.get(chain[chain.length - 1])?.at(-1)?.value;
      if (!next || next === chain[chain.length - 1]) return { type: chain[chain.length - 1], chain, circular: false };
      if (chain.includes(next)) return { type: next, chain: [...chain, next], circular: true };
      chain.push(next);
    }
  }

  /** The real PHP class behind a (chain of) virtual types. */
  concrete(type: string): { type: string; chain: string[] } {
    const chain = [norm(type)];
    for (;;) {
      const next = this.virtualTypes.get(chain[chain.length - 1])?.type;
      if (!next || chain.includes(next)) return { type: chain[chain.length - 1], chain };
      chain.push(next);
    }
  }

  /** What ObjectManager relations report: the parent class, then every interface the parent does not have. */
  private async parents(type: string): Promise<string[]> {
    const base = this.virtualTypes.get(type)?.type;
    if (base) return [base];
    const c = await this.classes.find(type);
    if (typeof c !== "object") {
      this.missing(type);
      return [];
    }
    // Interfaces have no relations of their own; a class lists inherited interfaces itself.
    if (c.kind === "interface") return [];
    const inherited = c.parent ? await this.interfacesOf(norm(c.parent)) : new Set<string>();
    return [...(c.parent ? [norm(c.parent)] : []), ...[...(await this.interfacesOf(type))].filter(i => !inherited.has(i))];
  }

  /** All interfaces of a class or interface, inherited ones included. */
  private async interfacesOf(type: string, depth = 0): Promise<Set<string>> {
    const out = new Set<string>();
    const c = await this.classes.find(type);
    if (typeof c !== "object") {
      this.missing(type);
      return out;
    }
    if (depth > 20) return out;
    for (const i of c.interfaces.map(norm)) {
      out.add(i);
      for (const up of await this.interfacesOf(i, depth + 1)) out.add(up);
    }
    if (c.parent) for (const up of await this.interfacesOf(norm(c.parent), depth + 1)) out.add(up);
    return out;
  }

  /** PHP's own classes have no DI configuration; a namespaced class we cannot read might. */
  private missing(type: string) {
    if (type.includes("\\")) this.unresolved.add(type);
  }

  /** Constructor arguments from di.xml, inherited from parents and virtual type bases. */
  async argumentsFor(type: string, trail: string[] = []): Promise<Map<string, DiArgument>> {
    if (trail.includes(type)) return new Map();
    const out = new Map<string, DiArgument>();
    for (const p of await this.parents(type)) for (const [k, v] of await this.argumentsFor(p, [...trail, type])) out.set(k, v);
    for (const [k, v] of this.args.get(type) ?? []) out.set(k, mergeArgument(out.get(k), v));
    return out;
  }

  private async inheritedPlugins(type: string, trail: string[] = []): Promise<Map<string, PluginEntry>> {
    if (trail.includes(type)) return new Map();
    const out = new Map<string, PluginEntry>();
    const merge = (name: string, next: PluginEntry) => out.set(name, mergePlugin(out.get(name), next));
    for (const p of await this.parents(type)) for (const [k, v] of await this.inheritedPlugins(p, [...trail, type])) merge(k, v);
    for (const [k, own] of this.plugins.get(type) ?? []) merge(k, own);
    return out;
  }

  /** All plugins that apply to a class, inherited ones included, in sortOrder. */
  async pluginsFor(type: string): Promise<EffectivePlugin[]> {
    const entries = [...(await this.inheritedPlugins(norm(type))).values()];
    const out: EffectivePlugin[] = [];
    for (const e of entries) {
      const methods: EffectivePlugin["methods"] = [];
      const cls = e.type ? this.concrete(e.type).type : undefined;
      const classFound = cls ? typeof (await this.classes.find(cls)) === "object" : false;
      if (cls) for (const m of (await this.publicMethods(cls)).values()) {
        const x = /^(before|around|after)([A-Z_].*)$/.exec(m.name);
        if (x) methods.push({ listener: x[1] as PluginListener, method: x[2][0].toLowerCase() + x[2].slice(1), line: m.line });
      }
      out.push({ ...e, sortOrder: e.sortOrder ?? 0, disabled: e.disabled ?? false, methods, classFound });
    }
    return out.sort((a, b) => a.sortOrder - b.sortOrder);
  }

  private async publicMethods(type: string, depth = 0): Promise<Map<string, { name: string; line?: number }>> {
    const out = new Map<string, { name: string; line?: number }>();
    const c = await this.classes.find(type);
    if (typeof c !== "object" || depth > 10) return out;
    for (const up of [...(c.parent ? [c.parent] : []), ...c.traits]) for (const [k, m] of await this.publicMethods(up, depth + 1)) out.set(k, { name: m.name });
    for (const [k, m] of c.methods) if (m.visibility === "public") out.set(k, { name: m.name, line: depth === 0 ? m.line : undefined });
    return out;
  }

  /** The constructor the ObjectManager calls: the class's own, or the nearest parent's. */
  async constructorOf(type: string): Promise<{ owner: ClassInfo; parameters: ConstructorParameter[] } | "none" | "unresolved"> {
    let name: string | undefined = norm(type);
    for (let i = 0; name && i < 20; i++) {
      const c = await this.classes.find(name);
      if (typeof c !== "object") return "unresolved";
      if (c.methods.has("__construct")) return { owner: c, parameters: parseConstructor(await fs.readFile(c.file, "utf8")) };
      name = c.parent;
    }
    return "none";
  }

  where(c: ClassInfo): string {
    return this.index.rel(c.file);
  }
}

/** Attribute by attribute: a "disabled" on a parent stays when an interface brings the same plugin again. */
function mergePlugin(base: PluginEntry | undefined, next: PluginEntry): PluginEntry {
  if (!base) return next;
  const known = new Set(base.declarations);
  const by = next.declarations[next.declarations.length - 1];
  const lost = next.sortOrderDefaulted && base.sortOrder ? { from: base.sortOrder, by: `${by.file}:${by.line}` } : undefined;
  return {
    name: base.name,
    type: next.type ?? base.type,
    sortOrder: next.sortOrder ?? base.sortOrder,
    sortOrderDefaulted: next.sortOrderDefaulted,
    sortOrderReset: lost ?? next.sortOrderReset ?? (next.sortOrder === base.sortOrder ? base.sortOrderReset : undefined),
    disabled: next.disabled ?? base.disabled,
    declaredOn: next.type ? next.declaredOn : base.declaredOn,
    declarations: [...base.declarations, ...next.declarations.filter(d => !known.has(d))]
  };
}

function readArgument(el: XmlElement, source: string): DiArgument {
  const type = el.attrs["xsi:type"] ?? "unknown";
  if (type === "array") return { type, source, items: Object.fromEntries(childrenNamed(el, "item").map(i => [i.attrs.name ?? "", readArgument(i, source)])) };
  return { type, source, value: type === "null" ? undefined : type === "object" ? norm(el.text) : el.text.trim() };
}

function mergeArgument(base: DiArgument | undefined, next: DiArgument): DiArgument {
  if (!base?.items || !next.items) return next;
  const items = { ...base.items };
  for (const [k, v] of Object.entries(next.items)) items[k] = mergeArgument(Object.hasOwn(items, k) ? items[k] : undefined, v);
  return { type: "array", source: next.source, items };
}

export interface CallStep {
  step: "before" | "around (until $proceed)" | "original method" | "around (after $proceed)" | "after";
  plugin?: string;
}

/**
 * Order in which listeners of one method run. Plugins behind an around plugin
 * run inside its $proceed(), which is why sortOrder alone does not tell the order.
 */
export function callOrder(plugins: EffectivePlugin[], method: string): CallStep[] {
  const on = (p: EffectivePlugin, l: PluginListener) => p.methods.some(m => m.listener === l && m.method.toLowerCase() === method.toLowerCase());
  const active = plugins.filter(p => !p.disabled && p.type);
  const cut = active.findIndex(p => on(p, "around"));
  const level = cut < 0 ? active : active.slice(0, cut + 1);
  const label = (p: EffectivePlugin) => `${p.name} (${p.type})`;
  const inner: CallStep[] = cut < 0
    ? [{ step: "original method" }]
    : [{ step: "around (until $proceed)", plugin: label(active[cut]) }, ...callOrder(active.slice(cut + 1), method), { step: "around (after $proceed)", plugin: label(active[cut]) }];
  return [
    ...level.filter(p => on(p, "before")).map(p => ({ step: "before" as const, plugin: label(p) })),
    ...inner,
    ...level.filter(p => on(p, "after")).map(p => ({ step: "after" as const, plugin: label(p) }))
  ];
}

export interface ConstructorParameter {
  name: string;
  /** Fully qualified class, or a scalar type; undefined when untyped. */
  type?: string;
  isClass: boolean;
  optional: boolean;
}

const SCALAR = /^(int|float|string|bool|array|mixed|callable|iterable|object|null|false|true|self|static|parent)$/i;

/** Splits on commas outside brackets. */
function splitTop(s: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let from = 0;
  for (let i = 0; i < s.length; i++) {
    if ("([{".includes(s[i])) depth++;
    else if (")]}".includes(s[i])) depth--;
    else if (s[i] === "," && depth === 0) {
      out.push(s.slice(from, i));
      from = i + 1;
    }
  }
  return [...out, s.slice(from)].filter(x => x.trim());
}

export function parseConstructor(source: string): ConstructorParameter[] {
  const { bare } = mask(source, "php");
  const at = /\bfunction\s+__construct\s*\(/i.exec(bare);
  if (!at) return [];
  const ns = /\bnamespace\s+([\w\\]+)\s*[;{]/.exec(bare)?.[1] ?? "";
  const uses = new Map<string, string>();
  const add = (full: string, alias?: string) => uses.set((alias ?? full.split("\\").pop()!).toLowerCase(), norm(full));
  const head = bare.slice(0, Math.max(0, bare.search(/\b(class|trait|enum)\s+\w+/)));
  for (const m of head.matchAll(/^\s*use\s+(?!function\b|const\b)([\w\\]+?)(?:\\\{([^}]*)\}|(?:\s+as\s+(\w+))?)\s*;/gm)) {
    if (m[2] === undefined) add(m[1], m[3]);
    else for (const part of m[2].split(",")) {
      const p = /^\s*([\w\\]+)(?:\s+as\s+(\w+))?\s*$/.exec(part);
      if (p) add(`${m[1]}\\${p[1]}`, p[2]);
    }
  }
  const open = at.index + at[0].length;
  let depth = 1;
  let end = open;
  for (; end < bare.length && depth; end++) depth += bare[end] === "(" ? 1 : bare[end] === ")" ? -1 : 0;
  return splitTop(bare.slice(open, end - 1)).flatMap(raw => {
    const text = raw.replace(/#\[[^\]]*\]/g, "").trim();
    const m = /^((?:(?:public|protected|private|readonly)(?:\(set\))?\s+)*)([^$]*?)\s*(?:&\s*)?(?:\.\.\.\s*)?\$(\w+)\s*(=[\s\S]*)?$/.exec(text);
    if (!m) return [];
    const declared = m[2].trim().replace(/^\?/, "");
    const cls = declared.split(/[|&()]/).map(t => t.trim()).find(t => t && !SCALAR.test(t));
    return [{ name: m[3], type: cls ? resolveName(cls, ns, uses) : declared || undefined, isClass: Boolean(cls), optional: m[4] !== undefined }];
  });
}

export interface DependencyNode {
  parameter: string;
  declaredType?: string;
  /** What the ObjectManager injects. */
  injected?: string;
  via: "di.xml argument" | "preference" | "declared type" | "default value" | "not configured";
  source?: string;
  value?: string;
  lazy?: "proxy" | "factory";
  dependencies?: DependencyNode[];
}

export interface DependencyTrace {
  constructorOwner?: string;
  file?: string;
  dependencies: DependencyNode[];
  /** Constructor cycles; the ObjectManager throws on them unless a proxy breaks the loop. */
  cycles: string[][];
  truncated: boolean;
}

export async function traceDependencies(di: DiConfig, type: string, depth: number, maxNodes = 200): Promise<DependencyTrace | "unresolved"> {
  const cycles: string[][] = [];
  let count = 0;
  let truncated = false;
  const walkType = async (current: string, left: number, trail: string[]): Promise<{ owner?: ClassInfo; nodes: DependencyNode[] } | "unresolved"> => {
    const cls = di.concrete(current).type;
    const ctor = await di.constructorOf(cls);
    if (ctor === "unresolved") return "unresolved";
    if (ctor === "none") return { nodes: [] };
    const args = await di.argumentsFor(current);
    const nodes: DependencyNode[] = [];
    for (const p of ctor.parameters) {
      if (++count > maxNodes) {
        truncated = true;
        break;
      }
      const arg = args.get(p.name);
      const node: DependencyNode = { parameter: p.name, declaredType: p.type, via: "declared type" };
      nodes.push(node);
      if (arg && arg.type !== "object") {
        node.via = "di.xml argument";
        node.source = arg.source;
        node.value = arg.items ? `array(${Object.keys(arg.items).slice(0, 20).join(", ")})` : arg.type === "null" ? "null" : arg.value;
        continue;
      }
      if (!arg && (!p.isClass || !p.type)) {
        node.via = p.optional ? "default value" : "not configured";
        continue;
      }
      const wanted = arg?.value ?? p.type!;
      const pref = di.resolvePreference(wanted);
      node.injected = pref.type;
      if (arg) {
        node.via = "di.xml argument";
        node.source = arg.source;
      } else if (pref.chain.length > 1) {
        node.via = "preference";
        const d = di.preferences.get(pref.chain[pref.chain.length - 2])?.at(-1);
        if (d) node.source = `${d.file}:${d.line}`;
      }
      const suffix = GENERATED_SUFFIX.exec(pref.type)?.[1];
      if (suffix && typeof (await di.classes.find(pref.type)) !== "object") {
        node.lazy = suffix === "\\Proxy" ? "proxy" : suffix === "Factory" ? "factory" : undefined;
        if (node.lazy) continue;
      }
      if (trail.includes(pref.type)) {
        cycles.push([...trail.slice(trail.indexOf(pref.type)), pref.type]);
        continue;
      }
      if (left > 1 && !truncated) {
        const sub = await walkType(pref.type, left - 1, [...trail, pref.type]);
        if (sub !== "unresolved" && sub.nodes.length) node.dependencies = sub.nodes;
      }
    }
    return { owner: ctor.owner, nodes };
  };
  const top = await walkType(norm(type), depth, [norm(type)]);
  if (top === "unresolved") return "unresolved";
  return { constructorOwner: top.owner?.fqcn, file: top.owner && di.where(top.owner), dependencies: top.nodes, cycles, truncated };
}
