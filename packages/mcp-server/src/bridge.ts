import { WebSocketServer, type WebSocket } from "ws";
import {
  BRIDGE_HOST,
  REPLAY_TIMEOUT_MS,
  SWEEP_TIMEOUT_MS,
  parseExtensionMessage,
  type ReplayResult,
  type ServerToExtensionMessage,
  type SweepAnswer,
  type SweepOptions,
} from "@tripwire/shared";
import { log } from "./log.js";
import type { RuleStore, SnapshotStore } from "./store.js";

/** Thrown when a tool needs the browser but the extension is not connected. */
export class NotConnectedError extends Error {
  constructor() {
    super(
      "The Tripwire Chrome extension is not connected. Load it in Chrome (chrome://extensions -> Load unpacked), " +
        "open a localhost page, and check that the side panel says 'Connected to MCP'."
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

interface BridgeOptions {
  port: number;
  snapshots: SnapshotStore;
  rules: RuleStore;
  allowedExtensionId?: string;
}

interface PendingReplay {
  resolve: (result: ReplayResult) => void;
  timer: NodeJS.Timeout;
}

interface PendingSweep {
  resolve: (answer: SweepAnswer) => void;
  timer: NodeJS.Timeout;
}

/** The WebSocket server the Chrome extension connects to. Only one extension connection is active. */
export class ExtensionBridge {
  private server: WebSocketServer | null = null;
  private client: WebSocket | null = null;
  private pendingReplays = new Map<string, PendingReplay>();
  private pendingSweeps = new Map<string, PendingSweep>();

  constructor(private readonly options: BridgeOptions) {}

  /** Starts listening on 127.0.0.1. Rejects with a clear message if the port is taken. */
  start(): Promise<void> {
    return new Promise((resolve, reject) => {
      const server = new WebSocketServer({ host: BRIDGE_HOST, port: this.options.port, maxPayload: 5 * 1024 * 1024 });
      server.once("error", (error: NodeJS.ErrnoException) => {
        if (error.code === "EADDRINUSE") {
          reject(new Error(`Port ${this.options.port} is already in use. Set TRIPWIRE_PORT to use another one.`));
        } else {
          reject(error);
        }
      });
      server.once("listening", () => {
        this.server = server;
        server.on("connection", (socket, request) => this.handleConnection(socket, request.headers.origin));
        log(`listening on ws://${BRIDGE_HOST}:${this.options.port}`);
        resolve();
      });
    });
  }

  /** Closes the connection and the server. Pending replays fail immediately. */
  async stop(): Promise<void> {
    for (const [correlationId, pending] of this.pendingReplays) {
      clearTimeout(pending.timer);
      pending.resolve(this.failedReplay(correlationId, "", "Server is shutting down."));
    }
    this.pendingReplays.clear();
    for (const correlationId of [...this.pendingSweeps.keys()]) {
      this.finishSweep({ correlationId, report: null, error: "Server is shutting down." });
    }
    this.client?.close();
    await new Promise<void>((done) => (this.server ? this.server.close(() => done()) : done()));
  }

  /** True while the extension is connected. */
  isConnected(): boolean {
    return this.client !== null && this.client.readyState === this.client.OPEN;
  }

  /** Sends a command to the extension. Throws NotConnectedError if it is not connected. */
  send(message: ServerToExtensionMessage): void {
    if (!this.client || !this.isConnected()) throw new NotConnectedError();
    this.client.send(JSON.stringify(message));
  }

  /** Asks the extension to re-run a pinned request and waits (up to 10 s) for the answer. */
  replay(requestId: string): Promise<ReplayResult> {
    const correlationId = crypto.randomUUID();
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

  /** Asks the extension to test the open page with many faults and waits for its report. */
  sweep(options: SweepOptions): Promise<SweepAnswer> {
    const correlationId = crypto.randomUUID();
    return new Promise<SweepAnswer>((resolve, reject) => {
      try {
        this.send({ type: "RUN_SWEEP", payload: { ...options, correlationId } });
      } catch (error) {
        reject(error);
        return;
      }
      const timeoutError = `No report from the browser within ${SWEEP_TIMEOUT_MS / 1000}s.`;
      const timer = setTimeout(() => this.finishSweep({ correlationId, report: null, error: timeoutError }), SWEEP_TIMEOUT_MS);
      this.pendingSweeps.set(correlationId, { resolve, timer });
    });
  }

  /** Hands a sweep answer to the tool that is waiting for it. */
  private finishSweep(answer: SweepAnswer): void {
    const pending = this.pendingSweeps.get(answer.correlationId);
    if (!pending) return;
    clearTimeout(pending.timer);
    this.pendingSweeps.delete(answer.correlationId);
    pending.resolve(answer);
  }

  /** Builds a REPLAY_RESULT that says "this did not work". */
  private failedReplay(correlationId: string, requestId: string, error: string): ReplayResult {
    return { correlationId, requestId, ok: false, status: null, responseBody: null, newConsoleErrors: [], error };
  }

  /** A browser connected: check who it is, then start listening to its messages. */
  private handleConnection(socket: WebSocket, origin: string | undefined): void {
    if (!isOriginAllowed(origin, this.options.allowedExtensionId)) {
      log(`rejected connection from origin: ${origin ?? "(none)"}`);
      socket.close(1008, "Origin not allowed");
      return;
    }
    this.client?.close(1000, "Replaced by a newer connection");
    this.client = socket;
    log("extension connected");

    socket.on("message", (data) => this.handleMessage(data.toString()));
    socket.on("close", () => {
      if (this.client === socket) this.client = null;
      log("extension disconnected");
    });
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
      this.options.snapshots.add(message.payload);
      log(`pinned ${message.payload.request.method} ${message.payload.request.url}`);
    } else if (message.type === "SYNC_STATE") {
      this.options.rules.replaceAll(message.payload.rules);
    } else if (message.type === "SWEEP_RESULT") {
      this.finishSweep(message.payload);
    } else if (message.type === "REPLAY_RESULT") {
      const pending = this.pendingReplays.get(message.payload.correlationId);
      if (!pending) return;
      clearTimeout(pending.timer);
      this.pendingReplays.delete(message.payload.correlationId);
      pending.resolve(message.payload);
    }
  }
}
