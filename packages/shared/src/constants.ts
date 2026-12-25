// Numbers and names used by more than one package live here, so they never drift apart.

/** The local address the MCP server listens on. Never anything but loopback. */
export const BRIDGE_HOST = "127.0.0.1";

/** Default WebSocket port. The server can override it with the TRIPWIRE_PORT env var. */
export const DEFAULT_BRIDGE_PORT = 43110;

/** Response and request bodies longer than this many characters are cut off. */
export const MAX_BODY_CHARS = 50 * 1024;

/** The server keeps at most this many pinned snapshots (newest first). */
export const MAX_PINNED_SNAPSHOTS = 50;

/** The server keeps at most this many shared agent notes (newest first). */
export const MAX_SHARED_NOTES = 50;

/** A console error counts as "related" to a request if it happened within this many ms of it. */
export const CONSOLE_ERROR_WINDOW_MS = 2000;

/** How long replay_with_fault waits for the browser before giving up. */
export const REPLAY_TIMEOUT_MS = 10_000;

/** The text that replaces every secret before data leaves the browser. */
export const REDACTED = "[REDACTED]";
