/**
 * PSR-4 class resolver for cross-file checks (plugins, preferences, observers,
 * XML class references). Reads app/code, vendor/composer/autoload_psr4.php and
 * the root composer.json. Only reports a class as missing when its namespace
 * prefix is known, so partial checkouts don't produce false positives.
 */
import fs from "node:fs/promises";
import path from "node:path";
import { mask } from "../analyzers/source.js";

export interface MethodInfo {
  name: string;
  visibility: "public" | "protected" | "private";
  final: boolean;
  static: boolean;
  abstract: boolean;
  line: number;
}

export interface ClassInfo {
  fqcn: string;
  file: string;
  kind: "class" | "interface" | "trait" | "enum";
  final: boolean;
  abstract: boolean;
  parent?: string;
  interfaces: string[];
  traits: string[];
  methods: Map<string, MethodInfo>;
  line: number;
}

export type Lookup = ClassInfo | "missing" | "unknown" | "generated";

const GENERATED = /(Factory|\\Proxy|\\Interceptor|ExtensionInterface|Extension|ExtensionInterfaceFactory|SearchResults)$/;

export function resolveName(name: string, ns: string, uses: Map<string, string>): string {
  if (name.startsWith("\\")) return name.slice(1);
  const [first, ...rest] = name.split("\\");
  const u = uses.get(first.toLowerCase());
  if (u) return [u, ...rest].join("\\");
  return ns ? `${ns}\\${name}` : name;
}

export function parseClassSource(fqcn: string, file: string, source: string): ClassInfo | null {
  const { bare } = mask(source, "php");
  const ns = /\bnamespace\s+([\w\\]+)\s*[;{]/.exec(bare)?.[1] ?? "";
  const uses = new Map<string, string>();
  const ure = /^\s*use\s+(?!function\b|const\b)([\w\\]+)(?:\s+as\s+(\w+))?\s*;/gm;
  let um: RegExpExecArray | null;
  const head = bare.slice(0, Math.max(0, bare.search(/\b(class|interface|trait|enum)\s+\w+/)));
  while ((um = ure.exec(head))) uses.set((um[2] ?? um[1].split("\\").pop()!).toLowerCase(), um[1].replace(/^\\/, ""));
  const short = fqcn.split("\\").pop()!;
  const decl = new RegExp(`\\b((?:final\\s+|abstract\\s+|readonly\\s+)*)(class|interface|trait|enum)\\s+${short}\\b([^{]*)\\{`).exec(bare);
  if (!decl) return null;
  const header = decl[3];
  const kind = decl[2] as ClassInfo["kind"];
  const ext = /\bextends\s+([\w\\,\s]+?)(?=\s+implements\b|$)/.exec(header.trim());
  const impl = /\bimplements\s+([\w\\,\s]+)$/.exec(header.trim());
  const list = (s?: string) => (s ? s.split(",").map(x => x.trim()).filter(Boolean).map(x => resolveName(x, ns, uses)) : []);
  const extended = list(ext?.[1]);
  const info: ClassInfo = {
    fqcn,
    file,
    kind,
    final: /final/.test(decl[1]),
    abstract: /abstract/.test(decl[1]),
    parent: kind === "class" ? extended[0] : undefined,
    interfaces: kind === "interface" ? extended : list(impl?.[1]),
    traits: [],
    methods: new Map(),
    line: bare.slice(0, decl.index).split("\n").length
  };
  const body = bare.slice(decl.index + decl[0].length);
  const tre = /^\s*use\s+([\w\\,\s]+)\s*[;{]/gm;
  let tm: RegExpExecArray | null;
  while ((tm = tre.exec(body))) info.traits.push(...list(tm[1]));
  const mre = /((?:(?:final|abstract|public|protected|private|static)\s+)*)function\s+&?\s*(\w+)\s*\(/g;
  let mm: RegExpExecArray | null;
  while ((mm = mre.exec(body))) {
    const mods = mm[1];
    const name = mm[2];
    if (info.methods.has(name.toLowerCase())) continue;
    info.methods.set(name.toLowerCase(), {
      name,
      visibility: /private/.test(mods) ? "private" : /protected/.test(mods) ? "protected" : "public",
      final: /final/.test(mods),
      static: /static/.test(mods),
      abstract: /abstract/.test(mods) || kind === "interface",
      line: bare.slice(0, decl.index + decl[0].length + mm.index).split("\n").length
    });
  }
  return info;
}

export class ClassResolver {
  private psr4: Array<[string, string[]]> = [];
  private cache = new Map<string, Promise<Lookup>>();
  private ready: Promise<void> | null = null;
  vendorAvailable = false;

  constructor(private readonly root: string) {}

  init(): Promise<void> {
    if (!this.ready) this.ready = this.load();
    return this.ready;
  }

  private async load() {
    const map = new Map<string, Set<string>>();
    const add = (prefix: string, dir: string) => {
      const p = prefix.endsWith("\\") ? prefix : prefix + "\\";
      if (!map.has(p)) map.set(p, new Set());
      map.get(p)!.add(dir);
    };
    try {
      const appCode = path.join(this.root, "app", "code");
      for (const v of await fs.readdir(appCode, { withFileTypes: true })) {
        if (!v.isDirectory()) continue;
        for (const m of await fs.readdir(path.join(appCode, v.name), { withFileTypes: true })) {
          if (m.isDirectory()) add(`${v.name}\\${m.name}\\`, path.join(appCode, v.name, m.name));
        }
      }
    } catch {
      /* no app/code */
    }
    try {
      const psr = await fs.readFile(path.join(this.root, "vendor", "composer", "autoload_psr4.php"), "utf8");
      this.vendorAvailable = true;
      const vendorDir = path.join(this.root, "vendor");
      const re = /'((?:[^'\\]|\\\\)+)'\s*=>\s*array\(([^)]*)\)/g;
      let m: RegExpExecArray | null;
      while ((m = re.exec(psr))) {
        const prefix = m[1].replace(/\\\\/g, "\\");
        const dre = /\$(vendorDir|baseDir)\s*\.\s*'([^']*)'/g;
        let d: RegExpExecArray | null;
        while ((d = dre.exec(m[2]))) add(prefix, path.join(d[1] === "vendorDir" ? vendorDir : this.root, d[2]));
      }
    } catch {
      /* vendor not installed */
    }
    try {
      const composer = JSON.parse(await fs.readFile(path.join(this.root, "composer.json"), "utf8"));
      const psr4 = (composer.autoload?.["psr-4"] ?? {}) as Record<string, string | string[]>;
      for (const [prefix, dirs] of Object.entries(psr4)) for (const d of [dirs].flat()) add(prefix, path.join(this.root, d));
    } catch {
      /* no composer.json */
    }
    this.psr4 = [...map.entries()].map(([p, d]) => [p, [...d]] as [string, string[]]).sort((a, b) => b[0].length - a[0].length);
  }

  /** True when some PSR-4 prefix covers the class's namespace. */
  isKnownNamespace(fqcn: string): boolean {
    return this.psr4.some(([p]) => fqcn.startsWith(p));
  }

  find(fqcn: string): Promise<Lookup> {
    const key = fqcn.replace(/^\\/, "");
    let p = this.cache.get(key);
    if (!p) {
      p = this.lookup(key);
      this.cache.set(key, p);
    }
    return p;
  }

  private async lookup(fqcn: string): Promise<Lookup> {
    await this.init();
    const candidates = this.psr4.filter(([p]) => fqcn.startsWith(p));
    for (const [prefix, dirs] of candidates) {
      const rel = fqcn.slice(prefix.length).split("\\").join(path.sep) + ".php";
      for (const dir of dirs) {
        const file = path.join(dir, rel);
        try {
          const st = await fs.stat(file);
          if (st.size > 2_000_000) return "unknown";
          const info = parseClassSource(fqcn, file, await fs.readFile(file, "utf8"));
          return info ?? "unknown";
        } catch {
          /* try next */
        }
      }
    }
    if (GENERATED.test(fqcn)) {
      const base = fqcn.replace(/(Factory|\\Proxy|\\Interceptor)$/, "").replace(/ExtensionInterface$|Extension$/, "Interface");
      if (base !== fqcn) {
        const b = await this.find(base);
        if (b !== "missing") return "generated";
      }
      return "generated";
    }
    return candidates.length > 0 ? "missing" : "unknown";
  }

  /** Find a method through parents, traits and interfaces. */
  async findMethod(fqcn: string, method: string, depth = 0): Promise<{ info: MethodInfo; owner: ClassInfo } | "missing" | "unknown"> {
    if (depth > 8) return "unknown";
    const c = await this.find(fqcn);
    if (c === "missing") return "missing";
    if (c === "unknown" || c === "generated") return "unknown";
    const own = c.methods.get(method.toLowerCase());
    if (own) return { info: own, owner: c };
    let unknown = false;
    for (const next of [...c.traits, ...(c.parent ? [c.parent] : []), ...c.interfaces]) {
      const r = await this.findMethod(next, method, depth + 1);
      if (typeof r === "object") return r;
      if (r === "unknown" || r === "missing") unknown = true;
    }
    if (/__call/i.test([...c.methods.keys()].join(" "))) return "unknown";
    return unknown ? "unknown" : "missing";
  }

  /** Whether `fqcn` is/extends/implements `target`. Returns "unknown" when the chain cannot be resolved. */
  async isA(fqcn: string, target: string, depth = 0): Promise<boolean | "unknown"> {
    if (fqcn.toLowerCase() === target.toLowerCase()) return true;
    if (depth > 10) return "unknown";
    const c = await this.find(fqcn);
    if (typeof c !== "object") return "unknown";
    let unknown = false;
    for (const next of [...(c.parent ? [c.parent] : []), ...c.interfaces]) {
      const r = await this.isA(next, target, depth + 1);
      if (r === true) return true;
      if (r === "unknown") unknown = true;
    }
    return unknown ? "unknown" : false;
  }
}
