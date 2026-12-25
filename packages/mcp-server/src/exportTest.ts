import { decideFault, BUILT_IN_PROFILES, type PinnedSnapshot } from "@tripwire/shared";

// Turns a pinned failure into a regression test the developer can paste into their project.

export type TestFramework = "playwright" | "vitest";

/** What the generated test should fake. */
type MockPlan =
  | { kind: "respond"; status: number; headers: Record<string, string>; body: string }
  | { kind: "abort" }
  | { kind: "flaky"; status: number; body: string; failures: number };

/** Gets the path part of a URL ("/api/checkout"). */
function pathOf(url: string): string {
  try {
    return new URL(url).pathname;
  } catch {
    return url;
  }
}

/** Decides what to fake: the active chaos rule if there is one, otherwise the failure that was observed. */
function planMock(snapshot: PinnedSnapshot): MockPlan {
  const { activeRule, request } = snapshot;
  if (activeRule) {
    const behavior = BUILT_IN_PROFILES[activeRule.profile];
    if (behavior.kind === "flaky") {
      return {
        kind: "flaky",
        status: activeRule.status ?? behavior.failStatus,
        body: activeRule.body ?? behavior.body,
        failures: behavior.failuresBeforePass,
      };
    }
    const decision = decideFault(activeRule, 1);
    if (decision.action === "respond" && activeRule.times !== undefined) {
      // Fails the first N calls, then the real backend answers (same shape as the flaky plan).
      return { kind: "flaky", status: decision.status, body: decision.body, failures: activeRule.times };
    }
    if (decision.action === "respond") {
      return { kind: "respond", status: decision.status, headers: decision.headers, body: decision.body };
    }
    return { kind: "abort" };
  }
  if (request.status === null) return { kind: "abort" };
  return {
    kind: "respond",
    status: request.status,
    headers: { "Content-Type": request.responseHeaders["content-type"] ?? "application/json" },
    body: request.responseBody ?? "",
  };
}

/** A short label for the test name, e.g. "POST /api/checkout under 402_PAYMENT_REQUIRED". */
function describeScenario(snapshot: PinnedSnapshot): string {
  const label = snapshot.activeRule?.profile ?? `HTTP ${snapshot.request.status ?? "network failure"}`;
  return `${snapshot.request.method} ${pathOf(snapshot.request.url)} under ${label}`;
}

/** Playwright test: intercepts the endpoint, loads the page, checks the app did not crash. */
function buildPlaywrightTest(snapshot: PinnedSnapshot, plan: MockPlan): string {
  const { request } = snapshot;
  const path = pathOf(request.url);
  let routeBody: string;
  if (plan.kind === "abort") {
    routeBody = `await route.abort("timedout");`;
  } else if (plan.kind === "flaky") {
    routeBody = `calls += 1;
    if (calls > ${plan.failures}) {
      await route.fallback(); // after ${plan.failures} failures the real backend answers
      return;
    }
    await route.fulfill({ status: ${plan.status}, contentType: "application/json", body: ${JSON.stringify(plan.body)} });`;
  } else {
    routeBody = `await route.fulfill({
      status: ${plan.status},
      headers: ${JSON.stringify(plan.headers)},
      body: ${JSON.stringify(plan.body)},
    });`;
  }

  return `import { expect, test } from "@playwright/test";

test(${JSON.stringify("handles " + describeScenario(snapshot) + " gracefully")}, async ({ page }) => {
  const pageErrors: Error[] = [];
  page.on("pageerror", (error) => pageErrors.push(error));

  let calls = 0; // only used by flaky scenarios
  await page.route(${JSON.stringify("**" + path)}, async (route) => {
    if (route.request().method() !== ${JSON.stringify(request.method)}) {
      await route.fallback();
      return;
    }
    ${routeBody}
  });

  await page.goto(${JSON.stringify(request.pageUrl)});
  // TODO: do what the user did to trigger this call (click a button, submit a form, ...).
  await page.waitForLoadState("networkidle");

  // The app must not crash. Add an assertion for the friendly error your UI should show.
  expect(pageErrors).toEqual([]);
  await expect(page.locator("body")).toBeVisible();
});
`;
}

/** Vitest test: replaces global fetch with the fault, so you can call your own code under test. */
function buildVitestTest(snapshot: PinnedSnapshot, plan: MockPlan): string {
  const { request } = snapshot;
  const path = pathOf(request.url);
  let fetchBody: string;
  if (plan.kind === "abort") {
    fetchBody = `throw new TypeError("Failed to fetch");`;
  } else if (plan.kind === "flaky") {
    fetchBody = `calls += 1;
      if (calls > ${plan.failures}) return new Response("{}", { status: 200 }); // real backend recovers
      return new Response(${JSON.stringify(plan.body)}, { status: ${plan.status} });`;
  } else {
    fetchBody = `return new Response(${JSON.stringify(plan.body)}, {
        status: ${plan.status},
        headers: ${JSON.stringify(plan.headers)},
      });`;
  }

  return `import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

describe(${JSON.stringify(describeScenario(snapshot))}, () => {
  let calls = 0; // only used by flaky scenarios

  beforeEach(() => {
    calls = 0;
    vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input instanceof Request ? input.url : input);
      const method = init?.method ?? "GET";
      if (!url.includes(${JSON.stringify(path)}) || method !== ${JSON.stringify(request.method)}) {
        throw new Error("Unexpected request in test: " + method + " " + url);
      }
      ${fetchBody}
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  // TODO: replace this with a call to YOUR function that performs the request.
  async function callCodeUnderTest(): Promise<unknown> {
    return fetch(${JSON.stringify(request.url)}, { method: ${JSON.stringify(request.method)} });
  }

  it("handles the failure without throwing", async () => {
    // Replace with assertions on what your code returns / shows when the API fails.
    await expect(callCodeUnderTest().catch((error: unknown) => error)).resolves.toBeDefined();
  });
});
`;
}

/** Builds the full text of a regression test file for the pinned request. */
export function buildRegressionTest(snapshot: PinnedSnapshot, framework: TestFramework): string {
  const plan = planMock(snapshot);
  return framework === "playwright" ? buildPlaywrightTest(snapshot, plan) : buildVitestTest(snapshot, plan);
}
