/**
 * A company's Official domain (ADR-0126 point 4, #1263): the domain its Entity Logo is read from, never guessed from its
 * name. Kept on the shared `company` (ADR-0122) with the source that gave it.
 *
 *   officialDomainIn("https://www.acme.fr/carrieres");  // "acme.fr"
 *   officialDomainIn("https://jobs.lever.co/acme");     // null: a job board's or an ATS's domain, not the company's
 *   replacesDomain("feed", "dossier");                  // true: the more reliable source wins
 *
 *   const domains = createOfficialDomains(database, { enqueue: enqueueEntityLogo });
 *   await domains.keep("siren:552100554", "https://www.acme.fr", "dossier"); // "acme.fr" when it became the company's
 *   await domains.of("name:acme industrie");            // { domain, source }, its merge into its SIREN followed; or null
 *   await domains.setByAdministrator("siren:552100554", "acme-group.com"); // { ok, before, after }: an Administrator's word
 *   await domains.setByAdministrator("siren:552100554", null);             // « Aucun logo »: none, its Monogram stays
 *
 * The sources, most reliable first: an Administrator (`admin`), the website of its shared Company Dossier (`dossier`),
 * its Careers site when on its own domain (`careers_site`), the company URL a job board's feed gives for one of its Job
 * Offers (`feed`). A source replaces a domain from a less reliable one, or its own earlier word. An Administrator's word
 * may be « Aucun logo » (#1264): no domain, source `admin`, which no other source replaces, so the company shows its
 * Monogram everywhere, its feed's domain no longer read for its Job Offers. A name key keeps it under the SIREN it was
 * merged into; merged, a name's domain (or its « Aucun logo ») goes to its SIREN when more reliable than the SIREN's.
 * Each domain that becomes a company's has its logo queued (`enqueue`), never when one is read. Nothing here names a
 * Candidate: the domain is the company's, in no Data export.
 */
import type { Pool, PoolClient } from "pg";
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

/** SQL: the rank of the source in `column` (1 for `feed` … 4 for `admin`), null for none. */
export const domainRankSql = (column: string) => `array_position(ARRAY[${DOMAIN_SOURCES.map((source) => `'${source}'`).join(", ")}]::text[], ${column})`;

/** SQL over `company c` and the company it was merged into, `m`: the word on its domain that stands, the SIREN's first. */
const standing = (column: "domain" | "domain_source") => `CASE WHEN m.domain_source IS NOT NULL THEN m.${column} ELSE c.${column} END`;

/** SQL: the Official domain of the company `keyColumn` names, its merge into its SIREN followed; null when none. */
export const companyDomainSql = (keyColumn: string) =>
  `(SELECT ${standing("domain")} FROM company c LEFT JOIN company m ON m.company_key = c.merged_into WHERE c.company_key = ${keyColumn})`;

/**
 * SQL: the source of the word on the domain of the company `keyColumn` names, its merge followed; null when no source
 * gave one. With a source, the company's domain stands, even none (an Administrator's « Aucun logo », #1264).
 */
export const companyDomainSourceSql = (keyColumn: string) =>
  `(SELECT ${standing("domain_source")} FROM company c LEFT JOIN company m ON m.company_key = c.merged_into WHERE c.company_key = ${keyColumn})`;

/**
 * SQL for a merge (./companies): the company `$1` names goes into `$2`, its domain (or an Administrator's « Aucun logo »)
 * with it when `$2` has none or a less reliable one.
 */
export const MERGE_DOMAIN_SQL = `
  UPDATE company t SET domain = f.domain, domain_source = f.domain_source
    FROM company f
   WHERE t.company_key = $2 AND f.company_key = $1 AND f.domain_source IS NOT NULL
     AND (t.domain_source IS NULL OR ${domainRankSql("f.domain_source")} > ${domainRankSql("t.domain_source")})`;

type Queryable = Pick<Pool | PoolClient, "query">;

/** A company's word on its domain as kept: the domain (none: « Aucun logo » from an Administrator, or nothing yet) and its source. */
export interface DomainWord {
  domain: string | null;
  source: DomainSource | null;
}

/** What an Administrator's word did: the word before and after; refused (`invalid`) for what is no company's domain. */
export type AdministratorDomainResult = { ok: true; before: DomainWord; after: DomainWord & { source: "admin" } } | { ok: false; error: "invalid" };

export interface OfficialDomains {
  /**
   * Keeps the domain `url` gives as the company's (its merge into its SIREN followed), from `source`, unless a more
   * reliable source gave it one: the domain when it became the company's (its logo then queued), else null (the same
   * domain, a less reliable source, or none on a job board or an ATS).
   */
  keep(companyKey: string, url: string, source: DomainSource, within?: Queryable): Promise<string | null>;
  /** The company's Official domain and its source, its merge into its SIREN followed; null when it has none. */
  of(companyKey: string): Promise<{ domain: string; source: DomainSource } | null>;
  /** Queues the logo of the domain `url` gives when it is no company's (a Job Offer's own, #1263): the domain, or null. */
  queueLogo(url: string): Promise<string | null>;
  /**
   * An Administrator's word on the company's domain (#1264), kept under its SIREN when merged: `url`'s domain, its logo
   * queued again (fetched now, however recent the last fetch); or, `url` null, « Aucun logo »: none, the company's
   * Monogram shown. Source `admin`, which no other source replaces. Refused (`invalid`), and nothing changed, for what
   * is no company's domain: a job board's, an ATS's, not an address.
   */
  setByAdministrator(companyKey: string, url: string | null, within?: Queryable): Promise<AdministratorDomainResult>;
}

export interface OfficialDomainsOptions {
  /**
   * Queues the fetch of a domain's logo (enqueueEntityLogo); `again`: even when one was fetched lately (an
   * Administrator's correction). Default: nothing queued. Its failure is logged, never thrown.
   */
  enqueue?: (domain: string, options?: { again?: boolean }) => Promise<unknown>;
  log?: (line: string) => void;
}

export function createOfficialDomains(database: Queryable, options: OfficialDomainsOptions = {}): OfficialDomains {
  const log = options.log ?? ((line) => console.warn(line));

  const queue = (domain: string, again = false) => (options.enqueue?.(domain, again ? { again } : undefined) ?? Promise.resolve()).catch((error: unknown) => log(`[official-domains] logo of ${domain} not queued: ${String(error)}`));

  async function canonical(key: string, within: Queryable): Promise<string> {
    const { rows } = await within.query<{ merged_into: string | null }>("SELECT merged_into FROM company WHERE company_key = $1", [key]);
    return rows[0]?.merged_into ?? key;
  }

  return {
    async keep(companyKey, url, source, within = database) {
      const domain = officialDomainIn(url);
      if (!domain) return null;
      const key = await canonical(companyKey, within);
      const { rows } = await within.query<{ domain: string | null; domain_source: DomainSource | null }>("SELECT domain, domain_source FROM company WHERE company_key = $1", [key]);
      const kept = rows[0];
      if (kept?.domain_source && !replacesDomain(kept.domain_source, source)) return null;
      // Written only if no more reliable source wrote one meanwhile.
      const { rowCount } = await within.query(
        `INSERT INTO company (company_key, siren, domain, domain_source, updated_at) VALUES ($1, $2, $3, $4, now())
         ON CONFLICT (company_key) DO UPDATE SET domain = EXCLUDED.domain, domain_source = EXCLUDED.domain_source, updated_at = now()
           WHERE company.domain_source IS NULL OR ${domainRankSql("company.domain_source")} <= ${domainRankSql("EXCLUDED.domain_source")}`,
        [key, /^siren:(\d{9})$/.exec(key)?.[1] ?? null, domain, source],
      );
      if (!rowCount || kept?.domain === domain) return null;
      await queue(domain);
      return domain;
    },

    async queueLogo(url) {
      const domain = officialDomainIn(url);
      if (domain) await queue(domain);
      return domain;
    },

    async of(companyKey) {
      const { rows } = await database.query<{ domain: string; domain_source: DomainSource }>(
        `SELECT ${standing("domain")} AS domain, ${standing("domain_source")} AS domain_source
           FROM company c LEFT JOIN company m ON m.company_key = c.merged_into
          WHERE c.company_key = $1 AND ${standing("domain")} IS NOT NULL`,
        [companyKey],
      );
      return rows[0] ? { domain: rows[0].domain, source: rows[0].domain_source } : null;
    },

    async setByAdministrator(companyKey, url, within = database) {
      const domain = url === null ? null : officialDomainIn(url);
      if (url !== null && !domain) return { ok: false, error: "invalid" };
      const key = await canonical(companyKey, within);
      const { rows } = await within.query<{ domain: string | null; domain_source: DomainSource | null }>("SELECT domain, domain_source FROM company WHERE company_key = $1 FOR UPDATE", [key]);
      const before: DomainWord = { domain: rows[0]?.domain ?? null, source: rows[0]?.domain_source ?? null };
      await within.query(
        `INSERT INTO company (company_key, siren, domain, domain_source, updated_at) VALUES ($1, $2, $3, 'admin', now())
         ON CONFLICT (company_key) DO UPDATE SET domain = EXCLUDED.domain, domain_source = 'admin', updated_at = now()`,
        [key, /^siren:(\d{9})$/.exec(key)?.[1] ?? null, domain],
      );
      if (domain) await queue(domain, true);
      return { ok: true, before, after: { domain, source: "admin" } };
    },
  };
}
