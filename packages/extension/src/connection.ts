import { parseServerMessage, type ExtensionToServerMessage, type ServerToExtensionMessage } from "@tripwire/shared";

// A WebSocket client that reconnects by itself, because the MCP server may start later or restart.

const FIRST_RETRY_DELAY_MS = 1000;
const MAX_RETRY_DELAY_MS = 15_000;
const PING_EVERY_MS = 20_000;

interface ConnectionHandlers {
  url: string;
  onOpen: () => void;
  onMessage: (message: ServerToExtensionMessage) => void;
  onStatusChange: (connected: boolean) => void;
}

export class BridgeConnection {
  private url: string;
  private socket: WebSocket | null = null;
  private retryDelayMs = FIRST_RETRY_DELAY_MS;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private pingTimer: ReturnType<typeof setInterval> | null = null;

  constructor(private readonly handlers: ConnectionHandlers) {
    this.url = handlers.url;
  }

  /** Starts connecting. */
  start(): void {
    this.connect();
  }

  /** Changes the WebSocket URL (for example when the user picks another port) and reconnects immediately. */
  setUrl(nextUrl: string): void {
    if (this.url === nextUrl && this.isOpen()) return;
    this.url = nextUrl;
    this.reconnectNow();
  }

  /** Drops any current socket or retry delay and tries to connect right now. */
  reconnectNow(): void {
    if (this.retryTimer) {
      clearTimeout(this.retryTimer);
      this.retryTimer = null;
    }
    if (this.pingTimer) {
      clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
    this.retryDelayMs = FIRST_RETRY_DELAY_MS;
    if (this.socket) {
      const previous = this.socket;
      this.socket = null;
      previous.onclose = null;
      previous.close();
      this.handlers.onStatusChange(false);
    }
    this.connect();
  }

  /** Reconnects now if the connection is down (called from a periodic alarm). */
  ensureConnected(): void {
    const isDown = !this.socket || this.socket.readyState === WebSocket.CLOSED || this.socket.readyState === WebSocket.CLOSING;
    if (isDown) {
      if (this.retryTimer) clearTimeout(this.retryTimer);
      this.retryTimer = null;
      this.connect();
    }
  }

  /** True while the connection is open. */
  isOpen(): boolean {
    return this.socket !== null && this.socket.readyState === WebSocket.OPEN;
  }

  /** Sends a message to the server. Returns false if we are not connected. */
  send(message: ExtensionToServerMessage): boolean {
    if (!this.socket || !this.isOpen()) return false;
    this.socket.send(JSON.stringify(message));
    return true;
  }

  /** Opens the socket and wires up its events. */
  private connect(): void {
    if (this.socket && (this.socket.readyState === WebSocket.CONNECTING || this.socket.readyState === WebSocket.OPEN)) return;

    let socket: WebSocket;
    try {
      socket = new WebSocket(this.url);
    } catch {
      this.scheduleReconnect();
      return;
    }
    this.socket = socket;

    socket.onopen = () => {
      this.retryDelayMs = FIRST_RETRY_DELAY_MS;
      this.pingTimer = setInterval(() => socket.send("ping"), PING_EVERY_MS); // keeps the worker awake
      this.handlers.onStatusChange(true);
      this.handlers.onOpen();
    };
    socket.onmessage = (event) => {
      if (typeof event.data !== "string" || event.data === "pong") return;
      const message = parseServerMessage(event.data);
      if (message) this.handlers.onMessage(message);
    };
    socket.onclose = () => {
      if (this.pingTimer) clearInterval(this.pingTimer);
      this.pingTimer = null;
      this.socket = null;
      this.handlers.onStatusChange(false);
      this.scheduleReconnect();
    };
    // onerror needs no handler: a failed connection always ends with onclose.
  }

  /** Tries again later, waiting a bit longer each time (up to 15 seconds). */
  private scheduleReconnect(): void {
    if (this.retryTimer) return;
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null;
      this.connect();
    }, this.retryDelayMs);
    this.retryDelayMs = Math.min(this.retryDelayMs * 2, MAX_RETRY_DELAY_MS);
  }
}
