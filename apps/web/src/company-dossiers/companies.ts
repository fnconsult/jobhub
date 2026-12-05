/**
 * Companies and their shared Company Dossier (ADR-0122, #1218): one dossier per company, shared by every Candidate,
 * kept by its company key and never by Application. Internal to ./index, which keeps every rule about building one.
 *
 *   const companies = createCompanyStore(database);
 *   await companies.canonical("name:acme industrie");      // "siren:552100554" once merged into it, else itself
 *   await companies.dossierOf("siren:552100554");          // its shared dossier as kept, or null
 *   await companies.startBuild(key, at) / endBuild(key, at) // one build at a time per company
 *   await companies.keep(client, key, { siren, name }, dossier, provenance, builtAt) // kept unless a newer one is
 *   await companies.merge("name:acme industrie", "siren:552100554") // the name's dossier and links follow the SIREN
 *
 * A company is known by `siren:<SIREN>` when the company register gives it, else by `name:<nameKey>`. A `name:` key is
 * merged into its `siren:` key once the SIREN is known: it stays as an alias (`merged_into`), its dossier is moved there
 * unless the SIREN's is newer (the newer wins), and the Applications linked to it follow. Nothing here names a Candidate:
 * no id, no offer read, no Plan.
 */
import { provenanceLink, type Provenance } from "@jobhub/shared";
import type { Pool, PoolClient } from "pg";
import { inTransaction } from "../database/pool";
import { nameKey, sirenIn } from "./company-names";
import { DOMAIN_SOURCES, MERGE_DOMAIN_SQL } from "./official-domains";

/** How long a build may hold its company before another may start one (a build that crashed never releases it). */
const BUILD_HOLD_MINUTES = 10;

/** A shared dossier as kept: its jsonb (as an Application's used to be), its Provenance (register and web only) and when it was built. */
export interface SharedDossierRow {
  dossier: Record<string, unknown> & { source: string };
  provenance: unknown;
  builtAt: Date;
}

type Queryable = Pick<Pool | PoolClient, "query">;

/** The key a company is known by across Candidates: its SIREN when known (from a SIREN or a SIRET), else its compared name. */
export function companyKeyOf(company: { siret?: string | null; siren?: string | null; name: string }): string {
  const siren = company.siren ?? company.siret?.slice(0, 9);
  if (siren && /^\d{9}$/.test(siren)) return `siren:${siren}`;
  return `name:${nameKey(company.name)}`;
}

/** The key of the company an employer's name (or a SIREN typed as one) stands for; null when nothing in it tells a company. */
export function employerKeyOf(employer: string): string | null {
  const siren = sirenIn(employer);
  if (siren) return `siren:${siren}`;
  const key = nameKey(employer);
  return key ? `name:${key}` : null;
}

/**
 * SQL joining the shared dossier (as `alias`, its company as `alias_company`) of the company `keyColumn` names, through
 * its merge into its SIREN: for the reads that list many at once (the Data export, an Application's employer's website).
 */
export const sharedDossierJoin = (keyColumn: string, alias: string) =>
  `LEFT JOIN company ${alias}_company ON ${alias}_company.company_key = ${keyColumn}
   LEFT JOIN company_dossier_shared ${alias} ON ${alias}.company_key = COALESCE(${alias}_company.merged_into, ${keyColumn})`;

/** The SIREN a company key holds, if it is one. */
export const sirenOfKey = (key: string): string | null => /^siren:(\d{9})$/.exec(key)?.[1] ?? null;

export function createCompanyStore(database: Pool) {
  async function canonical(key: string, within: Queryable = database): Promise<string> {
    const { rows } = await within.query<{ merged_into: string | null }>(`SELECT merged_into FROM company WHERE company_key = $1`, [key]);
    return rows[0]?.merged_into ?? key;
  }

  /** Makes sure the company exists, with its SIREN and the name it is known by. */
  async function ensure(within: Queryable, key: string, name: string | null) {
    await within.query(
      `INSERT INTO company (company_key, siren, name, updated_at) VALUES ($1, $2, $3, now())
       ON CONFLICT (company_key) DO UPDATE SET name = COALESCE(EXCLUDED.name, company.name), updated_at = now()`,
      [key, sirenOfKey(key), name],
    );
  }

  return {
    canonical,

    async dossierOf(key: string): Promise<SharedDossierRow | null> {
      const { rows } = await database.query<{ dossier: SharedDossierRow["dossier"]; provenance: unknown; built_at: Date }>(
        `SELECT dossier, provenance, built_at FROM company_dossier_shared WHERE company_key = $1`,
        [key],
      );
      return rows[0] ? { dossier: rows[0].dossier, provenance: rows[0].provenance, builtAt: rows[0].built_at } : null;
    },

    /** Whether a build of the company is running (started less than BUILD_HOLD_MINUTES ago). */
    async building(key: string, at: Date): Promise<boolean> {
      const { rows } = await database.query(
        `SELECT 1 FROM company_dossier_build WHERE company_key = $1 AND started_at > $2::timestamptz - make_interval(mins => $3)`,
        [key, at, BUILD_HOLD_MINUTES],
      );
      return rows.length > 0;
    },

    /** Holds the company for a build starting `at`: false when another build holds it. */
    async startBuild(key: string, at: Date): Promise<boolean> {
      const { rows } = await database.query(
        `INSERT INTO company_dossier_build (company_key, started_at) VALUES ($1, $2)
         ON CONFLICT (company_key) DO UPDATE SET started_at = EXCLUDED.started_at
           WHERE company_dossier_build.started_at <= EXCLUDED.started_at - make_interval(mins => $3)
         RETURNING company_key`,
        [key, at, BUILD_HOLD_MINUTES],
      );
      return rows.length > 0;
    },

    async endBuild(key: string, at: Date): Promise<void> {
      await database.query(`DELETE FROM company_dossier_build WHERE company_key = $1 AND started_at = $2`, [key, at]);
    },

    /** Keeps `dossier` as the company's, unless the one kept is newer; true when it was kept. */
    async keep(within: Queryable, key: string, name: string, dossier: SharedDossierRow["dossier"], provenance: Provenance | null, builtAt: Date): Promise<boolean> {
      await ensure(within, key, name);
      const { rows } = await within.query(
        `INSERT INTO company_dossier_shared (company_key, dossier, provenance, built_at) VALUES ($1, $2, $3, $4)
         ON CONFLICT (company_key) DO UPDATE SET dossier = EXCLUDED.dossier, provenance = EXCLUDED.provenance, built_at = EXCLUDED.built_at
           WHERE company_dossier_shared.built_at <= EXCLUDED.built_at
         RETURNING company_key`,
        [key, JSON.stringify(dossier), provenance ? JSON.stringify(provenance) : null, builtAt],
      );
      return rows.length > 0;
    },

    /**
     * Merges the company known by name `from` into `to`, its SIREN: `from` stays as an alias of it; its dossier is
     * moved there unless the one kept there is newer; the Applications linked to it follow. Nothing when they are one.
     */
    async merge(from: string, to: string, within?: PoolClient): Promise<void> {
      if (from === to || !from.startsWith("name:")) return;
      const run = async (client: Queryable) => {
        await ensure(client, to, null);
        await client.query(
          `INSERT INTO company (company_key, siren, name, merged_into, updated_at) VALUES ($1, NULL, NULL, $2, now())
           ON CONFLICT (company_key) DO UPDATE SET merged_into = EXCLUDED.merged_into, updated_at = now()`,
          [from, to],
        );
        await client.query(`UPDATE company SET merged_into = $2, updated_at = now() WHERE merged_into = $1`, [from, to]);
        // Its Official domain follows when more reliable than the SIREN's (#1263).
        await client.query(MERGE_DOMAIN_SQL, [from, to]);
        await client.query(
          `INSERT INTO company_dossier_shared (company_key, dossier, provenance, built_at)
             SELECT $2, dossier, provenance, built_at FROM company_dossier_shared WHERE company_key = $1
           ON CONFLICT (company_key) DO UPDATE SET dossier = EXCLUDED.dossier, provenance = EXCLUDED.provenance, built_at = EXCLUDED.built_at
             WHERE company_dossier_shared.built_at < EXCLUDED.built_at`,
          [from, to],
        );
        await client.query(`DELETE FROM company_dossier_shared WHERE company_key = $1`, [from]);
        await client.query(`UPDATE company_dossier SET company_key = $2 WHERE company_key = $1`, [from, to]);
        await mergeContacts(client, from, to);
      };
      if (within) await run(within);
      else await inTransaction(database, run);
    },
  };
}

export type CompanyStore = ReturnType<typeof createCompanyStore>;

/**
 * The Enriched Contacts kept by the company `from` follow it into `to` (ADR-0122, #1219), when their tables exist (they
 * are migrated after the companies'): a person found under both keys keeps the row of `to`, with the newer details of
 * the two, the Candidates' links of `from` joining it with their notes and their own copies (each keeps the newer of theirs).
 */
async function mergeContacts(client: Queryable, from: string, to: string): Promise<void> {
  const { rows } = await client.query<{ present: boolean }>(`SELECT to_regclass('company_contact') IS NOT NULL AS present`);
  if (!rows[0]?.present) return;
  // The newer details win; the person was last reached at the later of the two.
  await client.query(
    `UPDATE company_contact t SET
       name = CASE WHEN f.retrieved_at > COALESCE(t.retrieved_at, '-infinity') THEN f.name ELSE t.name END,
       job_title = CASE WHEN f.retrieved_at > COALESCE(t.retrieved_at, '-infinity') THEN f.job_title ELSE t.job_title END,
       emails = CASE WHEN f.retrieved_at > COALESCE(t.retrieved_at, '-infinity') THEN f.emails ELSE t.emails END,
       phones = CASE WHEN f.retrieved_at > COALESCE(t.retrieved_at, '-infinity') THEN f.phones ELSE t.phones END,
       retrieved_at = GREATEST(f.retrieved_at, t.retrieved_at),
       last_reached_at = GREATEST(f.last_reached_at, t.last_reached_at)
     FROM company_contact f
     WHERE f.company_key = $1 AND t.company_key = $2 AND t.provider = f.provider AND t.provider_person_id = f.provider_person_id`,
    [from, to],
  );
  await client.query(
    `INSERT INTO candidate_contact (candidate_id, company_contact_id, found_at, revealed_at, shown_at, note,
                                   found_name, found_job_title, name, job_title, emails, phones, retrieved_at)
       SELECT l.candidate_id, t.id, l.found_at, l.revealed_at, l.shown_at, l.note,
              l.found_name, l.found_job_title, l.name, l.job_title, l.emails, l.phones, l.retrieved_at
         FROM candidate_contact l
         JOIN company_contact f ON f.id = l.company_contact_id AND f.company_key = $1
         JOIN company_contact t ON t.company_key = $2 AND t.provider = f.provider AND t.provider_person_id = f.provider_person_id
     ON CONFLICT (candidate_id, company_contact_id) DO UPDATE SET
       found_name = CASE WHEN EXCLUDED.found_at > candidate_contact.found_at THEN EXCLUDED.found_name ELSE candidate_contact.found_name END,
       found_job_title = CASE WHEN EXCLUDED.found_at > candidate_contact.found_at THEN EXCLUDED.found_job_title ELSE candidate_contact.found_job_title END,
       found_at = LEAST(candidate_contact.found_at, EXCLUDED.found_at),
       revealed_at = GREATEST(candidate_contact.revealed_at, EXCLUDED.revealed_at),
       shown_at = GREATEST(candidate_contact.shown_at, EXCLUDED.shown_at),
       note = COALESCE(candidate_contact.note, EXCLUDED.note),
       name = CASE WHEN EXCLUDED.retrieved_at > COALESCE(candidate_contact.retrieved_at, '-infinity') THEN EXCLUDED.name ELSE candidate_contact.name END,
       job_title = CASE WHEN EXCLUDED.retrieved_at > COALESCE(candidate_contact.retrieved_at, '-infinity') THEN EXCLUDED.job_title ELSE candidate_contact.job_title END,
       emails = CASE WHEN EXCLUDED.retrieved_at > COALESCE(candidate_contact.retrieved_at, '-infinity') THEN EXCLUDED.emails ELSE candidate_contact.emails END,
       phones = CASE WHEN EXCLUDED.retrieved_at > COALESCE(candidate_contact.retrieved_at, '-infinity') THEN EXCLUDED.phones ELSE candidate_contact.phones END,
       retrieved_at = GREATEST(candidate_contact.retrieved_at, EXCLUDED.retrieved_at)`,
    [from, to],
  );
  await client.query(
    `DELETE FROM company_contact f USING company_contact t
      WHERE f.company_key = $1 AND t.company_key = $2 AND t.provider = f.provider AND t.provider_person_id = f.provider_person_id`,
    [from, to],
  );
  await client.query(`UPDATE company_contact SET company_key = $2 WHERE company_key = $1`, [from, to]);
}

/**
 * An Application's Provenance kept before ADR-0122, split in two: what is its own (the reading of its offer, the offer's
 * page) and what goes with the company's shared dossier (the register, the web, the news, their pages). The offer read
 * is the AI step that thinks about it (`offer_analysis`, `think`); the web facts read in pages share its task but read.
 */
export function splitProvenance(provenance: Provenance | null, offerUrl: string | null): { offer: Provenance | null; company: Provenance | null } {
  if (!provenance) return { offer: null, company: null };
  const offerLink = offerUrl ? provenanceLink(offerUrl) : null;
  const isOfferReading = (step: Provenance["steps"][number]) => step.kind === "ai" && step.task === "offer_analysis" && step.activity === "think";
  const part = (steps: Provenance["steps"], keep: (link: string) => boolean): Provenance | null => {
    const sites = provenance.sites.flatMap((site) => {
      const links = site.links.filter(keep);
      return links.length > 0 ? [{ ...site, links }] : [];
    });
    if (steps.length === 0 && sites.length === 0) return null;
    return { v: 1, steps, sites, startedAt: steps[0]?.at ?? provenance.startedAt, wallMs: steps.reduce((sum, step) => sum + step.ms, 0) };
  };
  return {
    offer: part(provenance.steps.filter(isOfferReading), (link) => link === offerLink),
    company: part(provenance.steps.filter((step) => !isOfferReading(step)), (link) => link !== offerLink),
  };
}

/** Creates the company tables. Run after the Application's Company Dossier table. Safe to run repeatedly. */
export async function migrateCompanies(database: Pick<Pool, "query">): Promise<void> {
  await database.query(`
    -- A company, shared by every Candidate (ADR-0122): no Candidate data. A name key merged into its SIREN's stays as its alias.
    CREATE TABLE IF NOT EXISTS company (
      company_key text PRIMARY KEY,
      siren text,
      name text,
      merged_into text REFERENCES company (company_key),
      updated_at timestamptz NOT NULL DEFAULT now()
    );
    -- Its Company Dossier, shared by every Candidate: public facts, Suggested Contact Roles, Company News, and the
    -- Provenance of the register and the web (never the offer read), built_at. Never a Candidate, an offer or a Plan.
    CREATE TABLE IF NOT EXISTS company_dossier_shared (
      company_key text PRIMARY KEY REFERENCES company (company_key) ON DELETE CASCADE,
      dossier jsonb NOT NULL,
      provenance jsonb,
      built_at timestamptz NOT NULL
    );
    -- The build of a company's dossier running, one at a time (another Candidate meanwhile sees « Recherche en cours »).
    CREATE TABLE IF NOT EXISTS company_dossier_build (
      company_key text PRIMARY KEY,
      started_at timestamptz NOT NULL
    );
    -- Its Official domain (ADR-0126, #1263), the one its logo is read from, and where it came from (./official-domains).
    ALTER TABLE company ADD COLUMN IF NOT EXISTS domain text;
    ALTER TABLE company ADD COLUMN IF NOT EXISTS domain_source text CHECK (domain_source IN (${DOMAIN_SOURCES.map((source) => `'${source}'`).join(", ")}));
  `);
}
