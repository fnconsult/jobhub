import { describe, expect, it } from "vitest";
import { isPostingAddress, postingNamedByQuery } from "./posting-links";

describe("a posting's address (#1303)", () => {
  it("is one by a path that names postings, or a query parameter that names one", () => {
    for (const address of [
      "https://www.linkedin.com/jobs/view/4100000077/",
      "https://carrieres.societe-imaginaire.example/offres/charge-de-mission",
      "https://espace.talents-fictifs.example/talent/recommandations?jobId=J-2048&recommendationId=R-77",
      "https://boards.greenhouse.io/fictive/jobs/123",
      "https://fr.indeed.com/emplois?q=daf&vjk=abc",
    ]) {
      expect(isPostingAddress(new URL(address)), address).toBe(true);
    }
    for (const address of ["https://espace.talents-fictifs.example/talent/alertes", "https://www.example.com/jobs", "https://www.example.com/mentions-legales?ref=footer"]) {
      expect(isPostingAddress(new URL(address)), address).toBe(false);
    }
  });

  it("names the posting by its query alone when its path is a list's or an app's", () => {
    expect(postingNamedByQuery("https://espace.talents-fictifs.example/talent/recommandations?jobId=J-2048&recommendationId=R-77")).toBe(true);
    expect(postingNamedByQuery("https://www.linkedin.com/jobs/view/4100000077/?refId=abc")).toBe(false);
    expect(postingNamedByQuery("https://carrieres.societe-imaginaire.example/offres/charge-de-mission")).toBe(false);
    expect(postingNamedByQuery("pas une adresse")).toBe(false);
  });
});
