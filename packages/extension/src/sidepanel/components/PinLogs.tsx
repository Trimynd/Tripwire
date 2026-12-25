import type { AiActivity, TaskSummary } from "@tripwire/shared";
import { pathOfUrl } from "../../feedList";
import type { PinSummary } from "../../messages";
import { describeSteps, describeTask } from "../filterHelpers";

// The story of each flag (called "pin" in the code): which AI worked on it, what it decided and why, and the code it changed.

const STATUS_COLORS: Record<AiActivity["status"], string> = {
  working: "bg-amber-500/15 text-amber-700 dark:text-amber-300",
  done: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300",
  failed: "bg-rose-500/15 text-rose-700 dark:text-rose-300",
};

/** One block of code. Takes a label, the code and color classes; returns nothing visible when the code is empty. */
function CodeBlock({ label, code, colors }: { label: string; code: string; colors: string }) {
  if (code === "") return null;
  return (
    <div className="mt-1">
      <span className="text-[10px] font-semibold text-slate-500 dark:text-slate-400">{label}</span>
      <pre className={`mt-0.5 max-h-48 overflow-auto whitespace-pre-wrap break-words rounded-md p-2 font-mono text-[10px] ${colors}`}>{code}</pre>
    </div>
  );
}

/** One step an AI took. Takes one activity; returns a list item with what, why, who, when, and any code changes. */
export function ActivityRow({ activity }: { activity: AiActivity }) {
  // Tripwire saw tool calls itself. Notes are only what the AI says it did, so we label them differently.
  const source = activity.kind === "tool" ? "Seen by Tripwire" : "AI's own note";
  const changes = activity.changes ?? [];
  return (
    <li className="rounded-lg border border-slate-200 bg-white p-2 text-[11px] dark:border-slate-800 dark:bg-[#111827]">
      <div className="flex items-start gap-1.5">
        <span className={`shrink-0 rounded px-1.5 py-0.5 text-[9px] font-bold uppercase ${STATUS_COLORS[activity.status]}`}>
          {activity.status}
        </span>
        <span className="min-w-0 break-words font-semibold text-slate-800 dark:text-slate-100">{activity.title}</span>
      </div>
      <p className="mt-1 break-words text-slate-600 dark:text-slate-300">
        {activity.kind === "note" && <strong className="font-semibold">Why: </strong>}
        {activity.detail}
      </p>
      {changes.length > 0 && (
        <details className="mt-1.5">
          <summary className="cursor-pointer font-medium text-indigo-600 dark:text-indigo-400">
            Show code changes ({changes.length})
          </summary>
          {changes.map((change, index) => (
            <div key={index} className="mt-1.5">
              <p className="break-all font-mono text-[10px] text-slate-700 dark:text-slate-200">{change.file}</p>
              <CodeBlock label="Before" code={change.before} colors="bg-rose-500/10 text-rose-800 dark:text-rose-200" />
              <CodeBlock label="After" code={change.after} colors="bg-emerald-500/10 text-emerald-800 dark:text-emerald-200" />
            </div>
          ))}
        </details>
      )}
      <p className="mt-1 text-[10px] text-slate-500 dark:text-slate-400">
        {new Date(activity.at).toLocaleTimeString()} · {activity.client} · {source}
      </p>
    </li>
  );
}

interface PinLogsProps {
  pins: PinSummary[];
  activities: AiActivity[];
  tasks: TaskSummary[];
  /** The flag to show opened, or null to open the newest one. */
  openPinId: string | null;
}

/** Lists every flag. Clicking one opens its own log. Takes the flags, their tasks and all AI activity; returns a section. */
export function PinLogs({ pins, activities, tasks, openPinId }: PinLogsProps) {
  const openId = openPinId ?? pins[0]?.requestId;
  return (
    <section className="space-y-2">
      <h2 className="text-[11px] font-semibold tracking-wide uppercase text-slate-500 dark:text-slate-400">
        Flagged requests ({pins.length})
      </h2>
      {pins.length === 0 && (
        <p className="text-[11px] text-slate-500 dark:text-slate-400">
          Click Flag on an endpoint to send it to an AI. Each flag gets its own log here.
        </p>
      )}
      {pins.map((pin) => {
        const steps = activities.filter((activity) => activity.requestIds?.includes(pin.requestId));
        const oldestFirst = [...steps].reverse();
        const task = tasks.find((candidate) => candidate.requestId === pin.requestId);
        const progress = task ? describeTask(task) : describeSteps(steps);
        return (
          <details
            key={pin.requestId}
            open={pin.requestId === openId}
            className="rounded-lg border border-slate-200 bg-slate-50 p-2.5 dark:border-slate-800 dark:bg-slate-900/60"
          >
            <summary className="cursor-pointer text-xs">
              <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                {pin.method} {pathOfUrl(pin.url)} · {pin.simulated ? "Simulated " : ""}
                {pin.status ?? (pin.simulated ? "no answer" : "ERR")}
              </span>
              <span className="mt-0.5 block text-[11px] text-slate-500 dark:text-slate-400">
                Flagged {new Date(pin.pinnedAt).toLocaleTimeString()} · {progress}
              </span>
            </summary>
            {steps.length === 0 ? (
              <p className="mt-2 text-[11px] text-slate-500 dark:text-slate-400">
                No steps yet. They appear here as soon as an AI starts.
              </p>
            ) : (
              <ol className="mt-2 space-y-1.5" aria-live="polite">
                {oldestFirst.map((step) => (
                  <ActivityRow key={step.id} activity={step} />
                ))}
              </ol>
            )}
          </details>
        );
      })}
    </section>
  );
}
