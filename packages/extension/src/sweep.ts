import {
  DEFAULT_SWEEP_PROFILES,
  SWEEP_TIME_BUDGET_MS,
  isFailedStatus,
  type ChaosProfile,
  type ChaosRule,
  type SweepOptions,
  type SweepReport,
} from "@tripwire/shared";
import { groupByEndpoint, type EndpointGroup } from "./feedList";
import type { BackgroundToContentMessage, FeedEntry, PageErrorEntry, PageState } from "./messages";
import { redactText } from "./redactor";
import { judgePage, type PageView } from "./sweepJudge";

// The chaos sweep. For every API the page calls while loading, and for every fault:
// turn the fault on, load the page again, look at the page, write down what happened.

const LOOK_EVERY_MS = 200;
const QUIET_MS = 700; // the page counts as "settled" when nothing changed for this long
const LOAD_LIMIT_MS = 6000;
const NO_ANSWER_DELAY_MS = 300; // SLOW_TIMEOUT normally waits long; a sweep only needs the "no answer" part

/** The parts of background.ts a sweep needs. Passed in, so this file has no hidden links to it. */
export interface SweepTools {
  setRules: (rules: ChaosRule[]) => Promise<void>;
  readRules: () => Promise<ChaosRule[]>;
  readFeed: () => Promise<FeedEntry[]>;
  readPageErrors: () => Promise<PageErrorEntry[]>;
  onProgress: (done: number, total: number) => Promise<void>;
}

/** One planned test. */
interface SweepCase {
  group: EndpointGroup;
  profile: ChaosProfile;
}

/** Waits for `milliseconds`. */
function sleep(milliseconds: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

/** Asks content.ts what the page shows now. Null while the page is still loading. */
async function askPageState(tabId: number): Promise<PageState | null> {
  const message: BackgroundToContentMessage = { type: "GET_PAGE_STATE" };
  try {
    return ((await chrome.tabs.sendMessage(tabId, message)) as PageState | null) ?? null;
  } catch {
    return null;
  }
}

/** Loads `url` in the tab again. If the app moved to another address, this brings it back. */
async function loadPage(tabId: number, url: string): Promise<void> {
  const tab = await chrome.tabs.get(tabId);
  if (tab.url === url) await chrome.tabs.reload(tabId);
  else await chrome.tabs.update(tabId, { url });
}

/** Loads the page and waits until it stops changing. Out: what it shows, plus the calls it made. */
async function loadAndLook(tabId: number, url: string, tools: SweepTools): Promise<{ view: PageView; calls: FeedEntry[] }> {
  const before = await askPageState(tabId);
  await loadPage(tabId, url);

  const startedAt = Date.now();
  let lastFingerprint = "";
  let lastChangeAt = Date.now();
  let text = "";
  let calls: FeedEntry[] = [];
  while (Date.now() - startedAt < LOAD_LIMIT_MS) {
    await sleep(LOOK_EVERY_MS);
    const state = await askPageState(tabId);
    const isNewPage = state !== null && state.loadedAt !== before?.loadedAt && state.ready;
    if (!isNewPage) {
      lastChangeAt = Date.now();
      continue;
    }
    text = state.text;
    calls = (await tools.readFeed()).filter((entry) => entry.tabId === tabId);
    const fingerprint = `${calls.length}|${text}`;
    if (fingerprint !== lastFingerprint) {
      lastFingerprint = fingerprint;
      lastChangeAt = Date.now();
    }
    if (Date.now() - lastChangeAt >= QUIET_MS) break;
  }

  const pageErrors = (await tools.readPageErrors()).filter((error) => error.tabId === tabId);
  const view: PageView = {
    text: redactText(text), // the report can go to the AI, so secrets are removed here
    errors: pageErrors.map((error) => error.message),
    sawFault: calls.some((call) => call.chaosProfile !== null),
  };
  return { view, calls };
}

/** Builds the rule for one test. */
function ruleForCase({ group, profile }: SweepCase): ChaosRule {
  const rule: ChaosRule = { id: crypto.randomUUID(), urlPattern: group.path, match: "endpoint", method: group.method, profile };
  if (profile === "SLOW_TIMEOUT") rule.delayMs = NO_ANSWER_DELAY_MS;
  return rule;
}

/**
 * Runs the whole sweep on one tab. In: the tab and the options. Out: the report.
 * The developer's own faults are switched off during the sweep and put back at the end.
 */
export async function runSweep(tabId: number, options: SweepOptions, tools: SweepTools): Promise<SweepReport> {
  const pageUrl = (await chrome.tabs.get(tabId)).url;
  if (!pageUrl) throw new Error("Tripwire can only test localhost pages.");
  const profiles = options.profiles?.length ? options.profiles : DEFAULT_SWEEP_PROFILES;
  const developerRules = await tools.readRules();
  const startedAt = Date.now();
  const report: SweepReport = { pageUrl: redactText(pageUrl), results: [], alreadyFailing: [], notTested: [], pageRecovered: true };

  try {
    // 1. Learn what the healthy page looks like.
    await tools.setRules([]);
    const firstLook = await loadAndLook(tabId, pageUrl, tools);
    const secondLook = await loadAndLook(tabId, pageUrl, tools);
    const healthyViews = [firstLook.view, secondLook.view];

    // 2. Plan the tests.
    const cases: SweepCase[] = [];
    for (const group of groupByEndpoint(secondLook.calls)) {
      if (options.pathContains && !group.path.includes(options.pathContains)) continue;
      if (isFailedStatus(group.latest.status)) {
        report.alreadyFailing.push(group.key);
        continue;
      }
      for (const profile of profiles) cases.push({ group, profile });
    }

    // 3. Run them one by one.
    for (const [index, sweepCase] of cases.entries()) {
      const { group, profile } = sweepCase;
      if (Date.now() - startedAt > SWEEP_TIME_BUDGET_MS) {
        report.notTested.push(`${group.key} ${profile}`);
        continue;
      }
      await tools.onProgress(index, cases.length);
      await tools.setRules([ruleForCase(sweepCase)]);
      const { view } = await loadAndLook(tabId, pageUrl, tools);
      report.results.push({ method: group.method, path: group.path, profile, ...judgePage(healthyViews, view) });
    }

    // 4. Is the page healthy again without faults? (A fault can log the user out, for example.)
    await tools.setRules([]);
    const lastLook = await loadAndLook(tabId, pageUrl, tools);
    report.pageRecovered = lastLook.view.text.length >= firstLook.view.text.length / 2;
    return report;
  } finally {
    await tools.setRules(developerRules);
  }
}
