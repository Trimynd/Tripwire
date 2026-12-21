import { REDACTED, type CapturedRequest, type ConsoleErrorEntry } from "@chaosbridge/shared";

// Runs BEFORE any captured data leaves the browser. Everything that looks like a secret becomes "[REDACTED]".

/** Headers whose whole value is a secret (compared in lower case). */
const SECRET_HEADER_NAMES = new Set(["authorization", "proxy-authorization", "cookie", "set-cookie", "x-api-key"]);

/** "Bearer abc123" -> keeps the word Bearer, hides the token. */
const BEARER_PATTERN = /\b(Bearer\s+)[A-Za-z0-9._~+/=-]+/gi;

/** A JSON Web Token: three base64url parts separated by dots, the first starting with eyJ. */
const JWT_PATTERN = /\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]*/g;

/** Common API key prefixes: Stripe-style sk_ / sk-, GitHub ghp_, Google AIza. */
const API_KEY_PATTERN = /\b(?:sk_|sk-|ghp_|AIza)[A-Za-z0-9_-]{8,}/g;

/** Replaces every secret-looking piece of `text` with "[REDACTED]". */
export function redactText(text: string): string {
  return text
    .replace(BEARER_PATTERN, `$1${REDACTED}`)
    .replace(JWT_PATTERN, REDACTED)
    .replace(API_KEY_PATTERN, REDACTED);
}

/** Same as redactText, but passes null through unchanged. */
export function redactNullableText(text: string | null): string | null {
  return text === null ? null : redactText(text);
}

/** Hides secret headers completely and scrubs secrets inside the other header values. */
export function redactHeaders(headers: Record<string, string>): Record<string, string> {
  const result: Record<string, string> = {};
  for (const [name, value] of Object.entries(headers)) {
    result[name] = SECRET_HEADER_NAMES.has(name.toLowerCase()) ? REDACTED : redactText(value);
  }
  return result;
}

/** Scrubs one console error (message and stack trace). */
function redactConsoleError(entry: ConsoleErrorEntry): ConsoleErrorEntry {
  return { ...entry, message: redactText(entry.message), stack: redactNullableText(entry.stack) };
}

/** Returns a redacted copy of a captured request. The original is not modified. */
export function redactRequest(request: CapturedRequest): CapturedRequest {
  return {
    ...request,
    url: redactText(request.url),
    pageUrl: redactText(request.pageUrl),
    requestHeaders: redactHeaders(request.requestHeaders),
    requestBody: redactNullableText(request.requestBody),
    responseHeaders: redactHeaders(request.responseHeaders),
    responseBody: redactNullableText(request.responseBody),
    networkError: redactNullableText(request.networkError),
    consoleErrors: request.consoleErrors.map(redactConsoleError),
  };
}

/** Scrubs console errors, used for replay results. */
export function redactConsoleErrors(entries: ConsoleErrorEntry[]): ConsoleErrorEntry[] {
  return entries.map(redactConsoleError);
}
