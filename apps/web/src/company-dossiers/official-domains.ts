/**
 * A company's Official domain (ADR-0126 point 4, #1263): the domain its Entity Logo is read from, never guessed from its
 * name. Kept on the shared `company` (ADR-0122) with the source that gave it.
 *
 *   officialDomainIn("https://www.acme.fr/carrieres");  // "acme.fr"
 *   officialDomainIn("https://jobs.lever.co/acme");     // null: a job board's or an ATS's domain, not the company's
 *   replacesDomain("feed", "dossier");                  // true: the more reliable source wins
 *
 * The sources, most reliable first: an Administrator (`admin`), the website of its shared Company Dossier (`dossier`),
 * its Careers site when on its own domain (`careers_site`), the company URL a job board's feed gives for one of its Job
 * Offers (`feed`). A source replaces a domain from a less reliable one, or its own earlier word.
 */
import { logoDomain } from "../entity-logos/domain";

/** Where a company's Official domain came from, least reliable first. */
export const DOMAIN_SOURCES = ["feed", "careers_site", "dossier", "admin"] as const;
export type DomainSource = (typeof DOMAIN_SOURCES)[number];

/**
 * Job boards and ATS platforms: a page there is a company's, its domain the platform's. It covers every built-in Job
 * Site of the extension (BUILT_IN_JOB_SITES, a test keeps it so) and the ATS platforms a Careers site is often on.
 */
const JOB_BOARDS = [
  // Job boards
  "linkedin.com",
  "indeed.com",
  "indeed.fr",
  "indeed.co.uk",
  "indeed.de",
  "welcometothejungle.com",
  "welcomekit.co",
  "apec.fr",
  "francetravail.fr",
  "pole-emploi.fr",
  "hellowork.com",
  "cadremploi.fr",
  "glassdoor.fr",
  "glassdoor.com",
  "glassdoor.co.uk",
  "glassdoor.de",
  "glassdoor.be",
  "glassdoor.ch",
  "monster.fr",
  "jobteaser.com",
  "meteojob.com",
  // ATS platforms
  "greenhouse.io",
  "lever.co",
  "ashbyhq.com",
  "teamtailor.com",
  "smartrecruiters.com",
  "myworkdayjobs.com",
  "workday.com",
  "workable.com",
  "recruitee.com",
  "gestmax.fr",
  "personio.de",
  "personio.com",
  "bamboohr.com",
  "jobvite.com",
  "icims.com",
  "taleo.net",
  "successfactors.com",
  "successfactors.eu",
  "breezy.hr",
  "applytojob.com",
  "flatchr.io",
  "jobaffinity.fr",
  "talent-soft.com",
  "digitalrecruiters.com",
  "werecruit.io",
];

const isOn = (domain: string, site: string) => domain === site || domain.endsWith(`.${site}`);

/** The Official domain `url` (an address, or a host) gives a company: none on a job board or an ATS, or for a domain with no logo. */
export function officialDomainIn(url: string): string | null {
  const domain = logoDomain(url);
  return domain && !JOB_BOARDS.some((site) => isOn(domain, site)) ? domain : null;
}

const rank = (source: DomainSource) => DOMAIN_SOURCES.indexOf(source);

/** Whether a domain from `next` replaces one kept from `kept` (none: nothing kept): the same source or a more reliable one. */
export function replacesDomain(kept: DomainSource | null, next: DomainSource): boolean {
  return kept === null || rank(next) >= rank(kept);
}
