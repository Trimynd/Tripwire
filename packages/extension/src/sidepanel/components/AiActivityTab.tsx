import type { AiActivity } from "@tripwire/shared";
import type { RuntimeMessage } from "../../messages";

// The "AI Activity" tab: a list of what the AI agent did, newest first.

interface AiActivityTabProps {
  activities: AiActivity[];
  sendCommand: (message: RuntimeMessage) => Promise<{ ok: boolean; error?: string }>;
}

const STATUS_LABELS: Record<AiActivity["status"], string> = {
  working: "Working",
  done: "Done",
  failed: "Failed",
};

const STATUS_COLORS: Record<AiActivity["status"], string> = {
  working: "bg-sky-500/15 text-sky-700 dark:text-sky-300",
  done: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300",
  failed: "bg-rose-500/15 text-rose-700 dark:text-rose-300",
};

/** One line of the log. Takes one activity; returns a list item with what happened, why, who and when. */
function ActivityRow({ activity }: { activity: AiActivity }) {
  // Tripwire saw tool calls itself. Notes are only what the AI says it did, so we label them differently.
  const source = activity.kind === "tool" ? "Seen by Tripwire" : "AI's own note";
  return (
    <li className="rounded-lg border border-slate-200 bg-white p-2.5 dark:border-slate-800 dark:bg-[#111827]">
      <div className="flex items-start justify-between gap-2">
        <p className="min-w-0 break-words text-xs font-semibold text-slate-900 dark:text-slate-100">{activity.title}</p>
        <span className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-semibold ${STATUS_COLORS[activity.status]}`}>
          {STATUS_LABELS[activity.status]}
        </span>
      </div>
      <p className="mt-1 break-words text-[11px] text-slate-600 dark:text-slate-300">
        {activity.kind === "note" && <strong className="font-semibold">Why: </strong>}
        {activity.detail}
      </p>
      <p className="mt-1.5 text-[10px] text-slate-500 dark:text-slate-400">
        {new Date(activity.at).toLocaleTimeString()} · {activity.client} · {source}
      </p>
    </li>
  );
}

/** Shows the whole log. Takes the activities and a way to send commands; returns the tab's content. */
export function AiActivityTab({ activities, sendCommand }: AiActivityTabProps) {
  if (activities.length === 0) {
    return (
      <div className="p-3">
        <div className="rounded-xl border border-dashed border-slate-300 px-4 py-8 text-center dark:border-slate-700">
          <p className="text-xs font-medium text-slate-600 dark:text-slate-300">The AI has not done anything yet</p>
          <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
            Pin a request, then ask your AI to read it and fix it. Each step will show up here.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="p-3">
      <div className="mb-2 flex justify-end">
        <button
          type="button"
          onClick={() => void sendCommand({ type: "PANEL_CLEAR_ACTIVITY" })}
          className="cursor-pointer text-[11px] font-medium text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100"
        >
          Clear
        </button>
      </div>
      <ul className="space-y-2" aria-live="polite">
        {activities.map((activity) => (
          <ActivityRow key={activity.id} activity={activity} />
        ))}
      </ul>
    </div>
  );
}
