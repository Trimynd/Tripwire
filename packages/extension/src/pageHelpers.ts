import { MAX_BODY_CHARS } from "@chaosbridge/shared";

// Small pure helpers used by injected.ts. They need no browser, so they can be unit tested.

/** Cuts text that is longer than MAX_BODY_CHARS and marks the cut. */
export function truncateBody(text: string): string {
  if (text.length <= MAX_BODY_CHARS) return text;
  return text.slice(0, MAX_BODY_CHARS) + "...[truncated]";
}

/** Turns the text from xhr.getAllResponseHeaders() ("a: 1\r\nb: 2") into an object with lower-case names. */
export function parseHeaderText(headerText: string): Record<string, string> {
  const headers: Record<string, string> = {};
  for (const line of headerText.split(/\r?\n/)) {
    const separatorIndex = line.indexOf(":");
    if (separatorIndex <= 0) continue;
    const name = line.slice(0, separatorIndex).trim().toLowerCase();
    const value = line.slice(separatorIndex + 1).trim();
    headers[name] = value;
  }
  return headers;
}

/** Turns a request body into text we can store. Things that are not text become a short placeholder. */
export function bodyToText(body: unknown): string | null {
  if (body === null || body === undefined) return null;
  if (typeof body === "string") return truncateBody(body);
  if (typeof URLSearchParams !== "undefined" && body instanceof URLSearchParams) return truncateBody(body.toString());
  if (typeof FormData !== "undefined" && body instanceof FormData) return "[FormData]";
  if (typeof Blob !== "undefined" && body instanceof Blob) return `[Blob ${body.size} bytes]`;
  if (body instanceof ArrayBuffer) return `[ArrayBuffer ${body.byteLength} bytes]`;
  return "[unreadable body]";
}
