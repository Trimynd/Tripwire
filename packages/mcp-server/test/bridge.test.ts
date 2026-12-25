import { afterEach, beforeEach, describe, expect, it } from "vitest";
import WebSocket from "ws";
import type { ConnectedAgent, PinnedSnapshot } from "@tripwire/shared";
import { ExtensionBridge, isOriginAllowed, NotConnectedError } from "../src/bridge";
import { buildRegressionTest } from "../src/exportTest";
import { BridgeCoordinator, isPeerConnection } from "../src/peer";
import { RuleStore, SnapshotStore } from "../src/store";
import { TaskBoard } from "../src/tasks";

const PORT = 43999;
const snapshot = (id: string): PinnedSnapshot => ({
  pinnedAt: 1,
  activeRule: { id: "r", urlPattern: "/api/checkout", profile: "402_PAYMENT_REQUIRED" },
  request: {
    id, pageUrl: "http://localhost:5173/", method: "POST", url: "http://localhost:5173/api/checkout",
    requestHeaders: {}, requestBody: null, status: 402, responseHeaders: {}, responseBody: "{}",
    networkError: null, startedAt: 0, durationMs: 1, chaosProfile: "402_PAYMENT_REQUIRED", consoleErrors: [],
  },
});

/** Opens a socket that pretends to be the extension and waits until it is connected. */
async function connectAs(origin: string): Promise<WebSocket> {
  const socket = new WebSocket(`ws://127.0.0.1:${PORT}`, { origin });
  await new Promise<void>((resolve, reject) => {
    socket.once("open", () => resolve());
    socket.once("error", reject);
  });
  return socket;
}
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe("isOriginAllowed", () => {
  it("accepts only chrome-extension origins", () => {
    expect(isOriginAllowed("chrome-extension://abc")).toBe(true);
    expect(isOriginAllowed("https://evil.example")).toBe(false);
    expect(isOriginAllowed(undefined)).toBe(false);
  });
  it("can pin one extension id", () => {
    expect(isOriginAllowed("chrome-extension://abc", "abc")).toBe(true);
    expect(isOriginAllowed("chrome-extension://xyz", "abc")).toBe(false);
  });
});

describe("ExtensionBridge", () => {
  let bridge: ExtensionBridge;
  let snapshots: SnapshotStore;
  let rules: RuleStore;

  beforeEach(async () => {
    snapshots = new SnapshotStore();
    rules = new RuleStore();
    bridge = new ExtensionBridge({ port: PORT, snapshots, rules });
    await bridge.start();
  });
  afterEach(async () => {
    await bridge.stop();
  });

  it("refuses to send commands when no extension is connected", () => {
    expect(() => bridge.send({ type: "CLEAR_CHAOS_RULES", payload: {} })).toThrow(NotConnectedError);
  });

  it("stores pinned snapshots and synced rules from the extension", async () => {
    const extension = await connectAs("chrome-extension://abc");
    extension.send(JSON.stringify({ type: "PIN_REQUEST", payload: snapshot("req-1") }));
    extension.send(JSON.stringify({ type: "SYNC_STATE", payload: { rules: [snapshot("x").activeRule], pausedAgents: [] } }));
    await wait(100);
    expect(snapshots.list().map((s) => s.request.id)).toEqual(["req-1"]);
    expect(rules.list()).toHaveLength(1);
    extension.close();
  });

  it("completes a replay round trip", async () => {
    const extension = await connectAs("chrome-extension://abc");
    extension.on("message", (data) => {
      const message = JSON.parse(data.toString());
      if (message.type !== "REPLAY_REQUEST") return;
      extension.send(JSON.stringify({
        type: "REPLAY_RESULT",
        payload: { correlationId: message.payload.correlationId, requestId: message.payload.requestId, ok: true, status: 402, responseBody: "{}", newConsoleErrors: [] },
      }));
    });
    const result = await bridge.replay("req-1");
    expect(result).toMatchObject({ ok: true, status: 402, requestId: "req-1" });
    extension.close();
  });

  it("rejects connections from web pages", async () => {
    const socket = new WebSocket(`ws://127.0.0.1:${PORT}`, { origin: "https://evil.example" });
    const closeCode = await new Promise<number>((resolve) => socket.once("close", (code) => resolve(code)));
    expect(closeCode).toBe(1008);
    expect(bridge.isConnected()).toBe(false);
  });

  it("rejects web pages even when they try the /peer path", async () => {
    const socket = new WebSocket(`ws://127.0.0.1:${PORT}/peer`, { origin: "https://evil.example" });
    const closeCode = await new Promise<number>((resolve) => socket.once("close", (code) => resolve(code)));
    expect(closeCode).toBe(1008);
    expect(bridge.isConnected()).toBe(false);
  });
});

describe("TaskBoard", () => {
  const leader: ConnectedAgent = { id: "L", name: "antigravity", role: "leader", connectedAt: 1 };
  const peer: ConnectedAgent = { id: "P", name: "claude-code", role: "peer", connectedAt: 2 };
  let snapshots: SnapshotStore;
  let board: TaskBoard;
  /** Returns "status agentName" of one flagged request. */
  const taskOf = (id: string) => {
    const task = snapshots.findByRequestId(id)?.task;
    return `${task?.status} ${task?.agentName}`;
  };
  /** Flags a request and hands out tasks. */
  const flag = (id: string) => {
    board.addTask(snapshot(id));
    board.assignTasks([leader, peer], true);
  };

  beforeEach(() => {
    snapshots = new SnapshotStore();
    board = new TaskBoard(snapshots);
  });

  it("gives a flag to the leader, to the peer when the leader is busy, and queues the rest", () => {
    flag("one");
    expect(taskOf("one")).toBe("assigned antigravity");
    board.updateTask("one", "working", leader);
    flag("two");
    board.updateTask("two", "working", peer);
    flag("three");
    expect([taskOf("two"), taskOf("three")]).toEqual(["working claude-code", "queued null"]);

    board.updateTask("one", "done", leader);
    board.assignTasks([leader, peer], true);
    expect(taskOf("three")).toBe("assigned antigravity");
  });

  it("skips AIs that are switched off", () => {
    board.setPausedAgents(["Antigravity"]);
    flag("one");
    expect(taskOf("one")).toBe("assigned claude-code");
    board.setPausedAgents(["antigravity", "claude-code"]);
    flag("two");
    expect([taskOf("one"), taskOf("two")]).toEqual(["queued null", "queued null"]);
  });

  it("starts a listening AI right away, and returns its task when it disconnects", () => {
    const received: (string | undefined)[] = [];
    board.startWaiting(peer, (task) => received.push(task?.request.id));
    flag("one");
    expect(received).toEqual(["one"]);
    expect(taskOf("one")).toBe("working claude-code");
    board.assignTasks([leader], true);
    expect(taskOf("one")).toBe("assigned antigravity");
  });
});

describe("TaskBoard waking a sleeping AI", () => {
  const leader: ConnectedAgent = { id: "L", name: "antigravity-client", role: "leader", connectedAt: 1 };
  const peer: ConnectedAgent = { id: "P", name: "claude-code", role: "peer", connectedAt: 2 };

  it("wakes an AI once per flag and keeps the flag for it", () => {
    const snapshots = new SnapshotStore();
    const board = new TaskBoard(snapshots);
    const answers: string[] = [];
    const watch = (name: string, agents = [leader, peer]) => {
      board.startWatching(name, true, agents, (answer) => answers.push(`${name} ${answer}`));
      board.assignTasks(agents, true);
    };
    watch("claude-code");
    expect([board.availabilityOf(leader), board.availabilityOf(peer)]).toEqual(["idle", "listening"]);
    board.addTask(snapshot("one"));
    board.assignTasks([leader, peer], true);
    expect(answers).toEqual(["claude-code flag"]);

    // The leader starts to listen while Claude wakes up: the flag stays Claude's.
    watch("antigravity-client");
    let received: string | undefined;
    board.startWaiting(peer, (task) => (received = task?.request.id));
    board.assignTasks([leader, peer], true);
    expect(received).toBe("one");

    // Claude ends its turn without a report: it is free again, and is not woken for the old flag.
    watch("claude-code");
    expect(snapshots.findByRequestId("one")?.task?.status).toBe("failed");
    watch("claude-code");
    expect(answers).toEqual(["claude-code flag", "claude-code replaced"]);

    // Its app closes: the script is told, so it can exit.
    board.assignTasks([leader], true);
    expect(answers.at(-1)).toBe("claude-code not-connected");
  });

  it("does not wake an AI again when it ignores a flag", () => {
    const board = new TaskBoard(new SnapshotStore());
    let wakeUps = 0;
    const watch = () => {
      board.startWatching("claude-code", true, [peer], (answer) => (wakeUps += answer === "flag" ? 1 : 0));
      board.assignTasks([peer], true);
    };
    watch();
    board.addTask(snapshot("one"));
    board.assignTasks([peer], true);
    watch();
    watch();
    expect(wakeUps).toBe(1);
  });
});

describe("isPeerConnection", () => {
  it("accepts only local /peer connections with no Origin and the peer header", () => {
    expect(isPeerConnection("/peer", undefined, "1")).toBe(true);
    expect(isPeerConnection("/peer", "https://evil.example", "1")).toBe(false);
    expect(isPeerConnection("/peer", "chrome-extension://abc", "1")).toBe(false);
    expect(isPeerConnection("/", undefined, "1")).toBe(false);
    expect(isPeerConnection("/peer", undefined, undefined)).toBe(false);
  });
});

describe("BridgeCoordinator (shared mode for Antigravity + Claude Code)", () => {
  const SHARED_PORT = 43998;
  let first: BridgeCoordinator;
  let second: BridgeCoordinator;

  afterEach(async () => {
    await second?.stop();
    await first?.stop();
  });

  it("lets a second MCP server share the running bridge and forward all tool calls", async () => {
    first = new BridgeCoordinator({ port: SHARED_PORT, snapshots: new SnapshotStore(), rules: new RuleStore() });
    second = new BridgeCoordinator({ port: SHARED_PORT, snapshots: new SnapshotStore(), rules: new RuleStore() });

    await first.start();
    await second.start();
    expect(first.mode()).toBe("leader");
    expect(second.mode()).toBe("peer");

    const extension = new WebSocket(`ws://127.0.0.1:${SHARED_PORT}`, { origin: "chrome-extension://abc" });
    await new Promise<void>((resolve, reject) => {
      extension.once("open", () => resolve());
      extension.once("error", reject);
    });

    const receivedFromExtension: string[] = [];
    extension.on("message", (data) => {
      const text = data.toString();
      receivedFromExtension.push(text);
      const parsed = JSON.parse(text);
      if (parsed.type === "REPLAY_REQUEST") {
        extension.send(
          JSON.stringify({
            type: "REPLAY_RESULT",
            payload: {
              correlationId: parsed.payload.correlationId,
              requestId: parsed.payload.requestId,
              ok: true,
              status: 402,
              responseBody: '{"error":"payment_required"}',
              newConsoleErrors: [],
            },
          })
        );
      }
    });

    // Extension pins a request to the leader; the second (peer) client should see and replay it.
    extension.send(JSON.stringify({ type: "PIN_REQUEST", payload: snapshot("shared-req-1") }));
    await wait(100);

    const peerList = await second.listSnapshots(10);
    expect(peerList.map((item) => item.request.id)).toEqual(["shared-req-1"]);

    const found = await second.findSnapshot("shared-req-1");
    expect(found?.request.id).toBe("shared-req-1");

    await second.sendToExtension({
      type: "SET_CHAOS_RULE",
      payload: { id: "rule-1", urlPattern: "/api/checkout", profile: "500_SERVER_ERROR" },
    });
    await wait(50);
    expect(receivedFromExtension.some((raw) => raw.includes("500_SERVER_ERROR"))).toBe(true);

    // A flag starts an AI that is already waiting, also when that AI is a peer.
    second.setClientIdentity("claude-code");
    await wait(50);
    const stopSignal = new AbortController().signal;
    const waiting = second.waitForTask(5_000, stopSignal);
    expect((await waiting)?.request.id).toBe("shared-req-1");
    await second.updateTask("shared-req-1", "done");
    const nextTask = second.waitForTask(5_000, stopSignal);
    await wait(50);
    extension.send(JSON.stringify({ type: "PIN_REQUEST", payload: snapshot("shared-req-2") }));
    expect((await nextTask)?.request.id).toBe("shared-req-2");

    const replayResult = await second.replay("shared-req-1");
    expect(replayResult).toMatchObject({ ok: true, status: 402, requestId: "shared-req-1" });

    extension.close();
  });

  it("promotes the peer to leader automatically when the first server stops", async () => {
    first = new BridgeCoordinator({ port: SHARED_PORT, snapshots: new SnapshotStore(), rules: new RuleStore() });
    second = new BridgeCoordinator({ port: SHARED_PORT, snapshots: new SnapshotStore(), rules: new RuleStore() });

    await first.start();
    first.setClientIdentity("claude-code", "1.0.0");
    await second.start();
    second.setClientIdentity("antigravity", "2.0.0");
    expect(second.mode()).toBe("peer");

    // Share a note while first is leader, then verify both agents see it and it survives failover.
    await first.postSharedNote({
      from: "claude-code",
      to: "antigravity",
      topic: "handoff",
      message: "API fix done, please check UI.",
    });
    const healthBefore = await second.getHealth();
    expect(healthBefore.status.agents.map((agent) => agent.name)).toEqual(["claude-code", "antigravity"]);

    const notesViaPeer = await second.listSharedNotes({ recipient: "antigravity" });
    expect(notesViaPeer).toHaveLength(1);
    expect(notesViaPeer[0]?.message).toBe("API fix done, please check UI.");

    await first.stop();
    await wait(350);
    expect(second.mode()).toBe("leader");

    // Shared memory note survived leader failover via mirroring.
    const notesAfterFailover = await second.listSharedNotes();
    expect(notesAfterFailover).toHaveLength(1);
    expect(notesAfterFailover[0]?.from).toBe("claude-code");
  });
});

describe("SnapshotStore and buildRegressionTest", () => {
  it("keeps newest first, replaces duplicates and caps at 50", () => {
    const store = new SnapshotStore();
    for (let i = 0; i < 60; i++) store.add(snapshot(`r${i}`));
    store.add(snapshot("r59"));
    expect(store.list()).toHaveLength(50);
    expect(store.list()[0]?.request.id).toBe("r59");
    expect(store.findByRequestId("r0")).toBeUndefined();
  });
  it("generates tests that mention the endpoint and fault", () => {
    const playwright = buildRegressionTest(snapshot("a"), "playwright");
    expect(playwright).toContain("**/api/checkout");
    expect(playwright).toContain("status: 402");
    const vitest = buildRegressionTest(snapshot("a"), "vitest");
    expect(vitest).toContain("vi.stubGlobal");
    expect(vitest).toContain("402");
  });
});
