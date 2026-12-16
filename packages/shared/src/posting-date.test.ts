import { describe, expect, it } from "vitest";
import type { MatchScore } from "./match-score";
import { parseStatedDate, rankByMatchScore } from "./posting-date";

describe("reading a stated Posting date", () => {
  it("reads an ISO 8601 date-time written with a space before its time (#1358) as one written with a T", () => {
    expect(parseStatedDate("2026-12-01 09:30:00")).toEqual(new Date("2026-12-01T09:30:00Z"));
    expect(parseStatedDate("2026-12-01 09:30:00+01:00")).toEqual(new Date("2026-12-01T08:30:00Z"));
  });

  it("reads an ISO 8601 date as UTC midnight", () => {
    expect(parseStatedDate("2026-10-19")).toEqual(new Date("2026-10-19T00:00:00Z"));
  });

  it("reads a French day/month/year date as UTC midnight", () => {
    expect(parseStatedDate("19/10/2026")).toEqual(new Date("2026-10-19T00:00:00Z"));
    expect(parseStatedDate("5/3/2026")).toEqual(new Date("2026-03-05T00:00:00Z"));
  });

  it("states no date for a day/month/year that does not exist", () => {
    expect(parseStatedDate("31/02/2026")).toBeUndefined();
    expect(parseStatedDate("10/19/2026")).toBeUndefined();
  });
});

describe("Job Search results, best Match Score first (#1376)", () => {
  const unknown = {
    skills: { status: "unknown", covered: [], missing: [] },
    seniority: { status: "unknown" },
    location: { status: "unknown" },
    salary: { status: "unknown" },
    contractType: { status: "unknown" },
  } as const satisfies MatchScore["breakdown"];
  const result = (title: string, score: number, breakdown: MatchScore["breakdown"], postedAt?: Date) => ({ jobOffer: { title, ...(postedAt ? { postedAt } : {}) }, matchScore: { score, breakdown } });
  const reliable: MatchScore["breakdown"] = { ...unknown, skills: { status: "partial", covered: ["IFRS"], missing: ["SAP"] }, seniority: { status: "match", cvYears: 12, requiredYears: 8 } };
  const locationOnly: MatchScore["breakdown"] = { ...unknown, location: { status: "match", offer: "Paris", wanted: ["Paris"] } };

  it("lists an incomplete score after the reliable ones, whatever its figure", () => {
    const ranked = rankByMatchScore([result("Incomplet", 100, locationOnly), result("Fiable bas", 40, reliable), result("Non calculable", 0, unknown), result("Fiable haut", 75, reliable)]);
    expect(ranked.map(({ jobOffer }) => jobOffer.title)).toEqual(["Fiable haut", "Fiable bas", "Incomplet", "Non calculable"]);
  });

  it("still lists a dated Job Offer before an undated one at an equal Match Score", () => {
    const ranked = rankByMatchScore([result("Sans date", 75, reliable), result("Datée", 75, reliable, new Date("2026-11-02T08:00:00Z"))]);
    expect(ranked.map(({ jobOffer }) => jobOffer.title)).toEqual(["Datée", "Sans date"]);
  });
});
