import {
  BRIDGE_HOST,
  DEFAULT_BRIDGE_PORT,
  parseServerMessage,
  type ExtensionToServerMessage,
  type ServerToExtensionMessage,
} from "@chaosbridge/shared";

// The WebSocket link from the extension to the local MCP server.
// It reconnects by itself (waiting 1 s, 2 s, 4 s ... up to 15 s) and pings every 20 s,
// because Chrome puts an idle extension worker to sleep and the ping keeps it awake.

// ponytail: fixed port. If the server runs with CHAOSBRIDGE_PORT, add a port setting to the side panel.
const SERVER_URL = `ws://${BRIDGE_HOST}:${DEFAULT_BRIDGE_PORT}`;
const FIRST_RETRY_DELAY_MS = 1000;
const MAX_RETRY_DELAY_MS = 15_000;
const PING_INTERVAL_MS = 20_000;

/** What the connection tells its owner about. */
export interface ConnectionHandlers {
  onOpen: () => void;
  onMessage: (message: ServerToExtensionMessage) => void;
  onStatusChange: (connected: boolean) => void;
}

/** What the owner can do with the connection. */
export interface Connection {
  /** Opens the socket if it is not open or opening already. Safe to call often. */
  connect: () => void;
  /** Sends a message. Returns false (and sends nothing) when not connected. */
  send: (message: ExtensionToServerMessage) => boolean;
}

/**
 * Creates the auto-reconnecting WebSocket client. Call connect() on it to start.
 * In: the handlers to call on open, on a message and on a status change. Out: the Connection.
 */
export function createConnection(handlers: ConnectionHandlers): Connection {
  let socket: WebSocket | null = null;
  let retryDelayMs = FIRST_RETRY_DELAY_MS;
  let retryTimer: ReturnType<typeof setTimeout> | null = null;
  let pingTimer: ReturnType<typeof setInterval> | null = null;

  /** Plans the next connection try, waiting longer after every failure. In: nothing. Out: nothing. */
  function scheduleRetry(): void {
    if (retryTimer !== null) {
      return;
    }
    retryTimer = setTimeout(() => {
      retryTimer = null;
      connect();
    }, retryDelayMs);
    retryDelayMs = Math.min(retryDelayMs * 2, MAX_RETRY_DELAY_MS);
  }

  /** Opens the socket unless one is already open or opening. In: nothing. Out: nothing. */
  function connect(): void {
    if (socket !== null) {
      const busy = socket.readyState === WebSocket.OPEN || socket.readyState === WebSocket.CONNECTING;
      if (busy) {
        return;
      }
    }
    if (retryTimer !== null) {
      clearTimeout(retryTimer);
      retryTimer = null;
    }

    const newSocket = new WebSocket(SERVER_URL);
    socket = newSocket;

    newSocket.onopen = () => {
      retryDelayMs = FIRST_RETRY_DELAY_MS;
      pingTimer = setInterval(() => newSocket.send("ping"), PING_INTERVAL_MS);
      handlers.onStatusChange(true);
      handlers.onOpen();
    };

    newSocket.onmessage = (event: MessageEvent) => {
      const text = String(event.data);
      if (text === "pong") {
        return;
      }
      const message = parseServerMessage(text);
      if (message) {
        handlers.onMessage(message);
      }
    };

    // An error is always followed by "close", so all clean-up happens here.
    newSocket.onclose = () => {
      if (pingTimer !== null) {
        clearInterval(pingTimer);
        pingTimer = null;
      }
      if (socket === newSocket) {
        socket = null;
      }
      handlers.onStatusChange(false);
      scheduleRetry();
    };
  }

  /** Sends one message as JSON. In: the message. Out: true if sent, false if not connected. */
  function send(message: ExtensionToServerMessage): boolean {
    if (socket === null || socket.readyState !== WebSocket.OPEN) {
      return false;
    }
    socket.send(JSON.stringify(message));
    return true;
  }

  return { connect, send };
}
