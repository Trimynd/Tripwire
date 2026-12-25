#!/usr/bin/env node
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { DEFAULT_BRIDGE_PORT } from "@tripwire/shared";
import { log } from "./log.js";
import { BridgeCoordinator } from "./peer.js";
import { RuleStore, SnapshotStore } from "./store.js";
import { registerTools, SERVER_INSTRUCTIONS } from "./tools.js";

/** Starts the WebSocket bridge (or joins a running one as a peer) and the MCP stdio server. */
async function main(): Promise<void> {
  const port = Number(process.env.TRIPWIRE_PORT ?? DEFAULT_BRIDGE_PORT);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(`TRIPWIRE_PORT must be a port number, got "${process.env.TRIPWIRE_PORT}".`);
  }

  const snapshots = new SnapshotStore();
  const rules = new RuleStore();
  const coordinator = new BridgeCoordinator({
    port,
    snapshots,
    rules,
    allowedExtensionId: process.env.TRIPWIRE_EXTENSION_ID,
  });
  await coordinator.start();

  const server = new McpServer({ name: "tripwire-mcp", version: "0.1.0" }, { instructions: SERVER_INSTRUCTIONS });
  server.server.oninitialized = () => {
    const info = server.server.getClientVersion();
    coordinator.setClientIdentity(info?.name ?? "AI", info?.version);
  };
  registerTools(server, { backend: coordinator });
  await server.connect(new StdioServerTransport());
  log("MCP server ready on stdio");

  let shuttingDown = false;
  const shutdown = async (): Promise<void> => {
    if (shuttingDown) return;
    shuttingDown = true;
    await coordinator.stop();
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
