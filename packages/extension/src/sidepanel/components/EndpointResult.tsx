import type { TaskSummary } from "@tripwire/shared";
import { useState } from "react";
import type { EndpointResult } from "../../feedList";
import type { PageErrorEntry, RuntimeMessage } from "../../messages";
import { buildAiPrompt, describeTask } from "../filterHelpers";
import { formatProfileLabel } from "../profileLabels";
import { AlertIcon, CheckIcon, CopyIcon } from "./Icons";

interface EndpointResultRowProps {
  result: EndpointResult;
  pinnedIds: string[];
  tasks: TaskSummary[];
  /** The error the page threw right after this call, or null. */
  appError: PageErrorEntry | null;
  onOpenLog: (requestId: string) => void;
  sendCommand: (message: RuntimeMessage) => Promise<{ ok: boolean; error?: string }>;
}

/** Badge with the HTTP status ("ERR" when the network failed). A simulated one is not colored as an error. */
function StatusBadge({ status, simulated }: { status: number | null; simulated: boolean }) {
  let colors = "bg-rose-500/15 text-rose-700 dark:text-rose-300";
  let label = "ERR";
  if (status !== null) {
    label = String(status);
    if (status < 300) {
      colors = "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300";
    } else if (status < 400) {
      colors = "bg-sky-500/15 text-sky-700 dark:text-sky-300";
    } else if (status < 500) {
      colors = "bg-amber-500/15 text-amber-700 dark:text-amber-300";
    }
  }
  if (simulated) {
    colors = "bg-violet-500/15 text-violet-700 dark:text-violet-300";
    if (status === null) label = "---";
  }
  return (
    <span className={`tabular-nums w-9 shrink-0 rounded py-0.5 text-center font-mono text-[11px] font-semibold ${colors}`}>{label}</span>
  );
}

/** One tested result of an endpoint, for example "402 Simulated", with its own Flag button and AI progress. */
export function EndpointResultRow({ result, pinnedIds, tasks, appError, onOpenLog, sendCommand }: EndpointResultRowProps) {
  const [pinning, setPinning] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const { latest } = result;
  // Testing again (or a replay by the AI) makes a new call. The flag of an older call with this result still counts.
  const flaggedId = result.callIds.find((id) => pinnedIds.includes(id));
  const task = tasks.find((candidate) => candidate.requestId === flaggedId);
  const latestIsFlagged = flaggedId === latest.id;

  let source = "Real server";
  if (latest.chaosProfile) source = `Simulated ${formatProfileLabel(latest.chaosProfile)}`;

  let flagLabel = "Flag";
  if (flaggedId) flagLabel = "Flag again";
  if (latestIsFlagged) flagLabel = "Flagged";
  if (pinning) flagLabel = "Flagging...";
  const flagColors = flaggedId
    ? "border border-indigo-500/40 text-indigo-700 hover:bg-indigo-500/10 dark:text-indigo-300"
    : "bg-indigo-600 text-white hover:bg-indigo-500";

  /** Flags the newest call with this result. The MCP server then gives it to a free AI. */
  async function flag(): Promise<void> {
    setPinning(true);
    setError(null);
    const answer = await sendCommand({ type: "PANEL_PIN_REQUEST", requestId: latest.id, tabId: latest.tabId });
    if (!answer.ok) setError(answer.error ?? "Could not flag this request.");
    setPinning(false);
  }

  /** Copies a ready-to-paste prompt about this result, for an AI that is not listening. */
  async function copyPrompt(): Promise<void> {
    try {
      await navigator.clipboard.writeText(buildAiPrompt(latest.method, latest.url));
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      setError("Could not copy prompt to clipboard.");
    }
  }

  return (
    <li className="py-1">
      <div className="flex items-center gap-1.5 text-[11px]">
        <StatusBadge status={latest.status} simulated={latest.chaosProfile !== null} />
        <span className="min-w-0 flex-1 truncate text-slate-600 dark:text-slate-300" title={new Date(latest.startedAt).toLocaleTimeString()}>
          {source}
          {result.callIds.length > 1 && <span className="tabular-nums text-slate-500 dark:text-slate-400"> ×{result.callIds.length}</span>}
        </span>
        <button
          type="button"
          onClick={() => void flag()}
          disabled={pinning}
          title={flaggedId ? "Send it to an AI again" : "Send this result to an AI to fix"}
          className={`inline-flex h-6 shrink-0 cursor-pointer items-center gap-1 rounded-md px-2 font-semibold transition-colors disabled:opacity-50 ${flagColors}`}
        >
          {latestIsFlagged && <CheckIcon className="h-3 w-3" />}
          <span>{flagLabel}</span>
        </button>
      </div>

      {flaggedId && (
        <div className="mt-1 flex items-center gap-1.5 text-[11px]">
          <button
            type="button"
            onClick={() => onOpenLog(flaggedId)}
            className="cursor-pointer text-left font-medium text-indigo-600 hover:underline dark:text-indigo-400"
          >
            {task ? describeTask(task) : "Sent"} · See log →
          </button>
          <button
            type="button"
            onClick={() => void copyPrompt()}
            aria-label="Copy AI prompt"
            title={copied ? "Copied prompt!" : "Copy a prompt to paste in an AI chat"}
            className="flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded-md text-slate-500 hover:bg-slate-500/10 dark:text-slate-400"
          >
            {copied ? <CheckIcon className="h-3.5 w-3.5 text-emerald-500" /> : <CopyIcon className="h-3.5 w-3.5" />}
          </button>
        </div>
      )}

      {appError && (
        <div className="mt-1 flex items-start gap-1.5 rounded-md border border-amber-500/30 bg-amber-500/10 px-2 py-1 text-[11px] text-amber-900 dark:text-amber-200">
          <AlertIcon className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600 dark:text-amber-400" />
          <span className="min-w-0 flex-1 break-words font-mono">{appError.message}</span>
        </div>
      )}

      {error && <p className="mt-1 text-[11px] font-medium text-rose-600 dark:text-rose-400">{error}</p>}
    </li>
  );
}
