import type { AiActivity, BridgeStatus, SharedNote } from "@tripwire/shared";
import { useState, type FormEvent } from "react";
import type { RuntimeMessage } from "../../messages";

interface AgentsTabProps {
  connected: boolean;
  bridgeStatus: BridgeStatus | null;
  sharedNotes: SharedNote[];
  aiActivity: AiActivity[];
  targetAgent: string | null;
  onSelectTarget: (agentName: string | null) => void;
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

/** Returns color classes for an AI activity status pill ("working", "done", or "failed"). */
function activityStatusClasses(status: AiActivity["status"]): string {
  if (status === "done") return "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300";
  if (status === "failed") return "bg-rose-500/15 text-rose-700 dark:text-rose-300";
  return "bg-amber-500/15 text-amber-700 dark:text-amber-300";
}

/** Multi-agent hub tab: connected AI clients, shared memory notes between agents, and live AI activity log. */
export function AgentsTab({
  connected,
  bridgeStatus,
  sharedNotes,
  aiActivity,
  targetAgent,
  onSelectTarget,
  sendCommand,
}: AgentsTabProps) {
  const [noteTo, setNoteTo] = useState("");
  const [noteTopic, setNoteTopic] = useState("handoff");
  const [noteBody, setNoteBody] = useState("");
  const [noteError, setNoteError] = useState<string | null>(null);

  const agents = bridgeStatus?.agents ?? [];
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
          {targetAgent !== null && (
            <button
              type="button"
              onClick={() => onSelectTarget(null)}
              className="cursor-pointer text-[11px] font-medium text-indigo-600 hover:underline dark:text-indigo-400"
            >
              Reset pin target to All
            </button>
          )}
        </div>

        {!connected || agents.length === 0 ? (
          <div className="rounded-lg border border-dashed border-slate-300 p-3 text-center text-[11px] text-slate-500 dark:border-slate-700 dark:text-slate-400">
            No AI clients connected yet. Enable <code className="font-mono">tripwire</code> in Antigravity, Claude Code, or another MCP client.
          </div>
        ) : (
          <ul className="space-y-1.5">
            {agents.map((agent) => {
              const isTargeted = targetAgent === agent.name;
              return (
                <li
                  key={agent.id}
                  className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white px-2.5 py-2 dark:border-slate-800 dark:bg-[#111827]"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <span className="h-2 w-2 shrink-0 rounded-full bg-emerald-500" />
                      <span className="truncate text-xs font-semibold text-slate-900 dark:text-slate-100">
                        {agent.name}
                      </span>
                      <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium uppercase text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                        {agent.role}
                      </span>
                    </div>
                    {agent.version && (
                      <p className="mt-0.5 pl-3.5 font-mono text-[10px] text-slate-400">v{agent.version}</p>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => onSelectTarget(isTargeted ? null : agent.name)}
                    className={`shrink-0 cursor-pointer rounded-md px-2 py-1 text-[10px] font-semibold transition-colors ${
                      isTargeted
                        ? "bg-indigo-600 text-white"
                        : "border border-slate-300 bg-white text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                    }`}
                  >
                    {isTargeted ? "Pinned here ✓" : "Assign pins"}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </section>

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
              <li
                key={item.id}
                className="rounded-lg border border-slate-200 bg-white p-2 text-[11px] dark:border-slate-800 dark:bg-[#111827]"
              >
                <div className="flex items-center justify-between gap-1.5">
                  <div className="flex min-w-0 items-center gap-1.5">
                    <span className={`rounded px-1.5 py-0.5 text-[9px] font-bold uppercase ${activityStatusClasses(item.status)}`}>
                      {item.status}
                    </span>
                    <span className="truncate font-semibold text-slate-800 dark:text-slate-100">{item.title}</span>
                  </div>
                  <span className="shrink-0 font-mono text-[10px] text-indigo-600 dark:text-indigo-400">
                    {item.client}
                  </span>
                </div>
                <p className="mt-1 break-words text-slate-600 dark:text-slate-300">{item.detail}</p>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
