import { describe, expect, it } from "vitest";
import { MAX_BODY_CHARS, type ChaosRule } from "@tripwire/shared";
import { bodyToText, parseHeaderText, truncateBody } from "../src/pageHelpers";
import { buildEndpointTree, findErrorAfterCall, groupByEndpoint, withoutTab } from "../src/feedList";
import { removeRules, upsertRule } from "../src/ruleList";
import { buildAiPrompt, filterEndpointGroups, isLocalhostUrl } from "../src/sidepanel/filterHelpers";
import { formatProfileLabel, formatRuleTimes, hasRuleOverrides } from "../src/sidepanel/profileLabels";

const rule = (id: string, urlPattern: string): ChaosRule => ({ id, urlPattern, profile: "500_SERVER_ERROR" });

describe("pageHelpers", () => {
  it("truncates long text and leaves short text alone", () => {
    expect(truncateBody("short")).toBe("short");
    const cut = truncateBody("x".repeat(MAX_BODY_CHARS + 10));
    expect(cut.length).toBeLessThan(MAX_BODY_CHARS + 20);
    expect(cut.endsWith("...[truncated]")).toBe(true);
  });
  it("parses XHR header text", () => {
    expect(parseHeaderText("Content-Type: application/json\r\nX-A: 1: 2\r\n")).toEqual({
      "content-type": "application/json",
      "x-a": "1: 2",
    });
  });
  it("turns bodies into text", () => {
    expect(bodyToText(null)).toBeNull();
    expect(bodyToText("a=1")).toBe("a=1");
    expect(bodyToText(new URLSearchParams({ a: "1" }))).toBe("a=1");
    expect(bodyToText(new Blob(["abc"]))).toBe("[Blob 3 bytes]");
  });
});

describe("ruleList", () => {
  it("replaces a rule with the same urlPattern", () => {
    const rules = upsertRule([rule("1", "/api/a")], rule("2", "/api/a"));
    expect(rules.map((r) => r.id)).toEqual(["2"]);
  });
  it("removes one rule or all rules", () => {
    const rules = [rule("1", "/api/a"), rule("2", "/api/b")];
    expect(removeRules(rules, "/api/a").map((r) => r.id)).toEqual(["2"]);
    expect(removeRules(rules)).toEqual([]);
  });
});

describe("feedList", () => {
  it("removes only the rows of the given tab", () => {
    const row = (id: string, tabId: number) => ({ id, tabId, method: "GET", url: "http://x/", status: 200, chaosProfile: null, startedAt: 0 });
    const feed = [row("a", 1), row("b", 2), row("c", 1)];
    expect(withoutTab(feed, 1).map((entry) => entry.id)).toEqual(["b"]);
    expect(withoutTab(feed, 9)).toHaveLength(3);
  });
});

describe("groupByEndpoint", () => {
  const row = (id: string, method: string, url: string, status: number | null) => ({ id, tabId: 1, method, url, status, chaosProfile: null, startedAt: 0 });
  it("makes one group per method + path, newest call first, with a count", () => {
    const feed = [
      row("5", "GET", "http://x/api/balance?a=1", 200),
      row("4", "GET", "http://x/api/orders", 500),
      row("3", "GET", "http://x/api/balance", 200),
      row("2", "POST", "http://x/api/balance", 201),
      row("1", "GET", "http://x/api/balance", 200),
    ];
    const groups = groupByEndpoint(feed);
    expect(groups.map((group) => group.key)).toEqual(["x GET /api/balance", "x GET /api/orders", "x POST /api/balance"]);
    expect(groups[0]).toMatchObject({ count: 3, path: "/api/balance" });
    expect(groups[0]?.latest.id).toBe("5");
  });
  it("lists every different result of an endpoint, newest first", () => {
    const feed = [
      { ...row("4", "POST", "http://x/login", 402), chaosProfile: "402_PAYMENT_REQUIRED" as const },
      row("3", "POST", "http://x/login", 401),
      { ...row("2", "POST", "http://x/login", 402), chaosProfile: "402_PAYMENT_REQUIRED" as const },
      { ...row("1", "POST", "http://x/login", 401), chaosProfile: "401_UNAUTHORIZED" as const },
    ];
    const [login] = groupByEndpoint(feed);
    expect(login?.results.map((result) => result.callIds)).toEqual([["4", "2"], ["3"], ["1"]]);

    const criteria = { query: "", mode: "errors" as const, onlyActiveTab: false, activeTabId: 1 };
    const [onlyErrors] = filterEndpointGroups([login!], [], [], criteria);
    expect(onlyErrors?.results.map((result) => result.latest.id)).toEqual(["3"]); // only the real 401
  });
  it("sorts endpoints into server and path folders", () => {
    const feed = [
      row("1", "POST", "http://localhost:3001/login", 200),
      row("2", "GET", "http://localhost:3001/api/v1/orders", 200),
      row("3", "GET", "http://localhost:3001/api/v1/balance", 200),
      row("4", "GET", "http://localhost:3000/login", 200),
    ];
    const [api, site] = buildEndpointTree(groupByEndpoint(feed));
    expect(api).toMatchObject({ name: "localhost:3001", endpoints: [{ path: "/login" }] });
    expect(api?.folders).toMatchObject([{ name: "/api/v1", endpoints: [{ path: "/api/v1/balance" }, { path: "/api/v1/orders" }] }]);
    expect(site).toMatchObject({ name: "localhost:3000", folders: [], endpoints: [{ path: "/login" }] });
  });
});

describe("findErrorAfterCall", () => {
  const call = { id: "1", tabId: 1, method: "GET", url: "http://x/api", status: 500, chaosProfile: null, startedAt: 10_000 };
  it("finds an error on the same tab shortly after the call", () => {
    const errors = [{ tabId: 1, message: "boom", timestamp: 10_400 }];
    expect(findErrorAfterCall(errors, call)?.message).toBe("boom");
  });
  it("ignores errors on other tabs or far from the call", () => {
    expect(findErrorAfterCall([{ tabId: 2, message: "x", timestamp: 10_400 }], call)).toBeNull();
    expect(findErrorAfterCall([{ tabId: 1, message: "x", timestamp: 20_000 }], call)).toBeNull();
  });
});

describe("sidepanel filterHelpers and profileLabels", () => {
  const row = (
    id: string,
    tabId: number,
    method: string,
    url: string,
    status: number | null,
    chaosProfile: ChaosRule["profile"] | null = null
  ) => ({ id, tabId, method, url, status, chaosProfile, startedAt: 10_000 });

  it("recognizes localhost and 127.0.0.1 URLs only", () => {
    expect(isLocalhostUrl("http://localhost:5173/checkout")).toBe(true);
    expect(isLocalhostUrl("https://127.0.0.1:3000/")).toBe(true);
    expect(isLocalhostUrl("https://example.com")).toBe(false);
    expect(isLocalhostUrl("chrome://extensions")).toBe(false);
    expect(isLocalhostUrl(undefined)).toBe(false);
  });

  it("filters endpoints by tab, query, faulted state, and errors", () => {
    const groups = groupByEndpoint([
      row("1", 1, "POST", "http://localhost:5173/api/checkout", 402, "402_PAYMENT_REQUIRED"),
      row("2", 1, "GET", "http://localhost:5173/api/profile", 200, null),
      row("3", 2, "GET", "http://localhost:5173/api/orders", 500, null),
    ]);
    const rules = [rule("r1", "/api/checkout")];

    expect(
      filterEndpointGroups(groups, rules, [], { query: "", mode: "all", onlyActiveTab: true, activeTabId: 1 }).map((g) => g.path)
    ).toEqual(["/api/checkout", "/api/profile"]);

    expect(
      filterEndpointGroups(groups, rules, [], { query: "prof", mode: "all", onlyActiveTab: false, activeTabId: 1 }).map((g) => g.path)
    ).toEqual(["/api/profile"]);

    expect(
      filterEndpointGroups(groups, rules, [], { query: "", mode: "faulted", onlyActiveTab: false, activeTabId: 1 }).map((g) => g.path)
    ).toEqual(["/api/checkout"]);

    expect(
      filterEndpointGroups(groups, rules, [], { query: "", mode: "errors", onlyActiveTab: false, activeTabId: 1 }).map((g) => g.path)
    ).toEqual(["/api/orders"]); // the simulated 402 is a test, not an error

    const appBroke = [{ tabId: 1, message: "boom", timestamp: 10_400 }];
    expect(
      filterEndpointGroups(groups, rules, appBroke, { query: "checkout", mode: "errors", onlyActiveTab: false, activeTabId: 1 }).map((g) => g.path)
    ).toEqual(["/api/checkout"]);
  });

  it("formats profile labels, rule counts, overrides, and AI prompts", () => {
    expect(formatProfileLabel("402_PAYMENT_REQUIRED")).toBe("402 Payment");
    expect(formatRuleTimes(undefined)).toBe("Every call");
    expect(formatRuleTimes(1)).toBe("First call only");
    expect(formatRuleTimes(3)).toBe("First 3 calls");
    expect(hasRuleOverrides(rule("1", "/api/a"))).toBe(false);
    expect(hasRuleOverrides({ ...rule("1", "/api/a"), delayMs: 250 })).toBe(true);
    expect(buildAiPrompt("POST", "/api/checkout")).toContain("POST /api/checkout");
  });
});
