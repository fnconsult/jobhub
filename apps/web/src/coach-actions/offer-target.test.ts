import { describe, expect, it } from "vitest";
import { offerName, offerTarget } from "./offer-target";

describe("the Job Offer or Application a Coach proposal changes, as its Action Card names it", () => {
  it("is named « title · employer », or its title alone", () => {
    expect(offerName({ title: "DAF H/F", employer: "Acme Industrie" })).toBe("DAF H/F · Acme Industrie");
    expect(offerName({ title: "DAF H/F" })).toBe("DAF H/F");
  });

  it("carries its employer with its Official domain, for its logo on the card (ADR-0126, #1265)", () => {
    expect(offerTarget("application", "a1", { title: "DAF H/F", employer: "Acme Industrie", employerDomain: "acme.test" }, "/candidatures/a1")).toEqual({
      kind: "application",
      id: "a1",
      name: "DAF H/F · Acme Industrie",
      href: "/candidatures/a1",
      employer: { name: "Acme Industrie", domain: "acme.test" },
    });
    expect(offerTarget("job_offer", "o1", { title: "DAF H/F", employer: "Acme Industrie", employerDomain: null }, "/offres/o1").employer).toEqual({ name: "Acme Industrie", domain: null });
  });

  it("has no employer when the Job Offer names none, or when its domain was not read", () => {
    expect(offerTarget("application", "a1", { title: "DAF H/F", employerDomain: "acme.test" }, "/candidatures/a1")).not.toHaveProperty("employer");
    expect(offerTarget("application", "a1", { title: "DAF H/F", employer: "Acme Industrie" }, "/candidatures/a1")).toEqual({
      kind: "application",
      id: "a1",
      name: "DAF H/F · Acme Industrie",
      href: "/candidatures/a1",
    });
  });
});
