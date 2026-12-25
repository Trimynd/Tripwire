// Turns a full URL into the "endpoint" it belongs to.
// Why: /api/users/1 and /api/users/2 are the same API, so they should count as one.

const ONLY_DIGITS = /^\d+$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const LONG_HEX = /^[0-9a-f]{16,}$/i;
const LONG_TOKEN = /^[A-Za-z0-9_-]{10,}$/;

/** Does this piece of a path look like an id ("42", a UUID, "Ec6hHyL6SC2F") and not like a word? */
function looksLikeId(segment: string): boolean {
  if (ONLY_DIGITS.test(segment)) return true;
  if (UUID.test(segment)) return true;
  if (LONG_HEX.test(segment)) return true;

  // Random tokens mix digits, small letters and capital letters. Normal words do not.
  if (!LONG_TOKEN.test(segment)) return false;
  return /\d/.test(segment) && /[a-z]/.test(segment) && /[A-Z]/.test(segment);
}

/**
 * In: a URL. Out: its path with every id replaced by ":id", without the query string.
 * Example: "http://localhost/api/users/42?tab=1" becomes "/api/users/:id".
 */
export function endpointPath(url: string): string {
  let path = url;
  try {
    path = new URL(url).pathname;
  } catch {
    // Not a full URL. Use the text as it is.
  }
  const segments = path.split("/");
  const cleaned = segments.map((segment) => (looksLikeId(segment) ? ":id" : segment));
  return cleaned.join("/");
}

/** In: an HTTP status (null = no response at all). Out: true when the call failed. */
export function isFailedStatus(status: number | null): boolean {
  return status === null || status >= 400;
}
