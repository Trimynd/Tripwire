import { CHAOS_PROFILES, isChaosProfile, type ChaosProfile, type ChaosRule } from "@chaosbridge/shared";
import { STORAGE_KEYS, type FeedEntry, type RuntimeMessage } from "./messages";
import { endpointPattern } from "./rules";

// The side panel UI. It reads its state from chrome.storage.session (written by background.ts),
// redraws whenever that state changes, and sends user actions to background.ts.
// Page data (URLs) is always put in with textContent, never innerHTML, so it cannot inject HTML.

const MESSAGE_VISIBLE_MS = 6000;

let rules: ChaosRule[] = [];
let feed: FeedEntry[] = [];
let pinnedIds: string[] = [];
let messageTimer: ReturnType<typeof setTimeout> | null = null;

/** Finds an element by id and fails loudly if the HTML is missing it. In: the id. Out: the element. */
function getElement<ElementType extends HTMLElement>(id: string): ElementType {
  const element = document.getElementById(id);
  if (!element) {
    throw new Error(`sidepanel.html is missing #${id}`);
  }
  return element as ElementType;
}

const statusBadge = getElement<HTMLSpanElement>("status");
const messageLine = getElement<HTMLParagraphElement>("message");
const addRuleForm = getElement<HTMLFormElement>("add-rule-form");
const patternInput = getElement<HTMLInputElement>("pattern-input");
const profileInput = getElement<HTMLSelectElement>("profile-input");
const rulesList = getElement<HTMLUListElement>("rules");
const clearRulesButton = getElement<HTMLButtonElement>("clear-rules");
const feedContainer = getElement<HTMLDivElement>("feed");

/** Sends a message to background.ts. In: the message. Out: background's answer. */
function sendToBackground(message: RuntimeMessage): Promise<unknown> {
  return chrome.runtime.sendMessage(message);
}

/** Creates an element with optional class and text. In: tag, class, text. Out: the element. */
function createElement<Tag extends keyof HTMLElementTagNameMap>(
  tag: Tag,
  className?: string,
  text?: string
): HTMLElementTagNameMap[Tag] {
  const element = document.createElement(tag);
  if (className) {
    element.className = className;
  }
  if (text !== undefined) {
    element.textContent = text;
  }
  return element;
}

/** Shows a short message at the top for a few seconds. In: the text and whether it is an error. Out: nothing. */
function showMessage(text: string, isError: boolean): void {
  messageLine.textContent = text;
  messageLine.className = isError ? "show bad" : "show ok";
  if (messageTimer !== null) {
    clearTimeout(messageTimer);
  }
  messageTimer = setTimeout(() => {
    messageLine.className = "";
  }, MESSAGE_VISIBLE_MS);
}

/** Shows the path and query of a URL, which is shorter than the full URL. In: the URL. Out: the display text. */
function displayPath(url: string): string {
  try {
    const parsed = new URL(url);
    return parsed.pathname + parsed.search;
  } catch {
    return url;
  }
}

/**
 * Builds a dropdown with "No fault" plus every profile.
 * In: the profile to preselect (or null). Out: the select element.
 */
function buildProfileSelect(selected: ChaosProfile | null): HTMLSelectElement {
  const select = createElement("select");
  const noneOption = createElement("option", undefined, "No fault");
  noneOption.value = "";
  select.append(noneOption);
  for (const profile of CHAOS_PROFILES) {
    const option = createElement("option", undefined, profile);
    option.value = profile;
    option.selected = profile === selected;
    select.append(option);
  }
  return select;
}

/** Builds the status badge for one request: green 2xx, amber 3xx, red errors. In: the status. Out: the badge. */
function buildStatusBadge(status: number | null): HTMLSpanElement {
  if (status === null) {
    return createElement("span", "badge bad", "ERR");
  }
  if (status >= 400) {
    return createElement("span", "badge bad", String(status));
  }
  if (status >= 300) {
    return createElement("span", "badge warn", String(status));
  }
  return createElement("span", "badge ok", String(status));
}

/** Makes a new rule with a fresh id. In: pattern and profile. Out: the rule. */
function makeRule(urlPattern: string, profile: ChaosProfile): ChaosRule {
  return { id: crypto.randomUUID(), urlPattern, profile };
}

/** Redraws the connection badge. In: whether the MCP server is connected. Out: nothing. */
function renderStatus(connected: boolean): void {
  statusBadge.className = connected ? "badge ok" : "badge bad";
  statusBadge.replaceChildren(createElement("span", "dot"), connected ? "Connected to MCP" : "Disconnected");
  statusBadge.title = connected ? "" : "Start the MCP server (your AI client starts it), it listens on ws://127.0.0.1:43110";
}

/** Redraws the list of active faults. In: nothing (uses `rules`). Out: nothing. */
function renderRules(): void {
  rulesList.replaceChildren();
  clearRulesButton.hidden = rules.length === 0;
  if (rules.length === 0) {
    rulesList.append(createElement("li", "empty", "No faults. Requests go to your real backend."));
    return;
  }
  for (const rule of rules) {
    const item = createElement("li", "rule");
    const removeButton = createElement("button", undefined, "Remove");
    removeButton.type = "button";
    removeButton.setAttribute("aria-label", `Remove fault for ${rule.urlPattern}`);
    removeButton.addEventListener("click", () => {
      void sendToBackground({ type: "PANEL_CLEAR_RULES", urlPattern: rule.urlPattern });
    });
    item.append(createElement("code", undefined, rule.urlPattern), createElement("span", "badge warn", rule.profile), removeButton);
    rulesList.append(item);
  }
}

/**
 * Pins one request for the AI agent and shows the outcome.
 * In: the feed entry and its Pin button. Out: a Promise that resolves when done.
 */
async function pinEntry(entry: FeedEntry, button: HTMLButtonElement): Promise<void> {
  button.disabled = true;
  button.textContent = "Pinning...";
  const error = (await sendToBackground({ type: "PANEL_PIN_REQUEST", requestId: entry.id, tabId: entry.tabId })) as
    | string
    | null;
  if (error) {
    button.disabled = false;
    button.textContent = "Pin to AI";
    showMessage(error, true);
    return;
  }
  showMessage("Pinned. Ask your AI agent to call get_pinned_requests.", false);
}

/** Builds one row of the live feed. In: the entry. Out: the row element. */
function buildFeedRow(entry: FeedEntry): HTMLDivElement {
  const row = createElement("div", "row");
  const pattern = endpointPattern(entry.url);
  const ruleForEndpoint = rules.find((rule) => rule.urlPattern === pattern);

  const pathCell = createElement("span", "path", displayPath(entry.url));
  pathCell.title = entry.url;

  const actions = createElement("div", "actions");
  const select = buildProfileSelect(ruleForEndpoint ? ruleForEndpoint.profile : null);
  select.setAttribute("aria-label", `Fault for ${pattern}`);
  select.addEventListener("change", () => {
    if (isChaosProfile(select.value)) {
      void sendToBackground({ type: "PANEL_SET_RULE", rule: makeRule(pattern, select.value) });
    } else {
      void sendToBackground({ type: "PANEL_CLEAR_RULES", urlPattern: pattern });
    }
  });

  const pinButton = createElement("button", undefined, "Pin to AI");
  pinButton.type = "button";
  if (pinnedIds.includes(entry.id)) {
    pinButton.textContent = "Pinned ✓";
    pinButton.disabled = true;
  }
  pinButton.addEventListener("click", () => void pinEntry(entry, pinButton));

  actions.append(select, pinButton);
  if (entry.chaosProfile) {
    actions.prepend(createElement("span", "badge warn", "chaos"));
  }
  row.append(createElement("span", "method", entry.method), pathCell, buildStatusBadge(entry.status), actions);
  return row;
}

/** Redraws the live feed. In: nothing (uses `feed`). Out: nothing. */
function renderFeed(): void {
  feedContainer.replaceChildren();
  if (feed.length === 0) {
    feedContainer.append(
      createElement("p", "empty", "No requests yet. Open a page on http://localhost or http://127.0.0.1 and use it.")
    );
    return;
  }
  for (const entry of feed) {
    feedContainer.append(buildFeedRow(entry));
  }
}

/** Reads one stored value into the matching variable and redraws what depends on it. */
function applyStoredValue(key: string, value: unknown): void {
  if (key === STORAGE_KEYS.connected) {
    renderStatus(value === true);
  } else if (key === STORAGE_KEYS.rules) {
    rules = (value as ChaosRule[] | undefined) ?? [];
    renderRules();
    renderFeed(); // the dropdowns show the current rule per endpoint
  } else if (key === STORAGE_KEYS.feed) {
    feed = (value as FeedEntry[] | undefined) ?? [];
    renderFeed();
  } else if (key === STORAGE_KEYS.pinnedIds) {
    pinnedIds = (value as string[] | undefined) ?? [];
    renderFeed();
  }
}

/** Fills the "Add a fault" dropdown and wires the form and the clear button. In: nothing. Out: nothing. */
function setUpControls(): void {
  for (const profile of CHAOS_PROFILES) {
    const option = createElement("option", undefined, profile);
    option.value = profile;
    profileInput.append(option);
  }
  addRuleForm.addEventListener("submit", (event) => {
    event.preventDefault();
    const pattern = patternInput.value.trim();
    if (pattern.length === 0 || !isChaosProfile(profileInput.value)) {
      return;
    }
    void sendToBackground({ type: "PANEL_SET_RULE", rule: makeRule(pattern, profileInput.value) });
    patternInput.value = "";
  });
  clearRulesButton.addEventListener("click", () => {
    void sendToBackground({ type: "PANEL_CLEAR_RULES" });
  });
}

/** Loads the current state, draws everything, and listens for changes. In: nothing. Out: a Promise. */
async function start(): Promise<void> {
  setUpControls();
  renderStatus(false);
  renderRules();
  renderFeed();
  const stored = await chrome.storage.session.get(null);
  for (const key of Object.values(STORAGE_KEYS)) {
    applyStoredValue(key, stored[key]);
  }
  chrome.storage.session.onChanged.addListener((changes) => {
    for (const [key, change] of Object.entries(changes)) {
      applyStoredValue(key, change.newValue);
    }
  });
}

void start();
