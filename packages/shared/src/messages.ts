import {
  CHAOS_PROFILES,
  type AiActivity,
  type BridgeStatus,
  type ChaosProfile,
  type ChaosRule,
  type PinnedSnapshot,
  type ReplayResult,
  type SharedNote,
} from "./types.js";

// Messages sent over the WebSocket between the Chrome extension and the MCP server.
// Every message is { type, payload }.

export interface Envelope<Type extends string, Payload> {
  type: Type;
  payload: Payload;
}

// Extension -> server
export type PinRequestMessage = Envelope<"PIN_REQUEST", PinnedSnapshot>;
export type ReplayResultMessage = Envelope<"REPLAY_RESULT", ReplayResult>;
/** The extension's active rules, and the names of AIs that must not get tasks. Sent on connect and after every change. */
export type SyncStateMessage = Envelope<"SYNC_STATE", { rules: ChaosRule[]; pausedAgents: string[] }>;
/** Developer posts a note from Chrome into shared memory for connected AI agents. */
export type PostSharedNoteMessage = Envelope<
  "POST_SHARED_NOTE",
  { to: string | null; topic: string; message: string; requestId?: string }
>;
/** Developer clears shared memory notes from Chrome. */
export type ClearSharedNotesMessage = Envelope<"CLEAR_SHARED_NOTES", Record<string, never>>;
export type ExtensionToServerMessage =
  | PinRequestMessage
  | ReplayResultMessage
  | SyncStateMessage
  | PostSharedNoteMessage
  | ClearSharedNotesMessage;

// Server -> extension
export type SetChaosRuleMessage = Envelope<"SET_CHAOS_RULE", ChaosRule>;
export type ClearChaosRulesMessage = Envelope<"CLEAR_CHAOS_RULES", { urlPattern?: string }>;
export type ReplayRequestMessage = Envelope<"REPLAY_REQUEST", { requestId: string; correlationId: string }>;
/** Tells the side panel what the AI agent just did. */
export type AiActivityMessage = Envelope<"AI_ACTIVITY", AiActivity>;
/** Live snapshot of connected AI clients, pin count, note count, and latest activity. */
export type BridgeStatusMessage = Envelope<"BRIDGE_STATUS", BridgeStatus>;
/** Full list of shared memory notes pushed to the extension whenever notes change. */
export type SyncNotesMessage = Envelope<"SYNC_NOTES", { notes: SharedNote[] }>;
export type ServerToExtensionMessage =
  | SetChaosRuleMessage
  | ClearChaosRulesMessage
  | ReplayRequestMessage
  | AiActivityMessage
  | BridgeStatusMessage
  | SyncNotesMessage;

const EXTENSION_TO_SERVER_TYPES = [
  "PIN_REQUEST",
  "REPLAY_RESULT",
  "SYNC_STATE",
  "POST_SHARED_NOTE",
  "CLEAR_SHARED_NOTES",
];
const SERVER_TO_EXTENSION_TYPES = [
  "SET_CHAOS_RULE",
  "CLEAR_CHAOS_RULES",
  "REPLAY_REQUEST",
  "AI_ACTIVITY",
  "BRIDGE_STATUS",
  "SYNC_NOTES",
];

/** Reads raw text into an object with a string `type` and an object `payload`. Returns null if it is not one. */
function parseEnvelope(raw: string): { type: string; payload: Record<string, unknown> } | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (typeof parsed !== "object" || parsed === null) return null;
  const candidate = parsed as { type?: unknown; payload?: unknown };
  if (typeof candidate.type !== "string") return null;
  if (typeof candidate.payload !== "object" || candidate.payload === null) return null;
  return { type: candidate.type, payload: candidate.payload as Record<string, unknown> };
}

/** True when `value` is one of the built-in profile names. */
export function isChaosProfile(value: unknown): value is ChaosProfile {
  return typeof value === "string" && (CHAOS_PROFILES as readonly string[]).includes(value);
}

/** Checks the fields of a PIN_REQUEST / REPLAY_RESULT / SYNC_STATE payload that the server relies on. */
function payloadLooksValid(type: string, payload: Record<string, unknown>): boolean {
  if (type === "PIN_REQUEST") {
    const request = payload.request as { id?: unknown } | undefined;
    return typeof request === "object" && request !== null && typeof request.id === "string";
  }
  if (type === "REPLAY_RESULT") {
    return typeof payload.correlationId === "string" && typeof payload.requestId === "string";
  }
  if (type === "SYNC_STATE") {
    return Array.isArray(payload.rules) && Array.isArray(payload.pausedAgents);
  }
  if (type === "POST_SHARED_NOTE") {
    return typeof payload.message === "string" && typeof payload.topic === "string";
  }
  if (type === "CLEAR_SHARED_NOTES") {
    return true;
  }
  return false;
}

/** True when `value` is a CodeChange: three text fields. */
function changeLooksValid(value: unknown): boolean {
  if (typeof value !== "object" || value === null) return false;
  const change = value as Record<string, unknown>;
  return typeof change.file === "string" && typeof change.before === "string" && typeof change.after === "string";
}

/** True when `value` is missing, or is a list whose every item passes `check`. */
function optionalListLooksValid(value: unknown, check: (item: unknown) => boolean): boolean {
  if (value === undefined) return true;
  return Array.isArray(value) && value.every(check);
}

/** Checks the fields of an AI_ACTIVITY payload that the side panel shows. */
function activityLooksValid(payload: Record<string, unknown>): boolean {
  const textFields = [payload.id, payload.title, payload.detail, payload.client];
  if (!textFields.every((field) => typeof field === "string")) return false;
  if (payload.kind !== "tool" && payload.kind !== "note") return false;
  if (typeof payload.at !== "number") return false;
  if (!optionalListLooksValid(payload.requestIds, (id) => typeof id === "string")) return false;
  if (!optionalListLooksValid(payload.changes, changeLooksValid)) return false;
  return payload.status === "working" || payload.status === "done" || payload.status === "failed";
}

/** Server side: turns raw WebSocket text into a message, or null if it is malformed / unknown. */
export function parseExtensionMessage(raw: string): ExtensionToServerMessage | null {
  const envelope = parseEnvelope(raw);
  if (!envelope || !EXTENSION_TO_SERVER_TYPES.includes(envelope.type)) return null;
  if (!payloadLooksValid(envelope.type, envelope.payload)) return null;
  return envelope as unknown as ExtensionToServerMessage;
}

/** Extension side: turns raw WebSocket text into a message, or null if it is malformed / unknown. */
export function parseServerMessage(raw: string): ServerToExtensionMessage | null {
  const envelope = parseEnvelope(raw);
  if (!envelope || !SERVER_TO_EXTENSION_TYPES.includes(envelope.type)) return null;
  if (envelope.type === "SET_CHAOS_RULE" && !isChaosProfile(envelope.payload.profile)) return null;
  if (envelope.type === "REPLAY_REQUEST" && typeof envelope.payload.requestId !== "string") return null;
  if (envelope.type === "AI_ACTIVITY" && !activityLooksValid(envelope.payload)) return null;
  if (envelope.type === "BRIDGE_STATUS" && !Array.isArray(envelope.payload.agents)) return null;
  if (envelope.type === "SYNC_NOTES" && !Array.isArray(envelope.payload.notes)) return null;
  return envelope as unknown as ServerToExtensionMessage;
}
