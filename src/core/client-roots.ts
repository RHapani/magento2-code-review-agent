import { statSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { RootsListChangedNotificationSchema } from "@modelcontextprotocol/sdk/types.js";
import { findMagentoRoot, isMagentoRoot, setProjectRoot, type AppConfig } from "./config.js";

/** Sources that must not be overridden by the editor's roots. */
const PINNED = new Set<AppConfig["rootSource"]>(["MAGENTO_PROJECT_ROOT", "projectRoot argument"]);

/** First usable file:// root folder, preferring one that is (inside) a Magento project. */
export function pickRoot(uris: string[]): string | undefined {
  const dirs = uris
    .filter(u => u.startsWith("file://"))
    .map(u => { try { return fileURLToPath(u); } catch { return undefined; } })
    .filter((d): d is string => Boolean(d) && (() => { try { return statSync(d!).isDirectory(); } catch { return false; } })());
  return dirs.find(d => isMagentoRoot(findMagentoRoot(d))) ?? dirs[0];
}

/**
 * Asks the editor for its workspace folders (MCP roots) once the session starts and again whenever they change.
 * Cursor and other editors may start plugin servers outside the project, so this is how the server learns
 * which folder is open. Returns a function that tool calls await (bounded) before they read the root.
 */
export function syncRootsFromClient(server: Server, config: AppConfig, timeoutMs = 3000): () => Promise<void> {
  let pending: Promise<void> = Promise.resolve();

  const refresh = () => {
    if (PINNED.has(config.rootSource)) return;
    if (!server.getClientCapabilities()?.roots) return;
    pending = server
      .listRoots(undefined, { timeout: timeoutMs })
      .then(({ roots }) => {
        if (PINNED.has(config.rootSource)) return;
        const dir = pickRoot(roots.map(r => r.uri));
        if (dir) setProjectRoot(config, dir, "editor workspace");
      })
      .catch(error => {
        process.stderr.write(`[magento-review] could not read the editor's workspace roots: ${error instanceof Error ? error.message : String(error)}\n`);
      });
  };

  const previous = server.oninitialized;
  server.oninitialized = () => {
    previous?.();
    refresh();
  };
  server.setNotificationHandler(RootsListChangedNotificationSchema, async () => refresh());

  return () => Promise.race([pending, new Promise<void>(r => setTimeout(r, timeoutMs).unref())]);
}
