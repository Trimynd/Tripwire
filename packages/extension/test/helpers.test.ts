import { describe, expect, it } from "vitest";
import { MAX_BODY_CHARS, type ChaosRule } from "@tripwire/shared";
import { bodyToText, chooseCallToForget, parseHeaderText, truncateBody } from "../src/pageHelpers";
import { filterRows, findErrorAfterCall, groupByEndpoint, sortRows, trimFeed, withoutTab } from "../src/feedList";
import { removeRuleById, removeRules, upsertRule } from "../src/ruleList";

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
    expect(groups.map((group) => group.key)).toEqual(["GET /api/balance", "GET /api/orders", "POST /api/balance"]);
    expect(groups[0]).toMatchObject({ count: 3, path: "/api/balance" });
    expect(groups[0]?.latest.id).toBe("5");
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

describe("busy pages", () => {
  const row = (id: string, url: string, status: number | null) => ({ id, tabId: 1, method: "GET", url, status, chaosProfile: null, startedAt: 0 });

  it("puts different ids in one group and counts the failures", () => {
    const feed = [row("3", "http://x/users/3", 200), row("2", "http://x/users/2", 500), row("1", "http://x/users/1", 200)];
    const groups = groupByEndpoint(feed);
    expect(groups).toHaveLength(1);
    expect(groups[0]).toMatchObject({ path: "/users/:id", count: 3, failedCount: 1 });
    expect(groups[0]?.latestFailure?.id).toBe("2");
  });

  it("drops old successful calls before failures", () => {
    const feed = [row("4", "http://x/a", 200), row("3", "http://x/a", 200), row("2", "http://x/a", 200), row("1", "http://x/a", 500)];
    expect(trimFeed(feed, 2).map((entry) => entry.id)).toEqual(["4", "1"]);
    expect(trimFeed(feed, 9)).toHaveLength(4);
  });

  it("filters by view and text, and sorts faults first, then failures", () => {
    const groups = groupByEndpoint([row("1", "http://x/ok", 200), row("2", "http://x/bad", 500), row("3", "http://x/faulted", 200)]);
    const rows = groups.map((group) => ({ group, rule: group.path === "/faulted" ? rule("r", "/faulted") : null }));
    expect(sortRows(rows).map((r) => r.group.path)).toEqual(["/faulted", "/bad", "/ok"]);
    expect(filterRows(rows, "failed", "").map((r) => r.group.path)).toEqual(["/bad"]);
    expect(filterRows(rows, "faults", "").map((r) => r.group.path)).toEqual(["/faulted"]);
    expect(filterRows(rows, "all", "OK").map((r) => r.group.path)).toEqual(["/ok"]);
  });

  it("forgets the oldest repeated success first", () => {
    const calls = [
      { id: "failure", endpoint: "GET /a", failed: true },
      { id: "only-one", endpoint: "GET /b", failed: false },
      { id: "repeated", endpoint: "GET /a", failed: false },
    ];
    expect(chooseCallToForget(calls)).toBe("repeated");
    expect(chooseCallToForget([])).toBeNull();
  });
});

describe("rules with a method", () => {
  it("keeps GET and POST faults of the same path apart", () => {
    const get = { ...rule("1", "/api/a"), method: "GET" };
    const post = { ...rule("2", "/api/a"), method: "POST" };
    expect(upsertRule([get], post)).toHaveLength(2);
    expect(removeRuleById([get, post], "1").map((r) => r.id)).toEqual(["2"]);
  });
});
