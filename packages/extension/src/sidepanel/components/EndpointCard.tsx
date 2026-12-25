import { CHAOS_PROFILES, type ChaosProfile, type ChaosRule } from "@tripwire/shared";
import { useEffect, useState } from "react";
import type { EndpointGroup } from "../../feedList";
import type { PageErrorEntry, PinAckInfo, RuntimeMessage } from "../../messages";
import { buildAiPrompt } from "../filterHelpers";
import { defaultBodyForProfile, hasRuleOverrides, PROFILE_META } from "../profileLabels";
import { AlertIcon, CheckIcon, ChevronIcon, CopyIcon, SlidersIcon } from "./Icons";

interface EndpointCardProps {
  group: EndpointGroup;
  rule: ChaosRule | null;
  pinned: boolean;
  pinAck: PinAckInfo | null;
  targetAgent: string | null;
  appError: PageErrorEntry | null;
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

/** Colored badge with the HTTP status of the latest call ("ERR" when the network failed). */
function StatusBadge({ status }: { status: number | null }) {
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
  return <span className={`tabular-nums rounded px-1.5 py-0.5 font-mono text-[11px] font-semibold ${colors}`}>{label}</span>;
}

/** Parses an optional whole number from a text input; returns undefined when empty or invalid. */
function parseOptionalInt(raw: string, min: number, max: number): number | undefined {
  const trimmed = raw.trim();
  if (trimmed === "") return undefined;
  const parsed = Number(trimmed);
  if (!Number.isInteger(parsed) || parsed < min || parsed > max) return undefined;
  return parsed;
}

/** One API endpoint card: method/path/status header, friendly fault picker, Pin + Copy Prompt, and optional override drawer. */
export function EndpointCard({ group, rule, pinned, pinAck, targetAgent, appError, sendCommand }: EndpointCardProps) {
  const [pinning, setPinning] = useState(false);
  const [copied, setCopied] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);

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

  /** Pins the latest call of this endpoint to the MCP server for all agents or the chosen targetAgent. */
  async function pin(): Promise<void> {
    setPinning(true);
    setError(null);
    const result = await sendCommand({
      type: "PANEL_PIN_REQUEST",
      requestId: latest.id,
      tabId: latest.tabId,
      targetAgent,
    });
    if (!result.ok) {
      setError(result.error ?? "Could not pin this request.");
    }
    setPinning(false);
  }

  /** Copies a ready-to-paste prompt for Antigravity or Claude Code referencing this endpoint. */
  async function copyPrompt(): Promise<void> {
    const prompt = buildAiPrompt(group.method, group.path);
    try {
      await navigator.clipboard.writeText(prompt);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      setError("Could not copy prompt to clipboard.");
    }
  }

  const cardSurface = faultOn
    ? "border-l-2 border-l-violet-500 bg-violet-500/[0.06] dark:bg-violet-500/[0.08]"
    : "border-l-2 border-l-transparent bg-white dark:bg-[#111827]";

  return (
    <li className={`border-b border-slate-200 px-3 py-2.5 transition-colors dark:border-slate-800 ${cardSurface}`}>
      <div className="flex items-center gap-1.5">
        <span
          className={`w-12 shrink-0 rounded px-1 py-0.5 text-center font-mono text-[10px] font-bold tracking-wide ${methodBadgeClasses(group.method)}`}
        >
          {group.method}
        </span>

        <span
          className="min-w-0 flex-1 truncate font-mono text-xs font-medium text-slate-900 dark:text-slate-100"
          title={latest.url}
        >
          {group.path}
        </span>

        {group.count > 1 && (
          <span className="tabular-nums text-[11px] font-medium text-slate-400 dark:text-slate-500">×{group.count}</span>
        )}

        {latest.chaosProfile && (
          <span className="rounded bg-violet-600 px-1.5 py-0.5 text-[9px] font-bold tracking-wider uppercase text-white">
            Faked
          </span>
        )}

        <StatusBadge status={latest.status} />
      </div>

      <div className="mt-2 flex items-center gap-1.5">
        <select
          value={rule?.profile ?? ""}
          onChange={(event) => void chooseFault(event.target.value, rule?.times)}
          aria-label={`Fault for ${group.path}`}
          className="h-7 min-w-0 flex-1 cursor-pointer rounded-md border border-slate-300 bg-white px-2 text-[11px] font-medium text-slate-800 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
        >
          <option value="">No fault (real server)</option>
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
            aria-label={`How often to fail ${group.path}`}
            title="How many calls fail before the real server answers again"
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

        <button
          type="button"
          onClick={() => void pin()}
          disabled={pinning}
          title={
            targetAgent
              ? `Pin the latest redacted call specifically to ${targetAgent}`
              : "Send the latest redacted call of this endpoint to all connected AI agents"
          }
          className={`inline-flex h-7 shrink-0 cursor-pointer items-center gap-1 rounded-md px-2.5 text-[11px] font-semibold transition-colors disabled:opacity-50 ${
            pinned
              ? "border border-emerald-500/40 bg-emerald-500/15 text-emerald-700 hover:bg-emerald-500/25 dark:text-emerald-300"
              : "bg-indigo-600 text-white hover:bg-indigo-500"
          }`}
        >
          {pinned && <CheckIcon className="h-3 w-3" />}
          <span>{pinned ? "Pinned" : pinning ? "Pinning..." : targetAgent ? `Pin → ${targetAgent}` : "Pin to AI"}</span>
        </button>

        {pinned && (
          <button
            type="button"
            onClick={() => void copyPrompt()}
            aria-label={`Copy AI prompt for ${group.path}`}
            title={copied ? "Copied prompt!" : "Copy prompt for Antigravity or Claude Code"}
            className="flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-md border border-slate-300 bg-white text-slate-600 transition-colors hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            {copied ? <CheckIcon className="h-3.5 w-3.5 text-emerald-500" /> : <CopyIcon className="h-3.5 w-3.5" />}
          </button>
        )}
      </div>

      {pinAck && (
        <p className="mt-1.5 text-[11px] font-medium text-emerald-700 dark:text-emerald-300">
          {pinAck.targetAgent
            ? `Synced & assigned to ${pinAck.targetAgent}.`
            : pinAck.deliveredTo.length > 0
              ? `Synced to ${pinAck.deliveredTo.join(", ")}.`
              : "Synced to Tripwire bridge."}
        </p>
      )}

      {faultOn && !latest.chaosProfile && (
        <p className="mt-1.5 text-[11px] font-medium text-violet-700 dark:text-violet-300">
          Armed — trigger this action in your app to see it fail.
        </p>
      )}

      {appError && (
        <div className="mt-1.5 flex items-start gap-1.5 rounded-md border border-amber-500/30 bg-amber-500/10 px-2 py-1 text-[11px] text-amber-900 dark:text-amber-200">
          <AlertIcon className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600 dark:text-amber-400" />
          <span className="min-w-0 flex-1 break-words font-mono">{appError.message}</span>
        </div>
      )}

      {error && <p className="mt-1.5 text-[11px] font-medium text-rose-600 dark:text-rose-400">{error}</p>}

      {faultOn && drawerOpen && (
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
    </li>
  );
}
