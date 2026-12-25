import type { AiActivity, BridgeStatus, ConnectedAgent, SharedNote } from "@tripwire/shared";
import { useState, type FormEvent } from "react";
import type { PinSummary, RuntimeMessage } from "../../messages";
import { ActivityRow, PinLogs } from "./PinLogs";

interface AgentsTabProps {
  connected: boolean;
  bridgeStatus: BridgeStatus | null;
  sharedNotes: SharedNote[];
  aiActivity: AiActivity[];
  pins: PinSummary[];
  openPinId: string | null;
  pausedAgents: string[];
  sendCommand: (message: RuntimeMessage) => Promise<{ ok: boolean; error?: string }>;
}

/** Formats a unix timestamp in ms into a compact local HH:MM:SS string. */
function formatTime(timestamp: number): string {
  try {
    return new Date(timestamp).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
  } catch {
    return "";
  }
}

/** What the developer says once to an AI so that flags start it without typing in its chat again. */
const LISTEN_PROMPT = "Listen for Tripwire tasks";

/** Says what an AI is doing now, in plain words. Takes the AI and its switch; returns text. */
function describeAgent(agent: ConnectedAgent, acceptsTasks: boolean): string {
  if (agent.availability === "busy") return "Working on a flag";
  if (!acceptsTasks) return "Gets no flags";
  if (agent.availability === "listening") return "Listening, starts flags by itself";
  return "Connected, not listening";
}

/** One connected AI with its "Accepts tasks" switch. */
function AgentRow({ agent, acceptsTasks, onToggle }: { agent: ConnectedAgent; acceptsTasks: boolean; onToggle: () => void }) {
  const version = agent.version?.replace(/^v/, ""); // some clients already send "v1.0.0"
  const dotColor = agent.availability === "idle" ? "bg-slate-400" : "bg-emerald-500";
  const trackColor = acceptsTasks ? "bg-indigo-600" : "bg-slate-300 dark:bg-slate-600";
  const knobPosition = acceptsTasks ? "translate-x-3.5" : "translate-x-0.5";
  return (
    <li className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white px-2.5 py-2 dark:border-slate-800 dark:bg-[#111827]">
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1.5">
          <span className={`h-2 w-2 shrink-0 rounded-full ${dotColor}`} />
          <span className="truncate text-xs font-semibold text-slate-900 dark:text-slate-100" title={version && `Version ${version}`}>
            {agent.name}
          </span>
          <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-300">
            {agent.role}
          </span>
        </div>
        <p className="mt-0.5 pl-3.5 text-[11px] text-slate-500 dark:text-slate-400">{describeAgent(agent, acceptsTasks)}</p>
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={acceptsTasks}
        aria-label={`${agent.name} accepts tasks`}
        onClick={onToggle}
        className="flex shrink-0 cursor-pointer items-center gap-1.5 text-[11px] text-slate-600 dark:text-slate-300"
      >
        <span>Accepts tasks</span>
        <span className={`flex h-4 w-7 items-center rounded-full transition-colors ${trackColor}`}>
          <span className={`h-3 w-3 rounded-full bg-white transition-transform ${knobPosition}`} />
        </span>
      </button>
    </li>
  );
}

/** Multi-agent hub tab: connected AI clients, flagged requests with their logs, shared memory notes between agents, and live AI activity log. */
export function AgentsTab({
  connected,
  bridgeStatus,
  sharedNotes,
  aiActivity,
  pins,
  openPinId,
  pausedAgents,
  sendCommand,
}: AgentsTabProps) {
  const [noteTo, setNoteTo] = useState("");
  const [noteTopic, setNoteTopic] = useState("handoff");
  const [noteBody, setNoteBody] = useState("");
  const [noteError, setNoteError] = useState<string | null>(null);

  const agents = bridgeStatus?.agents ?? [];
  const someAgentIsIdle = agents.some((agent) => agent.availability === "idle" && !pausedAgents.includes(agent.name));
  const uniqueNames = Array.from(new Set(agents.map((agent) => agent.name)));

  /** Sends a developer note into Tripwire's shared memory so every connected AI agent can read it. */
  async function handlePostNote(event: FormEvent): Promise<void> {
    event.preventDefault();
    const cleanedMessage = noteBody.trim();
    if (cleanedMessage === "") {
      setNoteError("Write a message to share with connected agents.");
      return;
    }
    setNoteError(null);
    const result = await sendCommand({
      type: "PANEL_POST_NOTE",
      to: noteTo === "" ? null : noteTo,
      topic: noteTopic.trim() || "general",
      message: cleanedMessage,
    });
    if (!result.ok) {
      setNoteError(result.error ?? "Could not post note.");
      return;
    }
    setNoteBody("");
  }

  return (
    <div className="space-y-4 p-3">
      {/* Section 1: Connected AI Clients */}
      <section className="space-y-2">
        <div className="flex items-center justify-between">
          <h2 className="text-[11px] font-semibold tracking-wide uppercase text-slate-500 dark:text-slate-400">
            Connected AI Clients ({agents.length})
          </h2>
        </div>

        {!connected || agents.length === 0 ? (
          <div className="rounded-lg border border-dashed border-slate-300 p-3 text-center text-[11px] text-slate-500 dark:border-slate-700 dark:text-slate-400">
            No AI clients connected yet. Enable <code className="font-mono">tripwire</code> in Antigravity, Claude Code, or another MCP client.
          </div>
        ) : (
          <ul className="space-y-1.5">
            {agents.map((agent) => {
              const acceptsTasks = !pausedAgents.includes(agent.name);
              const toggle = () =>
                void sendCommand({ type: "PANEL_SET_ACCEPTS_TASKS", agentName: agent.name, acceptsTasks: !acceptsTasks });
              return <AgentRow key={agent.id} agent={agent} acceptsTasks={acceptsTasks} onToggle={toggle} />;
            })}
          </ul>
        )}
        {someAgentIsIdle && (
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            Claude Code and Antigravity listen by themselves after one message in their chat. For another AI, say this once:{" "}
            <code className="select-all rounded bg-slate-200 px-1 font-mono text-slate-800 dark:bg-slate-800 dark:text-slate-100">{LISTEN_PROMPT}</code>
          </p>
        )}
      </section>

      <PinLogs pins={pins} activities={aiActivity} tasks={bridgeStatus?.tasks ?? []} openPinId={openPinId} />

      {/* Section 2: Shared Memory / Agent-to-Agent Notes */}
      <section className="space-y-2">
        <div className="flex items-center justify-between">
          <h2 className="text-[11px] font-semibold tracking-wide uppercase text-slate-500 dark:text-slate-400">
            Shared Memory ({sharedNotes.length})
          </h2>
          {sharedNotes.length > 0 && (
            <button
              type="button"
              onClick={() => void sendCommand({ type: "PANEL_CLEAR_NOTES" })}
              className="cursor-pointer text-[11px] text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100"
            >
              Clear notes
            </button>
          )}
        </div>

        <form
          onSubmit={(event) => void handlePostNote(event)}
          className="space-y-1.5 rounded-lg border border-slate-200 bg-white p-2.5 dark:border-slate-800 dark:bg-[#111827]"
        >
          <div className="flex items-center gap-1.5">
            <select
              value={noteTo}
              onChange={(event) => setNoteTo(event.target.value)}
              aria-label="Note recipient"
              className="h-7 cursor-pointer rounded-md border border-slate-300 bg-white px-1.5 text-[11px] font-medium text-slate-800 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            >
              <option value="">To: All agents</option>
              {uniqueNames.map((name) => (
                <option key={name} value={name}>
                  To: {name}
                </option>
              ))}
            </select>

            <input
              type="text"
              value={noteTopic}
              onChange={(event) => setNoteTopic(event.target.value)}
              placeholder="topic"
              aria-label="Note topic"
              className="h-7 min-w-0 flex-1 rounded-md border border-slate-300 bg-white px-2 font-mono text-[11px] text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            />
          </div>

          <div className="flex items-center gap-1.5">
            <input
              type="text"
              value={noteBody}
              onChange={(event) => setNoteBody(event.target.value)}
              placeholder="Leave a shared note for Claude, Antigravity..."
              aria-label="Shared memory note message"
              className="h-7 min-w-0 flex-1 rounded-md border border-slate-300 bg-white px-2 text-xs text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            />
            <button
              type="submit"
              disabled={!connected}
              className="h-7 shrink-0 cursor-pointer rounded-md bg-indigo-600 px-2.5 text-[11px] font-semibold text-white transition-colors hover:bg-indigo-500 disabled:opacity-50"
            >
              Share
            </button>
          </div>
          {noteError && <p className="text-[11px] text-rose-600 dark:text-rose-400">{noteError}</p>}
        </form>

        {sharedNotes.length === 0 ? (
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            Agents can talk to each other here via <code className="font-mono">post_shared_note</code> and{" "}
            <code className="font-mono">get_shared_notes</code>.
          </p>
        ) : (
          <ul className="space-y-1.5">
            {sharedNotes.map((note) => (
              <li
                key={note.id}
                className="rounded-lg border border-slate-200 bg-white p-2.5 text-[11px] dark:border-slate-800 dark:bg-[#111827]"
              >
                <div className="flex flex-wrap items-center justify-between gap-1">
                  <div className="flex items-center gap-1">
                    <span className="font-semibold text-indigo-600 dark:text-indigo-400">{note.from}</span>
                    <span className="text-slate-400">→</span>
                    <span className="font-medium text-slate-700 dark:text-slate-200">{note.to ?? "All agents"}</span>
                    <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                      #{note.topic}
                    </span>
                  </div>
                  <span className="tabular-nums text-[10px] text-slate-400">{formatTime(note.createdAt)}</span>
                </div>
                <p className="mt-1 break-words text-slate-800 dark:text-slate-200">{note.message}</p>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* Section 3: Live AI Activity Log */}
      <section className="space-y-2">
        <div className="flex items-center justify-between">
          <h2 className="text-[11px] font-semibold tracking-wide uppercase text-slate-500 dark:text-slate-400">
            Live AI Activity ({aiActivity.length})
          </h2>
          {aiActivity.length > 0 && (
            <button
              type="button"
              onClick={() => void sendCommand({ type: "PANEL_CLEAR_ACTIVITY" })}
              className="cursor-pointer text-[11px] text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100"
            >
              Clear log
            </button>
          )}
        </div>

        {aiActivity.length === 0 ? (
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            Tool calls and progress updates from connected AI clients appear here live.
          </p>
        ) : (
          <ul className="space-y-1.5">
            {aiActivity.slice(0, 25).map((item) => (
              <ActivityRow key={item.id} activity={item} />
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
