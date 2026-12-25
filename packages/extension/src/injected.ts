import {
  CONSOLE_ERROR_WINDOW_MS,
  createCallCounter,
  decideFault,
  endpointPath,
  findMatchingRule,
  isFailedStatus,
  type CapturedRequest,
  type ChaosRule,
  type ConsoleErrorEntry,
  type FaultDecision,
  type ReplayResult,
} from "@tripwire/shared";
import {
  PAGE_MESSAGE_SOURCE,
  type ContentToPageMessage,
  type PageRpcCall,
  type PageRpcResult,
} from "./messages";
import { bodyToText, chooseCallToForget, parseHeaderText, truncateBody, type RememberedCall } from "./pageHelpers";

// Runs INSIDE the web page (MAIN world), before the page's own scripts.
// It replaces window.fetch and XMLHttpRequest so we can fake failures and record every call.
// Raw data (with secrets) stays in this file's memory. Only background.ts sends data on, after redaction.

const MAX_REMEMBERED_REQUESTS = 300;

// The page may call the API before the extension has told us the rules. So the first requests wait
// until the first rule list arrives, but never longer than this, so a slow extension cannot freeze the page.
const RULES_WAIT_LIMIT_MS = 400;
const MAX_REMEMBERED_ERRORS = 100;

/** Everything needed to run a request again. */
interface ReplayInit {
  method: string;
  headers: Record<string, string>;
  body: string | null;
}

/** What we know about a call before it is sent. */
interface CallDetails {
  url: string;
  method: string;
  headers: Record<string, string>;
  body: string | null;
}

let activeRules: ChaosRule[] = [];
let rulesReceived = false;
let tasksWaitingForRules: Array<() => void> = [];
const callCounter = createCallCounter();
const rememberedRequests = new Map<string, CapturedRequest>();
const rememberedReplayInits = new Map<string, ReplayInit>();
const rememberedCalls = new Map<string, RememberedCall>(); // small facts used to choose which call to forget
const recentErrors: ConsoleErrorEntry[] = [];

const originalFetch = window.fetch.bind(window);
const originalResponseJson = Response.prototype.json;
const originalXhrOpen = XMLHttpRequest.prototype.open;
const originalXhrSend = XMLHttpRequest.prototype.send;
const originalXhrSetRequestHeader = XMLHttpRequest.prototype.setRequestHeader;
const originalXhrAbort = XMLHttpRequest.prototype.abort;

// ---------- talking to content.ts ----------

/** Sends a message to content.ts (which forwards it to the background worker). */
function postToContent(
  body:
    | { type: "READY" }
    | { type: "REQUEST_CAPTURED"; payload: CapturedRequest }
    | { type: "PAGE_ERROR"; payload: ConsoleErrorEntry }
    | { type: "RPC_RESULT"; callId: string; result: PageRpcResult | null }
): void {
  window.postMessage({ source: PAGE_MESSAGE_SOURCE, direction: "from-page", ...body }, window.location.origin);
}

/** Marks the rules as known and releases every request that was waiting for them. */
function markRulesReady(): void {
  if (rulesReceived) return;
  rulesReceived = true;
  const waiting = tasksWaitingForRules;
  tasksWaitingForRules = [];
  for (const task of waiting) task();
}

/** Runs `task` now if the rules are known, otherwise as soon as they arrive (or the wait limit passes). */
function runWhenRulesReady(task: () => void): void {
  if (rulesReceived) {
    task();
    return;
  }
  tasksWaitingForRules.push(task);
}

/** Waits for `milliseconds`. Used to fake slow responses. */
function sleep(milliseconds: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

/**
 * Like sleep, but stops early if the page cancels the request with an AbortController.
 * A real fetch rejects with an "AbortError" in that case, so we reject with the same error.
 * In: how long to wait and the request's signal (may be missing). Out: a Promise that resolves or rejects.
 */
function waitUnlessAborted(milliseconds: number, signal: AbortSignal | null | undefined): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(abortReason(signal));
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, milliseconds);
    function onAbort(): void {
      clearTimeout(timer);
      reject(abortReason(signal));
    }
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

/** The error a cancelled fetch rejects with: the signal's own reason, or a standard AbortError. */
function abortReason(signal: AbortSignal | null | undefined): unknown {
  if (signal?.reason !== undefined) return signal.reason;
  return new DOMException("The operation was aborted.", "AbortError");
}

// ---------- recording ----------

/** Creates an empty record for a call that is about to start. */
function createRecord(details: CallDetails, startedAt: number, chaosProfile: CapturedRequest["chaosProfile"]): CapturedRequest {
  return {
    id: crypto.randomUUID(),
    pageUrl: window.location.href,
    method: details.method,
    url: details.url,
    requestHeaders: details.headers,
    requestBody: details.body,
    status: null,
    responseHeaders: {},
    responseBody: null,
    networkError: null,
    startedAt,
    durationMs: 0,
    chaosProfile,
    consoleErrors: [],
  };
}

/** Is `timestamp` close enough to the request's start to count as related? */
function isNearRequest(record: CapturedRequest, timestamp: number): boolean {
  return Math.abs(timestamp - record.startedAt) <= CONSOLE_ERROR_WINDOW_MS;
}

/** Saves a finished record, links nearby console errors to it, and tells the background worker. */
function finishRecord(record: CapturedRequest, replayInit: ReplayInit): void {
  for (const error of recentErrors) {
    if (isNearRequest(record, error.timestamp)) record.consoleErrors.push(error);
  }
  rememberedRequests.set(record.id, record);
  rememberedReplayInits.set(record.id, replayInit);
  rememberedCalls.set(record.id, {
    id: record.id,
    endpoint: `${record.method} ${endpointPath(record.url)}`,
    failed: isFailedStatus(record.status),
  });
  if (rememberedRequests.size > MAX_REMEMBERED_REQUESTS) {
    const idToForget = chooseCallToForget([...rememberedCalls.values()]);
    if (idToForget !== null) {
      rememberedRequests.delete(idToForget);
      rememberedReplayInits.delete(idToForget);
      rememberedCalls.delete(idToForget);
    }
  }
  postToContent({ type: "REQUEST_CAPTURED", payload: record });
}

/** Called when a page error happens. Links it to every remembered request that is close in time. */
function recordConsoleError(entry: ConsoleErrorEntry): void {
  recentErrors.push(entry);
  postToContent({ type: "PAGE_ERROR", payload: entry }); // so the side panel can say "your app broke"
  if (recentErrors.length > MAX_REMEMBERED_ERRORS) recentErrors.shift();
  for (const record of rememberedRequests.values()) {
    if (isNearRequest(record, entry.timestamp)) record.consoleErrors.push(entry);
  }
}

// ---------- choosing a fault ----------

/** Finds the rule for this URL and method and decides what to do with this particular call. */
function chooseFault(url: string, method: string): { rule: ChaosRule | null; decision: FaultDecision } {
  const rule = findMatchingRule(activeRules, url, method);
  if (!rule) return { rule: null, decision: { action: "passthrough" } };
  const callNumber = callCounter.next(rule.id);
  return { rule, decision: decideFault(rule, callNumber) };
}

/** The profile name to store on the record: only set when we really faked the response. */
function profileFor(rule: ChaosRule | null, decision: FaultDecision): CapturedRequest["chaosProfile"] {
  if (!rule || decision.action === "passthrough") return null;
  return rule.profile;
}

// ---------- fetch ----------

/** Works out url, method, headers and body of a fetch(input, init) call. */
async function describeFetchCall(input: RequestInfo | URL, init?: RequestInit): Promise<CallDetails> {
  const requestObject = input instanceof Request ? input : null;
  const url = new URL(requestObject ? requestObject.url : String(input), window.location.href).href;
  const method = (init?.method ?? requestObject?.method ?? "GET").toUpperCase();

  const headers: Record<string, string> = {};
  new Headers(init?.headers ?? requestObject?.headers).forEach((value, name) => {
    headers[name] = value;
  });

  let body = bodyToText(init?.body);
  if (body === null && requestObject && init?.body === undefined) {
    try {
      const text = await requestObject.clone().text();
      body = text === "" ? null : truncateBody(text);
    } catch {
      body = null;
    }
  }
  return { url, method, headers, body };
}

/** Copies status and headers from a real Response into the record. */
function fillFromResponse(record: CapturedRequest, response: Response): void {
  record.status = response.status;
  response.headers.forEach((value, name) => {
    record.responseHeaders[name] = value;
  });
  record.durationMs = Date.now() - record.startedAt;
}

/** Reads a copy of the response body (without delaying the page), then finishes the record. */
async function captureBodyThenFinish(record: CapturedRequest, replayInit: ReplayInit, responseCopy: Response): Promise<void> {
  const contentType = responseCopy.headers.get("content-type") ?? "";
  if (!contentType.includes("text/event-stream")) {
    try {
      record.responseBody = truncateBody(await responseCopy.text());
    } catch {
      record.responseBody = null;
    }
  }
  finishRecord(record, replayInit);
}

/** The replacement for window.fetch. */
async function chaosFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  if (!rulesReceived) await new Promise<void>((resolve) => runWhenRulesReady(resolve));
  const details = await describeFetchCall(input, init);
  const startedAt = Date.now();
  const { rule, decision } = chooseFault(details.url, details.method);
  const record = createRecord(details, startedAt, profileFor(rule, decision));
  const replayInit: ReplayInit = { method: details.method, headers: details.headers, body: details.body };
  // The page can cancel a fetch with an AbortController. Faked delays must respect that too.
  const signal = init?.signal ?? (input instanceof Request ? input.signal : undefined);

  try {
    if (decision.action === "respond") {
      await waitUnlessAborted(decision.delayMs, signal);
      const bodyAllowed = ![204, 205, 304].includes(decision.status);
      const response = new Response(bodyAllowed ? decision.body : null, { status: decision.status, headers: decision.headers });
      fillFromResponse(record, response);
      record.responseBody = bodyAllowed ? truncateBody(decision.body) : null;
      finishRecord(record, replayInit);
      return response;
    }

    if (decision.action === "abort") {
      await waitUnlessAborted(decision.delayMs, signal);
      record.networkError = "Failed to fetch (Tripwire simulated a network timeout)";
      record.durationMs = Date.now() - startedAt;
      finishRecord(record, replayInit);
      throw new TypeError("Failed to fetch");
    }

    const response = await originalFetch(input, init);
    fillFromResponse(record, response);
    void captureBodyThenFinish(record, replayInit, response.clone());
    return response;
  } catch (error) {
    if (record.networkError === null && record.status === null) {
      record.networkError = error instanceof Error ? error.message : String(error);
      record.durationMs = Date.now() - startedAt;
      finishRecord(record, replayInit);
    }
    throw error;
  }
}

/**
 * The replacement for response.json(). It gives the same data and fails with the same message.
 * Why: when the browser itself throws the "broken JSON" error, Chrome does not send it to the
 * "unhandledrejection" listeners, so we would miss it. An error created by a script is sent.
 */
async function jsonWithVisibleError(this: Response): Promise<unknown> {
  try {
    return await originalResponseJson.call(this);
  } catch (error) {
    if (error instanceof SyntaxError) throw new SyntaxError(error.message);
    throw error;
  }
}

// ---------- XMLHttpRequest ----------

interface XhrState {
  method: string;
  url: string;
  headers: Record<string, string>;
}
const xhrStates = new WeakMap<XMLHttpRequest, XhrState>();

/** A faked XHR answer that is still waiting for its delay. Kept so xhr.abort() can cancel it. */
interface PendingFakeXhr {
  timer: ReturnType<typeof setTimeout>;
  record: CapturedRequest;
  replayInit: ReplayInit;
}
const pendingFakeXhrs = new WeakMap<XMLHttpRequest, PendingFakeXhr>();

/** Overrides read-only XHR fields on one instance (readyState, status, ...). */
function defineXhrValue(xhr: XMLHttpRequest, name: string, value: unknown): void {
  Object.defineProperty(xhr, name, { value, configurable: true });
}

/** Fires the events a real XHR would fire when it finishes. */
function fireXhrEvents(xhr: XMLHttpRequest, eventNames: string[]): void {
  for (const eventName of eventNames) {
    if (eventName === "readystatechange") {
      xhr.dispatchEvent(new Event(eventName));
    } else {
      xhr.dispatchEvent(new ProgressEvent(eventName));
    }
  }
}

/** Makes an XHR look like it received a real response. */
function simulateXhrResponse(xhr: XMLHttpRequest, status: number, headers: Record<string, string>, body: string): void {
  const lowerCaseHeaders: Record<string, string> = {};
  for (const [name, value] of Object.entries(headers)) lowerCaseHeaders[name.toLowerCase()] = value;
  const headerText = Object.entries(lowerCaseHeaders)
    .map(([name, value]) => `${name}: ${value}`)
    .join("\r\n");

  let responseValue: unknown = body;
  if (xhr.responseType === "json") {
    try {
      responseValue = JSON.parse(body);
    } catch {
      responseValue = null;
    }
  }

  defineXhrValue(xhr, "readyState", 4);
  defineXhrValue(xhr, "status", status);
  defineXhrValue(xhr, "statusText", "");
  defineXhrValue(xhr, "responseText", body);
  defineXhrValue(xhr, "response", responseValue);
  defineXhrValue(xhr, "responseURL", xhrStates.get(xhr)?.url ?? "");
  defineXhrValue(xhr, "getAllResponseHeaders", () => headerText);
  defineXhrValue(xhr, "getResponseHeader", (name: string) => lowerCaseHeaders[name.toLowerCase()] ?? null);
  fireXhrEvents(xhr, ["readystatechange", "load", "loadend"]);
}

/** Makes an XHR look like the network failed. */
function simulateXhrNetworkError(xhr: XMLHttpRequest): void {
  defineXhrValue(xhr, "readyState", 4);
  defineXhrValue(xhr, "status", 0);
  fireXhrEvents(xhr, ["readystatechange", "error", "loadend"]);
}

/** Replacement for XMLHttpRequest.prototype.open: remembers method and URL. */
function patchedOpen(this: XMLHttpRequest, ...args: unknown[]): void {
  const method = String(args[0] ?? "GET").toUpperCase();
  const url = new URL(String(args[1] ?? ""), window.location.href).href;
  xhrStates.set(this, { method, url, headers: {} });
  Reflect.apply(originalXhrOpen, this, args);
}

/** Replacement for setRequestHeader: remembers each header the page sets. */
function patchedSetRequestHeader(this: XMLHttpRequest, name: string, value: string): void {
  const state = xhrStates.get(this);
  if (state) state.headers[name.toLowerCase()] = value;
  Reflect.apply(originalXhrSetRequestHeader, this, [name, value]);
}

/** Replacement for XMLHttpRequest.prototype.send: waits for the rules if needed, then sends. */
function patchedSend(this: XMLHttpRequest, body?: Document | XMLHttpRequestBodyInit | null): void {
  const state = xhrStates.get(this);
  if (!state) {
    Reflect.apply(originalXhrSend, this, [body]);
    return;
  }
  const xhr = this;
  runWhenRulesReady(() => sendWithFaults(xhr, state, body));
}

/**
 * Replacement for XMLHttpRequest.prototype.abort.
 * A faked request was never really sent, so the browser's own abort() would do nothing visible
 * and our delayed fake answer would still arrive. So we cancel it and fire the events a real abort fires.
 */
function patchedAbort(this: XMLHttpRequest): void {
  const pending = pendingFakeXhrs.get(this);
  if (!pending) {
    Reflect.apply(originalXhrAbort, this, []);
    return;
  }
  clearTimeout(pending.timer);
  pendingFakeXhrs.delete(this);
  pending.record.networkError = "Aborted by the page";
  pending.record.durationMs = Date.now() - pending.record.startedAt;
  defineXhrValue(this, "readyState", 4);
  defineXhrValue(this, "status", 0);
  fireXhrEvents(this, ["readystatechange", "abort", "loadend"]);
  defineXhrValue(this, "readyState", 0); // a real XHR is UNSENT again after abort()
  finishRecord(pending.record, pending.replayInit);
}

/** Fakes the XHR response or records the real one. */
function sendWithFaults(xhr: XMLHttpRequest, state: XhrState, body?: Document | XMLHttpRequestBodyInit | null): void {
  const details: CallDetails = { url: state.url, method: state.method, headers: state.headers, body: bodyToText(body) };
  const startedAt = Date.now();
  const { rule, decision } = chooseFault(details.url, details.method);
  const record = createRecord(details, startedAt, profileFor(rule, decision));
  const replayInit: ReplayInit = { method: details.method, headers: details.headers, body: details.body };

  if (decision.action === "respond") {
    const timer = setTimeout(() => {
      pendingFakeXhrs.delete(xhr);
      record.status = decision.status;
      record.responseHeaders = Object.fromEntries(Object.entries(decision.headers).map(([n, v]) => [n.toLowerCase(), v]));
      record.responseBody = truncateBody(decision.body);
      record.durationMs = Date.now() - startedAt;
      simulateXhrResponse(xhr, decision.status, decision.headers, decision.body);
      finishRecord(record, replayInit);
    }, decision.delayMs);
    pendingFakeXhrs.set(xhr, { timer, record, replayInit });
    return;
  }

  if (decision.action === "abort") {
    const timer = setTimeout(() => {
      pendingFakeXhrs.delete(xhr);
      record.networkError = "Network error (Tripwire simulated a timeout)";
      record.durationMs = Date.now() - startedAt;
      simulateXhrNetworkError(xhr);
      finishRecord(record, replayInit);
    }, decision.delayMs);
    pendingFakeXhrs.set(xhr, { timer, record, replayInit });
    return;
  }

  xhr.addEventListener("loadend", () => {
    record.durationMs = Date.now() - startedAt;
    if (xhr.status === 0) {
      record.networkError = "Network error";
    } else {
      record.status = xhr.status;
      record.responseHeaders = parseHeaderText(xhr.getAllResponseHeaders());
      const readableAsText = xhr.responseType === "" || xhr.responseType === "text";
      record.responseBody = readableAsText ? truncateBody(xhr.responseText) : "[non-text response]";
    }
    finishRecord(record, replayInit);
  });
  Reflect.apply(originalXhrSend, xhr, [body]);
}

// ---------- requests from the background worker ----------

/** Runs a remembered request again through the patched fetch, so current faults apply. */
async function replayRequest(requestId: string): Promise<Omit<ReplayResult, "correlationId">> {
  const original = rememberedRequests.get(requestId);
  const replayInit = rememberedReplayInits.get(requestId);
  if (!original || !replayInit) {
    return {
      requestId,
      ok: false,
      status: null,
      responseBody: null,
      newConsoleErrors: [],
      error: "The page no longer remembers this request (it was reloaded). Trigger the request again, pin it again, then replay.",
    };
  }

  const startedAt = Date.now();
  const methodHasBody = replayInit.method !== "GET" && replayInit.method !== "HEAD";
  try {
    const response = await window.fetch(original.url, {
      method: replayInit.method,
      headers: replayInit.headers,
      body: methodHasBody ? replayInit.body : null,
    });
    const responseBody = truncateBody(await response.text());
    await sleep(300); // give the page a moment to react and throw errors
    return {
      requestId,
      ok: true,
      status: response.status,
      responseBody,
      newConsoleErrors: recentErrors.filter((entry) => entry.timestamp >= startedAt),
    };
  } catch (error) {
    await sleep(300);
    return {
      requestId,
      ok: false,
      status: null,
      responseBody: null,
      newConsoleErrors: recentErrors.filter((entry) => entry.timestamp >= startedAt),
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

/** Answers one RPC call from the background worker. */
async function handleRpc(callId: string, call: PageRpcCall): Promise<void> {
  let result: PageRpcResult;
  if (call.method === "GET_REQUEST") {
    result = { method: "GET_REQUEST", request: rememberedRequests.get(call.requestId) ?? null };
  } else {
    result = { method: "REPLAY", result: await replayRequest(call.requestId) };
  }
  postToContent({ type: "RPC_RESULT", callId, result });
}

/** Listens for messages from content.ts. Ignores anything that is not ours. */
function handleWindowMessage(event: MessageEvent): void {
  if (event.source !== window) return;
  const message = event.data as ContentToPageMessage | undefined;
  if (!message || message.source !== PAGE_MESSAGE_SOURCE || message.direction !== "to-page") return;

  if (message.type === "SYNC_RULES") {
    activeRules = message.payload;
    callCounter.reset(); // a changed rule list starts flaky counting again
    markRulesReady();
  } else if (message.type === "RPC") {
    void handleRpc(message.callId, message.call);
  }
}

// ---------- install ----------

/** Installs all the patches, once per page. */
function install(): void {
  const marker = "__tripwireInstalled";
  const pageWindow = window as unknown as Record<string, unknown>;
  if (pageWindow[marker]) return;
  pageWindow[marker] = true;

  window.fetch = chaosFetch as typeof window.fetch;
  Response.prototype.json = jsonWithVisibleError;
  XMLHttpRequest.prototype.open = patchedOpen as unknown as typeof XMLHttpRequest.prototype.open;
  XMLHttpRequest.prototype.send = patchedSend;
  XMLHttpRequest.prototype.setRequestHeader = patchedSetRequestHeader;
  XMLHttpRequest.prototype.abort = patchedAbort;

  window.addEventListener("error", (event) => {
    recordConsoleError({
      kind: "error",
      message: event.message,
      stack: event.error instanceof Error ? (event.error.stack ?? null) : null,
      timestamp: Date.now(),
    });
  });
  window.addEventListener("unhandledrejection", (event) => {
    const reason: unknown = event.reason;
    recordConsoleError({
      kind: "unhandledrejection",
      message: reason instanceof Error ? reason.message : String(reason),
      stack: reason instanceof Error ? (reason.stack ?? null) : null,
      timestamp: Date.now(),
    });
  });
  window.addEventListener("message", handleWindowMessage);
  setTimeout(markRulesReady, RULES_WAIT_LIMIT_MS); // never block the page forever
  postToContent({ type: "READY" });
}

install();
