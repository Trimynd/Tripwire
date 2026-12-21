import { afterEach, beforeEach, describe, expect, it } from "vitest";
import WebSocket from "ws";
import type { PinnedSnapshot } from "@chaosbridge/shared";
import { ExtensionBridge, isOriginAllowed, NotConnectedError } from "../src/bridge";
import { buildRegressionTest } from "../src/exportTest";
import { RuleStore, SnapshotStore } from "../src/store";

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
    extension.send(JSON.stringify({ type: "SYNC_STATE", payload: { rules: [snapshot("x").activeRule] } }));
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
