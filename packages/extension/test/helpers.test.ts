import { describe, expect, it } from "vitest";
import { MAX_BODY_CHARS, type ChaosRule } from "@chaosbridge/shared";
import { bodyToText, parseHeaderText, truncateBody } from "../src/pageHelpers";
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
