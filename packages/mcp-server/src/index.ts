#!/usr/bin/env node
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { DEFAULT_BRIDGE_PORT } from "@chaosbridge/shared";
import { ExtensionBridge } from "./bridge.js";
import { log } from "./log.js";
import { RuleStore, SnapshotStore } from "./store.js";
import { registerTools } from "./tools.js";

/** Starts the WebSocket bridge and the MCP stdio server, and shuts both down cleanly. */
async function main(): Promise<void> {
  const port = Number(process.env.CHAOSBRIDGE_PORT ?? DEFAULT_BRIDGE_PORT);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(`CHAOSBRIDGE_PORT must be a port number, got "${process.env.CHAOSBRIDGE_PORT}".`);
  }

  const snapshots = new SnapshotStore();
  const rules = new RuleStore();
  const bridge = new ExtensionBridge({
    port,
    snapshots,
    rules,
    allowedExtensionId: process.env.CHAOSBRIDGE_EXTENSION_ID,
  });
  await bridge.start();

  const server = new McpServer({ name: "chaosbridge-mcp", version: "0.1.0" });
  registerTools(server, { bridge, snapshots });
  await server.connect(new StdioServerTransport());
  log("MCP server ready on stdio");

  let shuttingDown = false;
  const shutdown = async (): Promise<void> => {
    if (shuttingDown) return;
    shuttingDown = true;
    await bridge.stop();
    process.exit(0);
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
  process.stdin.on("close", shutdown); // the AI client went away
}

main().catch((error: unknown) => {
  log("fatal:", error instanceof Error ? error.message : error);
  process.exit(1);
});
