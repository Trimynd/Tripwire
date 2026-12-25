import {
  MAX_PINNED_SNAPSHOTS,
  MAX_SHARED_NOTES,
  type ChaosRule,
  type PinnedSnapshot,
  type SharedNote,
} from "@tripwire/shared";

// In-memory storage. Nothing is written to disk: restarting every server forgets everything.
// Snapshots and shared notes are mirrored to peer MCP servers so leader failover does not lose them.

/** Normalizes an agent name so "Claude Code" and "claude-code" match cleanly. */
export function normalizeAgentName(name: string): string {
  return name.trim().toLowerCase().replace(/[^a-z0-9]+/g, "");
}

/** True when a target agent string matches the calling agent name (or when target is null/empty = all agents). */
export function matchesTargetAgent(targetAgent: string | null | undefined, callerName: string | undefined): boolean {
  if (!targetAgent || targetAgent.trim() === "") return true;
  if (!callerName || callerName.trim() === "") return true;
  return normalizeAgentName(targetAgent) === normalizeAgentName(callerName);
}

/** Pinned failures, newest first, capped at MAX_PINNED_SNAPSHOTS. */
export class SnapshotStore {
  private snapshots: PinnedSnapshot[] = [];

  /** Adds a snapshot at the front. Pinning the same request again replaces the old copy. */
  add(snapshot: PinnedSnapshot): void {
    this.snapshots = this.snapshots.filter((existing) => existing.request.id !== snapshot.request.id);
    this.snapshots.unshift(snapshot);
    this.snapshots.length = Math.min(this.snapshots.length, MAX_PINNED_SNAPSHOTS);
  }

  /** Replaces all stored snapshots (used to mirror state from the leader to a peer). */
  replaceAll(snapshots: PinnedSnapshot[]): void {
    this.snapshots = snapshots.slice(0, MAX_PINNED_SNAPSHOTS);
  }

  /** Returns up to `limit` snapshots, newest first. */
  list(limit: number = MAX_PINNED_SNAPSHOTS): PinnedSnapshot[] {
    return this.snapshots.slice(0, limit);
  }

  /** Returns snapshots assigned to all agents or to `agentName`, unless `includeOtherAgents` is true. */
  listForAgent(limit: number, agentName?: string, includeOtherAgents = false): PinnedSnapshot[] {
    if (includeOtherAgents || !agentName) {
      return this.list(limit);
    }
    return this.snapshots.filter((item) => matchesTargetAgent(item.targetAgent, agentName)).slice(0, limit);
  }

  /** Returns the total number of stored snapshots. */
  count(): number {
    return this.snapshots.length;
  }

  /** Finds one snapshot by the id of its request, or undefined. */
  findByRequestId(requestId: string): PinnedSnapshot | undefined {
    return this.snapshots.find((snapshot) => snapshot.request.id === requestId);
  }
}

/** The server's copy of the extension's active rules (the extension is the source of truth). */
export class RuleStore {
  private rules: ChaosRule[] = [];

  /** Replaces everything with the list the extension just reported. */
  replaceAll(rules: ChaosRule[]): void {
    this.rules = [...rules];
  }

  /** Returns a copy of the stored rules. */
  list(): ChaosRule[] {
    return [...this.rules];
  }
}

export interface ListNotesOptions {
  limit?: number;
  topic?: string;
  recipient?: string;
}

/** Local shared memory notes so connected AI agents (and the developer) can exchange context and handoffs. */
export class SharedNoteStore {
  private notes: SharedNote[] = [];

  /** Adds a note at the front (newest first), capped at MAX_SHARED_NOTES. */
  add(note: SharedNote): void {
    this.notes = [note, ...this.notes.filter((existing) => existing.id !== note.id)].slice(0, MAX_SHARED_NOTES);
  }

  /** Replaces all stored notes (used to mirror state from the leader to a peer). */
  replaceAll(notes: SharedNote[]): void {
    this.notes = notes.slice(0, MAX_SHARED_NOTES);
  }

  /** Clears all stored notes. */
  clear(): void {
    this.notes = [];
  }

  /** Returns the total number of stored notes. */
  count(): number {
    return this.notes.length;
  }

  /** Lists notes newest first, optionally filtered by topic and/or recipient agent name. */
  list(options: ListNotesOptions = {}): SharedNote[] {
    const limit = options.limit ?? MAX_SHARED_NOTES;
    const topicFilter = options.topic?.trim().toLowerCase();
    const recipient = options.recipient;

    const matched: SharedNote[] = [];
    for (const note of this.notes) {
      if (topicFilter && !note.topic.toLowerCase().includes(topicFilter)) continue;
      if (recipient && !matchesTargetAgent(note.to, recipient)) continue;
      matched.push(note);
      if (matched.length >= limit) break;
    }
    return matched;
  }
}
