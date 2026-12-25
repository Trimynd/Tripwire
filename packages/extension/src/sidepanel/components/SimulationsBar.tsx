import type { ChaosRule } from "@tripwire/shared";
import type { RuntimeMessage } from "../../messages";
import { formatProfileLabel, formatRuleTimes } from "../profileLabels";
import { TrashIcon } from "./Icons";

interface SimulationsBarProps {
  rules: ChaosRule[];
  sendCommand: (message: RuntimeMessage) => Promise<{ ok: boolean; error?: string }>;
}

/**
 * One line that says how many simulations are on; click it to see and remove them.
 * It is needed because an AI can switch on a simulation for a URL that is not in the tree yet.
 * Takes the active rules; shows nothing when there are none.
 */
export function SimulationsBar({ rules, sendCommand }: SimulationsBarProps) {
  if (rules.length === 0) return null;
  return (
    <details className="border-b border-slate-200 bg-violet-500/[0.06] px-3 py-2 text-[11px] dark:border-slate-800">
      <summary className="cursor-pointer font-medium text-violet-700 dark:text-violet-300">
        {rules.length} simulated response{rules.length === 1 ? "" : "s"} on
      </summary>
      <ul className="mt-1.5 space-y-1">
        {rules.map((rule) => (
          <li key={rule.id} className="flex items-center gap-2 text-slate-600 dark:text-slate-300">
            <span className="min-w-0 flex-1 truncate font-mono" title={rule.urlPattern}>
              {rule.urlPattern}
            </span>
            <span className="shrink-0">
              {formatProfileLabel(rule.profile)} · {formatRuleTimes(rule.times)}
            </span>
            <button
              type="button"
              onClick={() => void sendCommand({ type: "PANEL_CLEAR_RULES", urlPattern: rule.urlPattern })}
              aria-label={`Stop simulating ${rule.urlPattern}`}
              title="Stop this simulation"
              className="flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded-md text-slate-400 hover:bg-slate-500/10 hover:text-slate-700 dark:hover:text-slate-100"
            >
              <TrashIcon className="h-3.5 w-3.5" />
            </button>
          </li>
        ))}
      </ul>
      <button
        type="button"
        onClick={() => void sendCommand({ type: "PANEL_CLEAR_RULES" })}
        className="mt-1 cursor-pointer font-medium text-violet-700 hover:underline dark:text-violet-300"
      >
        Stop all
      </button>
    </details>
  );
}
