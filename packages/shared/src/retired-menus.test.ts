import { describe, expect, it } from "vitest";
import { RETIRED_MENUS, takesMessages } from "./retired-menus";

describe("the retired menus' conversations (ADR-0124, #1235)", () => {
  it("retires the Job Digests menu alone", () => {
    expect(RETIRED_MENUS).toEqual(["jobDigests"]);
  });

  it("takes no message in the Job Digests menu's conversation: it stays readable only", () => {
    expect(takesMessages({ kind: "menu", id: "jobDigests" })).toBe(false);
  });

  it.each([
    ["a Free conversation", null],
    ["another menu's", { kind: "menu", id: "jobSearches" }],
    ["a Job Digest's own", { kind: "job_digest", id: "jobDigests" }],
  ])("takes messages in %s", (_, subject) => {
    expect(takesMessages(subject)).toBe(true);
  });
});
