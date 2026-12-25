import {
  createCallCounter,
  decideFault,
  findMatchingRule,
  type CapturedRequest,
  type ChaosRule,
  type ConsoleErrorEntry,
  type FaultDecision,
  type ReplayResult,
} from "@chaosbridge/shared";
import {
  PAGE_MESSAGE_SOURCE,
  type ContentToPageMessage,
  type PageRpcCall,
  type PageRpcResult,
  type PageToContentMessage,
} from "./messages";
import { errorsNearRequest, headersToObject, headersToRawText, parseRawHeaders, truncateBody } from "./pageHelpers";

// Runs INSIDE the web page (Chrome's "MAIN world"), before the page's own scripts start.
// It wraps window.fetch and XMLHttpRequest so it can see every API call and fake failures.
// Raw data (with secrets) stays in this page. Only background.ts sends data further, after redacting it.

/** How many raw requests the page remembers, so they can be pinned or replayed later. */
const MAX_RAW_REQUESTS = 100;
/** How many page errors we remember. */
const MAX_CONSOLE_ERRORS = 50;
/** After a replay, how long we wait to collect errors the page throws. */
const REPLAY_ERROR_WAIT_MS = 300;
/** HTTP statuses that may not carry a body (the Response constructor throws otherwise). */
const NULL_BODY_STATUSES = [204, 205, 304];

/** A FaultDecision that is not "passthrough". */
type ActiveFault = Exclude<FaultDecision, { action: "passthrough" }>;

let activeRules: ChaosRule[] = [];
const callCounter = createCallCounter();
const rawRequests: CapturedRequest[] = [];
const consoleErrors: ConsoleErrorEntry[] = [];

// Keep the real fetch before we replace it, so pass-through requests still reach the network.
const originalFetch = window.fetch.bind(window);

// ---------- small helpers ----------

/** Sends a message to content.ts. In: the message. Out: nothing. */
function postToContent(message: PageToContentMessage): void {
  window.postMessage(message, window.location.origin);
}

/** Waits a number of milliseconds. In: ms. Out: a Promise that resolves after that time. */
function sleep(milliseconds: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

/** Turns any thrown value into readable text. In: the error. Out: its message. */
function errorMessage(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }
  return String(error);
}

/**
 * Finds the rule for a URL and decides what to do with this call.
 * In: the request URL. Out: the rule (or null) and the decision.
 */
function decideForUrl(url: string): { rule: ChaosRule | null; decision: FaultDecision } {
  const rule = findMatchingRule(activeRules, url);
  if (!rule) {
    return { rule: null, decision: { action: "passthrough" } };
  }
  const callNumber = callCounter.next(rule.id);
  return { rule, decision: decideFault(rule, callNumber) };
}

// ---------- capture records ----------

/**
 * Makes a new capture record for a request that is just starting.
 * In: method, URL, request headers and body. Out: a CapturedRequest with no response yet.
 */
function startCapture(
  method: string,
  url: string,
  requestHeaders: Record<string, string>,
  requestBody: string | null
): CapturedRequest {
  return {
    id: crypto.randomUUID(),
    pageUrl: window.location.href,
    method: method.toUpperCase(),
    url: new URL(url, window.location.href).href,
    requestHeaders,
    requestBody: truncateBody(requestBody),
    status: null,
    responseHeaders: {},
    responseBody: null,
    networkError: null,
    startedAt: Date.now(),
    durationMs: 0,
    chaosProfile: null,
    consoleErrors: [],
  };
}

/**
 * Stores a finished request in the page's memory and tells content.ts a request happened.
 * Only the summary (no headers, no bodies) leaves the page here; the full record waits for a Pin.
 * In: the finished capture. Out: nothing.
 */
function finishCapture(capture: CapturedRequest): void {
  capture.durationMs = Date.now() - capture.startedAt;
  rawRequests.push(capture);
  if (rawRequests.length > MAX_RAW_REQUESTS) {
    rawRequests.shift();
  }
  const summary: CapturedRequest = {
    ...capture,
    requestHeaders: {},
    requestBody: null,
    responseHeaders: {},
    responseBody: null,
  };
  postToContent({ source: PAGE_MESSAGE_SOURCE, direction: "from-page", type: "REQUEST_CAPTURED", payload: summary });
}

// ---------- fetch ----------

/**
 * Reads a request body as text without using it up (we read a clone).
 * In: the Request. Out: the body text, or null for GET/HEAD or when it cannot be read.
 */
async function readRequestBody(request: Request): Promise<string | null> {
  if (request.method === "GET" || request.method === "HEAD") {
    return null;
  }
  try {
    return await request.clone().text();
  } catch {
    return null;
  }
}

/**
 * Reads a response body as text without using it up (we read a clone).
 * Server-sent event streams never end, so we skip them.
 * In: the Response. Out: the (possibly cut) body text, or null.
 */
async function readResponseBody(response: Response): Promise<string | null> {
  const contentType = response.headers.get("content-type") ?? "";
  if (contentType.includes("text/event-stream")) {
    return null;
  }
  try {
    const text = await response.clone().text();
    return truncateBody(text);
  } catch {
    return null;
  }
}

/**
 * Applies a fault to a fetch call: waits, then either returns a fake Response or fails like a dead network.
 * In: the fault decision and the capture record. Out: the fake Response (or a rejected Promise).
 */
async function applyFetchFault(decision: ActiveFault, capture: CapturedRequest): Promise<Response> {
  await sleep(decision.delayMs);

  if (decision.action === "abort") {
    capture.networkError = "Failed to fetch";
    finishCapture(capture);
    // A real network failure in fetch is a TypeError with this message, so the page sees the same thing.
    throw new TypeError("Failed to fetch");
  }

  capture.status = decision.status;
  capture.responseHeaders = decision.headers;
  capture.responseBody = truncateBody(decision.body);
  finishCapture(capture);

  let body: string | null = decision.body;
  if (NULL_BODY_STATUSES.includes(decision.status)) {
    body = null;
  }
  return new Response(body, { status: decision.status, headers: decision.headers });
}

/**
 * Our replacement for window.fetch: records the call and applies a fault if a rule matches.
 * In: the same arguments as fetch. Out: the same as fetch (a real or a fake Response).
 */
async function patchedFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const request = new Request(input, init);
  const requestBody = await readRequestBody(request);
  const capture = startCapture(request.method, request.url, headersToObject(request.headers), requestBody);
  const { rule, decision } = decideForUrl(capture.url);

  if (decision.action !== "passthrough") {
    capture.chaosProfile = rule ? rule.profile : null;
    return applyFetchFault(decision, capture);
  }

  try {
    const response = await originalFetch(request);
    capture.status = response.status;
    capture.responseHeaders = headersToObject(response.headers);
    // Read the body copy in the background, so the page gets its response right away.
    void readResponseBody(response).then((body) => {
      capture.responseBody = body;
      finishCapture(capture);
    });
    return response;
  } catch (error) {
    capture.networkError = errorMessage(error);
    finishCapture(capture);
    throw error;
  }
}

// ---------- XMLHttpRequest ----------

/** What we remember about an XHR between open() and send(). */
interface XhrState {
  method: string;
  url: string;
  headers: Record<string, string>;
}

/** WeakMap: the state disappears together with the XHR object, so nothing leaks. */
const xhrStates = new WeakMap<XMLHttpRequest, XhrState>();

// The real methods have several TypeScript overloads; this loose type lets us wrap them simply.
const xhrPrototype = XMLHttpRequest.prototype as unknown as {
  open: (...args: unknown[]) => void;
  send: (body?: unknown) => void;
  setRequestHeader: (name: string, value: string) => void;
};
const originalOpen = xhrPrototype.open;
const originalSend = xhrPrototype.send;
const originalSetRequestHeader = xhrPrototype.setRequestHeader;

/**
 * Reads a finished XHR's body as text.
 * In: the XHR. Out: the body text, or null for binary response types.
 */
function readXhrBody(xhr: XMLHttpRequest): string | null {
  if (xhr.responseType === "" || xhr.responseType === "text") {
    return xhr.responseText;
  }
  if (xhr.responseType === "json") {
    return JSON.stringify(xhr.response);
  }
  // ponytail: blob/arraybuffer/document bodies are not captured; add if an app needs them.
  return null;
}

/**
 * Copies the result of a real (not faked) XHR into its capture record.
 * In: the finished XHR and its capture. Out: nothing.
 */
function captureRealXhrResult(xhr: XMLHttpRequest, capture: CapturedRequest): void {
  if (xhr.status === 0) {
    capture.networkError = "Network error";
  } else {
    capture.status = xhr.status;
    capture.responseHeaders = parseRawHeaders(xhr.getAllResponseHeaders());
    capture.responseBody = truncateBody(readXhrBody(xhr));
  }
  finishCapture(capture);
}

/**
 * The value xhr.response should have for a fake body: parsed JSON when responseType is "json", else the text.
 * In: the XHR and the body text. Out: the response value.
 */
function fakeXhrResponseValue(xhr: XMLHttpRequest, body: string): unknown {
  if (xhr.responseType !== "json") {
    return body;
  }
  try {
    return JSON.parse(body);
  } catch {
    // A real browser also gives null when the JSON is broken.
    return null;
  }
}

/**
 * XHR fields like status are read-only. Defining them on this one object hides the real values.
 * In: the XHR and the fields to fake. Out: nothing.
 */
function defineXhrFields(xhr: XMLHttpRequest, fields: Record<string, unknown>): void {
  for (const [name, value] of Object.entries(fields)) {
    Object.defineProperty(xhr, name, { configurable: true, get: () => value });
  }
}

/**
 * Makes a real XHR object behave as if it got the faked answer: sets its fields, then fires its events.
 * In: the XHR, the fault decision and the capture record. Out: a Promise that resolves when done.
 */
async function simulateXhr(xhr: XMLHttpRequest, decision: ActiveFault, capture: CapturedRequest): Promise<void> {
  await sleep(decision.delayMs);

  if (decision.action === "abort") {
    defineXhrFields(xhr, { readyState: 4, status: 0, statusText: "", responseText: "", response: "" });
    capture.networkError = "Network error";
    finishCapture(capture);
    xhr.dispatchEvent(new Event("readystatechange"));
    xhr.dispatchEvent(new ProgressEvent("error"));
    xhr.dispatchEvent(new ProgressEvent("loadend"));
    return;
  }

  const lowerCaseHeaders = parseRawHeaders(headersToRawText(decision.headers));
  defineXhrFields(xhr, {
    readyState: 4,
    status: decision.status,
    statusText: "",
    responseText: decision.body,
    response: fakeXhrResponseValue(xhr, decision.body),
    responseURL: capture.url,
    getAllResponseHeaders: () => headersToRawText(decision.headers),
    getResponseHeader: (name: string) => lowerCaseHeaders[name.toLowerCase()] ?? null,
  });
  capture.status = decision.status;
  capture.responseHeaders = decision.headers;
  capture.responseBody = truncateBody(decision.body);
  finishCapture(capture);
  // Dispatching an event also calls the matching onxxx property (onload, onreadystatechange...).
  xhr.dispatchEvent(new Event("readystatechange"));
  xhr.dispatchEvent(new ProgressEvent("load"));
  xhr.dispatchEvent(new ProgressEvent("loadend"));
}

/** Wrapped XHR open(): remembers method and URL, then calls the real open(). In: open's arguments. Out: nothing. */
function patchedOpen(this: XMLHttpRequest, ...args: unknown[]): void {
  const method = String(args[0]).toUpperCase();
  const url = new URL(String(args[1]), window.location.href).href;
  xhrStates.set(this, { method, url, headers: {} });
  // Pass the arguments on exactly as given: adding a missing "async" would turn it into false (synchronous).
  originalOpen.apply(this, args);
}

/** Wrapped XHR setRequestHeader(): remembers the header, then calls the real one. In: name, value. Out: nothing. */
function patchedSetRequestHeader(this: XMLHttpRequest, name: string, value: string): void {
  const state = xhrStates.get(this);
  if (state) {
    state.headers[name] = value;
  }
  originalSetRequestHeader.call(this, name, value);
}

/** Wrapped XHR send(): applies a fault if a rule matches, otherwise sends for real and records the result. */
function patchedSend(this: XMLHttpRequest, body?: unknown): void {
  const state = xhrStates.get(this);
  if (!state) {
    originalSend.call(this, body);
    return;
  }

  let requestBody: string | null = null;
  if (typeof body === "string") {
    requestBody = body;
  }
  const capture = startCapture(state.method, state.url, state.headers, requestBody);
  const { rule, decision } = decideForUrl(capture.url);

  if (decision.action === "passthrough") {
    const xhr = this;
    xhr.addEventListener("loadend", () => captureRealXhrResult(xhr, capture), { once: true });
    originalSend.call(xhr, body);
    return;
  }

  capture.chaosProfile = rule ? rule.profile : null;
  void simulateXhr(this, decision, capture);
}

// ---------- page errors ----------

/** Remembers one page error (keeps the newest MAX_CONSOLE_ERRORS). In: the error entry. Out: nothing. */
function rememberConsoleError(entry: ConsoleErrorEntry): void {
  consoleErrors.push(entry);
  if (consoleErrors.length > MAX_CONSOLE_ERRORS) {
    consoleErrors.shift();
  }
}

/** Handles window "error" events (uncaught exceptions). In: the event. Out: nothing. */
function onPageError(event: ErrorEvent): void {
  let stack: string | null = null;
  if (event.error instanceof Error && event.error.stack) {
    stack = event.error.stack;
  }
  rememberConsoleError({ kind: "error", message: event.message, stack, timestamp: Date.now() });
}

/** Handles "unhandledrejection" events (a Promise failed and nobody caught it). In: the event. Out: nothing. */
function onUnhandledRejection(event: PromiseRejectionEvent): void {
  const reason: unknown = event.reason;
  let stack: string | null = null;
  if (reason instanceof Error && reason.stack) {
    stack = reason.stack;
  }
  rememberConsoleError({ kind: "unhandledrejection", message: errorMessage(reason), stack, timestamp: Date.now() });
}

// ---------- requests from background (via content.ts) ----------

/**
 * Finds a remembered request and attaches the errors that happened around it.
 * In: the request id. Out: the full raw request, or null if it is no longer remembered.
 */
function getRequestWithErrors(requestId: string): CapturedRequest | null {
  const request = rawRequests.find((candidate) => candidate.id === requestId);
  if (!request) {
    return null;
  }
  return { ...request, consoleErrors: errorsNearRequest(consoleErrors, request.startedAt, request.durationMs) };
}

/**
 * Runs a remembered request again through the patched fetch (so active faults apply)
 * and collects the errors the page throws shortly after.
 * In: the request id. Out: the replay result (without correlationId; background adds it).
 */
async function replayRequest(requestId: string): Promise<Omit<ReplayResult, "correlationId">> {
  const original = rawRequests.find((candidate) => candidate.id === requestId);
  if (!original) {
    return {
      requestId,
      ok: false,
      status: null,
      responseBody: null,
      newConsoleErrors: [],
      error: "The page no longer remembers this request (it was reloaded, or 100 newer requests came after). Trigger it again and re-pin it.",
    };
  }

  const replayStartedAt = Date.now();
  let status: number | null = null;
  let responseBody: string | null = null;
  let replayError: string | undefined;
  try {
    const sendsBody = original.method !== "GET" && original.method !== "HEAD";
    const response = await window.fetch(original.url, {
      method: original.method,
      headers: original.requestHeaders,
      body: sendsBody ? original.requestBody : undefined,
    });
    status = response.status;
    responseBody = truncateBody(await response.text());
  } catch (error) {
    replayError = errorMessage(error);
  }

  await sleep(REPLAY_ERROR_WAIT_MS);
  const newConsoleErrors = consoleErrors.filter((entry) => entry.timestamp >= replayStartedAt);
  return { requestId, ok: replayError === undefined, status, responseBody, newConsoleErrors, error: replayError };
}

/**
 * Answers one request from background and posts the answer back.
 * In: the call id and the call. Out: a Promise that resolves when the answer was posted.
 */
async function handleRpc(callId: string, call: PageRpcCall): Promise<void> {
  let result: PageRpcResult;
  if (call.method === "GET_REQUEST") {
    result = { method: "GET_REQUEST", request: getRequestWithErrors(call.requestId) };
  } else {
    result = { method: "REPLAY", result: await replayRequest(call.requestId) };
  }
  postToContent({ source: PAGE_MESSAGE_SOURCE, direction: "from-page", type: "RPC_RESULT", callId, result });
}

/** Handles messages from content.ts (new rules, or a request from background). In: the event. Out: nothing. */
function onWindowMessage(event: MessageEvent): void {
  if (event.source !== window) {
    return;
  }
  const data = event.data as ContentToPageMessage | undefined;
  if (!data || data.source !== PAGE_MESSAGE_SOURCE || data.direction !== "to-page") {
    return;
  }
  if (data.type === "SYNC_RULES") {
    activeRules = data.payload;
  } else if (data.type === "RPC") {
    void handleRpc(data.callId, data.call);
  }
}

// ---------- start ----------

window.fetch = patchedFetch;
xhrPrototype.open = patchedOpen;
xhrPrototype.setRequestHeader = patchedSetRequestHeader;
xhrPrototype.send = patchedSend;
window.addEventListener("error", onPageError);
window.addEventListener("unhandledrejection", onUnhandledRejection);
window.addEventListener("message", onWindowMessage);
// Tell content.ts we are listening, so it can send the current rules (it may have started before us).
postToContent({ source: PAGE_MESSAGE_SOURCE, direction: "from-page", type: "READY" });
