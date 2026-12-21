import { MAX_PINNED_SNAPSHOTS, type ChaosRule, type PinnedSnapshot } from "@chaosbridge/shared";

// In-memory storage. Nothing is written to disk: restarting the server forgets everything.

/** Pinned failures, newest first, capped at MAX_PINNED_SNAPSHOTS. */
export class SnapshotStore {
  private snapshots: PinnedSnapshot[] = [];

  /** Adds a snapshot at the front. Pinning the same request again replaces the old copy. */
  add(snapshot: PinnedSnapshot): void {
    this.snapshots = this.snapshots.filter((existing) => existing.request.id !== snapshot.request.id);
    this.snapshots.unshift(snapshot);
    this.snapshots.length = Math.min(this.snapshots.length, MAX_PINNED_SNAPSHOTS);
  }

  /** Returns up to `limit` snapshots, newest first. */
  list(limit: number = MAX_PINNED_SNAPSHOTS): PinnedSnapshot[] {
    return this.snapshots.slice(0, limit);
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

  list(): ChaosRule[] {
    return [...this.rules];
  }
}
