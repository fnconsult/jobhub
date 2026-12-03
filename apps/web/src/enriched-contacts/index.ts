/**
 * Enriched Contacts: named people at a company, with contact details, obtained from a licensed data provider. Premium
 * Plan only.
 *
 * One deep module in front of Postgres and the active contact-enrichment provider (Lusha, Kaspr or Apollo,
 * `./providers`). Callers get `createEnrichedContacts(database, { applications, companyDossiers, quota, provider, shared })`,
 * each method taking where the Candidate looks (`ContactsAt`): one of their Applications (its employer's company), or a
 * company without any Application (`{ company }`, one of their Target Companies: the caller checks it is theirs):
 *  - `get` the people found and the Enriched Contacts the Candidate reached there;
 *  - `find` people holding the Company Dossier's Suggested Contact Roles (no contact details yet);
 *  - `reveal` one found person's contact details: they become an Enriched Contact of the Candidate;
 *  - `show` (« Afficher ») one another Candidate revealed, still fresh: free, while contacts are shared;
 *  - `setNote` the Candidate's private note on a contact they reached;
 *  - `contact`: one Enriched Contact the Candidate reached, to address an Outreach Message to.
 *
 * Kept by company, never by Application (ADR-0122, #1219):
 *  - A person found or revealed belongs to the company (`company_contact`, by its key: `siren:`, else `name:`, merged
 *    into the SIREN with the company). A Candidate reaches one through their own link (`candidate_contact`: when they
 *    found it, revealed it, showed it, and their private note). A note is on that link only: never in the shared base,
 *    never read by another Candidate nor by any AI Coach.
 *  - `shared()` false (the flag SHARED_ENRICHED_CONTACTS off, while #1217 is open): each Candidate sees only the people
 *    their own searches found and the contacts they revealed, under the name their search gave; their search and their
 *    reveal ask the provider and count for them, nothing reaching another Candidate. What they see is their own copy on
 *    their link (as their search found the person, as their Reveal gave the details, fresh or not by its own date):
 *    another Candidate's reveal or refresh of the same person neither changes nor refreshes it.
 *  - `shared()` true: every Candidate sees the company's people. One revealed and fresh (retrieved less than
 *    CONTACT_FRESH_DAYS ago) is shown with « Afficher »: free, no provider asked, recorded on the Candidate's link, for a
 *    Plan that includes Enriched Contacts (Premium) only. One older is refreshed by a reveal, paid by whoever starts it.
 *    One search runs at a time per company: another Candidate meanwhile gets `searching` (« Recherche en cours »), with no
 *    call and nothing counted.
 *  - A contact is kept CONTACT_RETENTION_DAYS after its last Reveal or « Afficher » (a person only found, after their
 *    search), then purged (`purgeExpiredEnrichedContacts`). Deleting an account deletes its links and notes only.
 *  - A third party's erasure or objection (`eraseContactPerson`) removes the person for every Candidate; an objection
 *    keeps them in `contact_objection`, so no search or reveal brings them back.
 *
 * Rules kept here:
 *  - Off (`enabled: false`) unless a provider is configured and its DPA is confirmed signed (see `./config`).
 *  - Premium only: a Plan whose quota has no Enriched Contacts gets the Upgrade Prompt before any provider is asked.
 *    Each reveal that asks the provider counts one Enriched Contact against the weekly Plan Quota; one the provider
 *    could not answer is given back, and revealing someone again while fresh costs nothing.
 *  - Who to look for comes from the built Company Dossier: the company's name and website, and its Suggested Contact
 *    Roles as job titles. Where: the country an Application's Job Offer location names, else the company's (France for
 *    the French company register); never a city, and nowhere in particular when no country is known.
 *  - Every person records its source provider, the provider's id for them, and when they were found and retrieved, to
 *    answer data-subject (GDPR) requests from the people contacted.
 * Every read and change is scoped to the Candidate; problems come back as results.
 */
import type { Pool, PoolClient } from "pg";
import type { Applications } from "../applications";
import type { QuotaDecision } from "../billing";
import type { QuotaRefusal } from "../billing/upgrade-prompt";
import type { CompanyDossier, CompanyDossiers, CompanyDossierState, CompanyRef, SuggestedContactRole } from "../company-dossiers";
import { employerKeyOf } from "../company-dossiers/companies";
import { utcBefore } from "../database/before";
import { inTransaction } from "../database/pool";
import { countryIn, type CountryCode } from "./countries";
import { ContactProviderError, type ContactEnrichmentProvider, type ContactProviderId, type PeopleSearch } from "./providers/types";

export { CONTACT_PROVIDERS, type ContactProviderId } from "./providers/types";

/** How long a revealed contact's details are fresh: « Afficher » shows them; older, a reveal refreshes them (ADR-0122). */
export const CONTACT_FRESH_DAYS = 180;
/** How long a contact is kept after its last Reveal or « Afficher » (a person only found: after their search). */
export const CONTACT_RETENTION_DAYS = 180;
/** How long a search may hold its company before another may start one (a search that crashed never releases it). */
const SEARCH_HOLD_MINUTES = 5;
const DAY_MS = 86_400_000;
/** A private note's length at most. */
export const NOTE_MAX_LENGTH = 2000;

/** Where the Candidate looks at contacts: one of their Applications (by id), or a company (one of their Target Companies). */
export type ContactsAt = string | { company: CompanyRef };

/** A person a provider found at the company: no contact details until revealed (or shown). */
export interface FoundContact {
  id: string;
  name: string;
  jobTitle?: string;
  /** Contacts shared: revealed by another Candidate and still fresh, « Afficher » shows them for free. */
  showable: boolean;
  source: { provider: ContactProviderId; providerPersonId: string; foundAt: Date };
}

/** A named person at the company with contact details, from a licensed data provider, that the Candidate reached. */
export interface EnrichedContact {
  id: string;
  name: string;
  jobTitle?: string;
  emails: string[];
  phones: string[];
  /** When the Candidate last revealed or showed it. */
  reachedAt: Date;
  /** Retrieved more than CONTACT_FRESH_DAYS ago: « Mettre à jour » reveals it again (counted). */
  outdated: boolean;
  /** The Candidate's private note on it; null without one. Never another Candidate's. */
  note: string | null;
  /** Where and when the details were retrieved: kept to answer the contacted person's GDPR requests. */
  source: { provider: ContactProviderId; providerPersonId: string; foundAt: Date; retrievedAt: Date };
}

export interface EnrichedContactsState {
  /** A provider is configured and its DPA signed. */
  enabled: boolean;
  /** The provider can find people by company and job title (Kaspr cannot). */
  searchable: boolean;
  /** Contacts are shared between Candidates (SHARED_ENRICHED_CONTACTS). */
  shared: boolean;
  /** A search for the company runs (« Recherche en cours »): nothing to launch meanwhile. */
  searching: boolean;
  /** People found, not reached by the Candidate yet. */
  found: FoundContact[];
  contacts: EnrichedContact[];
}

export type EnrichedContactsResult =
  | { ok: true; state: EnrichedContactsState }
  /** The Candidate's Plan has no Enriched Contacts, or none left this week. */
  | { ok: false; error: "quota_exceeded"; refusal: QuotaRefusal }
  | {
      ok: false;
      error:
        | "not_found" /** No such Application (or person) for this Candidate. */
        | "disabled" /** No provider configured, or its DPA not signed. */
        | "no_dossier" /** The Company Dossier is not built: who to look for is unknown. */
        | "search_unsupported" /** The provider cannot find people by company and job title. */
        | "no_details" /** The provider has no contact details for this person. Not counted. */
        | "unavailable"; /** The provider could not answer. Nothing counted; try again later. */
    };

/** The weekly Enriched Contacts quota, as billing gives it (`allows`, `use`, `release`, `includes` of "enrichedContacts"). */
export interface EnrichedContactQuota {
  allows(candidateId: string): Promise<QuotaDecision>;
  use(candidateId: string): Promise<QuotaDecision>;
  release(candidateId: string): Promise<void>;
  /** Whether the Plan includes Enriched Contacts at all, whatever is left this week: « Afficher » counts nothing. */
  includes(candidateId: string): Promise<QuotaDecision>;
}

/** Where Company Dossiers and the companies they are of come from, as this module needs them. */
export type CompanyDossierSource = Pick<CompanyDossiers, "get" | "ofCompany" | "companyOf" | "canonical">;

export interface EnrichedContacts {
  /** The people found and the Enriched Contacts there, or null for an Application that does not exist or is someone else's. */
  get(candidateId: string, at: ContactsAt): Promise<EnrichedContactsState | null>;
  /** Looks for people at the company holding the Suggested Contact Roles. Not counted: nothing is revealed. */
  find(candidateId: string, at: ContactsAt): Promise<EnrichedContactsResult>;
  /** Reveals a found person's contact details, counting one Enriched Contact; free when « Afficher » would show them. */
  reveal(candidateId: string, at: ContactsAt, contactId: string): Promise<EnrichedContactsResult>;
  /** « Afficher »: shows a contact another Candidate revealed, still fresh, while contacts are shared. Free, recorded. */
  show(candidateId: string, at: ContactsAt, contactId: string): Promise<EnrichedContactsResult>;
  /** Saves the Candidate's private note on a contact they reached (empty: removed). */
  setNote(candidateId: string, at: ContactsAt, contactId: string, note: string): Promise<EnrichedContactsResult>;
  /** One Enriched Contact the Candidate reached there, or null. */
  contact(candidateId: string, at: ContactsAt, contactId: string): Promise<EnrichedContact | null>;
  /**
   * Whether Enriched Contacts are on (a provider configured, its DPA signed) and its provider can search for people,
   * as `get` says it, said without a company (#1157: a Target Company's contact search).
   */
  availability(): { enabled: boolean; searchable: boolean };
}

export interface EnrichedContactsDeps {
  applications: Pick<Applications, "get">;
  companyDossiers: CompanyDossierSource;
  quota: EnrichedContactQuota;
  /** The active provider; null when Enriched Contacts are off. */
  provider: ContactEnrichmentProvider | null;
  /** Whether contacts are shared between Candidates: the flag SHARED_ENRICHED_CONTACTS. Off without it. */
  shared?: () => boolean;
  now?: () => Date;
}

/** People looked for per search: each one found may cost provider credits. */
const SEARCH_LIMIT = 10;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const NOT_FOUND = { ok: false, error: "not_found" } as const;

/** Each Suggested Contact Role as the job titles people at French and international employers hold. The hiring manager depends on the post: no fixed title. */
const JOB_TITLES: Record<SuggestedContactRole, string[]> = {
  hiring_manager: [],
  talent_acquisition: ["Responsable recrutement", "Chargé de recrutement", "Talent Acquisition"],
  hr_director: ["DRH", "Directeur des ressources humaines", "HR Director"],
  hr_manager: ["RRH", "Responsable des ressources humaines", "HR Manager"],
  chief_executive: ["Directeur général", "PDG", "CEO"],
};
/** Looked for when the Suggested Contact Roles give no job title. */
const DEFAULT_ROLES: SuggestedContactRole[] = ["hr_director", "talent_acquisition"];

/**
 * The country to look for people in: the one the Job Offer's location names, else the employer's (the French company
 * register's are in France). Never a city: the offer's office and the company's seat are often in different towns.
 */
function countryOf(dossier: CompanyDossier, jobOfferLocation: string | undefined): CountryCode | undefined {
  const named = jobOfferLocation ? countryIn(jobOfferLocation) : undefined;
  if (named) return named;
  if (dossier.source === "french_register") return "FR";
  return dossier.country ? countryIn(dossier.country) : undefined;
}

function searchFor(dossier: CompanyDossier, jobOfferLocation: string | undefined): PeopleSearch {
  const roles = dossier.suggestedContactRoles.filter((role) => JOB_TITLES[role]?.length);
  const jobTitles = [...new Set((roles.length ? roles : DEFAULT_ROLES).flatMap((role) => JOB_TITLES[role]))];
  const companyName = dossier.source === "french_register" ? dossier.name : dossier.employer;
  let companyDomain: string | undefined;
  if (dossier.source === "web" && dossier.website && URL.canParse(dossier.website)) {
    companyDomain = new URL(dossier.website).hostname.replace(/^www\./, "");
  }
  const country = countryOf(dossier, jobOfferLocation);
  return { companyName, jobTitles, limit: SEARCH_LIMIT, ...(companyDomain && { companyDomain }), ...(country && { country }) };
}

/**
 * A company's contact as the Candidate sees it, and their own link to it (null fields without one). Its details (name,
 * job title, addresses, phones, when retrieved, and the name a search found it under) are the shared row's while
 * contacts are shared, else the Candidate's own copy on their link: as their search found it and as their own Reveal or
 * « Afficher » gave it, never changed by another Candidate's search, reveal or refresh.
 */
interface Row {
  id: string;
  provider: ContactProviderId;
  provider_person_id: string;
  name: string;
  job_title: string | null;
  found_name: string;
  found_job_title: string | null;
  emails: string[];
  phones: string[];
  found_at: Date;
  retrieved_at: Date | null;
  linked: boolean;
  linked_found_at: Date | null;
  revealed_at: Date | null;
  shown_at: Date | null;
  note: string | null;
}

/** Where the Candidate looks, resolved: the company (null while it is unknown), its dossier, and an offer's place. */
interface Place {
  company: CompanyRef | null;
  dossier: CompanyDossierState;
  location?: string;
}

const latest = (...dates: (Date | null)[]) => dates.reduce<Date | null>((last, date) => (date && (!last || date > last) ? date : last), null);
const sirenOfKey = (key: string) => /^siren:(\d{9})$/.exec(key)?.[1] ?? null;

export function createEnrichedContacts(database: Pool, deps: EnrichedContactsDeps): EnrichedContacts {
  const { provider } = deps;
  const now = deps.now ?? (() => new Date());
  const isShared = () => deps.shared?.() ?? false;

  const availability = () => ({ enabled: provider !== null, searchable: !!provider?.findPeople });
  const isFresh = (retrievedAt: Date | null) => !!retrievedAt && now().getTime() - retrievedAt.getTime() <= CONTACT_FRESH_DAYS * DAY_MS;
  const reachedAt = (row: Row) => (row.linked && row.retrieved_at ? latest(row.revealed_at, row.shown_at) : null);
  /** The search's hold: the company's while contacts are shared, else the Candidate's own at the company. */
  const holderOf = (candidateId: string, companyKey: string) => (isShared() ? companyKey : `${companyKey}#${candidateId}`);

  async function place(candidateId: string, at: ContactsAt): Promise<Place | null> {
    if (typeof at !== "string") {
      const [company, dossier] = await Promise.all([deps.companyDossiers.canonical(at.company), deps.companyDossiers.ofCompany(at.company)]);
      return { company, dossier };
    }
    if (!UUID.test(at)) return null;
    const application = await deps.applications.get(candidateId, at);
    if (!application) return null;
    const [company, dossier] = await Promise.all([deps.companyDossiers.companyOf(candidateId, at), deps.companyDossiers.get(candidateId, at)]);
    return { company, dossier: dossier ?? { status: "not_built" }, ...(application.jobOffer.location ? { location: application.jobOffer.location } : {}) };
  }

  async function rowsOf(candidateId: string, companyKey: string, contactId?: string): Promise<Row[]> {
    if (contactId !== undefined && !UUID.test(contactId)) return [];
    const { rows } = await database.query<Row>(
      `SELECT c.id, c.provider, c.provider_person_id,
              CASE WHEN $3 THEN c.name ELSE l.name END AS name,
              CASE WHEN $3 THEN c.job_title ELSE l.job_title END AS job_title,
              CASE WHEN $3 THEN c.found_name ELSE l.found_name END AS found_name,
              CASE WHEN $3 THEN c.found_job_title ELSE l.found_job_title END AS found_job_title,
              CASE WHEN $3 THEN c.emails ELSE COALESCE(l.emails, '{}') END AS emails,
              CASE WHEN $3 THEN c.phones ELSE COALESCE(l.phones, '{}') END AS phones,
              c.found_at, CASE WHEN $3 THEN c.retrieved_at ELSE l.retrieved_at END AS retrieved_at,
              l.candidate_id IS NOT NULL AS linked, l.found_at AS linked_found_at, l.revealed_at, l.shown_at, l.note
         FROM company_contact c
         LEFT JOIN candidate_contact l ON l.company_contact_id = c.id AND l.candidate_id = $2
        WHERE c.company_key = $1 AND ($3::boolean OR l.candidate_id IS NOT NULL) AND ($4::uuid IS NULL OR c.id = $4::uuid)
        ORDER BY c.found_at, c.found_name, c.id`,
      [companyKey, candidateId, isShared(), contactId ?? null],
    );
    return rows;
  }

  function contactFrom(row: Row): EnrichedContact {
    const contact: EnrichedContact = {
      id: row.id,
      name: row.name,
      emails: row.emails,
      phones: row.phones,
      reachedAt: reachedAt(row)!,
      outdated: !isFresh(row.retrieved_at),
      note: row.note,
      source: { provider: row.provider, providerPersonId: row.provider_person_id, foundAt: row.found_at, retrievedAt: row.retrieved_at! },
    };
    if (row.job_title) contact.jobTitle = row.job_title;
    return contact;
  }

  function foundFrom(row: Row): FoundContact {
    // As a search found them: what a reveal gave is the revealer's, never shown before it is reached.
    const found: FoundContact = {
      id: row.id,
      name: row.found_name,
      showable: isShared() && isFresh(row.retrieved_at),
      source: { provider: row.provider, providerPersonId: row.provider_person_id, foundAt: row.linked_found_at ?? row.found_at },
    };
    if (row.found_job_title) found.jobTitle = row.found_job_title;
    return found;
  }

  async function searching(candidateId: string, companyKey: string): Promise<boolean> {
    const { rows } = await database.query(`SELECT 1 FROM company_contact_search WHERE holder = $1 AND started_at > $2::timestamptz - make_interval(mins => $3)`, [
      holderOf(candidateId, companyKey),
      now(),
      SEARCH_HOLD_MINUTES,
    ]);
    return rows.length > 0;
  }

  async function stateAt(candidateId: string, company: CompanyRef | null): Promise<EnrichedContactsState> {
    const base = { ...availability(), shared: isShared() };
    if (!company) return { ...base, searching: false, found: [], contacts: [] };
    const [rows, running] = await Promise.all([rowsOf(candidateId, company.companyKey), searching(candidateId, company.companyKey)]);
    return {
      ...base,
      searching: running,
      found: rows.filter((row) => !reachedAt(row)).map(foundFrom),
      contacts: rows.filter((row) => reachedAt(row)).map(contactFrom),
    };
  }

  const done = async (candidateId: string, company: CompanyRef): Promise<EnrichedContactsResult> => ({ ok: true, state: await stateAt(candidateId, company) });

  function providerFailed(error: unknown): EnrichedContactsResult {
    if (!(error instanceof ContactProviderError)) throw error;
    console.warn("[enriched-contacts] the provider could not answer:", error.message);
    return { ok: false, error: "unavailable" };
  }

  /**
   * The Candidate's link to a contact, its gesture recorded with the details it gave them (the shared row's as they are
   * now: just revealed, or shown), and the contact's last reach (its retention runs from it).
   */
  async function recordReach(client: Pick<PoolClient, "query">, candidateId: string, contactId: string, gesture: "revealed_at" | "shown_at", at: Date) {
    await client.query(
      `INSERT INTO candidate_contact (candidate_id, company_contact_id, found_at, found_name, found_job_title, ${gesture}, name, job_title, emails, phones, retrieved_at)
         SELECT $1, c.id, $3, c.found_name, c.found_job_title, $3, c.name, c.job_title, c.emails, c.phones, c.retrieved_at FROM company_contact c WHERE c.id = $2
       ON CONFLICT (candidate_id, company_contact_id) DO UPDATE SET ${gesture} = EXCLUDED.${gesture}, name = EXCLUDED.name, job_title = EXCLUDED.job_title,
         emails = EXCLUDED.emails, phones = EXCLUDED.phones, retrieved_at = EXCLUDED.retrieved_at`,
      [candidateId, contactId, at],
    );
    await client.query(`UPDATE company_contact SET last_reached_at = $2 WHERE id = $1`, [contactId, at]);
  }

  /** The one contact `contactId` the Candidate sees at `at`, and the company it is at. */
  async function oneAt(candidateId: string, at: ContactsAt, contactId: string): Promise<{ company: CompanyRef; row: Row } | null> {
    const where = await place(candidateId, at);
    if (!where?.company) return null;
    const [row] = await rowsOf(candidateId, where.company.companyKey, contactId);
    return row ? { company: where.company, row } : null;
  }

  async function showRow(candidateId: string, company: CompanyRef, row: Row): Promise<EnrichedContactsResult> {
    const decision = await deps.quota.includes(candidateId);
    if (!decision.allowed) return { ok: false, error: "quota_exceeded", refusal: decision };
    await inTransaction(database, (client) => recordReach(client, candidateId, row.id, "shown_at", now()));
    return done(candidateId, company);
  }

  async function keepFound(company: CompanyRef, searcher: ContactEnrichmentProvider, candidateId: string, people: { providerPersonId: string; name: string; jobTitle?: string }[]) {
    const foundAt = now();
    await inTransaction(database, async (client) => {
      await client.query(`INSERT INTO company (company_key, siren, name) VALUES ($1, $2, $3) ON CONFLICT (company_key) DO NOTHING`, [company.companyKey, sirenOfKey(company.companyKey), company.name]);
      for (const person of people) {
        // A person who objected is never kept again.
        const { rows: objected } = await client.query(`SELECT 1 FROM contact_objection WHERE provider = $1 AND provider_person_id = $2`, [searcher.id, person.providerPersonId]);
        if (objected.length > 0) continue;
        // Someone found again keeps what was revealed of them; their found name follows the latest search.
        const { rows } = await client.query<{ id: string }>(
          `INSERT INTO company_contact (company_key, provider, provider_person_id, name, job_title, found_name, found_job_title, found_at)
             VALUES ($1, $2, $3, $4, $5, $4, $5, $6)
           ON CONFLICT (provider, provider_person_id, company_key) DO UPDATE
             SET found_name = EXCLUDED.found_name, found_job_title = EXCLUDED.found_job_title,
                 name = CASE WHEN company_contact.retrieved_at IS NULL THEN EXCLUDED.name ELSE company_contact.name END,
                 job_title = CASE WHEN company_contact.retrieved_at IS NULL THEN EXCLUDED.job_title ELSE company_contact.job_title END
           RETURNING id`,
          [company.companyKey, searcher.id, person.providerPersonId, person.name, person.jobTitle ?? null, foundAt],
        );
        // The Candidate's own copy of what their search found: another's later search changes nothing of it.
        await client.query(
          `INSERT INTO candidate_contact (candidate_id, company_contact_id, found_at, found_name, found_job_title) VALUES ($1, $2, $3, $4, $5)
           ON CONFLICT (candidate_id, company_contact_id) DO UPDATE
             SET found_at = EXCLUDED.found_at, found_name = EXCLUDED.found_name, found_job_title = EXCLUDED.found_job_title`,
          [candidateId, rows[0]!.id, foundAt, person.name, person.jobTitle ?? null],
        );
      }
    });
  }

  return {
    availability,

    async get(candidateId, at) {
      const where = await place(candidateId, at);
      if (!where) return null;
      return stateAt(candidateId, where.company);
    },

    async find(candidateId, at) {
      const where = await place(candidateId, at);
      if (!where) return NOT_FOUND;
      if (!provider) return { ok: false, error: "disabled" };
      if (!provider.findPeople) return { ok: false, error: "search_unsupported" };
      const decision = await deps.quota.allows(candidateId);
      if (!decision.allowed) return { ok: false, error: "quota_exceeded", refusal: decision };
      const { company, dossier } = where;
      if (dossier.status !== "built" || !company) return { ok: false, error: "no_dossier" };
      const holder = holderOf(candidateId, company.companyKey);
      const startedAt = now();
      const { rows: held } = await database.query(
        `INSERT INTO company_contact_search (holder, started_at) VALUES ($1, $2)
         ON CONFLICT (holder) DO UPDATE SET started_at = EXCLUDED.started_at
           WHERE company_contact_search.started_at <= EXCLUDED.started_at - make_interval(mins => $3)
         RETURNING holder`,
        [holder, startedAt, SEARCH_HOLD_MINUTES],
      );
      // Another search of the company runs: « Recherche en cours », nothing asked, nothing counted.
      if (held.length === 0) return done(candidateId, company);
      try {
        let people;
        try {
          people = await provider.findPeople(searchFor(dossier.dossier, where.location));
        } catch (error) {
          return providerFailed(error);
        }
        await keepFound(company, provider, candidateId, people);
      } finally {
        await database.query(`DELETE FROM company_contact_search WHERE holder = $1 AND started_at = $2`, [holder, startedAt]);
      }
      return done(candidateId, company);
    },

    async reveal(candidateId, at, contactId) {
      const one = await oneAt(candidateId, at, contactId);
      if (!one) return NOT_FOUND;
      const { company, row } = one;
      // Reached and fresh: nothing to ask again, nothing counted.
      if (reachedAt(row) && isFresh(row.retrieved_at)) return done(candidateId, company);
      // Revealed by another and fresh, contacts shared: « Afficher », free.
      if (isShared() && isFresh(row.retrieved_at)) return showRow(candidateId, company, row);
      // Found through another provider than the active one: its id means nothing to this one.
      if (!provider || provider.id !== row.provider) return { ok: false, error: "disabled" };
      const decision = await deps.quota.use(candidateId);
      if (!decision.allowed) return { ok: false, error: "quota_exceeded", refusal: decision };
      let details;
      try {
        details = await provider.getContactDetails({ providerPersonId: row.provider_person_id });
      } catch (error) {
        await deps.quota.release(candidateId);
        return providerFailed(error);
      }
      if (!details || (details.emails.length === 0 && details.phones.length === 0)) {
        await deps.quota.release(candidateId);
        return { ok: false, error: "no_details" };
      }
      // An address that objected: the person is not kept, and the reveal is not counted.
      const addresses = details.emails.map((email) => email.toLowerCase());
      const { rows: objected } = await database.query(`SELECT 1 FROM contact_objection WHERE email = ANY($1::text[])`, [addresses]);
      if (objected.length > 0) {
        await deps.quota.release(candidateId);
        await database.query(`DELETE FROM company_contact WHERE id = $1`, [row.id]);
        return NOT_FOUND;
      }
      const revealedAt = now();
      // The shared row takes the newest details (« Afficher » shows them once contacts are shared); the Candidate's link
      // takes them as theirs. Another Candidate's link keeps what they had: contacts unshared, it reaches no one else.
      await inTransaction(database, async (client) => {
        await client.query(`UPDATE company_contact SET name = $2, job_title = COALESCE($3, job_title), emails = $4, phones = $5, retrieved_at = $6 WHERE id = $1`, [
          row.id,
          details.name || row.name,
          details.jobTitle ?? null,
          details.emails,
          details.phones,
          revealedAt,
        ]);
        await recordReach(client, candidateId, row.id, "revealed_at", revealedAt);
      });
      return done(candidateId, company);
    },

    async show(candidateId, at, contactId) {
      const one = await oneAt(candidateId, at, contactId);
      if (!one || !isShared() || !isFresh(one.row.retrieved_at)) return NOT_FOUND;
      if (reachedAt(one.row)) return done(candidateId, one.company);
      return showRow(candidateId, one.company, one.row);
    },

    async setNote(candidateId, at, contactId, note) {
      const one = await oneAt(candidateId, at, contactId);
      if (!one || !reachedAt(one.row)) return NOT_FOUND;
      const kept = note.trim().slice(0, NOTE_MAX_LENGTH) || null;
      await database.query(`UPDATE candidate_contact SET note = $3 WHERE candidate_id = $1 AND company_contact_id = $2`, [candidateId, one.row.id, kept]);
      return done(candidateId, one.company);
    },

    async contact(candidateId, at, contactId) {
      const one = await oneAt(candidateId, at, contactId);
      return one && reachedAt(one.row) ? contactFrom(one.row) : null;
    },
  };
}

/**
 * Purges the contacts reached last (revealed or shown, else found by a search) more than CONTACT_RETENTION_DAYS before
 * `now`, with every Candidate's link and note to them (ADR-0122). Returns how many. Safe to run again.
 */
export async function purgeExpiredEnrichedContacts(database: Pick<Pool, "query">, now: Date): Promise<number> {
  const { rowCount } = await database.query(
    `DELETE FROM company_contact c
      WHERE COALESCE(c.last_reached_at, (SELECT max(l.found_at) FROM candidate_contact l WHERE l.company_contact_id = c.id), c.found_at)
            < ${utcBefore("$1", "make_interval(days => $2)")}`,
    [now, CONTACT_RETENTION_DAYS],
  );
  return rowCount ?? 0;
}

/** A third party asking about their data: by an email address of theirs, or by the provider's id of them. */
export type ContactPerson = { email: string } | { provider: ContactProviderId; providerPersonId: string };

/**
 * A third party's erasure or objection (GDPR art. 17, 21), answered by the Jobbbox team: the person is removed for every
 * Candidate, at every company, with every link and note to them. With `object`, the person (the provider's ids, and
 * their addresses) goes on the objection list: no search or reveal keeps them again. Returns how many contacts went.
 */
export async function eraseContactPerson(database: Pool, person: ContactPerson, { object, at }: { object: boolean; at: Date }): Promise<{ erased: number }> {
  return inTransaction(database, async (client) => {
    const byEmail = "email" in person;
    // Every address kept of them: the shared row's, and each Candidate's own copy (one may hold an older address).
    const { rows } = await client.query<{ id: string; provider: string; provider_person_id: string; emails: string[] }>(
      `SELECT c.id, c.provider, c.provider_person_id,
              c.emails || COALESCE((SELECT array_agg(address) FROM candidate_contact l, unnest(l.emails) address WHERE l.company_contact_id = c.id), '{}') AS emails
         FROM company_contact c
        WHERE ${
          byEmail
            ? `EXISTS (SELECT 1 FROM unnest(c.emails) address WHERE lower(address) = lower($1))
               OR EXISTS (SELECT 1 FROM candidate_contact l, unnest(l.emails) address WHERE l.company_contact_id = c.id AND lower(address) = lower($1))`
            : `c.provider = $1 AND c.provider_person_id = $2`
        }
        FOR UPDATE OF c`,
      byEmail ? [person.email.trim()] : [person.provider, person.providerPersonId],
    );
    await client.query(`DELETE FROM company_contact WHERE id = ANY($1::uuid[])`, [rows.map((row) => row.id)]);
    if (object) {
      const entries = new Map<string, [string | null, string | null, string | null]>();
      const add = (provider: string | null, id: string | null, email: string | null) => entries.set(JSON.stringify([provider, id, email]), [provider, id, email]);
      for (const row of rows) {
        if (row.emails.length === 0) add(row.provider, row.provider_person_id, null);
        for (const email of new Set(row.emails.map((address) => address.toLowerCase()))) add(row.provider, row.provider_person_id, email);
      }
      if (byEmail) {
        const email = person.email.trim().toLowerCase();
        if (![...entries.values()].some(([, , kept]) => kept === email)) add(null, null, email);
      } else if (rows.length === 0) add(person.provider, person.providerPersonId, null);
      for (const [provider, id, email] of entries.values()) {
        await client.query(`INSERT INTO contact_objection (provider, provider_person_id, email, objected_at) VALUES ($1, $2, $3, $4)`, [provider, id, email, at]);
      }
    }
    return { erased: rows.length };
  });
}

/**
 * Creates or upgrades the Enriched Contacts tables. Run after the Company Dossiers' (their companies) and the Candidate
 * accounts. Safe to run repeatedly. Takes over the Enriched Contacts kept by Application before ADR-0122 (#1219): each
 * goes to the company of its Application's employer, one link per Candidate holding the details that Candidate revealed,
 * the shared row the newer details of a person found by several; the old table is dropped once empty.
 */
export async function migrateEnrichedContacts(database: Pool): Promise<void> {
  await database.query(`
    -- A person found or revealed at a company, shared by the company's Candidates (ADR-0122): no Candidate in it.
    CREATE TABLE IF NOT EXISTS company_contact (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      company_key text NOT NULL REFERENCES company (company_key) ON DELETE CASCADE,
      -- Where the person's data comes from, and the provider's id for them: to answer their GDPR requests.
      provider text NOT NULL,
      provider_person_id text NOT NULL,
      -- As revealed (else as found), and as the last search found them: what a Candidate who did not reach them sees.
      name text NOT NULL,
      job_title text,
      found_name text NOT NULL,
      found_job_title text,
      emails text[] NOT NULL DEFAULT '{}',
      phones text[] NOT NULL DEFAULT '{}',
      found_at timestamptz NOT NULL,
      -- When the contact details were retrieved; null while the person is only found.
      retrieved_at timestamptz,
      -- The last Reveal or « Afficher »: the contact is kept 180 days after it.
      last_reached_at timestamptz,
      UNIQUE (provider, provider_person_id, company_key)
    );
    CREATE INDEX IF NOT EXISTS company_contact_company_key_idx ON company_contact (company_key);
    -- A Candidate's access to a contact: when they found, revealed and showed it, and their private note (never shared).
    CREATE TABLE IF NOT EXISTS candidate_contact (
      candidate_id text NOT NULL REFERENCES candidate (id) ON DELETE CASCADE,
      company_contact_id uuid NOT NULL REFERENCES company_contact (id) ON DELETE CASCADE,
      found_at timestamptz NOT NULL,
      revealed_at timestamptz,
      shown_at timestamptz,
      note text,
      PRIMARY KEY (candidate_id, company_contact_id)
    );
    CREATE INDEX IF NOT EXISTS candidate_contact_company_contact_id_idx ON candidate_contact (company_contact_id);
    -- The Candidate's own copy: the person as their search found them, and the details as their last Reveal or
    -- « Afficher » gave them (retrieved_at null before). What they see while contacts are not shared: never another's.
    ALTER TABLE candidate_contact
      ADD COLUMN IF NOT EXISTS found_name text,
      ADD COLUMN IF NOT EXISTS found_job_title text,
      ADD COLUMN IF NOT EXISTS name text,
      ADD COLUMN IF NOT EXISTS job_title text,
      ADD COLUMN IF NOT EXISTS emails text[] NOT NULL DEFAULT '{}',
      ADD COLUMN IF NOT EXISTS phones text[] NOT NULL DEFAULT '{}',
      ADD COLUMN IF NOT EXISTS retrieved_at timestamptz;
    -- Links kept before the copy: what the shared row holds is all there is to give them.
    UPDATE candidate_contact l SET found_name = c.found_name, found_job_title = c.found_job_title
      FROM company_contact c WHERE c.id = l.company_contact_id AND l.found_name IS NULL;
    UPDATE candidate_contact l SET name = c.name, job_title = c.job_title, emails = c.emails, phones = c.phones, retrieved_at = c.retrieved_at
      FROM company_contact c
     WHERE c.id = l.company_contact_id AND l.retrieved_at IS NULL AND c.retrieved_at IS NOT NULL AND (l.revealed_at IS NOT NULL OR l.shown_at IS NOT NULL);
    -- The search running per company (shared), or per Candidate at a company: one at a time.
    CREATE TABLE IF NOT EXISTS company_contact_search (
      holder text PRIMARY KEY,
      started_at timestamptz NOT NULL
    );
    -- The people who objected (GDPR art. 21): by the provider's id or by an address, never found or revealed again.
    CREATE TABLE IF NOT EXISTS contact_objection (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      provider text,
      provider_person_id text,
      email text,
      objected_at timestamptz NOT NULL
    );
    CREATE INDEX IF NOT EXISTS contact_objection_person_idx ON contact_objection (provider, provider_person_id);
    CREATE INDEX IF NOT EXISTS contact_objection_email_idx ON contact_objection (email);
  `);
  await takeOverApplicationContacts(database);
}

interface LegacyRow {
  id: string;
  candidate_id: string;
  company_key: string | null;
  employer: string | null;
  provider: string;
  provider_person_id: string;
  name: string;
  job_title: string | null;
  emails: string[];
  phones: string[];
  found_at: Date;
  retrieved_at: Date | null;
}

/** Moves the Enriched Contacts kept by Application to their company's, in one transaction (see migrateEnrichedContacts). */
async function takeOverApplicationContacts(database: Pool): Promise<void> {
  const { rows: legacy } = await database.query<{ present: boolean }>(`SELECT to_regclass('enriched_contact') IS NOT NULL AS present`);
  if (!legacy[0]?.present) return;
  await inTransaction(database, async (client) => {
    const { rows } = await client.query<LegacyRow>(
      `SELECT e.id, a.candidate_id, COALESCE(k.merged_into, d.company_key) AS company_key, COALESCE(d.confirmed_employer, o.employer) AS employer,
              e.provider, e.provider_person_id, e.name, e.job_title, e.emails, e.phones, e.found_at, e.retrieved_at
         FROM enriched_contact e
         JOIN application a ON a.id = e.application_id
         JOIN job_offer o ON o.id = a.job_offer_id
         LEFT JOIN company_dossier d ON d.application_id = a.id
         LEFT JOIN company k ON k.company_key = d.company_key
        ORDER BY COALESCE(e.retrieved_at, e.found_at), e.id`,
    );
    for (const row of rows) {
      const key = row.company_key ?? (row.employer ? employerKeyOf(row.employer) : null);
      // An Application naming no company keeps its contacts where they are: nothing is lost.
      if (!key) continue;
      await client.query(`INSERT INTO company (company_key, siren, name) VALUES ($1, $2, $3) ON CONFLICT (company_key) DO NOTHING`, [key, sirenOfKey(key), row.employer]);
      // Oldest first: a newer one's details win.
      const { rows: kept } = await client.query<{ id: string }>(
        `INSERT INTO company_contact (company_key, provider, provider_person_id, name, job_title, found_name, found_job_title, emails, phones, found_at, retrieved_at, last_reached_at)
           VALUES ($1, $2, $3, $4, $5, $4, $5, $6, $7, $8, $9, $9)
         ON CONFLICT (provider, provider_person_id, company_key) DO UPDATE SET
           name = CASE WHEN EXCLUDED.retrieved_at IS NOT NULL THEN EXCLUDED.name ELSE company_contact.name END,
           job_title = CASE WHEN EXCLUDED.retrieved_at IS NOT NULL THEN EXCLUDED.job_title ELSE company_contact.job_title END,
           emails = CASE WHEN EXCLUDED.retrieved_at IS NOT NULL THEN EXCLUDED.emails ELSE company_contact.emails END,
           phones = CASE WHEN EXCLUDED.retrieved_at IS NOT NULL THEN EXCLUDED.phones ELSE company_contact.phones END,
           retrieved_at = COALESCE(EXCLUDED.retrieved_at, company_contact.retrieved_at),
           last_reached_at = GREATEST(EXCLUDED.last_reached_at, company_contact.last_reached_at)
         RETURNING id`,
        [key, row.provider, row.provider_person_id, row.name, row.job_title, row.emails, row.phones, row.found_at, row.retrieved_at],
      );
      // The Candidate's link keeps the details they revealed themselves, never another's newer ones.
      await client.query(
        `INSERT INTO candidate_contact (candidate_id, company_contact_id, found_at, revealed_at, found_name, found_job_title, name, job_title, emails, phones, retrieved_at)
           VALUES ($1, $2, $3, $4, $5, $6, $5, $6, $7, $8, $4)
         ON CONFLICT (candidate_id, company_contact_id) DO UPDATE SET
           revealed_at = GREATEST(candidate_contact.revealed_at, EXCLUDED.revealed_at),
           name = CASE WHEN EXCLUDED.retrieved_at > COALESCE(candidate_contact.retrieved_at, '-infinity') THEN EXCLUDED.name ELSE candidate_contact.name END,
           job_title = CASE WHEN EXCLUDED.retrieved_at > COALESCE(candidate_contact.retrieved_at, '-infinity') THEN EXCLUDED.job_title ELSE candidate_contact.job_title END,
           emails = CASE WHEN EXCLUDED.retrieved_at > COALESCE(candidate_contact.retrieved_at, '-infinity') THEN EXCLUDED.emails ELSE candidate_contact.emails END,
           phones = CASE WHEN EXCLUDED.retrieved_at > COALESCE(candidate_contact.retrieved_at, '-infinity') THEN EXCLUDED.phones ELSE candidate_contact.phones END,
           retrieved_at = GREATEST(candidate_contact.retrieved_at, EXCLUDED.retrieved_at)`,
        [row.candidate_id, kept[0]!.id, row.found_at, row.retrieved_at, row.name, row.job_title, row.emails, row.phones],
      );
      await client.query(`DELETE FROM enriched_contact WHERE id = $1`, [row.id]);
    }
    const { rows: left } = await client.query(`SELECT 1 FROM enriched_contact LIMIT 1`);
    if (left.length === 0) await client.query(`DROP TABLE enriched_contact`);
  });
}
