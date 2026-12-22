/**
 * File discovery and classification for directory / project scans.
 */
import fs from "node:fs/promises";
import path from "node:path";
import type { FileKind } from "../analyzers/types.js";

const SKIP_DIRS = new Set(["node_modules", ".git", ".idea", ".vscode", "generated", ".cache", "coverage", ".svn"]);
const SKIP_PATHS = [/^var(\/|$)/, /^pub\/(static|media)(\/|$)/, /^dev\/tests\/(acceptance|static|integration\/tmp)(\/|$)/, /(^|\/)web\/tailwind\/node_modules(\/|$)/];

export function fileKind(rel: string): FileKind | null {
  const p = rel.replace(/\\/g, "/");
  const base = path.posix.basename(p);
  const lower = base.toLowerCase();
  if (lower === "requirejs-config.js") return "requirejs-config";
  if (lower === "composer.json") return "composer";
  if (lower === ".gitignore") return "gitignore";
  if (lower === ".htaccess") return "htaccess";
  if (/^dockerfile/i.test(base) || /\.dockerfile$/i.test(base)) return "dockerfile";
  if (/^(docker-)?compose[\w.-]*\.ya?ml$/i.test(base)) return "compose";
  if (/(^|\/)\.github\/workflows\/[^/]+\.ya?ml$/.test(p) || /^(\.gitlab-ci|bitbucket-pipelines|azure-pipelines|\.circleci\/config)\.ya?ml$/.test(p) || /(^|\/)Jenkinsfile$/.test(p)) return "workflow";
  if (/^nginx[\w.-]*\.conf(\.sample)?$/i.test(base) || /\.nginx(\.conf)?$/.test(base)) return "nginx";
  if (p === "app/etc/config.php") return "other";
  if (/(^|\/)\.magento(\.app)?(\.yaml|\/[\w.-]+\.ya?ml)$/.test(p) || /(^|\/)\.magento\.env\.yaml$/.test(p)) return "other";
  const ext = path.posix.extname(lower);
  switch (ext) {
    case ".php":
      return "php";
    case ".phtml":
      return "phtml";
    case ".xml":
      return "xml";
    case ".js":
      return lower.endsWith(".min.js") ? null : "js";
    case ".html":
      if (/(^|\/)view\/\w+\/email\/[^/]+\.html$/.test(p)) return "email";
      return /\/(web\/template|templates?)\//.test(p) ? "html" : null;
    case ".less":
      return "less";
    case ".css":
      return lower.endsWith(".min.css") ? null : "css";
    case ".graphqls":
      return "graphqls";
    case ".sh":
      return "shell";
    case ".json":
      return "json";
    default:
      return null;
  }
}

export interface WalkOptions {
  maxFiles: number;
  includeVendor: boolean;
}

export interface WalkResult {
  files: string[];
  truncated: boolean;
  skippedLarge: number;
}

/** Project-level scope for a full Magento install: custom code and config only. */
export const MAGENTO_ROOT_SCOPE = ["app/code", "app/design", "app/etc/config.php", "composer.json", ".gitignore", ".htaccess", ".github", ".gitlab-ci.yml", "bitbucket-pipelines.yml", ".magento.app.yaml", ".magento", "Dockerfile", "docker-compose.yml", "docker-compose.yaml", "compose.yaml", "nginx.conf", "nginx.conf.sample", "deploy", "scripts", "bin"];

export async function walk(root: string, startRel: string, opts: WalkOptions): Promise<WalkResult> {
  const files: string[] = [];
  let truncated = false;
  const visit = async (rel: string): Promise<void> => {
    if (files.length >= opts.maxFiles) {
      truncated = true;
      return;
    }
    const abs = path.join(root, rel);
    let st;
    try {
      st = await fs.lstat(abs);
    } catch {
      return;
    }
    if (st.isSymbolicLink()) return;
    const norm = rel.split(path.sep).join("/");
    if (st.isDirectory()) {
      const name = path.basename(abs);
      if (SKIP_DIRS.has(name) && norm !== startRel) return;
      if (name === "vendor" && !opts.includeVendor && norm !== startRel) return;
      if (SKIP_PATHS.some(re => re.test(norm)) && norm !== startRel) return;
      let entries;
      try {
        entries = await fs.readdir(abs, { withFileTypes: true });
      } catch {
        return;
      }
      entries.sort((a, b) => a.name.localeCompare(b.name));
      for (const e of entries) await visit(path.join(rel, e.name));
      return;
    }
    if (st.isFile() && fileKind(norm)) files.push(norm);
  };
  await visit(startRel === "." ? "" : startRel);
  return { files: files.map(f => f.replace(/^\//, "")), truncated, skippedLarge: 0 };
}
