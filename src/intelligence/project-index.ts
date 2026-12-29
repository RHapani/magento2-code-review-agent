/**
 * Modules, themes and merged-file order of the open project, as Magento sees them:
 * enabled modules in app/etc/config.php order, then area files after global files.
 * Everything is read from disk; no PHP runs and app/etc/env.php is never opened.
 */
import fs from "node:fs/promises";
import path from "node:path";
import { mapLimit } from "../core/runners.js";
import { childrenNamed, parseXml, type XmlDocument } from "../analyzers/xml/parser.js";
import { parsePhpReturnArray, type PhpArray } from "./php-array.js";

export const AREAS = ["global", "frontend", "adminhtml", "webapi_rest", "webapi_soap", "graphql", "crontab"] as const;
export type Area = (typeof AREAS)[number];

export interface ModuleEntry {
  name: string;
  dir: string;
}

export interface ThemeEntry {
  area: string;
  code: string;
  dir: string;
  parent?: string;
}

/** One XML file taking part in a merge, in merge order. */
export interface SourceFile {
  file: string;
  doc: XmlDocument;
  module?: string;
  area: Area;
}

/** Parsed files, reused while size and mtime are unchanged, so edits are always picked up. */
const xmlCache = new Map<string, { stamp: string; doc: XmlDocument }>();
const MAX_CACHED = 6000;

async function readDirs(dir: string): Promise<string[]> {
  try {
    const entries = await fs.readdir(dir, { withFileTypes: true });
    return entries.filter(e => e.isDirectory() || e.isSymbolicLink()).map(e => path.join(dir, e.name)).sort();
  } catch {
    return [];
  }
}

const readText = (file: string) => fs.readFile(file, "utf8").catch(() => undefined);

export class ProjectIndex {
  /** Enabled modules in load order. */
  modules: ModuleEntry[] = [];
  themes: ThemeEntry[] = [];
  configPhp?: PhpArray;
  /** Limits of this answer (missing vendor/, no config.php, malformed files...). */
  readonly notes = new Set<string>();

  private constructor(readonly root: string) {}

  static async load(root: string): Promise<ProjectIndex> {
    const index = new ProjectIndex(root);
    await index.discover();
    return index;
  }

  rel(file: string): string {
    return path.relative(this.root, file).split(path.sep).join("/");
  }

  module(name: string): ModuleEntry | undefined {
    return this.modules.find(m => m.name === name);
  }

  theme(area: string, code: string): ThemeEntry | undefined {
    return this.themes.find(t => t.area === area && t.code === code);
  }

  /** The theme followed by its parents. */
  themeChain(theme: ThemeEntry): ThemeEntry[] {
    const chain: ThemeEntry[] = [];
    for (let t: ThemeEntry | undefined = theme; t && !chain.includes(t); t = t.parent ? this.theme(t.area, t.parent) : undefined) {
      chain.push(t);
      if (t.parent && !this.theme(t.area, t.parent)) this.notes.add(`Parent theme ${t.parent} of ${t.code} was not found; its files are not part of this answer.`);
    }
    return chain;
  }

  private async discover() {
    const registrations = new Set<string>([path.join(this.root, "registration.php")]);
    // Composer lists every package's registration.php here, whatever folder it sits in.
    const autoload = await readText(path.join(this.root, "vendor", "composer", "autoload_files.php"));
    if (autoload) {
      for (const m of autoload.matchAll(/\$(vendorDir|baseDir)\s*\.\s*'([^']*registration\.php)'/g)) registrations.add(path.join(this.root, m[1] === "vendorDir" ? "vendor" : "", m[2]));
    } else this.notes.add("vendor/ is not installed (no vendor/composer/autoload_files.php): Magento core and Composer modules are not part of this answer.");
    for (const vendor of await readDirs(path.join(this.root, "app", "code"))) for (const dir of await readDirs(vendor)) registrations.add(path.join(dir, "registration.php"));
    for (const area of await readDirs(path.join(this.root, "app", "design"))) for (const vendor of await readDirs(area)) for (const dir of await readDirs(vendor)) registrations.add(path.join(dir, "registration.php"));

    const found = new Map<string, ModuleEntry>();
    const sources = new Map<string, string>();
    await mapLimit([...registrations], 32, async file => {
      const src = await readText(file);
      if (src) sources.set(file, src);
    });
    for (const file of registrations) {
      const src = sources.get(file);
      if (!src) continue;
      for (const m of src.matchAll(/ComponentRegistrar::(MODULE|THEME)\s*,\s*['"]([^'"]+)['"]\s*,\s*__DIR__\s*(?:\.\s*['"]([^'"]*)['"])?/g)) {
        const dir = path.join(path.dirname(file), m[3] ?? "");
        if (m[1] === "MODULE") {
          if (!found.has(m[2])) found.set(m[2], { name: m[2], dir });
        } else {
          const [area, ...code] = m[2].split("/");
          this.themes.push({ area, code: code.join("/"), dir });
        }
      }
    }
    for (const t of this.themes) t.parent = /<parent>\s*([^<\s]+)\s*<\/parent>/.exec((await readText(path.join(t.dir, "theme.xml"))) ?? "")?.[1];
    await this.orderModules(found);
  }

  private async orderModules(found: Map<string, ModuleEntry>) {
    const src = await readText(path.join(this.root, "app", "etc", "config.php"));
    if (src !== undefined) this.configPhp = parsePhpReturnArray(src);
    const listed = this.configPhp?.get("modules");
    if (listed instanceof Map) {
      let absent = 0;
      for (const [name, on] of listed) {
        const m = found.get(name);
        if (on && m) this.modules.push(m);
        else if (on) absent++;
      }
      if (absent) this.notes.add(`${absent} enabled module(s) in app/etc/config.php were not found on disk; their configuration is missing from this answer.`);
      const unlisted = [...found.keys()].filter(n => !listed.has(n));
      if (unlisted.length) this.notes.add(`Ignored because app/etc/config.php does not list them (run setup:upgrade): ${unlisted.slice(0, 10).join(", ")}${unlisted.length > 10 ? ` and ${unlisted.length - 10} more` : ""}.`);
      return;
    }
    this.notes.add(`${src === undefined ? "app/etc/config.php was not found" : "app/etc/config.php could not be read as a plain array"}: every module is treated as enabled and the load order is estimated from <sequence>, so the winner between modules may differ.`);
    const sequence = new Map<string, string[]>();
    for (const m of found.values()) {
      const doc = await this.xml(path.join(m.dir, "etc", "module.xml"));
      const mod = doc?.root && childrenNamed(doc.root, "module")[0];
      const seq = mod && childrenNamed(mod, "sequence")[0];
      sequence.set(m.name, seq ? childrenNamed(seq, "module").map(s => s.attrs.name ?? "") : []);
    }
    const isCore = (n: string) => (n.startsWith("Magento_") ? 0 : 1);
    const names = [...found.keys()].sort((a, b) => isCore(a) - isCore(b) || a.localeCompare(b));
    const seen = new Set<string>();
    const visit = (name: string) => {
      if (seen.has(name) || !found.has(name)) return;
      seen.add(name);
      for (const s of sequence.get(name) ?? []) visit(s);
      this.modules.push(found.get(name)!);
    };
    names.forEach(visit);
  }

  async xml(file: string): Promise<XmlDocument | undefined> {
    let stamp: string;
    try {
      const st = await fs.stat(file);
      if (!st.isFile()) return undefined;
      stamp = `${st.size}:${st.mtimeMs}`;
    } catch {
      return undefined;
    }
    let hit = xmlCache.get(file);
    if (hit?.stamp !== stamp) {
      const src = await readText(file);
      if (src === undefined) return undefined;
      if (xmlCache.size >= MAX_CACHED) xmlCache.clear();
      hit = { stamp, doc: parseXml(src) };
      xmlCache.set(file, hit);
    }
    if (hit.doc.errors.length) this.notes.add(`${this.rel(file)} is not well-formed XML (line ${hit.doc.errors[0].line}: ${hit.doc.errors[0].message}); results from it may be incomplete.`);
    return hit.doc;
  }

  /** etc/<name> of every enabled module in merge order: global files, then the area's files. */
  async configFiles(name: string, area: Area): Promise<SourceFile[]> {
    const wanted: Array<Omit<SourceFile, "doc">> = [];
    if (name === "di.xml") {
      const etc = path.join(this.root, "app", "etc");
      for (const file of [path.join(etc, name), ...(await readDirs(etc)).map(d => path.join(d, name))]) wanted.push({ file, area: "global" });
    }
    for (const a of area === "global" ? (["global"] as Area[]) : (["global", area] as Area[])) {
      for (const m of this.modules) wanted.push({ file: path.join(m.dir, "etc", a === "global" ? "" : a, name), module: m.name, area: a });
    }
    const docs = new Map<string, XmlDocument>();
    await mapLimit(wanted, 32, async w => {
      const doc = await this.xml(w.file);
      if (doc?.root) docs.set(w.file, doc);
    });
    return wanted.flatMap(w => (docs.has(w.file) ? [{ ...w, doc: docs.get(w.file)! }] : []));
  }
}
