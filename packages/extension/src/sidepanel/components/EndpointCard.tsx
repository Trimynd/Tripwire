import { CHAOS_PROFILES, type ChaosProfile, type ChaosRule } from "@tripwire/shared";
import { useEffect, useState, type ReactNode } from "react";
import type { EndpointGroup } from "../../feedList";
import type { RuntimeMessage } from "../../messages";
import { defaultBodyForProfile, formatProfileLabel, hasRuleOverrides, PROFILE_META } from "../profileLabels";
import { ChevronIcon, SlidersIcon } from "./Icons";

interface EndpointCardProps {
  group: EndpointGroup;
  rule: ChaosRule | null;
  /** The result rows shown under this endpoint. */
  children: ReactNode;
  sendCommand: (message: RuntimeMessage) => Promise<{ ok: boolean; error?: string }>;
}

/** Returns color classes for an HTTP method pill so endpoints scan cleanly in a column. */
function methodBadgeClasses(method: string): string {
  const upper = method.toUpperCase();
  if (upper === "GET") return "bg-sky-500/15 text-sky-700 dark:text-sky-300";
  if (upper === "POST") return "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300";
  if (upper === "PUT" || upper === "PATCH") return "bg-amber-500/15 text-amber-700 dark:text-amber-300";
  if (upper === "DELETE") return "bg-rose-500/15 text-rose-700 dark:text-rose-300";
  return "bg-slate-500/15 text-slate-700 dark:text-slate-300";
}

/** Parses an optional whole number from a text input; returns undefined when empty or invalid. */
function parseOptionalInt(raw: string, min: number, max: number): number | undefined {
  const trimmed = raw.trim();
  if (trimmed === "") return undefined;
  const parsed = Number(trimmed);
  if (!Number.isInteger(parsed) || parsed < min || parsed > max) return undefined;
  return parsed;
}

/** One endpoint in the tree: its method, name and Configure button, with every tested result under it. */
export function EndpointCard({ group, rule, children, sendCommand }: EndpointCardProps) {
  const [expanded, setExpanded] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);

  const [statusInput, setStatusInput] = useState(rule?.status !== undefined ? String(rule.status) : "");
  const [delayInput, setDelayInput] = useState(rule?.delayMs !== undefined ? String(rule.delayMs) : "");
  const [bodyInput, setBodyInput] = useState(rule?.body ?? "");

  const { latest } = group;
  const faultOn = rule !== null;
  const customized = rule !== null && hasRuleOverrides(rule);

  useEffect(() => {
    setStatusInput(rule?.status !== undefined ? String(rule.status) : "");
    setDelayInput(rule?.delayMs !== undefined ? String(rule.delayMs) : "");
    setBodyInput(rule?.body ?? "");
  }, [rule?.id, rule?.status, rule?.delayMs, rule?.body]);

  /** Applies a chaos profile to this endpoint, or removes the rule when "No fault" is chosen. */
  async function chooseFault(value: string, times: number | undefined): Promise<void> {
    if (value === "") {
      if (rule) {
        await sendCommand({ type: "PANEL_CLEAR_RULES", urlPattern: rule.urlPattern });
      }
      setDrawerOpen(false);
      return;
    }
    const profile = value as ChaosProfile;
    const nextRule: ChaosRule = {
      id: rule?.id ?? crypto.randomUUID(),
      urlPattern: rule?.urlPattern ?? group.path,
      profile,
      times,
      status: rule?.profile === profile ? rule.status : undefined,
      delayMs: rule?.profile === profile ? rule.delayMs : undefined,
      body: rule?.profile === profile ? rule.body : undefined,
    };
    await sendCommand({ type: "PANEL_SET_RULE", rule: nextRule });
  }

  /** Saves the custom status, delayMs, and body overrides entered in the drawer onto the active rule. */
  async function saveOverrides(): Promise<void> {
    if (!rule) return;
    const nextStatus = parseOptionalInt(statusInput, 100, 599);
    const nextDelay = parseOptionalInt(delayInput, 0, 60_000);
    const nextBody = bodyInput.trim() === "" ? undefined : bodyInput;
    await sendCommand({
      type: "PANEL_SET_RULE",
      rule: {
        ...rule,
        status: nextStatus,
        delayMs: nextDelay,
        body: nextBody,
      },
    });
  }

  /** Clears custom status, delayMs, and body overrides back to the profile's built-in defaults. */
  async function resetOverrides(): Promise<void> {
    if (!rule) return;
    setStatusInput("");
    setDelayInput("");
    setBodyInput("");
    await sendCommand({
      type: "PANEL_SET_RULE",
      rule: {
        id: rule.id,
        urlPattern: rule.urlPattern,
        profile: rule.profile,
        times: rule.times,
      },
    });
  }

  const lastPathPart = `/${group.path.split("/").filter((part) => part !== "").pop() ?? ""}`;

  return (
    <li className="border-b border-slate-200/70 py-1.5 last:border-b-0 dark:border-slate-800">
      <div className="flex items-center gap-1.5">
        <span
          className={`w-12 shrink-0 rounded px-1 py-0.5 text-center font-mono text-[10px] font-bold ${methodBadgeClasses(group.method)}`}
        >
          {group.method}
        </span>
        <span className="min-w-0 flex-1 truncate font-mono text-xs font-medium text-slate-900 dark:text-slate-100" title={latest.url}>
          {lastPathPart}
        </span>
        <button
          type="button"
          onClick={() => setExpanded((open) => !open)}
          aria-expanded={expanded}
          title="Choose what this API answers"
          className="inline-flex h-6 shrink-0 cursor-pointer items-center gap-1 rounded-md border border-slate-300 bg-white px-2 text-[11px] font-medium text-slate-700 transition-colors hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
        >
          <SlidersIcon className="h-3 w-3" />
          <span>Configure</span>
        </button>
      </div>

      {expanded && (
        <div className="mt-2 flex items-center gap-1.5">
          <select
            value={rule?.profile ?? ""}
            onChange={(event) => void chooseFault(event.target.value, rule?.times)}
            aria-label={`Simulated response for ${group.path}`}
            className="h-7 min-w-0 flex-1 cursor-pointer rounded-md border border-slate-300 bg-white px-2 text-[11px] font-medium text-slate-800 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
          >
            <option value="">Real server response</option>
            {CHAOS_PROFILES.map((profile) => (
              <option key={profile} value={profile}>
                {PROFILE_META[profile].optionLabel}
              </option>
            ))}
          </select>

          {faultOn && (
            <select
              value={rule.times ?? ""}
              onChange={(event) => {
                const nextTimes = event.target.value === "" ? undefined : Number(event.target.value);
                void chooseFault(rule.profile, nextTimes);
              }}
              aria-label={`How often to simulate ${group.path}`}
              title="How many calls are simulated before the real server answers again"
              className="h-7 cursor-pointer rounded-md border border-slate-300 bg-white px-1.5 text-[11px] font-medium text-slate-700 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
            >
              <option value="">Every</option>
              <option value="1">1×</option>
              <option value="2">2×</option>
              <option value="3">3×</option>
            </select>
          )}

          {faultOn && (
            <button
              type="button"
              onClick={() => setDrawerOpen((open) => !open)}
              aria-expanded={drawerOpen}
              aria-label={`Custom overrides for ${group.path}`}
              title="Custom status, delay, or response body"
              className={`flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-md border transition-colors ${
                drawerOpen || customized
                  ? "border-violet-500/50 bg-violet-500/15 text-violet-700 dark:text-violet-300"
                  : "border-slate-300 bg-white text-slate-500 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-400 dark:hover:bg-slate-800"
              }`}
            >
              <SlidersIcon className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      )}

      {faultOn && latest.chaosProfile !== rule.profile && (
        <p className="mt-1.5 text-[11px] font-medium text-violet-700 dark:text-violet-300">
          {formatProfileLabel(rule.profile)} is on. Use your app to test it.
        </p>
      )}

      {expanded && faultOn && drawerOpen && (
        <div className="mt-2 space-y-2 rounded-lg border border-slate-200 bg-slate-50 p-2.5 dark:border-slate-700/80 dark:bg-slate-900/90">
          <div className="flex items-center justify-between text-[11px] font-semibold text-slate-700 dark:text-slate-200">
            <span className="inline-flex items-center gap-1">
              <ChevronIcon className="h-3 w-3 rotate-90" />
              Overrides for <code className="font-mono text-violet-600 dark:text-violet-300">{rule.urlPattern}</code>
            </span>
            {customized && (
              <button
                type="button"
                onClick={() => void resetOverrides()}
                className="cursor-pointer font-medium text-slate-500 underline hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200"
              >
                Reset
              </button>
            )}
          </div>

          <div className="grid grid-cols-2 gap-2">
            <label className="space-y-0.5">
              <span className="block text-[10px] font-medium text-slate-500 dark:text-slate-400">HTTP Status</span>
              <input
                type="number"
                min={100}
                max={599}
                value={statusInput}
                onChange={(event) => setStatusInput(event.target.value)}
                placeholder={String(PROFILE_META[rule.profile].defaultStatus ?? "default")}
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
                value={delayInput}
                onChange={(event) => setDelayInput(event.target.value)}
                placeholder={String(PROFILE_META[rule.profile].defaultDelayMs)}
                className="h-7 w-full rounded-md border border-slate-300 bg-white px-2 font-mono text-[11px] text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </label>
          </div>

          <label className="block space-y-0.5">
            <span className="block text-[10px] font-medium text-slate-500 dark:text-slate-400">Custom Response Body</span>
            <textarea
              rows={2}
              value={bodyInput}
              onChange={(event) => setBodyInput(event.target.value)}
              placeholder={defaultBodyForProfile(rule.profile) || '{"error": "custom"}'}
              className="w-full rounded-md border border-slate-300 bg-white p-1.5 font-mono text-[11px] text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            />
          </label>

          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => void saveOverrides()}
              className="cursor-pointer rounded-md bg-violet-600 px-2.5 py-1 text-[11px] font-semibold text-white transition-colors hover:bg-violet-500"
            >
              Apply overrides
            </button>
          </div>
        </div>
      )}

      <ul className="mt-1 ml-3 border-l border-slate-200 pl-2 dark:border-slate-700">{children}</ul>
    </li>
  );
}
