import { existsSync, statSync } from "node:fs";
import path from "node:path";

/** Where the project root came from; shown to the agent with every result. */
export type RootSource = "MAGENTO_PROJECT_ROOT" | "editor workspace" | "projectRoot argument" | "absolute path" | "server folder" | "unresolved";

export interface AppConfig {
  /** Mutable: refined from the editor's MCP roots, a projectRoot argument or an absolute path. */
  projectRoot: string;
  rootSource: RootSource;
  reviewProfile: string;
  maxFileBytes: number;
}

/**
 * Returns a usable project root from MAGENTO_PROJECT_ROOT, or undefined.
 * An editor can pass a placeholder it did not expand (for example the literal
 * text "${workspaceFolder}"), or a path that does not exist. Both are ignored
 * so the server falls back to the folder it was started in.
 */
export function resolveProjectRoot(raw: string | undefined, cwd: string = process.cwd()): { root: string; ignored?: string } {
  const value = raw?.trim();
  if (!value) return { root: path.resolve(cwd) };
  if (/\$\{[^}]*\}|\$[A-Za-z_][A-Za-z0-9_]*/.test(value)) {
    return { root: path.resolve(cwd), ignored: `MAGENTO_PROJECT_ROOT contains an unexpanded variable (${value})` };
  }
  const candidate = path.resolve(cwd, value);
  try {
    if (statSync(candidate).isDirectory()) return { root: candidate };
  } catch {
    // fall through
  }
  return { root: path.resolve(cwd), ignored: `MAGENTO_PROJECT_ROOT is not an existing folder (${value})` };
}

/** Files that mark a Magento root: bin/magento or app/etc/di.xml. */
const MAGENTO_MARKERS = [path.join("bin", "magento"), path.join("app", "etc", "di.xml")];

export function isMagentoRoot(dir: string): boolean {
  return MAGENTO_MARKERS.some(m => existsSync(path.join(dir, m)));
}

/**
 * Walks up from `start` to the nearest folder that holds a Magento root marker.
 * Returns `start` when none is found, so the open folder is always the default.
 */
export function findMagentoRoot(start: string): string {
  let dir = path.resolve(start);
  for (;;) {
    if (isMagentoRoot(dir)) return dir;
    const parent = path.dirname(dir);
    if (parent === dir) return path.resolve(start);
    dir = parent;
  }
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env, cwd: string = process.cwd()): AppConfig {
  const fromEnv = env.MAGENTO_PROJECT_ROOT?.trim();
  const resolved = resolveProjectRoot(fromEnv, cwd);
  let projectRoot: string;
  let rootSource: AppConfig["rootSource"];
  if (fromEnv && !resolved.ignored) {
    projectRoot = findMagentoRoot(resolved.root);
    rootSource = "MAGENTO_PROJECT_ROOT";
  } else {
    // The server's own folder counts only when it is (inside) a Magento project. Editors such as Cursor can
    // start plugin servers elsewhere; the editor's MCP roots or the agent's projectRoot argument then decide.
    projectRoot = findMagentoRoot(cwd);
    rootSource = isMagentoRoot(projectRoot) ? "server folder" : "unresolved";
  }
  if (resolved.ignored) process.stderr.write(`[magento-review] ${resolved.ignored}; ignored.\n`);
  const parsedMax = Number.parseInt(env.MAGENTO_MAX_FILE_BYTES || "500000", 10);
  return {
    projectRoot,
    rootSource,
    reviewProfile: env.MAGENTO_REVIEW_PROFILE || "standard",
    maxFileBytes: Number.isFinite(parsedMax) && parsedMax > 0 ? parsedMax : 500000
  };
}

/**
 * Points the config at `candidate` (a folder or file inside the project) when it is a usable folder.
 * Returns an error message when it is not.
 */
export function setProjectRoot(config: AppConfig, candidate: string, source: RootSource, requireMagento = false): string | undefined {
  const value = candidate.trim();
  if (!value || /\$\{[^}]*\}/.test(value) || !path.isAbsolute(value)) return `projectRoot must be an absolute folder path (got "${candidate}").`;
  let dir = value;
  try {
    if (!statSync(dir).isDirectory()) dir = path.dirname(dir);
  } catch {
    return `projectRoot ${value} does not exist.`;
  }
  const root = findMagentoRoot(dir);
  if (requireMagento && !isMagentoRoot(root)) return `${value} is not inside a Magento project.`;
  config.projectRoot = root;
  config.rootSource = source;
  return undefined;
}
