import { BUILT_IN_JOB_SITES, jobSitePatternHost } from "@jobhub/shared";
import { describe, expect, it } from "vitest";
import { DOMAIN_SOURCES, officialDomainIn, replacesDomain } from "./official-domains";

describe("the Official domain an address gives a company (ADR-0126 point 4, #1263)", () => {
  it("is its host as a logo is kept under: lower case, without its www.", () => {
    expect(officialDomainIn("https://www.Acme.fr/carrieres")).toBe("acme.fr");
    expect(officialDomainIn("https://recrutement.acme-industrie.fr")).toBe("recrutement.acme-industrie.fr");
    expect(officialDomainIn("acme.fr")).toBe("acme.fr");
  });

  it("is none on a job board or an ATS platform: the page is the company's, the domain the platform's", () => {
    for (const url of [
      "https://boards.greenhouse.io/acme",
      "https://job-boards.eu.greenhouse.io/acme",
      "https://jobs.lever.co/acme",
      "https://jobs.ashbyhq.com/acme",
      "https://www.welcometothejungle.com/fr/companies/acme",
      "https://acme.teamtailor.com/jobs",
      "https://acme.wd3.myworkdayjobs.com/fr-FR/careers",
      "https://jobs.workable.com/company/xyz/jobs-at-acme",
      "https://apply.workable.com/acme",
      "https://acme.recruitee.com",
      "https://www.linkedin.com/company/acme",
      "https://fr.indeed.com/cmp/Acme",
      "https://www.francetravail.fr/",
      "https://candidat.francetravail.fr/offres/recherche/detail/123",
      "https://www.apec.fr/recruteur/acme",
      "https://acme.jobs.personio.de",
      "https://acme.bamboohr.com/careers",
      "https://careers.smartrecruiters.com/Acme",
    ])
      expect(officialDomainIn(url), url).toBeNull();
  });

  it("counts every built-in Job Site of the extension as a job board", () => {
    for (const pattern of BUILT_IN_JOB_SITES) {
      const host = jobSitePatternHost(pattern).replace(/^\*\./, "acme.");
      expect(officialDomainIn(`https://${host}/`), pattern).toBeNull();
    }
  });

  it("is none for what can have no logo: an IP address, a sending platform, Jobbbox, not an address", () => {
    for (const url of ["https://192.168.1.10/", "https://em12.sendgrid.net", "https://app.jobbbox.fr", "pas un site", ""]) expect(officialDomainIn(url), url).toBeNull();
  });
});

describe("which source's domain a company keeps", () => {
  it("is the most reliable: an Administrator's, then its dossier's website, its Careers site, a job board's feed", () => {
    expect(DOMAIN_SOURCES).toEqual(["feed", "careers_site", "dossier", "admin"]);
    expect(replacesDomain(null, "feed")).toBe(true);
    expect(replacesDomain("feed", "careers_site")).toBe(true);
    expect(replacesDomain("careers_site", "dossier")).toBe(true);
    expect(replacesDomain("dossier", "admin")).toBe(true);
    expect(replacesDomain("admin", "dossier")).toBe(false);
    expect(replacesDomain("dossier", "careers_site")).toBe(false);
    expect(replacesDomain("careers_site", "feed")).toBe(false);
  });

  it("takes the newer word of the same source", () => {
    for (const source of DOMAIN_SOURCES) expect(replacesDomain(source, source), source).toBe(true);
  });
});
