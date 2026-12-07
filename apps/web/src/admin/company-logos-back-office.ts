/**
 * Activité › Entreprises (#1264, ADR-0126 point 4): the companies Jobbbox knows, each with its Official domain, where it
 * came from and its logo (read on its site or, as a fallback, from Logo.dev, #1277), and an Administrator's correction of it, each recorded in the Back Office Audit (« Logos des
 * entreprises »).
 *
 *   const companies = createCompanyLogosBackOffice(database, { backOffice, logos });
 *   await companies.list({ name: "acme" });                       // ListedCompany[], by name, an alias merged into its SIREN left out
 *   await companies.company("name:acme industrie");               // its sheet, its merge into its SIREN followed; or null
 *   await companies.correctDomain(actor, key, "acme-group.fr");   // « Modifier le domaine »: source admin, logo queued again
 *   await companies.refetch(actor, key);                          // « Récupérer à nouveau »: its logo's fetch queued again
 *   await companies.noLogo(actor, key);                           // « Aucun logo »: no domain, its Monogram shown everywhere
 *
 * A correction and its entry share one transaction (`record`). An entry is targeted by the company's name and key and
 * holds its domain and source before and after: a company is no one's, so no Candidate is ever named. A refused
 * correction (no company's domain, an unknown company) records nothing.
 */
import type { Pool } from "pg";
import { createOfficialDomains, type DomainSource } from "../company-dossiers/official-domains";
import type { EnqueueOutcome, EntityLogos, LogoSource } from "../entity-logos";
import type { BackOffice, BackOfficeActor } from "./back-office";

/** How many companies the list shows at most: a name narrows it. */
export const LIST_LIMIT = 200;

/** The longest domain an Administrator may type (a DNS name's limit). */
const MAX_DOMAIN_LENGTH = 253;

/** What the logo store holds for a domain: a logo (`ok`), nothing usable (`none`), a fetch under way (`pending`); null: never asked. */
export type LogoStatus = "ok" | "none" | "pending";

/** A company as listed: its key, name, SIREN, Official domain and source, and its logo's status (null without a domain, or never fetched). */
export interface ListedCompany {
  key: string;
  name: string | null;
  siren: string | null;
  domain: string | null;
  /** `admin` with no domain: an Administrator's « Aucun logo ». */
  source: DomainSource | null;
  logo: LogoStatus | null;
}

/** One company's sheet: as listed, with what its logo's last fetch gave. */
export interface CompanySheet extends Omit<ListedCompany, "logo"> {
  /** Null without a domain, or before its first fetch was asked. `source`: its site or Logo.dev (#1277); null while none is kept. */
  logo: { status: LogoStatus; source: LogoSource | null; sourceUrl: string | null; fetchedAt: Date | null; failedAt: Date | null } | null;
}

export type CompanyCorrection<T extends object = object> = ({ ok: true } & T) | { ok: false; error: "invalid" | "not_found" };

export interface CompanyLogosBackOffice {
  /** The companies, by name (an alias merged into its SIREN left out), those whose name, key or domain holds `name`; LIST_LIMIT at most. */
  list(filter?: { name?: string }): Promise<ListedCompany[]>;
  /** The company `key` names, its merge into its SIREN followed; null when unknown. */
  company(key: string): Promise<CompanySheet | null>;
  /** « Modifier le domaine »: `input`'s domain becomes the company's, source `admin`, its logo queued again. */
  correctDomain(actor: BackOfficeActor, key: string, input: unknown): Promise<CompanyCorrection<{ domain: string }>>;
  /** « Aucun logo »: the company keeps no domain, source `admin`; its Monogram shows wherever it is named. */
  noLogo(actor: BackOfficeActor, key: string): Promise<CompanyCorrection>;
  /** « Récupérer à nouveau »: its domain's logo fetched again, however recent the last fetch; `not_due` while one is queued. */
  refetch(actor: BackOfficeActor, key: string): Promise<{ ok: true; outcome: EnqueueOutcome } | { ok: false; error: "not_found" | "no_domain" }>;
}

export interface CompanyLogosBackOfficeDeps {
  backOffice: Pick<BackOffice, "record">;
  /** The logo store's queue (getEntityLogos()). */
  logos: Pick<EntityLogos, "enqueue">;
}

interface CompanyRow {
  company_key: string;
  name: string | null;
  siren: string | null;
  domain: string | null;
  domain_source: DomainSource | null;
  status: LogoStatus | null;
  logo_source: LogoSource | null;
  source_url: string | null;
  fetched_at: Date | null;
  failed_at: Date | null;
}

/** The companies with their logo's row: never an alias merged into its SIREN. */
const COMPANIES = `
  SELECT c.company_key, c.name, c.siren, c.domain, c.domain_source, l.status, l.source AS logo_source, l.source_url, l.fetched_at, l.failed_at
    FROM company c LEFT JOIN entity_logo l ON l.domain = c.domain
   WHERE c.merged_into IS NULL`;

const listed = (row: CompanyRow): ListedCompany => ({ key: row.company_key, name: row.name, siren: row.siren, domain: row.domain, source: row.domain_source, logo: row.domain ? row.status : null });

/** How the Back Office Audit names a company: its name and its key, or its key alone. */
const targetOf = (company: Pick<ListedCompany, "key" | "name">) => (company.name ? `${company.name} (${company.key})` : company.key);

export function createCompanyLogosBackOffice(database: Pool, { backOffice, logos }: CompanyLogosBackOfficeDeps): CompanyLogosBackOffice {
  const officialDomains = createOfficialDomains(database, { enqueue: (domain, options) => logos.enqueue(domain, options) });

  async function company(key: string): Promise<CompanySheet | null> {
    const { rows } = await database.query<CompanyRow>(`${COMPANIES} AND c.company_key = COALESCE((SELECT merged_into FROM company WHERE company_key = $1), $1)`, [key]);
    const row = rows[0];
    if (!row) return null;
    return {
      ...listed(row),
      logo: row.domain && row.status ? { status: row.status, source: row.logo_source, sourceUrl: row.source_url, fetchedAt: row.fetched_at, failedAt: row.failed_at } : null,
    };
  }

  /** Records the Administrator's word `url` (null: « Aucun logo ») on the company, with its entry. */
  async function setDomain(actor: BackOfficeActor, key: string, url: string | null): Promise<CompanyCorrection<{ domain: string | null }>> {
    const known = await company(key);
    if (!known) return { ok: false, error: "not_found" };
    const set = await backOffice.record(
      actor,
      (within) => officialDomains.setByAdministrator(known.key, url, within),
      (result) => (result.ok ? { section: "company_logos", target: targetOf(known), action: "updated", before: { ...result.before }, after: { ...result.after } } : null),
    );
    return set.ok ? { ok: true, domain: set.after.domain } : set;
  }

  return {
    async list({ name } = {}) {
      const query = name?.trim().toLowerCase();
      const { rows } = await database.query<CompanyRow>(
        `${COMPANIES} AND ($1::text IS NULL OR lower(coalesce(c.name, '')) LIKE '%' || $1 || '%' OR c.company_key LIKE '%' || $1 || '%' OR coalesce(c.domain, '') LIKE '%' || $1 || '%')
         ORDER BY lower(coalesce(c.name, c.company_key)), c.company_key LIMIT $2`,
        [query || null, LIST_LIMIT],
      );
      return rows.map(listed);
    },

    company,

    async correctDomain(actor, key, input) {
      const typed = typeof input === "string" ? input.trim() : "";
      if (!typed || typed.length > MAX_DOMAIN_LENGTH) return { ok: false, error: "invalid" };
      const set = await setDomain(actor, key, typed);
      return set.ok ? { ok: true, domain: set.domain! } : set;
    },

    async noLogo(actor, key) {
      const set = await setDomain(actor, key, null);
      return set.ok ? { ok: true } : set;
    },

    async refetch(actor, key) {
      const known = await company(key);
      if (!known) return { ok: false, error: "not_found" };
      const { domain } = known;
      if (!domain) return { ok: false, error: "no_domain" };
      const outcome = await backOffice.record(
        actor,
        () => logos.enqueue(domain, { again: true }),
        (queued) => (queued === "queued" ? { section: "company_logos", target: targetOf(known), action: "fetched_again", before: null, after: { domain } } : null),
      );
      return { ok: true, outcome };
    },
  };
}
