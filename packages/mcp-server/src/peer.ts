import { randomUUID } from "node:crypto";
import WebSocket from "ws";
import {
  BRIDGE_HOST,
  REPLAY_TIMEOUT_MS,
  type ConnectedAgent,
  type PinnedSnapshot,
  type ReplayResult,
  type ServerToExtensionMessage,
  type SharedNote,
} from "@tripwire/shared";
import { ExtensionBridge, PortInUseError, type BridgeHealthSnapshot, type NewNoteInput } from "./bridge.js";
import { log } from "./log.js";
import { SharedNoteStore, type RuleStore, type SnapshotStore } from "./store.js";

// Lets multiple AI clients (Claude Code, Antigravity, Cursor, etc.) run tripwire-mcp at the same time.
// The first server binds ws://127.0.0.1:<port> as the "leader" and talks to the Chrome extension.
// Any other server connects to ws://127.0.0.1:<port>/peer as a "peer" and forwards its tool calls.
// Snapshots and shared notes are mirrored to peers so if the leader exits, a peer takes over without losing state.

/** Path on the local WebSocket server used by secondary MCP server processes. */
export const PEER_PATH = "/peer";

/** Header that identifies a local tripwire-mcp peer process (browsers cannot send custom WS headers). */
export const PEER_HEADER_NAME = "x-tripwire-peer";
export const PEER_HEADER_VALUE = "1";

const PEER_HANDSHAKE_TIMEOUT_MS = 2_000;
const PEER_RPC_TIMEOUT_MS = REPLAY_TIMEOUT_MS + 2_000;
const FAILOVER_RETRY_DELAY_MS = 150;
const WAIT_RETRY_DELAY_MS = 500;

export interface ListSnapshotsOptions {
  agentName?: string;
  includeOtherAgents?: boolean;
}

export interface ListSharedNotesOptions {
  limit?: number;
  topic?: string;
  recipient?: string;
}

/** Common interface used by MCP tools, whether this process is the leader or a forwarding peer. */
export interface TripwireBackend {
  port(): number;
  mode(): CoordinatorMode;
  setClientIdentity(name: string, version?: string): void;
  getClientName(): string;
  getHealth(): Promise<BridgeHealthSnapshot>;
  listSnapshots(limit: number, options?: ListSnapshotsOptions): Promise<PinnedSnapshot[]>;
  findSnapshot(requestId: string): Promise<PinnedSnapshot | undefined>;
  sendToExtension(message: ServerToExtensionMessage): Promise<void>;
  replay(requestId: string): Promise<ReplayResult>;
  postSharedNote(input: NewNoteInput): Promise<SharedNote>;
  listSharedNotes(options?: ListSharedNotesOptions): Promise<SharedNote[]>;
  waitForTask(waitMs: number, signal: AbortSignal): Promise<PinnedSnapshot | null>;
  updateTask(requestId: string, status: "working" | "done" | "failed"): Promise<void>;
}

/** The payload of a command sent from a peer MCP server to the leader (before adding its correlation id). */
export type PeerRequestBody =
  | { action: "hello"; agent?: ConnectedAgent }
  | { action: "register_agent"; agent: ConnectedAgent }
  | { action: "get_health" }
  | { action: "list_snapshots"; limit: number; agentName?: string; includeOtherAgents?: boolean }
  | { action: "find_snapshot"; requestId: string }
  | { action: "send"; message: ServerToExtensionMessage }
  | { action: "replay"; requestId: string }
  | { action: "post_note"; note: NewNoteInput }
  | { action: "list_notes"; limit?: number; topic?: string; recipient?: string }
  | { action: "wait_for_task"; waitMs: number }
  | { action: "cancel_wait" }
  | { action: "watch"; agentName: string; turnEnded: boolean }
  | { action: "update_task"; requestId: string; status: "working" | "done" | "failed" };

/** A command sent from a peer MCP server to the leader MCP server. */
export type PeerRequest = PeerRequestBody & { id: string };

/** The leader's reply to a single PeerRequest. */
export interface PeerResponse {
  id: string;
  ok: boolean;
  result?: unknown;
  error?: string;
}

/** An unsolicited mirror event pushed from the leader to every connected peer. */
interface PeerMirrorEvent {
  event: "mirror_state";
  snapshots: PinnedSnapshot[];
  notes: SharedNote[];
}

export type CoordinatorMode = "leader" | "peer" | "port-conflict" | "stopped";

export interface CoordinatorOptions {
  port: number;
  snapshots: SnapshotStore;
  rules: RuleStore;
  notes?: SharedNoteStore;
  allowedExtensionId?: string;
}

interface PendingPeerCall {
  resolve: (value: unknown) => void;
  reject: (error: Error) => void;
  timer: NodeJS.Timeout;
}

/**
 * Checks whether an incoming WebSocket upgrade belongs to a local tripwire-mcp peer process.
 * Browsers always attach an Origin header and cannot attach custom headers on WebSockets,
 * so requiring no Origin plus our custom header keeps web pages locked out.
 */
export function isPeerConnection(
  url: string | undefined,
  origin: string | undefined,
  peerHeader: string | string[] | undefined
): boolean {
  if (url !== PEER_PATH) return false;
  if (origin !== undefined) return false;
  return peerHeader === PEER_HEADER_VALUE;
}

/** Parses raw WebSocket text into a PeerRequest, or returns null when malformed. */
export function parsePeerRequest(raw: string): PeerRequest | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (typeof parsed !== "object" || parsed === null) return null;
  const candidate = parsed as { id?: unknown; action?: unknown };
  if (typeof candidate.id !== "string" || typeof candidate.action !== "string") return null;
  return candidate as PeerRequest;
}

/** Parses raw WebSocket text from the leader into a PeerResponse or PeerMirrorEvent, or null. */
function parseLeaderFrame(raw: string): PeerResponse | PeerMirrorEvent | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (typeof parsed !== "object" || parsed === null) return null;
  const candidate = parsed as { id?: unknown; ok?: unknown; event?: unknown };
  if (candidate.event === "mirror_state") return candidate as PeerMirrorEvent;
  if (typeof candidate.id === "string" && typeof candidate.ok === "boolean") {
    return candidate as PeerResponse;
  }
  return null;
}

/**
 * Owns the local bridge lifecycle so multiple AI clients can share one Chrome extension,
 * see who else is connected, target pins, and exchange shared memory notes.
 */
export class BridgeCoordinator implements TripwireBackend {
  private currentMode: CoordinatorMode = "stopped";
  private leader: ExtensionBridge | null = null;
  private peerSocket: WebSocket | null = null;
  private pendingCalls = new Map<string, PendingPeerCall>();
  private reconnectTimer: NodeJS.Timeout | null = null;
  private stopping = false;
  private readonly notes: SharedNoteStore;
  private readonly agentId = randomUUID();
  private readonly connectedAt = Date.now();
  private clientName = "AI";
  private clientVersion?: string;

  constructor(private readonly options: CoordinatorOptions) {
    this.notes = options.notes ?? new SharedNoteStore();
  }

  /** Returns the configured local TCP port. */
  port(): number {
    return this.options.port;
  }

  /** Returns the coordinator's current role ("leader", "peer", "port-conflict", or "stopped"). */
  mode(): CoordinatorMode {
    return this.currentMode;
  }

  /** Returns the connected AI client's name (for example "claude-code" or "antigravity"). */
  getClientName(): string {
    return this.clientName;
  }

  /** Builds a ConnectedAgent snapshot representing this MCP server process. */
  private ownAgentRecord(): ConnectedAgent {
    return {
      id: this.agentId,
      name: this.clientName,
      version: this.clientVersion,
      role: this.currentMode === "leader" ? "leader" : "peer",
      connectedAt: this.connectedAt,
    };
  }

  /** Records the MCP client's name and version from the initialize handshake and notifies the bridge. */
  setClientIdentity(name: string, version?: string): void {
    const trimmed = name.trim();
    this.clientName = trimmed.length > 0 ? trimmed : "AI";
    this.clientVersion = version;
    if (this.currentMode === "leader" && this.leader) {
      this.leader.setLeaderAgent(this.ownAgentRecord());
      return;
    }
    if (this.currentMode === "peer" && this.peerSocket && this.peerSocket.readyState === WebSocket.OPEN) {
      void this.sendRpcOnSocket(
        this.peerSocket,
        { action: "register_agent", agent: this.ownAgentRecord() },
        PEER_HANDSHAKE_TIMEOUT_MS
      ).catch(() => undefined);
    }
  }

  /** Starts as leader if the port is free; otherwise joins the running Tripwire server as a peer. */
  async start(): Promise<void> {
    this.stopping = false;
    await this.becomeLeaderOrPeer();
  }

  /** Stops the leader server or peer connection and fails any in-flight forwarded calls. */
  async stop(): Promise<void> {
    this.stopping = true;
    this.currentMode = "stopped";
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    this.rejectAllPending("Tripwire MCP server is shutting down.");
    if (this.peerSocket) {
      this.peerSocket.close();
      this.peerSocket = null;
    }
    if (this.leader) {
      await this.leader.stop();
      this.leader = null;
    }
  }

  /** Returns live bridge health, connected agents, active rules, and pin/note counts. */
  async getHealth(): Promise<BridgeHealthSnapshot> {
    await this.recoverIfNeeded();
    if (this.currentMode === "leader" && this.leader) {
      return this.leader.getHealth();
    }
    const result = await this.callLeader({ action: "get_health" });
    return result as BridgeHealthSnapshot;
  }

  /** Returns up to `limit` pinned snapshots from the active leader, filtered by target agent when set. */
  async listSnapshots(limit: number, options?: ListSnapshotsOptions): Promise<PinnedSnapshot[]> {
    await this.recoverIfNeeded();
    if (this.currentMode === "leader") {
      return this.options.snapshots.listForAgent(limit, options?.agentName, options?.includeOtherAgents);
    }
    const result = await this.callLeader({
      action: "list_snapshots",
      limit,
      agentName: options?.agentName,
      includeOtherAgents: options?.includeOtherAgents,
    });
    return result as PinnedSnapshot[];
  }

  /** Looks up one pinned snapshot by request id on the active leader. */
  async findSnapshot(requestId: string): Promise<PinnedSnapshot | undefined> {
    await this.recoverIfNeeded();
    if (this.currentMode === "leader") {
      return this.options.snapshots.findByRequestId(requestId);
    }
    const result = await this.callLeader({ action: "find_snapshot", requestId });
    return (result as PinnedSnapshot | null) ?? undefined;
  }

  /** Sends a rule or activity message to the Chrome extension via the active leader. */
  async sendToExtension(message: ServerToExtensionMessage): Promise<void> {
    await this.recoverIfNeeded();
    if (this.currentMode === "leader" && this.leader) {
      this.leader.send(message);
      return;
    }
    await this.callLeader({ action: "send", message });
  }

  /** Replays a pinned request in Chrome via the active leader. */
  async replay(requestId: string): Promise<ReplayResult> {
    await this.recoverIfNeeded();
    if (this.currentMode === "leader" && this.leader) {
      return this.leader.replay(requestId);
    }
    const result = await this.callLeader({ action: "replay", requestId });
    return result as ReplayResult;
  }

  /** Posts a note into Tripwire's local shared memory so other connected agents can read it. */
  async postSharedNote(input: NewNoteInput): Promise<SharedNote> {
    await this.recoverIfNeeded();
    if (this.currentMode === "leader" && this.leader) {
      return this.leader.postSharedNote(input);
    }
    const result = await this.callLeader({ action: "post_note", note: input });
    return result as SharedNote;
  }

  /** Lists shared memory notes posted by connected agents or the developer. */
  async listSharedNotes(options?: ListSharedNotesOptions): Promise<SharedNote[]> {
    await this.recoverIfNeeded();
    if (this.currentMode === "leader" && this.leader) {
      return this.leader.listSharedNotes(options);
    }
    const result = await this.callLeader({
      action: "list_notes",
      limit: options?.limit,
      topic: options?.topic,
      recipient: options?.recipient,
    });
    return result as SharedNote[];
  }

  /**
   * Waits up to `waitMs` for a flagged request. Returns it, or null when none came or `signal` was aborted.
   * If the leader restarts meanwhile, it waits again with the new leader.
   */
  async waitForTask(waitMs: number, signal: AbortSignal): Promise<PinnedSnapshot | null> {
    const deadline = Date.now() + waitMs;
    const cancel = (): void => this.cancelWait();
    signal.addEventListener("abort", cancel);
    try {
      while (!signal.aborted) {
        await this.recoverIfNeeded();
        const remainingMs = deadline - Date.now();
        if (remainingMs <= 0) return null;
        if (this.currentMode === "leader" && this.leader) {
          return await this.leader.waitForTask(this.ownAgentRecord(), remainingMs);
        }
        try {
          const result = await this.callLeader({ action: "wait_for_task", waitMs: remainingMs }, remainingMs + PEER_RPC_TIMEOUT_MS);
          return result as PinnedSnapshot | null;
        } catch (error) {
          if (this.currentMode === "port-conflict" || this.stopping) throw error;
          await new Promise((resolve) => setTimeout(resolve, WAIT_RETRY_DELAY_MS));
        }
      }
      return null;
    } finally {
      signal.removeEventListener("abort", cancel);
    }
  }

  /** Tells the leader that this AI no longer waits for a task. */
  private cancelWait(): void {
    if (this.currentMode === "leader") {
      this.leader?.cancelWait(this.agentId);
      return;
    }
    this.callLeader({ action: "cancel_wait" }).catch(() => undefined);
  }

  /** Records that this AI started or finished a flagged request. */
  async updateTask(requestId: string, status: "working" | "done" | "failed"): Promise<void> {
    await this.recoverIfNeeded();
    if (this.currentMode === "leader" && this.leader) {
      this.leader.updateTask(requestId, status, this.ownAgentRecord());
      return;
    }
    await this.callLeader({ action: "update_task", requestId, status });
  }

  /** Re-attempts leader/peer startup if a previous port conflict may have cleared up. */
  private async recoverIfNeeded(): Promise<void> {
    if (this.currentMode !== "port-conflict" || this.stopping) return;
    await this.becomeLeaderOrPeer();
  }

  /** Tries to bind the port as leader; falls back to peer mode when the port is already taken. */
  private async becomeLeaderOrPeer(): Promise<void> {
    const candidate = new ExtensionBridge({
      ...this.options,
      notes: this.notes,
      leaderAgent: { ...this.ownAgentRecord(), role: "leader" },
    });
    try {
      await candidate.start();
      this.leader = candidate;
      this.currentMode = "leader";
      return;
    } catch (error) {
      if (!(error instanceof PortInUseError)) {
        throw error;
      }
    }

    const connected = await this.connectToLeader();
    if (connected) {
      this.currentMode = "peer";
      log(`connected to running Tripwire server on port ${this.options.port} (shared mode)`);
      return;
    }

    this.currentMode = "port-conflict";
    log(
      `port ${this.options.port} is in use by another program; staying alive so MCP tools can report a clear error`
    );
  }

  /** Connects to an already-running Tripwire leader on the configured port and registers this agent. */
  private async connectToLeader(): Promise<boolean> {
    const url = `ws://${BRIDGE_HOST}:${this.options.port}${PEER_PATH}`;
    const socket = new WebSocket(url, {
      headers: { [PEER_HEADER_NAME]: PEER_HEADER_VALUE },
    });

    const opened = await this.waitForOpen(socket, PEER_HANDSHAKE_TIMEOUT_MS);
    if (!opened) {
      socket.terminate();
      return false;
    }

    this.peerSocket = socket;
    socket.on("message", (data) => this.handleLeaderMessage(data.toString()));
    socket.on("close", () => this.handlePeerDisconnect(socket));
    socket.on("error", () => undefined); // close event handles cleanup

    try {
      await this.sendRpcOnSocket(
        socket,
        { action: "hello", agent: { ...this.ownAgentRecord(), role: "peer" } },
        PEER_HANDSHAKE_TIMEOUT_MS
      );
      return true;
    } catch {
      this.peerSocket = null;
      socket.terminate();
      return false;
    }
  }

  /** Waits for a WebSocket to open within `timeoutMs`. Returns true on open, false on error or timeout. */
  private waitForOpen(socket: WebSocket, timeoutMs: number): Promise<boolean> {
    return new Promise((resolve) => {
      let settled = false;
      const finish = (result: boolean): void => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(result);
      };
      const timer = setTimeout(() => finish(false), timeoutMs);
      socket.once("open", () => finish(true));
      socket.once("error", () => finish(false));
      socket.once("close", () => finish(false));
    });
  }

  /** Sends one RPC command to the leader, failing clearly if we are not connected as a peer. */
  private callLeader(payload: PeerRequestBody, timeoutMs = PEER_RPC_TIMEOUT_MS): Promise<unknown> {
    if (this.currentMode === "port-conflict") {
      return Promise.reject(
        new Error(
          `Port ${this.options.port} is already in use by another program that is not Tripwire. ` +
            "Close that program or set TRIPWIRE_PORT to a free port."
        )
      );
    }
    const socket = this.peerSocket;
    if (!socket || socket.readyState !== WebSocket.OPEN) {
      return Promise.reject(
        new Error("Reconnecting to the Tripwire bridge. Please retry the tool call in a moment.")
      );
    }
    return this.sendRpcOnSocket(socket, payload, timeoutMs);
  }

  /** Sends a single JSON RPC message over `socket` and resolves when the matching response arrives. */
  private sendRpcOnSocket(socket: WebSocket, payload: PeerRequestBody, timeoutMs: number): Promise<unknown> {
    const id = randomUUID();
    const request: PeerRequest = { id, ...payload };
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pendingCalls.delete(id);
        reject(new Error("Timed out waiting for the primary Tripwire MCP server to answer."));
      }, timeoutMs);
      this.pendingCalls.set(id, { resolve, reject, timer });
      socket.send(JSON.stringify(request));
    });
  }

  /** Handles an incoming reply or state mirror from the leader server. */
  private handleLeaderMessage(raw: string): void {
    const frame = parseLeaderFrame(raw);
    if (!frame) return;
    if ("event" in frame) {
      this.options.snapshots.replaceAll(frame.snapshots);
      this.notes.replaceAll(frame.notes);
      return;
    }
    const pending = this.pendingCalls.get(frame.id);
    if (!pending) return;
    clearTimeout(pending.timer);
    this.pendingCalls.delete(frame.id);
    if (frame.ok) {
      pending.resolve(frame.result);
    } else {
      pending.reject(new Error(frame.error ?? "Primary Tripwire MCP server returned an error."));
    }
  }

  /** Called when the leader exits: cleans up and tries to take over as the new leader. */
  private handlePeerDisconnect(closedSocket: WebSocket): void {
    if (this.peerSocket !== closedSocket) return;
    this.peerSocket = null;
    this.rejectAllPending("The primary Tripwire MCP server closed. Promoting this instance to leader.");
    if (this.stopping) return;

    log("primary Tripwire server disconnected; attempting takeover");
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      if (this.stopping) return;
      void this.becomeLeaderOrPeer().catch((error: unknown) => {
        log("failover failed:", error instanceof Error ? error.message : error);
      });
    }, FAILOVER_RETRY_DELAY_MS);
  }

  /** Rejects every pending peer RPC call with the given reason. */
  private rejectAllPending(reason: string): void {
    for (const pending of this.pendingCalls.values()) {
      clearTimeout(pending.timer);
      pending.reject(new Error(reason));
    }
    this.pendingCalls.clear();
  }
}
