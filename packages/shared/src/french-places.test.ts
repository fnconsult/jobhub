import { describe, expect, it } from "vitest";
import { frenchPlaceOf, isWithinPlace } from "./french-places";

describe("frenchPlaceOf", () => {
  it("reads a large city alone, or followed by France, as the French commune", () => {
    expect(frenchPlaceOf("Paris")).toEqual({ kind: "commune", commune: "paris", departement: "75" });
    expect(frenchPlaceOf("Paris, France")).toEqual({ kind: "commune", commune: "paris", departement: "75" });
    expect(frenchPlaceOf("Écully, Rhône")).toEqual({ kind: "commune", commune: "ecully", departement: "69" });
  });

  it("reads no French place where the location names a foreign country or a US state (#1365)", () => {
    for (const where of ["Paris, US", "Paris, USA", "Paris, Texas", "Paris, TX 75460", "Paris, Texas, United States", "Nice, Royaume-Uni", "Lyon, Canada", "Toulouse, Allemagne"]) {
      expect(frenchPlaceOf(where), where).toBeNull();
    }
  });

  it("never reads a département from a code following a large foreign city (#1365)", () => {
    expect(frenchPlaceOf("Berlin (10)")).toEqual({ kind: "commune", commune: "berlin", departement: null });
    expect(frenchPlaceOf("10115 Berlin")).toEqual({ kind: "commune", commune: "berlin", departement: null });
    expect(frenchPlaceOf("Milano (2A)")).toEqual({ kind: "commune", commune: "milano", departement: null });
  });
});

describe("isWithinPlace", () => {
  it("leaves a French city's homonym abroad out of every French area (#1365)", () => {
    expect(isWithinPlace("Paris, US", "Île-de-France")).toBe(false);
    expect(isWithinPlace("Paris, Texas", "Paris (75)")).toBe(false);
    expect(isWithinPlace("Paris, US", "France")).toBe(false);
    expect(isWithinPlace("Paris, France", "Île-de-France")).toBe(true);
  });

  it("does not read a large foreign city as a commune of the département its code looks like (#1365)", () => {
    expect(isWithinPlace("Berlin (10)", "Aube")).toBe(false);
    expect(isWithinPlace("Berlin (10)", "Grand Est")).toBe(false);
    expect(isWithinPlace("Troyes (10)", "Aube")).toBe(true);
  });
});
