import { describe, expect, it } from "vitest";
import { readJobs } from "./api";

/** An invented job, with what readJobs requires (a URL, a title, a description) and the place fields given. */
const job = (places: Record<string, unknown>) => ({
  url: "https://ats.example/jobs/1",
  title: "Chef de projet",
  description_text: "Une offre.",
  organization: "Acme",
  ...places,
});

const locationOf = (places: Record<string, unknown>) => readJobs([job(places)])[0]?.details.location;

describe("readJobs: a job's location (#1305)", () => {
  it("reads locations_normalized, the field that replaces locations_derived", () => {
    expect(locationOf({ locations_normalized: ["Lyon, Auvergne-Rhône-Alpes, France"] })).toBe("Lyon, Auvergne-Rhône-Alpes, France");
  });

  it("reads locations_derived while it still exists, when locations_normalized is not there", () => {
    expect(locationOf({ locations_derived: ["Lyon, Auvergne-Rhone-Alpes, France"] })).toBe("Lyon, Auvergne-Rhone-Alpes, France");
  });

  it("prefers locations_normalized when both are there", () => {
    expect(
      locationOf({ locations_normalized: ["Colombes, Île-de-France, France"], locations_derived: ["Colombes, Ile-de-France, France"], locations_alt: ["15 Bd Charles de Gaulle, Colombes"] }),
    ).toBe("Colombes, Île-de-France, France");
  });

  it("falls back on locations_alt, and on nothing, when neither is there or both are empty", () => {
    expect(locationOf({ locations_normalized: [], locations_derived: null, locations_alt: ["Écully, France"] })).toBe("Écully, France");
    expect(locationOf({ locations_normalized: [" "] })).toBeUndefined();
  });

  it("requires none of the fields Fantastic.jobs retires: a job without any of them is read", () => {
    const [read] = readJobs([job({ locations_normalized: ["Paris, Île-de-France, France"] })]);
    expect(read).toMatchObject({ url: "https://ats.example/jobs/1", details: { title: "Chef de projet", employer: "Acme", location: "Paris, Île-de-France, France" } });
  });

  it("never reads a logo the feed gives (organization_logo, org_logo_permalink): only organization_url names the employer's site (ADR-0126, ADR-0128)", () => {
    const [read] = readJobs([
      job({ organization_logo: "https://logos.example/acme.png", org_logo_permalink: "https://logos.example/permalink/acme.png", organization_url: "https://www.acme.example" }),
    ]);
    expect(read?.employerUrl).toBe("https://www.acme.example");
    expect(JSON.stringify(read)).not.toContain("logos.example");
  });
});
