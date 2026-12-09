#!/usr/bin/env node
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { loadConfig } from "./core/config.js";
import { registerTools } from "./tools/register.js";
import { syncRootsFromClient } from "./core/client-roots.js";
import { SERVER_INSTRUCTIONS } from "./report/guidelines.js";
import { VERSION } from "./version.js";

async function main() {
  const config = loadConfig();
  const server = new McpServer(
    {
      name: "magento2-code-review-agent",
      version: VERSION
    },
    { instructions: SERVER_INSTRUCTIONS }
  );

  const rootsReady = syncRootsFromClient(server.server, config);
  registerTools(server, config, rootsReady);
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main().catch((error: unknown) => {
  // MCP stdio protocol uses stdout; diagnostics must go to stderr.
  console.error("Magento Architect AI failed to start:", error);
  process.exit(1);
});
