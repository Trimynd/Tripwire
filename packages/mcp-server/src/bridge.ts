import { randomUUID } from "node:crypto";
import { WebSocketServer, type WebSocket } from "ws";
import {
  BRIDGE_HOST,
  REPLAY_TIMEOUT_MS,
  parseExtensionMessage,
  type BridgeActivity,
  type BridgeStatus,
  type ChaosRule,
  type ConnectedAgent,
  type PinnedSnapshot,
  type ReplayResult,
  type ServerToExtensionMessage,
  type SharedNote,
} from "@tripwire/shared";
import { log } from "./log.js";
import { isPeerConnection, parsePeerRequest, PEER_HEADER_NAME, type PeerResponse } from "./peer.js";
import { SharedNoteStore, type RuleStore, type SnapshotStore } from "./store.js";
import { TaskBoard, type WatchAnswer } from "./tasks.js";

/** After a restart, AIs get this long to reconnect before their unfinished tasks go to someone else. */
const RECONNECT_GRACE_MS = 5_000;

/** Thrown when the WebSocket port is already bound by another process. */
export class PortInUseError extends Error {
  constructor(port: number) {
    super(`Port ${port} is already in use. Set TRIPWIRE_PORT to use another one.`);
  }
}

/** Thrown when a tool needs the browser but the extension is not connected. */
export class NotConnectedError extends Error {
  constructor() {
    super(
      "The Tripwire Chrome extension is not connected. Load it in Chrome (chrome://extensions -> Load unpacked), " +
        "open a localhost page, and check that the side panel says 'Connected'."
    );
  }
}

/**
 * Security: any website can try to open ws://127.0.0.1:43110. Only the Chrome extension
 * sends an Origin that starts with "chrome-extension://", so we refuse everything else.
 * If `allowedExtensionId` is set, only that one extension is accepted.
 */
export function isOriginAllowed(origin: string | undefined, allowedExtensionId?: string): boolean {
  if (!origin || !origin.startsWith("chrome-extension://")) return false;
  if (!allowedExtensionId) return true;
  return origin === `chrome-extension://${allowedExtensionId}`;
}

export interface BridgeOptions {
  port: number;
  snapshots: SnapshotStore;
  rules: RuleStore;
  notes?: SharedNoteStore;
  allowedExtensionId?: string;
  leaderAgent?: ConnectedAgent;
}

export interface BridgeHealthSnapshot {
  extensionConnected: boolean;
  status: BridgeStatus;
  rules: ChaosRule[];
}

export interface NewNoteInput {
  from: string;
  to: string | null;
  topic: string;
  message: string;
  requestId?: string;
}

interface PendingReplay {
  resolve: (result: ReplayResult) => void;
  timer: NodeJS.Timeout;
}

/** The WebSocket server the Chrome extension and local peer MCP servers connect to. */
export class ExtensionBridge {
  private server: WebSocketServer | null = null;
  private client: WebSocket | null = null;
  private peers = new Set<WebSocket>();
  private peerAgents = new Map<WebSocket, ConnectedAgent>();
  private pendingReplays = new Map<string, PendingReplay>();
  private readonly notes: SharedNoteStore;
  private readonly tasks: TaskBoard;
  private graceTimer: NodeJS.Timeout | null = null;
  private leaderAgent: ConnectedAgent;
  private lastActivity: BridgeActivity | null = null;

  constructor(private readonly options: BridgeOptions) {
    this.notes = options.notes ?? new SharedNoteStore();
    this.tasks = new TaskBoard(options.snapshots);
    this.leaderAgent = options.leaderAgent ?? {
      id: randomUUID(),
      name: "AI",
      role: "leader",
      connectedAt: Date.now(),
    };
  }

  /** Starts listening on 127.0.0.1. Rejects with PortInUseError if the port is taken. */
  start(): Promise<void> {
    return new Promise((resolve, reject) => {
      const server = new WebSocketServer({ host: BRIDGE_HOST, port: this.options.port, maxPayload: 5 * 1024 * 1024 });
      server.once("error", (error: NodeJS.ErrnoException) => {
        if (error.code === "EADDRINUSE") {
          reject(new PortInUseError(this.options.port));
        } else {
          reject(error);
        }
      });
      server.once("listening", () => {
        this.server = server;
        this.graceTimer = setTimeout(() => {
          this.graceTimer = null;
          this.refreshTasks();
        }, RECONNECT_GRACE_MS);
        server.on("connection", (socket, request) => {
          const isPeer = isPeerConnection(request.url, request.headers.origin, request.headers[PEER_HEADER_NAME]);
          if (isPeer) {
            this.handlePeerConnection(socket);
            return;
          }
          this.handleConnection(socket, request.headers.origin);
        });
        log(`listening on ws://${BRIDGE_HOST}:${this.options.port}`);
        resolve();
      });
    });
  }

  /** Closes the extension connection, any peer connections, and the server. Pending replays fail immediately. */
  async stop(): Promise<void> {
    for (const [correlationId, pending] of this.pendingReplays) {
      clearTimeout(pending.timer);
      pending.resolve(this.failedReplay(correlationId, "", "Server is shutting down."));
    }
    this.pendingReplays.clear();
    if (this.graceTimer) clearTimeout(this.graceTimer);
    this.tasks.stopAllWaiting();
    for (const peer of this.peers) {
      peer.close(1000, "Leader shutting down");
    }
    this.peers.clear();
    this.peerAgents.clear();
    this.client?.close();
    await new Promise<void>((done) => (this.server ? this.server.close(() => done()) : done()));
  }

  /** True while the extension is connected. */
  isConnected(): boolean {
    return this.client !== null && this.client.readyState === this.client.OPEN;
  }

  /** Updates the leader AI client's name/version (once MCP initialize finishes) and informs the extension. */
  setLeaderAgent(agent: ConnectedAgent): void {
    this.leaderAgent = { ...agent, role: "leader" };
    this.refreshTasks();
  }

  /** Returns every AI client currently attached to this bridge (leader first, then peers). */
  listAgents(): ConnectedAgent[] {
    const agents = [this.leaderAgent, ...this.peerAgents.values()];
    return agents.map((agent) => ({ ...agent, availability: this.tasks.availabilityOf(agent) }));
  }

  /**
   * Waits until `agent` gets a flagged request. Returns it, or null after `waitMs`.
   * This is how a flag starts an AI: the AI is already waiting here for the answer.
   */
  waitForTask(agent: ConnectedAgent, waitMs: number): Promise<PinnedSnapshot | null> {
    return new Promise((resolve) => {
      const timer = setTimeout(() => this.cancelWait(agent.id), waitMs);
      this.tasks.startWaiting(agent, (snapshot) => {
        clearTimeout(timer);
        resolve(snapshot);
      });
      this.refreshTasks();
    });
  }

  /** Stops waiting for a task, for example because the AI's chat was stopped. */
  cancelWait(agentId: string): void {
    this.tasks.stopWaiting(agentId);
    this.refreshTasks();
  }

  /** Records that `agent` started or finished a flagged request, then hands out the next one. */
  updateTask(requestId: string, status: "working" | "done" | "failed", agent: ConnectedAgent): void {
    this.tasks.updateTask(requestId, status, agent);
    this.refreshTasks();
  }

  /** Hands out waiting tasks and tells the peers and the side panel. Call after anything about tasks changes. */
  private refreshTasks(): void {
    const everyoneHadTimeToReconnect = this.graceTimer === null;
    this.tasks.assignTasks([this.leaderAgent, ...this.peerAgents.values()], everyoneHadTimeToReconnect);
    this.mirrorStateToPeers();
    this.pushStatusToExtension();
  }

  /** Returns a full health snapshot: extension connection, connected agents, pin/note counts, and active rules. */
  getHealth(): BridgeHealthSnapshot {
    return {
      extensionConnected: this.isConnected(),
      status: {
        agents: this.listAgents(),
        tasks: this.tasks.summaries(),
        pinnedCount: this.options.snapshots.count(),
        noteCount: this.notes.count(),
        lastActivity: this.lastActivity,
      },
      rules: this.options.rules.list(),
    };
  }

  /** Records the latest agent action and pushes the updated status to the extension. */
  recordActivity(agentName: string, action: string): void {
    this.lastActivity = { agentName, action, timestamp: Date.now() };
    this.pushStatusToExtension();
  }

  /** Stores a shared note in local memory, mirrors it to peers, and pushes it to the extension. */
  postSharedNote(input: NewNoteInput): SharedNote {
    const note: SharedNote = {
      id: randomUUID(),
      from: input.from,
      to: input.to && input.to.trim() !== "" ? input.to.trim() : null,
      topic: input.topic.trim() || "general",
      message: input.message.trim(),
      requestId: input.requestId,
      createdAt: Date.now(),
    };
    this.notes.add(note);
    this.lastActivity = {
      agentName: note.from,
      action: note.to ? `posted note to ${note.to}` : `posted shared note (${note.topic})`,
      timestamp: note.createdAt,
    };
    this.mirrorStateToPeers();
    this.pushNotesToExtension();
    this.pushStatusToExtension();
    return note;
  }

  /** Lists shared notes, optionally filtered by topic, recipient, and limit. */
  listSharedNotes(options?: { limit?: number; topic?: string; recipient?: string }): SharedNote[] {
    return this.notes.list(options);
  }

  /** Clears all shared memory notes, mirrors to peers, and updates the extension. */
  clearSharedNotes(): void {
    this.notes.clear();
    this.mirrorStateToPeers();
    this.pushNotesToExtension();
    this.pushStatusToExtension();
  }

  /** Sends a command to the extension. Throws NotConnectedError if it is not connected. */
  send(message: ServerToExtensionMessage): void {
    if (!this.client || !this.isConnected()) throw new NotConnectedError();
    this.client.send(JSON.stringify(message));
    if (message.type === "AI_ACTIVITY") {
      this.recordActivity(message.payload.client, message.payload.title);
    }
  }

  /** Asks the extension to re-run a pinned request and waits (up to 10 s) for the answer. */
  replay(requestId: string): Promise<ReplayResult> {
    const correlationId = randomUUID();
    return new Promise<ReplayResult>((resolve, reject) => {
      try {
        this.send({ type: "REPLAY_REQUEST", payload: { requestId, correlationId } });
      } catch (error) {
        reject(error);
        return;
      }
      const timer = setTimeout(() => {
        this.pendingReplays.delete(correlationId);
        resolve(this.failedReplay(correlationId, requestId, `No answer from the browser within ${REPLAY_TIMEOUT_MS / 1000}s.`));
      }, REPLAY_TIMEOUT_MS);
      this.pendingReplays.set(correlationId, { resolve, timer });
    });
  }

  /** Sends a message to the extension when connected; silently skips when offline. */
  private sendIfConnected(message: ServerToExtensionMessage): void {
    if (!this.client || !this.isConnected()) return;
    this.client.send(JSON.stringify(message));
  }

  /** Pushes the latest connected agents, counts, and activity to the Chrome extension. */
  private pushStatusToExtension(): void {
    this.sendIfConnected({ type: "BRIDGE_STATUS", payload: this.getHealth().status });
  }

  /** Pushes the current list of shared notes to the Chrome extension. */
  private pushNotesToExtension(): void {
    this.sendIfConnected({ type: "SYNC_NOTES", payload: { notes: this.notes.list() } });
  }

  /** Mirrors snapshots and shared notes to one or all connected peer servers for lossless failover. */
  private mirrorStateToPeers(target?: WebSocket): void {
    const payload = JSON.stringify({
      event: "mirror_state",
      snapshots: this.options.snapshots.list(),
      notes: this.notes.list(),
    });
    const targets = target ? [target] : [...this.peers];
    for (const peer of targets) {
      if (peer.readyState === peer.OPEN) {
        peer.send(payload);
      }
    }
  }

  /** Builds a REPLAY_RESULT that says "this did not work". */
  private failedReplay(correlationId: string, requestId: string, error: string): ReplayResult {
    return { correlationId, requestId, ok: false, status: null, responseBody: null, newConsoleErrors: [], error };
  }

  /** A browser connected: check who it is, push live status and notes, then listen to its messages. */
  private handleConnection(socket: WebSocket, origin: string | undefined): void {
    if (!isOriginAllowed(origin, this.options.allowedExtensionId)) {
      log(`rejected connection from origin: ${origin ?? "(none)"}`);
      socket.close(1008, "Origin not allowed");
      return;
    }
    this.client?.close(1000, "Replaced by a newer connection");
    this.client = socket;
    log("extension connected");

    this.pushStatusToExtension();
    this.pushNotesToExtension();

    socket.on("message", (data) => this.handleMessage(data.toString()));
    socket.on("close", () => {
      if (this.client === socket) this.client = null;
      log("extension disconnected");
    });
  }

  /** Accepts a secondary tripwire-mcp process so multiple AI clients can share this bridge. */
  private handlePeerConnection(socket: WebSocket): void {
    this.peers.add(socket); // it is listed as an AI once it says who it is ("hello")
    log("peer MCP client connected");
    this.mirrorStateToPeers(socket);

    socket.on("message", (data) => {
      void this.handlePeerMessage(socket, data.toString());
    });
    socket.on("close", () => {
      const agent = this.peerAgents.get(socket);
      this.peers.delete(socket);
      this.peerAgents.delete(socket);
      if (agent) this.tasks.stopWaiting(agent.id);
      log("peer MCP client disconnected");
      this.refreshTasks();
    });
  }

  /** Runs one forwarded tool call from a peer MCP server and sends back the JSON reply. */
  private async handlePeerMessage(socket: WebSocket, raw: string): Promise<void> {
    const request = parsePeerRequest(raw);
    if (!request) return;

    const sendReply = (reply: PeerResponse): void => {
      if (socket.readyState === socket.OPEN) {
        socket.send(JSON.stringify(reply));
      }
    };

    try {
      if (request.action === "hello") {
        if (request.agent) {
          this.peerAgents.set(socket, { ...request.agent, role: "peer" });
          this.refreshTasks();
        }
        sendReply({ id: request.id, ok: true, result: { service: "tripwire-mcp" } });
        return;
      }
      if (request.action === "register_agent") {
        this.peerAgents.set(socket, { ...request.agent, role: "peer" });
        this.refreshTasks();
        sendReply({ id: request.id, ok: true, result: null });
        return;
      }
      if (request.action === "watch") {
        const { id, agentName, turnEnded } = request;
        const onAnswer = (result: WatchAnswer): void => sendReply({ id, ok: true, result });
        this.tasks.startWatching(agentName, turnEnded, this.listAgents(), onAnswer);
        socket.on("close", () => {
          this.tasks.stopWatching(agentName, onAnswer);
          this.refreshTasks();
        });
        this.refreshTasks();
        return;
      }
      if (request.action === "wait_for_task" || request.action === "cancel_wait" || request.action === "update_task") {
        const agent = this.peerAgents.get(socket);
        if (!agent) throw new Error("Say hello before asking for tasks.");
        let result: PinnedSnapshot | null = null;
        if (request.action === "wait_for_task") result = await this.waitForTask(agent, request.waitMs);
        if (request.action === "cancel_wait") this.cancelWait(agent.id);
        if (request.action === "update_task") this.updateTask(request.requestId, request.status, agent);
        sendReply({ id: request.id, ok: true, result });
        return;
      }
      if (request.action === "get_health") {
        sendReply({ id: request.id, ok: true, result: this.getHealth() });
        return;
      }
      if (request.action === "list_snapshots") {
        const snapshots = this.options.snapshots.listForAgent(
          request.limit,
          request.agentName,
          request.includeOtherAgents
        );
        sendReply({ id: request.id, ok: true, result: snapshots });
        return;
      }
      if (request.action === "find_snapshot") {
        const found = this.options.snapshots.findByRequestId(request.requestId) ?? null;
        sendReply({ id: request.id, ok: true, result: found });
        return;
      }
      if (request.action === "send") {
        this.send(request.message);
        sendReply({ id: request.id, ok: true, result: null });
        return;
      }
      if (request.action === "replay") {
        const result = await this.replay(request.requestId);
        sendReply({ id: request.id, ok: true, result });
        return;
      }
      if (request.action === "post_note") {
        const created = this.postSharedNote(request.note);
        sendReply({ id: request.id, ok: true, result: created });
        return;
      }
      if (request.action === "list_notes") {
        const notes = this.notes.list({
          limit: request.limit,
          topic: request.topic,
          recipient: request.recipient,
        });
        sendReply({ id: request.id, ok: true, result: notes });
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      sendReply({ id: request.id, ok: false, error: message });
    }
  }

  /** Handles one message from the extension. */
  private handleMessage(raw: string): void {
    if (raw === "ping") {
      this.client?.send("pong"); // keeps the extension's service worker awake
      return;
    }
    const message = parseExtensionMessage(raw);
    if (!message) {
      log("ignored a malformed message");
      return;
    }
    if (message.type === "PIN_REQUEST") {
      this.tasks.addTask(message.payload);
      this.refreshTasks();
      log(`flagged ${message.payload.request.method} ${message.payload.request.url}`);
    } else if (message.type === "SYNC_STATE") {
      this.options.rules.replaceAll(message.payload.rules);
      this.tasks.setPausedAgents(message.payload.pausedAgents);
      this.refreshTasks();
    } else if (message.type === "POST_SHARED_NOTE") {
      this.postSharedNote({
        from: "developer",
        to: message.payload.to,
        topic: message.payload.topic,
        message: message.payload.message,
        requestId: message.payload.requestId,
      });
    } else if (message.type === "CLEAR_SHARED_NOTES") {
      this.clearSharedNotes();
    } else if (message.type === "REPLAY_RESULT") {
      const pending = this.pendingReplays.get(message.payload.correlationId);
      if (!pending) return;
      clearTimeout(pending.timer);
      this.pendingReplays.delete(message.payload.correlationId);
      pending.resolve(message.payload);
    }
  }
}
