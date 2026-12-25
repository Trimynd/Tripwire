import { describe, expect, it } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import {
  parseServerMessage,
  type AiActivity,
  type PinnedSnapshot,
  type ServerToExtensionMessage,
  type SharedNote,
} from "@tripwire/shared";
import { NotConnectedError } from "../src/bridge";
import type { TripwireBackend } from "../src/peer";
import { matchesTargetAgent } from "../src/store";
import { registerTools } from "../src/tools";

/** Connects a real MCP client to our tools. `browserIsOpen` false makes every browser command fail. */
async function connectAi(browserIsOpen: boolean, initialSnapshots: PinnedSnapshot[] = []) {
  const activities: AiActivity[] = [];
  const notes: SharedNote[] = [];
  let clientName = "test-ai";

  const backend: TripwireBackend = {
    port: () => 43110,
    mode: () => "leader",
    setClientIdentity: (name) => {
      clientName = name;
    },
    getClientName: () => clientName,
    getHealth: async () => ({
      extensionConnected: browserIsOpen,
      status: {
        agents: [{ id: "a1", name: clientName, role: "leader", connectedAt: 1 }],
        tasks: [],
        pinnedCount: initialSnapshots.length,
        noteCount: notes.length,
        lastActivity: null,
      },
      rules: [],
    }),
    listSnapshots: async (limit, options) => {
      const filtered = options?.includeOtherAgents
        ? initialSnapshots
        : initialSnapshots.filter((item) => matchesTargetAgent(item.targetAgent, options?.agentName));
      return filtered.slice(0, limit);
    },
    findSnapshot: async (id) => initialSnapshots.find((item) => item.request.id === id),
    sendToExtension: async (message: ServerToExtensionMessage) => {
      if (!browserIsOpen) throw new NotConnectedError();
      // Go through the extension's own parser, so a message it would ignore fails the test.
      const received = parseServerMessage(JSON.stringify(message));
      if (received?.type === "AI_ACTIVITY") activities.push(received.payload);
    },
    replay: async (requestId) => ({
      correlationId: "c",
      requestId,
      ok: false,
      status: null,
      responseBody: null,
      newConsoleErrors: [],
      error: "Tab closed",
    }),
    postSharedNote: async (input) => {
      const created: SharedNote = {
        id: `n-${notes.length + 1}`,
        from: input.from,
        to: input.to,
        topic: input.topic,
        message: input.message,
        requestId: input.requestId,
        createdAt: Date.now(),
      };
      notes.unshift(created);
      return created;
    },
    waitForTask: async () => initialSnapshots[0] ?? null,
    updateTask: async () => undefined,
    listSharedNotes: async (options) => {
      return notes.filter((n) => {
        if (options?.topic && !n.topic.includes(options.topic)) return false;
        if (options?.recipient && !matchesTargetAgent(n.to, options.recipient)) return false;
        return true;
      });
    },
  };

  const server = new McpServer({ name: "test", version: "1" });
  registerTools(server, { backend });
  const client = new Client({ name: "test-ai", version: "1" });
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(serverSide), client.connect(clientSide)]);
  return { client, activities, notes };
}

describe("AI activity log, status, and shared memory tools", () => {
  it("logs a tool call with the AI's name", async () => {
    const { client, activities } = await connectAi(true);
    await client.callTool({ name: "get_pinned_requests", arguments: {} });
    expect(activities).toMatchObject([
      { kind: "tool", status: "done", client: "test-ai", detail: "Nothing is flagged yet." },
    ]);
  });

  it("logs a failed replay with its reason", async () => {
    const { client, activities } = await connectAi(true);
    const answer = await client.callTool({ name: "replay_with_fault", arguments: { requestId: "r" } });
    expect(answer.isError).toBe(true);
    expect(activities).toMatchObject([{ status: "failed", detail: "Tab closed" }]);
  });

  it("passes on the AI's own note and reason", async () => {
    const { client, activities } = await connectAi(true);
    const note = { message: "Editing authMachine.ts", reason: "A 500 looked like a wrong password", status: "working" };
    await client.callTool({ name: "report_progress", arguments: note });
    expect(activities).toMatchObject([{ kind: "note", status: "working", title: note.message, detail: note.reason }]);
  });

  it("links steps to their pin and passes on code changes", async () => {
    const pin = { request: { id: "pin-1", method: "POST", url: "/login", status: 429 }, activeRule: null, pinnedAt: 1 };
    const { client, activities } = await connectAi(true, [pin as unknown as PinnedSnapshot]);
    const changes = [{ file: "authMachine.ts", before: "", after: "if (status === 429) {}" }];
    await client.callTool({ name: "get_pinned_requests", arguments: {} });
    await client.callTool({ name: "replay_with_fault", arguments: { requestId: "pin-1" } });
    await client.callTool({
      name: "report_progress",
      arguments: { message: "m", reason: "r", status: "done", requestId: "pin-1", changes },
    });
    expect(activities.map((activity) => activity.requestIds)).toEqual([["pin-1"], ["pin-1"], ["pin-1"]]);
    expect(activities[2]?.changes).toEqual(changes);
  });

  it("returns live bridge status including connected agents", async () => {
    const { client } = await connectAi(true);
    const answer = await client.callTool({ name: "get_tripwire_status", arguments: {} });
    const parsed = JSON.parse((answer.content as { text: string }[])[0].text);
    expect(parsed.chromeExtensionConnected).toBe(true);
    expect(parsed.connectedAgents[0].name).toBe("test-ai");
  });

  it("posts and reads shared memory notes across agents", async () => {
    const { client } = await connectAi(true);
    await client.callTool({
      name: "post_shared_note",
      arguments: { message: "I fixed the checkout UI", topic: "checkout", to: "claude-code" },
    });
    const allNotes = await client.callTool({ name: "get_shared_notes", arguments: {} });
    const parsedAll = JSON.parse((allNotes.content as { text: string }[])[0].text);
    expect(parsedAll).toHaveLength(1);
    expect(parsedAll[0]).toMatchObject({ from: "test-ai", to: "claude-code", topic: "checkout" });

    const onlyForMe = await client.callTool({ name: "get_shared_notes", arguments: { onlyForMe: true } });
    const parsedMine = JSON.parse((onlyForMe.content as { text: string }[])[0].text);
    expect(parsedMine).toHaveLength(0);
  });

  it("still answers tools when the browser is closed", async () => {
    const { client } = await connectAi(false);
    const pinned = await client.callTool({ name: "get_pinned_requests", arguments: {} });
    expect(pinned.isError).toBeFalsy();
    const note = await client.callTool({ name: "report_progress", arguments: { message: "m", reason: "r", status: "done" } });
    expect(note.isError).toBe(true);
  });

  it("ignores a malformed activity", () => {
    expect(parseServerMessage(JSON.stringify({ type: "AI_ACTIVITY", payload: { id: "x", status: "odd" } }))).toBeNull();
    const valid = { id: "x", kind: "note", status: "done", title: "t", detail: "d", client: "c", at: 1 };
    expect(parseServerMessage(JSON.stringify({ type: "AI_ACTIVITY", payload: valid }))).not.toBeNull();
    const badChange = { ...valid, changes: [{ file: "a.ts" }] };
    expect(parseServerMessage(JSON.stringify({ type: "AI_ACTIVITY", payload: badChange }))).toBeNull();
  });
});
