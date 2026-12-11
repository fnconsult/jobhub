import { describe, expect, it } from "vitest";
import { isForbiddenSite, isWorkdayAddress, jobDiscoveryDomain, jobSitePattern, jobSitePatternDomain, WORKDAY_SITE_TERMS, WORKDAY_SITES } from "./search-sites";

describe("a Job discovery site's domain", () => {
  it.each([
    ["apec.fr", "apec.fr"],
    [" WWW.Apec.fr ", "apec.fr"],
    ["https://www.cadremploi.fr/emploi/liste_offres?x=1", "cadremploi.fr"],
    ["candidat.francetravail.fr", "candidat.francetravail.fr"],
    ["jobs.example.co.uk.", "jobs.example.co.uk"],
  ])("reads %j as %s", (input, domain) => {
    expect(jobDiscoveryDomain(input)).toBe(domain);
  });

  it.each(["", "apec", "*.apec.fr", "apec.fr/emploi", "https://apec.fr:8443/", "ftp://apec.fr", "-apec.fr", "apec..fr", "127.0.0.1", `${"a".repeat(250)}.fr`, 3])(
    "refuses %j",
    (input) => {
      expect(jobDiscoveryDomain(input)).toBeNull();
    },
  );
});

describe("a forbidden site", () => {
  it("covers its subdomains and its www. address, never a domain merely ending the same way", () => {
    expect(isForbiddenSite("fr.linkedin.com")).toBe(true);
    expect(isForbiddenSite("www.indeed.fr")).toBe(true);
    expect(isForbiddenSite("notlinkedin.com")).toBe(false);
  });
});

describe("a Workday address (ADR-0143, #1322): never read, recognised without any request", () => {
  it.each([
    "https://exemple-industrie.wd3.myworkdayjobs.com/fr-FR/careers",
    "https://exemple-industrie.wd3.myworkdayjobs.com/fr-FR/careers/job/Lyon/Directeur-financier_R-01234",
    "https://exemple-industrie.wd3.myworkdayjobs.com/wday/cxs/exemple-industrie/careers/jobs",
    "https://www.myworkdayjobs.com/",
    "https://www.workday.com/en-us/legal/site-terms.html",
    "https://wd3.myworkday.workday.com/exemple/d/home.htmld",
    "HTTPS://Exemple.WD5.MyWorkdayJobs.com/careers",
    "exemple.wd3.myworkdayjobs.com",
  ])("recognises %s", (address) => {
    expect(isWorkdayAddress(address)).toBe(true);
  });

  it.each([
    "https://www.exemple-industrie.test/carrieres",
    "https://job-boards.greenhouse.io/exemple-industrie",
    "https://notworkday.com/",
    "https://myworkdayjobs.com.exemple.test/careers",
    "https://www.exemple.test/?next=https://exemple.wd3.myworkdayjobs.com/careers",
    "not an address",
    "",
  ])("leaves %j alone", (address) => {
    expect(isWorkdayAddress(address)).toBe(false);
  });

  it("names Workday's sites and the terms that keep them unread", () => {
    expect(WORKDAY_SITES).toEqual(["myworkdayjobs.com", "workday.com"]);
    expect(WORKDAY_SITE_TERMS).toEqual({ url: "https://www.workday.com/en-us/legal/site-terms.html", lastUpdated: "2026-08-13" });
  });
});

describe("a Job Site's match pattern", () => {
  it.each([
    ["https://*.gestmax.fr/*", "https://*.gestmax.fr/*"],
    ["*.Gestmax.fr", "https://*.gestmax.fr/*"],
    ["www.apec.fr", "https://www.apec.fr/*"],
    ["https://jobs.example.fr/offres/*", "https://jobs.example.fr/offres/*"],
  ])("reads %j as %s", (input, pattern) => {
    expect(jobSitePattern(input)).toBe(pattern);
  });

  it.each(["https://*/*", "*://example.fr/*", "<all_urls>", "http://example.fr/*", "https://exa*mple.fr/*", "https://example.fr:443/*", "https://example.fr/ *", "https://localhost/*", null])(
    "refuses %j",
    (input) => {
      expect(jobSitePattern(input)).toBeNull();
    },
  );
});

describe("the site a Job Site's match pattern names, for its logo (#1269)", () => {
  it.each([
    ["https://*.linkedin.com/*", "linkedin.com"],
    ["https://www.apec.fr/*", "www.apec.fr"],
    ["https://jobs.lever.co/*", "jobs.lever.co"],
    ["https://job-boards.eu.greenhouse.io/*", "job-boards.eu.greenhouse.io"],
  ])("reads %s as %s", (pattern, domain) => {
    expect(jobSitePatternDomain(pattern)).toBe(domain);
  });

  it("is empty for what is no pattern", () => {
    expect(jobSitePatternDomain("<all_urls>")).toBe("");
  });
});
