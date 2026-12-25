import type { AgentAvailability, AgentTask, ConnectedAgent, PinnedSnapshot, TaskSummary } from "@tripwire/shared";
import { normalizeAgentName, type SnapshotStore } from "./store.js";

// Decides which AI works on which flagged request.
// The rule: the leader gets it, unless it is busy or switched off; then a free peer gets it.
// An AI that is listening goes first, because only that AI can start right away. Listening means:
// it is inside wait_for_task, or a small script (watch.ts) is ready to wake it.

const QUEUED: AgentTask = { status: "queued", agentId: null, agentName: null };

type Waiter = (snapshot: PinnedSnapshot | null) => void;

/**
 * What a watcher (watch.ts, which wakes a sleeping AI) hears back:
 * "flag": wake the AI. "replaced": a newer watcher took over. "not-connected": that AI is not here.
 */
export type WatchAnswer = "flag" | "replaced" | "not-connected";
type Watcher = (answer: WatchAnswer) => void;

/** A woken AI gets this long to pick up its flag before another AI may take it. */
const WAKE_GRACE_MS = 120_000;

export class TaskBoard {
  /** Names the developer switched off in the side panel. */
  private pausedNames = new Set<string>();
  /** AIs that are listening right now, by agent id. Calling the function hands over a task. */
  private waiters = new Map<string, Waiter>();
  /**
   * Scripts that can wake a sleeping AI, by AI name.
   * shortcut: one per name, so with two chats of the same AI only the newest is woken; use chat ids if that matters.
   */
  private watchers = new Map<string, Watcher>();
  /** Which AI was woken for which request, so that it is woken only once per flag. */
  private wakes = new Map<string, { name: string; at: number }>();

  constructor(private readonly snapshots: SnapshotStore) {}

  /** Replaces the list of switched-off AIs. Takes their names; returns nothing. */
  setPausedAgents(names: string[]): void {
    this.pausedNames = new Set(names.map(normalizeAgentName));
  }

  /** Stores a newly flagged request as a waiting task. A request an AI is already working on stays with that AI. */
  addTask(snapshot: PinnedSnapshot): void {
    const existingTask = this.snapshots.findByRequestId(snapshot.request.id)?.task;
    const task = existingTask?.status === "working" ? existingTask : QUEUED;
    this.wakes.delete(snapshot.request.id);
    this.snapshots.add({ ...snapshot, task });
  }

  /** Marks an AI as listening. `onTask` is called once: with a task, or with null when it should stop waiting. */
  startWaiting(agent: ConnectedAgent, onTask: Waiter): void {
    this.stopWaiting(agent.id);
    this.closeOldTasks(agent);
    this.waiters.set(agent.id, onTask);
  }

  /** An AI that asks for new work is no longer on its old task, even if it never reported the end. */
  private closeOldTasks(agent: ConnectedAgent): void {
    for (const snapshot of this.snapshots.list()) {
      if (this.isWorkingOn(agent.id, snapshot)) {
        snapshot.task = { status: "failed", agentId: agent.id, agentName: agent.name };
      }
    }
  }

  /**
   * Remembers a script that can wake the AIs called `agentName`. `agents` are the connected AIs.
   * `turnEnded` means that AI just finished its answer. `onAnswer` is called once.
   */
  startWatching(agentName: string, turnEnded: boolean, agents: ConnectedAgent[], onAnswer: Watcher): void {
    const name = normalizeAgentName(agentName);
    const sameName = agents.filter((agent) => normalizeAgentName(agent.name) === name);
    this.watchers.get(name)?.("replaced");
    this.watchers.set(name, onAnswer);
    // With two chats of the same AI we cannot tell which one ended, so then we leave the tasks alone.
    const onlyAgent = sameName.length === 1 ? sameName[0] : undefined;
    if (turnEnded && onlyAgent) this.closeOldTasks(onlyAgent);
  }

  /** Forgets a wake-up script that went away. Does nothing when a newer one took over. */
  stopWatching(agentName: string, onAnswer: Watcher): void {
    const name = normalizeAgentName(agentName);
    if (this.watchers.get(name) === onAnswer) this.watchers.delete(name);
  }

  /** Tells the wake-up scripts of AIs that are not connected (any more), so they can exit. */
  private dismissLostWatchers(agents: ConnectedAgent[]): void {
    const connectedNames = new Set(agents.map((agent) => normalizeAgentName(agent.name)));
    for (const [name, answer] of [...this.watchers]) {
      if (connectedNames.has(name)) continue;
      this.watchers.delete(name);
      answer("not-connected");
    }
  }

  /** Stops an AI from listening. Takes its id; returns nothing. */
  stopWaiting(agentId: string): void {
    const waiter = this.waiters.get(agentId);
    this.waiters.delete(agentId);
    waiter?.(null);
  }

  /** Stops every AI from listening (the server is closing). */
  stopAllWaiting(): void {
    for (const agentId of [...this.waiters.keys()]) this.stopWaiting(agentId);
  }

  /** Records what an AI said about a task. Does nothing when the request is not flagged. */
  updateTask(requestId: string, status: "working" | "done" | "failed", agent: ConnectedAgent): void {
    const snapshot = this.snapshots.findByRequestId(requestId);
    if (snapshot) snapshot.task = { status, agentId: agent.id, agentName: agent.name };
  }

  /**
   * Hands out every task that has not started. Safe to call after any change.
   * `agents` must have the leader first. `returnLostWork` puts tasks of disconnected AIs back in the queue.
   */
  assignTasks(agents: ConnectedAgent[], returnLostWork: boolean): void {
    this.dismissLostWatchers(agents);
    const snapshots = this.snapshots.list();
    if (returnLostWork) {
      for (const snapshot of snapshots) {
        const agentIsGone = !agents.some((agent) => agent.id === snapshot.task?.agentId);
        if (snapshot.task?.status === "working" && agentIsGone) snapshot.task = QUEUED;
      }
    }

    let freeAgents = agents.filter((agent) => this.acceptsTasks(agent) && !this.isBusy(agent.id));
    const waiting = freeAgents.filter((agent) => this.waiters.has(agent.id));
    const wakeable = freeAgents.filter((agent) => !waiting.includes(agent) && this.canWake(agent));
    const asleep = freeAgents.filter((agent) => !waiting.includes(agent) && !wakeable.includes(agent));
    freeAgents = [...waiting, ...wakeable, ...asleep];

    const oldestFirst = [...snapshots].reverse();
    const notStarted = oldestFirst.filter((snapshot) => snapshot.task?.status === "queued" || snapshot.task?.status === "assigned");

    // First the flags for which an AI was just woken: nobody else may take those.
    const unclaimed: PinnedSnapshot[] = [];
    for (const snapshot of notStarted) {
      const wokenAgent = freeAgents.find((agent) => this.wasJustWokenFor(agent, snapshot));
      if (!wokenAgent) {
        unclaimed.push(snapshot);
        continue;
      }
      freeAgents = freeAgents.filter((agent) => agent !== wokenAgent);
      this.giveTask(snapshot, wokenAgent);
    }

    for (const snapshot of unclaimed) {
      const agent = freeAgents.shift();
      if (agent) this.giveTask(snapshot, agent);
      else snapshot.task = QUEUED;
    }
  }

  /** Gives one flag to one AI: starts it when it is waiting, or wakes it when it sleeps and has a wake-up script. */
  private giveTask(snapshot: PinnedSnapshot, agent: ConnectedAgent): void {
    const waiter = this.waiters.get(agent.id);
    snapshot.task = { status: waiter ? "working" : "assigned", agentId: agent.id, agentName: agent.name };
    if (waiter) {
      this.waiters.delete(agent.id);
      waiter(snapshot);
      return;
    }
    const name = normalizeAgentName(agent.name);
    const watcher = this.watchers.get(name);
    const alreadyWoken = this.wakes.get(snapshot.request.id)?.name === name;
    if (!watcher || alreadyWoken) return; // waking twice for the same flag could go on forever
    this.wakes.set(snapshot.request.id, { name, at: Date.now() });
    this.watchers.delete(name);
    watcher("flag");
  }

  /** True when a script is ready to wake this AI. */
  private canWake(agent: ConnectedAgent): boolean {
    return this.watchers.has(normalizeAgentName(agent.name));
  }

  /** True when this AI was woken for this flag a moment ago. */
  private wasJustWokenFor(agent: ConnectedAgent, snapshot: PinnedSnapshot): boolean {
    const wake = this.wakes.get(snapshot.request.id);
    if (!wake || wake.name !== normalizeAgentName(agent.name)) return false;
    return Date.now() - wake.at < WAKE_GRACE_MS;
  }

  /** Says what an AI is doing: "busy" with a task, "listening" for one, or "idle". */
  availabilityOf(agent: ConnectedAgent): AgentAvailability {
    if (this.isBusy(agent.id)) return "busy";
    if (this.waiters.has(agent.id) || this.canWake(agent)) return "listening";
    return "idle";
  }

  /** Returns every task without the request data, for the side panel. */
  summaries(): TaskSummary[] {
    const summaries: TaskSummary[] = [];
    for (const snapshot of this.snapshots.list()) {
      if (!snapshot.task) continue;
      const { status, agentName } = snapshot.task;
      summaries.push({ requestId: snapshot.request.id, status, agentName });
    }
    return summaries;
  }

  /** True when the developer left this AI switched on. */
  private acceptsTasks(agent: ConnectedAgent): boolean {
    return !this.pausedNames.has(normalizeAgentName(agent.name));
  }

  /** True when this AI has started a task and not finished it. */
  private isBusy(agentId: string): boolean {
    return this.snapshots.list().some((snapshot) => this.isWorkingOn(agentId, snapshot));
  }

  /** True when this AI is working on this flagged request. */
  private isWorkingOn(agentId: string, snapshot: PinnedSnapshot): boolean {
    return snapshot.task?.status === "working" && snapshot.task.agentId === agentId;
  }
}
