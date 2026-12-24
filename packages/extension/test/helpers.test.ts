import { describe, expect, it } from "vitest";
import { MAX_BODY_CHARS, type ChaosRule } from "@tripwire/shared";
import { bodyToText, parseHeaderText, truncateBody } from "../src/pageHelpers";
import { findErrorAfterCall, groupByEndpoint, withoutTab } from "../src/feedList";
import { removeRules, upsertRule } from "../src/ruleList";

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
