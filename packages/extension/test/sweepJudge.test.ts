import { describe, expect, it } from "vitest";
import { judgePage, type PageView } from "../src/sweepJudge";

const HEALTHY_TEXT = "My shop\nOrders\nSolar panel x2\nBattery x1";
const view = (text: string, errors: string[] = [], sawFault = true): PageView => ({ text, errors, sawFault });
const healthy = [view(HEALTHY_TEXT + "\n10:01", [], false), view(HEALTHY_TEXT + "\n10:02", [], false)];
const verdictOf = (faulted: PageView) => judgePage(healthy, faulted).verdict;

describe("judgePage", () => {
  it("names each way a page can react", () => {
    expect(verdictOf(view("", ["x is undefined"]))).toBe("blank_page");
    expect(verdictOf(view("My shop\nOrders\nLoading orders..."))).toBe("stuck_loading");
    expect(verdictOf(view("My shop\nOrders\nOops", ["x is undefined"]))).toBe("app_error");
    expect(verdictOf(view("My shop\nOrders\nNo orders yet"))).toBe("hides_failure");
    expect(verdictOf(view("My shop\nOrders"))).toBe("hides_failure");
    expect(verdictOf(view("My shop\nOrders\nCouldn't load orders. Retry"))).toBe("tells_user");
    expect(verdictOf(view(HEALTHY_TEXT, [], false))).toBe("not_triggered");
  });
  it("ignores text that differs on every healthy load, and errors the healthy page has too", () => {
    expect(verdictOf(view(HEALTHY_TEXT))).toBe("no_change");
    const noisy = [view(HEALTHY_TEXT, ["old error"], false)];
    expect(judgePage(noisy, view(HEALTHY_TEXT, ["old error"])).verdict).toBe("no_change");
  });
});
