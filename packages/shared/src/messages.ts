import type { SweepOptions, SweepReport } from "./sweep.js";
import { CHAOS_PROFILES, type ChaosProfile, type ChaosRule, type PinnedSnapshot, type ReplayResult } from "./types.js";

// Messages sent over the WebSocket between the Chrome extension and the MCP server.
// Every message is { type, payload }.

export interface Envelope<Type extends string, Payload> {
  type: Type;
  payload: Payload;
}

// Extension -> server
export type PinRequestMessage = Envelope<"PIN_REQUEST", PinnedSnapshot>;
export type ReplayResultMessage = Envelope<"REPLAY_RESULT", ReplayResult>;
/** The extension's full list of active rules. Sent on connect and after every change. */
export type SyncStateMessage = Envelope<"SYNC_STATE", { rules: ChaosRule[] }>;
/** The answer to RUN_SWEEP: a report, or the reason why there is none. */
export interface SweepAnswer {
  correlationId: string;
  report: SweepReport | null;
  error?: string;
}
export type SweepResultMessage = Envelope<"SWEEP_RESULT", SweepAnswer>;
export type ExtensionToServerMessage = PinRequestMessage | ReplayResultMessage | SyncStateMessage | SweepResultMessage;

// Server -> extension
export type SetChaosRuleMessage = Envelope<"SET_CHAOS_RULE", ChaosRule>;
export type ClearChaosRulesMessage = Envelope<"CLEAR_CHAOS_RULES", { urlPattern?: string }>;
export type ReplayRequestMessage = Envelope<"REPLAY_REQUEST", { requestId: string; correlationId: string }>;
export type RunSweepMessage = Envelope<"RUN_SWEEP", SweepOptions & { correlationId: string }>;
export type ServerToExtensionMessage = SetChaosRuleMessage | ClearChaosRulesMessage | ReplayRequestMessage | RunSweepMessage;

const EXTENSION_TO_SERVER_TYPES = ["PIN_REQUEST", "REPLAY_RESULT", "SYNC_STATE", "SWEEP_RESULT"];
const SERVER_TO_EXTENSION_TYPES = ["SET_CHAOS_RULE", "CLEAR_CHAOS_RULES", "REPLAY_REQUEST", "RUN_SWEEP"];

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
  if (type === "SWEEP_RESULT") {
    return typeof payload.correlationId === "string";
  }
  if (type === "SYNC_STATE") {
    return Array.isArray(payload.rules);
  }
  return false;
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
  if (envelope.type === "RUN_SWEEP" && typeof envelope.payload.correlationId !== "string") return null;
  return envelope as unknown as ServerToExtensionMessage;
}
