// The data shapes shared by the MCP server and the Chrome extension.

/** Every built-in way we can make an API misbehave. */
export const CHAOS_PROFILES = [
  "402_PAYMENT_REQUIRED",
  "401_UNAUTHORIZED",
  "429_RATE_LIMITED",
  "500_SERVER_ERROR",
  "SLOW_TIMEOUT",
  "MALFORMED_JSON",
  "FLAKY_NETWORK",
] as const;

export type ChaosProfile = (typeof CHAOS_PROFILES)[number];

/**
 * One active fault. Any request whose URL matches `urlPattern` gets the behaviour of `profile`.
 * `status`, `delayMs` and `body` are optional overrides of the profile's defaults.
 */
export interface ChaosRule {
  id: string;
  urlPattern: string;
  profile: ChaosProfile;
  status?: number;
  delayMs?: number;
  body?: string;
  /**
   * Only the first `times` matching calls get the fault; later calls go through to the real server.
   * Leave empty to fault every call. Example: times 1 on a 401 lets an app refresh its token and retry.
   */
  times?: number;
}

/** An error that happened on the page (window.onerror or an unhandled promise rejection). */
export interface ConsoleErrorEntry {
  kind: "error" | "unhandledrejection";
  message: string;
  stack: string | null;
  timestamp: number;
}

/** One API call the page made (fetch or XMLHttpRequest), with its response and timing. */
export interface CapturedRequest {
  id: string;
  pageUrl: string;
  method: string;
  url: string;
  requestHeaders: Record<string, string>;
  requestBody: string | null;
  /** null when the request never got a response (network error, abort). */
  status: number | null;
  responseHeaders: Record<string, string>;
  responseBody: string | null;
  /** Set when the request failed at network level, e.g. "Failed to fetch". */
  networkError: string | null;
  startedAt: number;
  durationMs: number;
  /** Which chaos profile faked this response; null when the real backend answered. */
  chaosProfile: ChaosProfile | null;
  consoleErrors: ConsoleErrorEntry[];
}

/** A request the developer pinned for the AI agent, already redacted. */
export interface PinnedSnapshot {
  request: CapturedRequest;
  activeRule: ChaosRule | null;
  pinnedAt: number;
  /** Optional target agent name (for example "antigravity" or "claude-code"). Null/undefined means all agents. */
  targetAgent?: string | null;
  /** Which AI works on this request, and how far it is. Set by the server. */
  task?: AgentTask;
}

/** "queued": no free AI yet. "assigned": picked an AI that has not started. The others speak for themselves. */
export type TaskStatus = "queued" | "assigned" | "working" | "done" | "failed";

/** The work on one flagged request. The agent fields are null while it is queued. */
export interface AgentTask {
  status: TaskStatus;
  agentId: string | null;
  agentName: string | null;
}

/** A task as the side panel sees it. */
export interface TaskSummary {
  requestId: string;
  status: TaskStatus;
  agentName: string | null;
}

/** "listening": starts a flagged request right away. "idle": connected, but must be asked in its own chat. */
export type AgentAvailability = "busy" | "listening" | "idle";

/** One AI coding client currently connected to the local Tripwire bridge. */
export interface ConnectedAgent {
  id: string;
  name: string;
  version?: string;
  role: "leader" | "peer";
  connectedAt: number;
  availability?: AgentAvailability;
}

/** A short record of the most recent action taken by a connected AI agent. */
export interface BridgeActivity {
  agentName: string;
  action: string;
  timestamp: number;
}

/** Live health and multi-agent snapshot broadcast from the bridge leader to the extension. */
export interface BridgeStatus {
  agents: ConnectedAgent[];
  tasks: TaskSummary[];
  pinnedCount: number;
  noteCount: number;
  lastActivity: BridgeActivity | null;
}

/** One message in the local shared memory so connected AI agents (and the developer) can coordinate. */
export interface SharedNote {
  id: string;
  from: string;
  /** Optional recipient agent name; null means broadcast to all agents. */
  to: string | null;
  topic: string;
  message: string;
  requestId?: string;
  createdAt: number;
}

/** One piece of code the AI says it changed. "before" is empty for new code, "after" is empty for deleted code. */
export interface CodeChange {
  file: string;
  before: string;
  after: string;
}

/** One line in the side panel's "AI Activity" tab: something the AI agent did, and why. */
export interface AiActivity {
  id: string;
  /** "tool": Tripwire saw this tool call itself. "note": the AI's own words, which Tripwire cannot check. */
  kind: "tool" | "note";
  status: "working" | "done" | "failed";
  title: string;
  /** The result of a tool call, or the AI's reason for a note. */
  detail: string;
  /** Name of the AI client, for example "claude-code". */
  client: string;
  at: number;
  /** The pinned requests this step was about. Missing when it was not about a pin. */
  requestIds?: string[];
  /** Code the AI says it changed (notes only). */
  changes?: CodeChange[];
}

/** What the browser reports back after re-running a pinned request. */
export interface ReplayResult {
  correlationId: string;
  requestId: string;
  ok: boolean;
  status: number | null;
  responseBody: string | null;
  newConsoleErrors: ConsoleErrorEntry[];
  /** Human-readable reason when ok is false. */
  error?: string;
}
