import { describe, expect, it } from "vitest";
import { applicationDates } from "./application-dates";

describe("An Application's dates on Mes candidatures' card (#1325)", () => {
  it("says when its Job Offer was published, when the Posting date is known", () => {
    expect(applicationDates({ postedAt: "2026-12-03T09:00:00Z", savedAt: "2026-12-05T10:00:00Z", nextInterviewAt: null }, "fr")).toEqual({
      dated: { kind: "posted", day: "3 déc." },
      interview: null,
    });
    expect(applicationDates({ postedAt: "2026-12-03T09:00:00Z", savedAt: "2026-12-05T10:00:00Z", nextInterviewAt: null }, "en").dated).toEqual({ kind: "posted", day: "Dec 3" });
  });

  it("falls back on the day the Candidate saved it, when the Posting date is unknown", () => {
    expect(applicationDates({ postedAt: null, savedAt: "2026-12-05T10:00:00Z", nextInterviewAt: null }, "fr").dated).toEqual({ kind: "saved", day: "5 déc." });
  });

  it("counts days in French time: an instant late in the UTC evening is already the next day in Paris", () => {
    // 23:30 UTC on 2 December is 00:30 on 3 December in Paris (UTC+1 in winter); 22:30 UTC on 30 June, 00:30 on 1 July (UTC+2).
    expect(applicationDates({ postedAt: "2026-12-02T23:30:00Z", savedAt: "2026-12-05T10:00:00Z", nextInterviewAt: null }, "fr").dated.day).toBe("3 déc.");
    expect(applicationDates({ postedAt: null, savedAt: "2026-06-30T22:30:00Z", nextInterviewAt: null }, "fr").dated.day).toBe("1 juil.");
    expect(applicationDates({ postedAt: null, savedAt: "2026-12-05T10:00:00Z", nextInterviewAt: "2026-12-14T23:15:00Z" }, "fr").interview).toBe("15 déc.");
  });

  it("writes its day and month alone, as the Boîte de réception does, whatever the year", () => {
    expect(applicationDates({ postedAt: "2025-11-28T09:00:00Z", savedAt: "2026-01-05T10:00:00Z", nextInterviewAt: null }, "fr").dated.day).toBe("28 nov.");
    // 31 December 2025, 23:30 UTC: already 1 January in Paris.
    expect(applicationDates({ postedAt: "2025-12-31T23:30:00Z", savedAt: "2026-01-05T10:00:00Z", nextInterviewAt: null }, "fr").dated.day).toBe("1 janv.");
  });

  it("gives the day of the next Interview when there is one", () => {
    expect(applicationDates({ postedAt: null, savedAt: "2026-12-05T10:00:00Z", nextInterviewAt: "2026-12-17T13:30:00Z" }, "fr").interview).toBe("17 déc.");
    expect(applicationDates({ postedAt: null, savedAt: "2026-12-05T10:00:00Z", nextInterviewAt: new Date("2027-01-08T08:00:00Z") }, "fr").interview).toBe("8 janv.");
  });

  it("takes Dates as well as the reads' ISO strings", () => {
    expect(applicationDates({ postedAt: new Date("2026-12-03T09:00:00Z"), savedAt: new Date("2026-12-05T10:00:00Z"), nextInterviewAt: null }, "fr").dated).toEqual({ kind: "posted", day: "3 déc." });
  });
});
