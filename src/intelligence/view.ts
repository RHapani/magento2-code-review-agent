/** Layout declarations and template fallback across modules and themes. */
import fs from "node:fs/promises";
import path from "node:path";
import { mapLimit } from "../core/runners.js";
import { childrenNamed, walk, type XmlElement } from "../analyzers/xml/parser.js";
import type { ProjectIndex, ThemeEntry } from "./project-index.js";

export type ViewArea = "frontend" | "adminhtml";

export interface LayoutQuery {
  name?: string;
  blockClass?: string;
  template?: string;
  handle?: string;
}

export interface LayoutHit {
  handle: string;
  action: "declares" | "changes" | "removes" | "restores" | "moves";
  element: string;
  name?: string;
  parent?: string;
  class?: string;
  template?: string;
  ifconfig?: string;
  /** Module or theme the file belongs to. */
  owner: string;
  file: string;
  line: number;
}

interface LayoutFile {
  file: string;
  owner: string;
  handle: string;
}

async function xmlIn(dir: string): Promise<string[]> {
  const entries = await fs.readdir(dir, { withFileTypes: true }).catch(() => []);
  return entries.filter(e => !e.isDirectory() && e.name.endsWith(".xml")).map(e => path.join(dir, e.name)).sort();
}

async function subDirs(dir: string): Promise<string[]> {
  const entries = await fs.readdir(dir, { withFileTypes: true }).catch(() => []);
  return entries.filter(e => e.isDirectory()).map(e => path.join(dir, e.name)).sort();
}

async function overrideFiles(dir: string, depth = 0): Promise<string[]> {
  const out = await xmlIn(dir);
  if (depth < 4) for (const d of await subDirs(dir)) out.push(...(await overrideFiles(d, depth + 1)));
  return out;
}

/** Layout files in merge order: modules in load order (base, then area files), then themes from parent to child. */
async function layoutFiles(index: ProjectIndex, area: ViewArea, themes: ThemeEntry[]): Promise<LayoutFile[]> {
  const out: LayoutFile[] = [];
  const add = (files: string[], owner: string) => files.forEach(file => out.push({ file, owner, handle: path.basename(file, ".xml") }));
  for (const m of index.modules) for (const a of ["base", area]) add(await xmlIn(path.join(m.dir, "view", a, "layout")), m.name);
  for (const t of themes) for (const d of await subDirs(t.dir)) {
    if (!/^[A-Za-z0-9]+_[A-Za-z0-9]+$/.test(path.basename(d))) continue;
    add(await xmlIn(path.join(d, "layout")), `theme ${t.code}`);
    add(await overrideFiles(path.join(d, "layout", "override")), `theme ${t.code} (replaces the original file)`);
  }
  return out;
}

const cls = (s?: string) => s?.trim().replace(/^\\/, "");
const LAYOUT_ELEMENTS = new Set(["block", "referenceBlock", "container", "referenceContainer", "move", "uiComponent"]);

function describe(el: XmlElement, f: LayoutFile, index: ProjectIndex): LayoutHit {
  const args = childrenNamed(el, "arguments").flatMap(a => childrenNamed(a, "argument"));
  const template = el.attrs.template
    ?? args.find(a => a.attrs.name === "template")?.text.trim()
    ?? childrenNamed(el, "action").find(a => a.attrs.method === "setTemplate")?.children[0]?.text.trim();
  let parent: string | undefined;
  for (let p = el.parent; p && !parent; p = p.parent) if (LAYOUT_ELEMENTS.has(p.name)) parent = p.attrs.name;
  const removed = el.attrs.remove;
  const action = el.name === "move" ? "moves"
    : removed === "true" || removed === "1" ? "removes"
    : removed !== undefined ? "restores"
    : el.name.startsWith("reference") ? "changes" : "declares";
  return {
    handle: f.handle,
    action,
    element: el.name,
    name: el.name === "move" ? el.attrs.element : el.attrs.name,
    parent: el.name === "move" ? el.attrs.destination : parent,
    class: cls(el.attrs.class),
    template,
    ifconfig: el.attrs.ifconfig,
    owner: f.owner,
    file: index.rel(f.file),
    line: el.line
  };
}

export async function findLayout(index: ProjectIndex, area: ViewArea, query: LayoutQuery, themes: ThemeEntry[]): Promise<LayoutHit[]> {
  const files = (await layoutFiles(index, area, themes)).filter(f => !query.handle || f.handle === query.handle);
  const docs = new Map<string, LayoutHit[]>();
  await mapLimit(files, 32, async f => {
    const doc = await index.xml(f.file);
    const hits: LayoutHit[] = [];
    for (const el of walk(doc?.root ?? null)) if (LAYOUT_ELEMENTS.has(el.name)) hits.push(describe(el, f, index));
    docs.set(f.file, hits);
  });
  const all = files.flatMap(f => docs.get(f.file) ?? []);
  const byName = !query.name && !query.blockClass && !query.template ? all : all.filter(h =>
    (!query.name || h.name === query.name) &&
    (!query.blockClass || h.class?.toLowerCase() === cls(query.blockClass)!.toLowerCase()) &&
    (!query.template || h.template === query.template)
  );
  if (query.name || !(query.blockClass || query.template)) return byName;
  // Found by class or template: also show what else happens to those blocks (removed, moved, new template).
  const names = new Set(byName.map(h => h.name).filter(Boolean));
  return all.filter(h => byName.includes(h) || (h.action !== "declares" && names.has(h.name)));
}

export interface TemplateFallback {
  /** Used when no theme overrides the template. */
  moduleFile?: string;
  perTheme: Array<{ theme: string; used?: string; overriddenIn: string[]; searched: string[] }>;
}

const isFile = (f: string) => fs.stat(f).then(s => s.isFile(), () => false);

/** Theme fallback for Vendor_Module::path.phtml: theme, its parents, module area files, module base files. */
export async function templateFallback(index: ProjectIndex, area: ViewArea, template: string, themes: ThemeEntry[]): Promise<TemplateFallback> {
  const [moduleName, file] = template.split("::");
  const mod = index.module(moduleName);
  const fromModule = mod ? [area, "base"].map(a => path.join(mod.dir, "view", a, "templates", file)) : [];
  let moduleFile: string | undefined;
  for (const f of fromModule) if (!moduleFile && (await isFile(f))) moduleFile = index.rel(f);
  const perTheme: TemplateFallback["perTheme"] = [];
  for (const t of themes) {
    const inThemes = index.themeChain(t).map(x => path.join(x.dir, moduleName, "templates", file));
    const overriddenIn: string[] = [];
    for (const f of inThemes) if (await isFile(f)) overriddenIn.push(index.rel(f));
    perTheme.push({ theme: t.code, used: overriddenIn[0] ?? moduleFile, overriddenIn, searched: [...inThemes, ...fromModule].map(f => index.rel(f)) });
  }
  return { moduleFile, perTheme };
}
