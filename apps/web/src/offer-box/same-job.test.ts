import { describe, expect, it } from "vitest";
import { sameJob, type SameJobFacts } from "./same-job";

/** The case of #1385, with an invented employer: one posting, two job boards. */
const onOneBoard: SameJobFacts = {
  title: "Head Of Professional Services Procurement H/F",
  employer: "Maison Verlaine",
  location: "Paris (75)",
  contractType: "cdi",
};
const onAnAggregator: SameJobFacts = {
  title: "Head of Professional Services Procurement (F/H)",
  employer: "MAISON VERLAINE SA",
  location: "Paris 75",
  contractType: "cdi",
};

describe("« Même poste »: two Job Offers that are one job, published on two sites (#1385)", () => {
  it("is the case of the report: one posting on a job board and on an aggregator", () => {
    expect(sameJob(onOneBoard, onAnAggregator)).toBe(true);
    expect(sameJob(onAnAggregator, onOneBoard)).toBe(true);
  });

  it("reads a title's gender suffix as nothing: « H/F » is « F/H », « (H/F) », « M/F » or « H/F/X »", () => {
    for (const title of ["Contrôleur de gestion F/H", "Contrôleur de gestion (H/F)", "Contrôleur de gestion M/F", "Contrôleur de gestion H/F/X", "contrôleur de gestion"]) {
      expect(sameJob({ ...onOneBoard, title: "Contrôleur de gestion H/F" }, { ...onOneBoard, title })).toBe(true);
    }
  });

  it("reads a place's department as nothing: « Paris (75) » is « Paris »", () => {
    expect(sameJob({ ...onOneBoard, location: "Paris (75)" }, { ...onOneBoard, location: "Paris" })).toBe(true);
    expect(sameJob({ ...onOneBoard, location: "Saint-Étienne (42)" }, { ...onOneBoard, location: "saint etienne" })).toBe(true);
  });

  it("reads an employer's case, accents, punctuation and legal form as nothing, or its domain when both give one", () => {
    expect(sameJob({ ...onOneBoard, employer: "Électricité Rhône S.A.S." }, { ...onOneBoard, employer: "electricite rhone" })).toBe(true);
    expect(sameJob({ ...onOneBoard, employer: "Ferlac Group" }, { ...onOneBoard, employer: "Ferlac" })).toBe(true);
    expect(sameJob({ ...onOneBoard, employer: "Ferlac", employerDomain: "ferlac.test" }, { ...onOneBoard, employer: "Groupe Ferlac Industries", employerDomain: "ferlac.test" })).toBe(true);
  });

  it("takes a contract type given on one side only as concordant", () => {
    expect(sameJob(onOneBoard, { ...onAnAggregator, contractType: null })).toBe(true);
  });

  describe("is not", () => {
    it("two different titles at the same employer", () => {
      expect(sameJob(onOneBoard, { ...onAnAggregator, title: "Head of Indirect Procurement H/F" })).toBe(false);
    });

    it("the same title at two employers", () => {
      expect(sameJob(onOneBoard, { ...onAnAggregator, employer: "Maison Rimbaud" })).toBe(false);
    });

    it("the same title in two cities", () => {
      expect(sameJob(onOneBoard, { ...onAnAggregator, location: "Lyon (69)" })).toBe(false);
    });

    it("a CDI and a CDD", () => {
      expect(sameJob(onOneBoard, { ...onAnAggregator, contractType: "cdd" })).toBe(false);
    });

    it("anything without an employer, or without a title", () => {
      expect(sameJob({ ...onOneBoard, employer: null }, onAnAggregator)).toBe(false);
      expect(sameJob({ ...onOneBoard, employer: null }, { ...onAnAggregator, employer: undefined })).toBe(false);
      expect(sameJob({ ...onOneBoard, employer: "  " }, { ...onAnAggregator, employer: " " })).toBe(false);
      expect(sameJob({ ...onOneBoard, title: "H/F" }, { ...onAnAggregator, title: "(F/H)" })).toBe(false);
    });
  });
});
