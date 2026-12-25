import { MAX_BODY_CHARS } from "@tripwire/shared";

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

/** The few facts about a finished call that we need to decide if it can be forgotten. */
export interface RememberedCall {
  id: string;
  endpoint: string;
  failed: boolean;
}

/**
 * The page can only remember a limited number of calls. This picks the least useful one.
 * In: the remembered calls, oldest first. Out: the id to forget (null for an empty list).
 * First choice: the oldest successful call whose endpoint also has another call.
 * Why: failures, and the only call of an endpoint, are what a developer wants to pin.
 */
export function chooseCallToForget(calls: RememberedCall[]): string | null {
  const callsPerEndpoint = new Map<string, number>();
  for (const call of calls) {
    callsPerEndpoint.set(call.endpoint, (callsPerEndpoint.get(call.endpoint) ?? 0) + 1);
  }
  const repeatedSuccess = calls.find((call) => !call.failed && (callsPerEndpoint.get(call.endpoint) ?? 0) > 1);
  if (repeatedSuccess) return repeatedSuccess.id;
  return calls[0]?.id ?? null;
}
