import { CONSOLE_ERROR_WINDOW_MS, MAX_BODY_CHARS, type ConsoleErrorEntry } from "@chaosbridge/shared";

// Small pure helpers used by injected.ts. They have no browser side effects, so they are easy to test.

/** Marker added to the end of a body that was cut off. */
export const TRUNCATED_MARKER = "...[truncated by ChaosBridge]";

/**
 * Cuts a body that is longer than MAX_BODY_CHARS, so huge responses do not flood the AI agent.
 * In: the body text, or null. Out: the same text (cut if needed), or null.
 */
export function truncateBody(text: string | null): string | null {
  if (text === null) {
    return null;
  }
  if (text.length <= MAX_BODY_CHARS) {
    return text;
  }
  return text.slice(0, MAX_BODY_CHARS) + TRUNCATED_MARKER;
}

/**
 * Turns a fetch Headers object into a plain object, e.g. { "content-type": "application/json" }.
 * In: a Headers object. Out: an object of header name to value.
 */
export function headersToObject(headers: Headers): Record<string, string> {
  const result: Record<string, string> = {};
  headers.forEach((value, name) => {
    result[name] = value;
  });
  return result;
}

/**
 * Reads the text that XMLHttpRequest.getAllResponseHeaders() returns ("name: value" lines) into an object.
 * In: the raw header text. Out: an object of lower-case header name to value.
 */
export function parseRawHeaders(rawHeaders: string): Record<string, string> {
  const result: Record<string, string> = {};
  const lines = rawHeaders.split(/\r?\n/);
  for (const line of lines) {
    const colonIndex = line.indexOf(":");
    if (colonIndex <= 0) {
      continue;
    }
    const name = line.slice(0, colonIndex).trim().toLowerCase();
    const value = line.slice(colonIndex + 1).trim();
    result[name] = value;
  }
  return result;
}

/**
 * The opposite of parseRawHeaders: builds "name: value\r\n" lines, used by a faked XHR response.
 * In: an object of header name to value. Out: the raw header text.
 */
export function headersToRawText(headers: Record<string, string>): string {
  let text = "";
  for (const [name, value] of Object.entries(headers)) {
    text += `${name.toLowerCase()}: ${value}\r\n`;
  }
  return text;
}

/**
 * Picks the page errors that belong to a request: the ones that happened while it ran
 * or within CONSOLE_ERROR_WINDOW_MS after it finished (apps usually crash right after the response arrives).
 * In: all remembered errors, the request's start time and duration. Out: the matching errors.
 */
export function errorsNearRequest(
  errors: readonly ConsoleErrorEntry[],
  startedAt: number,
  durationMs: number
): ConsoleErrorEntry[] {
  const windowEnd = startedAt + durationMs + CONSOLE_ERROR_WINDOW_MS;
  return errors.filter((error) => error.timestamp >= startedAt && error.timestamp <= windowEnd);
}
