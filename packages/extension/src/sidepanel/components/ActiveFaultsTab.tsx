import { CHAOS_PROFILES, type ChaosProfile, type ChaosRule } from "@tripwire/shared";
import { useState, type FormEvent } from "react";
import type { RuntimeMessage } from "../../messages";
import { formatProfileLabel, formatRuleTimes, hasRuleOverrides, PROFILE_META } from "../profileLabels";
import { PlusIcon, TrashIcon } from "./Icons";

interface ActiveFaultsTabProps {
  rules: ChaosRule[];
  sendCommand: (message: RuntimeMessage) => Promise<{ ok: boolean; error?: string }>;
}

/** Parses an optional integer field within [min, max]; returns undefined when left blank. */
function parseOptionalNumber(raw: string, min: number, max: number): number | undefined {
  const trimmed = raw.trim();
  if (trimmed === "") return undefined;
  const value = Number(trimmed);
  if (!Number.isInteger(value) || value < min || value > max) return undefined;
  return value;
}

/** Shows every active chaos rule (including wildcard rules set by AI agents) and a form to add custom rules. */
export function ActiveFaultsTab({ rules, sendCommand }: ActiveFaultsTabProps) {
  const [formOpen, setFormOpen] = useState(false);
  const [urlPattern, setUrlPattern] = useState("");
  const [profile, setProfile] = useState<ChaosProfile>("500_SERVER_ERROR");
  const [times, setTimes] = useState("");
  const [status, setStatus] = useState("");
  const [delayMs, setDelayMs] = useState("");
  const [body, setBody] = useState("");
  const [formError, setFormError] = useState<string | null>(null);

  /** Validates and submits a new custom chaos rule to the background worker. */
  async function handleAddRule(event: FormEvent): Promise<void> {
    event.preventDefault();
    const cleanedPattern = urlPattern.trim();
    if (cleanedPattern === "") {
      setFormError("Enter a URL substring or wildcard pattern (for example /api/checkout or */api/*).");
      return;
    }
    setFormError(null);

    const newRule: ChaosRule = {
      id: crypto.randomUUID(),
      urlPattern: cleanedPattern,
      profile,
      times: parseOptionalNumber(times, 1, 100),
      status: parseOptionalNumber(status, 100, 599),
      delayMs: parseOptionalNumber(delayMs, 0, 60_000),
      body: body.trim() === "" ? undefined : body,
    };

    await sendCommand({ type: "PANEL_SET_RULE", rule: newRule });
    setUrlPattern("");
    setTimes("");
    setStatus("");
    setDelayMs("");
    setBody("");
    setFormOpen(false);
  }

  return (
    <div className="space-y-3 p-3">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
          Includes rules set by Antigravity, Claude Code, or this panel
        </span>
        <div className="flex items-center gap-1.5">
          {rules.length > 0 && (
            <button
              type="button"
              onClick={() => void sendCommand({ type: "PANEL_CLEAR_RULES" })}
              className="cursor-pointer rounded-md border border-slate-300 bg-white px-2 py-1 text-[11px] font-medium text-slate-600 transition-colors hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              Clear all
            </button>
          )}
          <button
            type="button"
            onClick={() => setFormOpen((open) => !open)}
            className="inline-flex cursor-pointer items-center gap-1 rounded-md bg-indigo-600 px-2.5 py-1 text-[11px] font-semibold text-white transition-colors hover:bg-indigo-500"
          >
            <PlusIcon className="h-3 w-3" />
            <span>{formOpen ? "Cancel" : "Add fault"}</span>
          </button>
        </div>
      </div>

      {formOpen && (
        <form
          onSubmit={(event) => void handleAddRule(event)}
          className="space-y-2.5 rounded-lg border border-indigo-500/30 bg-white p-3 shadow-xs dark:bg-slate-900"
        >
          <label className="block space-y-1">
            <span className="block text-[11px] font-semibold text-slate-700 dark:text-slate-200">URL pattern</span>
            <input
              type="text"
              value={urlPattern}
              onChange={(event) => setUrlPattern(event.target.value)}
              placeholder="/api/checkout or */api/v1/*"
              className="h-7 w-full rounded-md border border-slate-300 bg-white px-2 font-mono text-xs text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            />
          </label>

          <div className="grid grid-cols-2 gap-2">
            <label className="space-y-1">
              <span className="block text-[11px] font-semibold text-slate-700 dark:text-slate-200">Profile</span>
              <select
                value={profile}
                onChange={(event) => setProfile(event.target.value as ChaosProfile)}
                className="h-7 w-full cursor-pointer rounded-md border border-slate-300 bg-white px-1.5 text-[11px] text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              >
                {CHAOS_PROFILES.map((item) => (
                  <option key={item} value={item}>
                    {PROFILE_META[item].optionLabel}
                  </option>
                ))}
              </select>
            </label>

            <label className="space-y-1">
              <span className="block text-[11px] font-semibold text-slate-700 dark:text-slate-200">Fail count</span>
              <select
                value={times}
                onChange={(event) => setTimes(event.target.value)}
                className="h-7 w-full cursor-pointer rounded-md border border-slate-300 bg-white px-1.5 text-[11px] text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              >
                <option value="">Every call</option>
                <option value="1">First call only</option>
                <option value="2">First 2 calls</option>
                <option value="3">First 3 calls</option>
              </select>
            </label>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <label className="space-y-0.5">
              <span className="block text-[10px] font-medium text-slate-500 dark:text-slate-400">Status override</span>
              <input
                type="number"
                min={100}
                max={599}
                value={status}
                onChange={(event) => setStatus(event.target.value)}
                placeholder="optional"
                className="h-7 w-full rounded-md border border-slate-300 bg-white px-2 font-mono text-[11px] text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </label>

            <label className="space-y-0.5">
              <span className="block text-[10px] font-medium text-slate-500 dark:text-slate-400">Delay (ms)</span>
              <input
                type="number"
                min={0}
                max={60000}
                step={100}
                value={delayMs}
                onChange={(event) => setDelayMs(event.target.value)}
                placeholder="optional"
                className="h-7 w-full rounded-md border border-slate-300 bg-white px-2 font-mono text-[11px] text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </label>
          </div>

          <label className="block space-y-0.5">
            <span className="block text-[10px] font-medium text-slate-500 dark:text-slate-400">Response body override</span>
            <textarea
              rows={2}
              value={body}
              onChange={(event) => setBody(event.target.value)}
              placeholder='Optional JSON or text body, e.g. {"error":"plan_limit"}'
              className="w-full rounded-md border border-slate-300 bg-white p-1.5 font-mono text-[11px] text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            />
          </label>

          {formError && <p className="text-[11px] font-medium text-rose-600 dark:text-rose-400">{formError}</p>}

          <div className="flex justify-end">
            <button
              type="submit"
              className="cursor-pointer rounded-md bg-violet-600 px-3 py-1 text-[11px] font-semibold text-white transition-colors hover:bg-violet-500"
            >
              Activate fault
            </button>
          </div>
        </form>
      )}

      {rules.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-300 px-4 py-8 text-center dark:border-slate-700">
          <p className="text-xs font-medium text-slate-600 dark:text-slate-300">No active faults</p>
          <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
            Pick a fault on any endpoint, add a custom wildcard rule above, or let Antigravity / Claude Code call{" "}
            <code className="font-mono">inject_fault</code>.
          </p>
        </div>
      ) : (
        <ul className="space-y-2">
          {rules.map((rule) => (
            <li
              key={rule.id}
              className="rounded-lg border border-slate-200 border-l-2 border-l-violet-500 bg-white p-2.5 dark:border-slate-800 dark:bg-[#111827]"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0 flex-1">
                  <div className="truncate font-mono text-xs font-semibold text-slate-900 dark:text-slate-100" title={rule.urlPattern}>
                    {rule.urlPattern}
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-1.5">
                    <span className="rounded bg-violet-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-violet-700 dark:text-violet-300">
                      {formatProfileLabel(rule.profile)}
                    </span>
                    <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                      {formatRuleTimes(rule.times)}
                    </span>
                    {rule.status !== undefined && (
                      <span className="rounded bg-amber-500/15 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-amber-700 dark:text-amber-300">
                        HTTP {rule.status}
                      </span>
                    )}
                    {rule.delayMs !== undefined && (
                      <span className="rounded bg-sky-500/15 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-sky-700 dark:text-sky-300">
                        +{rule.delayMs}ms
                      </span>
                    )}
                    {hasRuleOverrides(rule) && rule.body !== undefined && (
                      <span className="rounded bg-slate-200 px-1.5 py-0.5 text-[10px] font-medium text-slate-700 dark:bg-slate-700 dark:text-slate-200">
                        Custom body
                      </span>
                    )}
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => void sendCommand({ type: "PANEL_CLEAR_RULES", urlPattern: rule.urlPattern })}
                  aria-label={`Remove fault for ${rule.urlPattern}`}
                  title="Remove this fault"
                  className="flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-md text-slate-400 transition-colors hover:bg-rose-500/10 hover:text-rose-600 dark:hover:text-rose-400"
                >
                  <TrashIcon className="h-3.5 w-3.5" />
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
