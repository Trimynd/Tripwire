// IMPORTANT: stdout belongs to the MCP protocol. Writing anything else there breaks the client.
// So every log line goes to stderr, through this one function.

/** Writes a log line to stderr. */
export function log(...parts: unknown[]): void {
  console.error("[chaosbridge]", ...parts);
}
