/**
 * Target Companies (CONTEXT.md, #406): the companies Job discovery aims at for one Profile, those
 * La Bonne Boite gives as likely to hire for its job and area, those the Candidate adds by name and
 * those their « Rechercher des entreprises » found (#1214, ./search.ts),
 * and the careers site or ATS board found for a company, shared by every Profile.
 *
 *   const targets = createTargetCompanies(database, { register });
 *   await targets.list(profileId);                                  // the Profile's, those set aside left out
 *   await targets.refresh(candidateId, profileId, { key, companies }, now); // La Bonne Boite's answer for the Profile's job and area
 *   await targets.knownKeys(profileId);                             // Set of every company key it holds, set aside ones too
 *   await targets.addFound(candidateId, profileId, found, now);     // the Candidate's search found them (#1214): how many were new
 *   await targets.visited(profileId, ids, now);                     // Job discovery read them in this run
 *   await targets.notACompany(profileId, ids, now);                 // the register says they are not companies: not picked again
 *   await targets.careersSites(["siren:552100554"]);                // Map: company key → careers site URL
 *   await targets.keepCareersSite("siren:552100554", url, now);     // found once, kept for every Profile
 *   await targets.resolve("Acme Industrie");                        // { ok, name, companyKey, siren }: what `add` would keep, nothing written
 *   await targets.add(candidateId, profileId, "Acme Industrie");    // the Candidate's own, resolved in the company register
 *   await targets.setAside(candidateId, profileId, id);             // for good: La Bonne Boite never brings it back
 *   await targets.onProfile(candidateId, profileId);                // as the Profile's page shows them (#409), with the Job Offers found there
 *   await targets.find(candidateId, profileId, id);                 // one shown on the Profile's page, or null (its Company Dossier is the company's, #1218)
 *   await targets.ofSpontaneousApplication(applicationId);           // { companyKey, name } of the company a Spontaneous Application is to, or null
 *   await targets.prepareSpontaneousApplication(candidateId, profileId, id); // { ok, applicationId }: its contacts and documents
 *   await webSearchableName(register, company);                     // { name } a web search may carry, else { refused } (ADR-0007)
 *   resolvedWebSearchName(resolved);                                // the same for a company `resolve` gave, the register not asked again
 *
 * A company is the same across Profiles by its key: its SIREN when known (`siren:552100554`, an
 * establishment's SIRET gives it), else its name compared without case, accents or legal form
 * (`name:acme industrie`). The careers site register holds only public facts about companies: no
 * Candidate, no Profile. A Profile's Target Companies go with it (and with its Candidate).
 */
import type { Pool } from "pg";
import type { Applications } from "../applications";
import { offerTitleFor, visibleTo, type JobOffers } from "../job-offers";
import { companyKeyOf, migrateCompanies } from "../company-dossiers/companies";
import { companyDomainSql, createOfficialDomains, type OfficialDomains } from "../company-dossiers/official-domains";
import { nameKey, sirenIn } from "../company-dossiers/company-names";
import type { CompanyRegister } from "../company-dossiers/french-register";
import { migrateTargetCompanySearches } from "./search";

export {
  createTargetCompanySearches,
  MAX_FOUND_PER_SEARCH,
  RUNNING_TIMEOUT_MS,
  SEARCH_INTERVAL_MS,
  TARGET_COMPANY_SEARCH_QUEUE,
  type StartTargetCompanySearchResult,
  type TargetCompanySearch,
  type TargetCompanySearches,
  type TargetCompanySearchOutcome,
} from "./search";

/** `search`: found by the Candidate's « Rechercher des entreprises » (#1214), from its `searchSource`. */
export type TargetCompanyOrigin = "la_bonne_boite" | "candidate" | "search";

/** Where the Candidate's search found a company (#1214): La Bonne Boite, for a Domain, or the company register, for a Sector. */
export type TargetCompanySearchSource = "la_bonne_boite" | "register";

export interface TargetCompany {
  id: string;
  /** Which company it is, the same for every Profile: "siren:552100554", else "name:acme industrie". */
  companyKey: string;
  name: string;
  /** Where it came from: La Bonne Boite, the Candidate adding it by name, or the Candidate's search (#1214). */
  origin: TargetCompanyOrigin;
  /** For one their search found, where: La Bonne Boite or the company register; null otherwise. */
  searchSource: TargetCompanySearchSource | null;
  /** La Bonne Boite's hiring potential, 0 to 100; null for one the Candidate added or the register gave. */
  hiringScore: number | null;
  city: string | null;
  /** Its activity, as La Bonne Boite labels its NAF code. */
  activity: string | null;
  /** Its headcount band, as La Bonne Boite gives it (`max` null: « min and more »); null for one the Candidate added. */
  headcount: Headcount | null;
  addedAt: Date;
  /** When Job discovery last read its careers site or searched for its postings; null: never. */
  lastVisitedAt: Date | null;
  /**
   * When the company register said it is not a company (a sole trader's, a private person's, or a SIREN it does not
   * list): its name never goes to a web search (ADR-0007), so Job discovery no longer picks it; null: never said.
   */
  notACompanyAt: Date | null;
  /** Its company's Official domain (ADR-0126, #1263), for its Entity Logo beside its name; null when it has none. */
  domain: string | null;
}

/** A headcount band: from `min` to `max` employees; `max` null for « `min` and more ». */
export interface Headcount {
  min: number;
  max: number | null;
}

/** A company La Bonne Boite gave: one establishment (its SIRET) and its hiring potential. */
export interface LaBonneBoiteEntry {
  siret: string;
  name: string;
  hiringScore: number;
  city?: string;
  activity?: string;
  /** Its headcount band; `max` left out for « `min` and more ». */
  headcount?: { min: number; max?: number | null };
}

/** A company the Candidate's search found (#1214): from La Bonne Boite (with its hiring potential) or the company register. */
export interface FoundCompany {
  companyKey: string;
  name: string;
  source: TargetCompanySearchSource;
  /** La Bonne Boite's hiring potential; null from the register. */
  hiringScore: number | null;
  city?: string;
  activity?: string;
  headcount?: { min: number; max?: number | null };
}

/** La Bonne Boite's answer for a Profile: what it was asked for (`key`: its job and area), and the companies. */
export interface LaBonneBoiteListing {
  key: string;
  companies: LaBonneBoiteEntry[];
}

/** What Job discovery needs of the Target Companies. */
export interface TargetCompanyStore {
  /** The Profile's Target Companies, those set aside left out, in no particular order. */
  list(profileId: string): Promise<TargetCompany[]>;
  /** What the Profile's La Bonne Boite companies were last fetched for (`key`) and when; null: never. */
  lastRefresh(profileId: string): Promise<{ key: string; at: Date } | null>;
  /**
   * Makes `listing` the Profile's La Bonne Boite companies: new ones added, those still given updated
   * (score, city), those no longer given dropped. One set aside stays so, never listed again; the
   * Candidate's own are kept as they are, theirs even when La Bonne Boite gives them too.
   */
  refresh(candidateId: string, profileId: string, listing: LaBonneBoiteListing, at: Date): Promise<void>;
  /** The key of every company the Profile holds, set aside ones and those « not a company » included. */
  knownKeys(profileId: string): Promise<Set<string>>;
  /**
   * Adds the companies the Candidate's search found (#1214) that the Profile does not hold yet, by key, as found by the
   * search with their source; one it holds already (set aside included) stays as it is. How many were added.
   */
  addFound(candidateId: string, profileId: string, companies: readonly FoundCompany[], at: Date): Promise<number>;
  /** Job discovery visited these Target Companies of the Profile at `at`. */
  visited(profileId: string, ids: readonly string[], at: Date): Promise<void>;
  /** The company register said at `at` that these Target Companies of the Profile are not companies: not picked again. */
  notACompany(profileId: string, ids: readonly string[], at: Date): Promise<void>;
  /** The careers site (or ATS board) kept for each of these companies that has one. */
  careersSites(companyKeys: readonly string[]): Promise<Map<string, string>>;
  /** Keeps `url` as the company's careers site, for every Profile; one already kept is replaced. */
  keepCareersSite(companyKey: string, url: string, at: Date): Promise<void>;
}

/**
 * `not_a_company`: the register lists the name as a sole trader's (a private person's): the Candidate is asked to name
 * the company instead, as for a Company Dossier (ADR-0007).
 */
export type AddTargetCompanyResult = { ok: true; company: TargetCompany } | { ok: false; error: "invalid" | "exists" | "not_a_company" };

/**
 * The company a name stands for, as `add` would keep it (#1157): the register's name and SIREN when it lists it, else the
 * name given, tidied (`siren` null). `invalid`: an empty name; `not_a_company`: the register lists it as a sole trader's.
 */
export type ResolvedTargetCompany = { ok: true; name: string; companyKey: string; siren: string | null } | { ok: false; error: "invalid" | "not_a_company" };

/** A Target Company as the Candidate sees it on the Profile's page (« Entreprises cibles », #409). */
export interface TargetCompanyOnProfile extends TargetCompany {
  /** The Job Offers the Profile's Job Searches found there (their employer is the company, by name), newest first. */
  jobOffers: { id: string; title: string }[];
  /** The Candidate's Spontaneous Application to it, once prepared (and while they keep it); null otherwise. */
  spontaneousApplicationId: string | null;
}

export type PrepareSpontaneousApplicationResult = { ok: true; applicationId: string } | { ok: false; error: "not_found" };

export interface TargetCompanies extends TargetCompanyStore {
  /**
   * The Profile's Target Companies as its page shows them: the Candidate's own first, then La Bonne Boite's and those
   * their search found, best hiring first, then by name; those set aside, and those the company register said are not companies, left out.
   * Null when the Profile is not the Candidate's.
   */
  onProfile(candidateId: string, profileId: string): Promise<TargetCompanyOnProfile[] | null>;
  /**
   * One of the Profile's Target Companies its page shows (neither set aside nor « not a company »): what its Company
   * Dossier, the company's and no Application's (ADR-0122, #1218), is read and built for. Null when the Profile is not
   * the Candidate's or the company is not one shown.
   */
  find(candidateId: string, profileId: string, id: string): Promise<TargetCompany | null>;
  /**
   * The company a Spontaneous Application is to (#409), by its key and name: the Company Dossier it reads, its Target
   * Company's (ADR-0122), never another company of the same name. Null for any other Application. The caller has
   * checked the Application is the Candidate's.
   */
  ofSpontaneousApplication(applicationId: string): Promise<{ companyKey: string; name: string } | null>;
  /**
   * The Candidate's Spontaneous Application to one of the Profile's Target Companies, prepared the first time
   * (« À postuler »): an Application with the Profile, on a Job Offer that is no posting, for the Profile's job
   * (its Search Criteria title) at the company, where its Enriched Contacts are looked for and its documents written;
   * it reads the company's Company Dossier. The same one afterwards, while the Candidate keeps it. `not_found`: the Profile is
   * not theirs, or the company is not one of its Target Companies shown (set aside, or not a company).
   */
  prepareSpontaneousApplication(candidateId: string, profileId: string, id: string): Promise<PrepareSpontaneousApplicationResult>;
  /**
   * The Candidate adds a company by name to the Profile's Target Companies, as the company register lists it
   * (its registered name and SIREN) when it does, else under the name given. Refused when the Profile is not
   * theirs, the name is empty, the register lists it as a sole trader's (a private person's), or the company is
   * already one of its Target Companies (set aside included).
   */
  add(candidateId: string, profileId: string, name: string): Promise<AddTargetCompanyResult>;
  /**
   * The company `name` would be added as, read in the company register, nothing written (#1157: what the AI Coach's card
   * proposes to add). The register unreachable: the name given, as `add` keeps it then; with `unreachable: "throw"` (the
   * Employer lookup, ADR-0136, which tries again later), it throws CompanyRegisterUnreachable instead.
   */
  resolve(name: string, options?: { unreachable?: "name_given" | "throw" }): Promise<ResolvedTargetCompany>;
  /** The Candidate sets one of the Profile's Target Companies aside, for good. False when there is no such one of theirs. */
  setAside(candidateId: string, profileId: string, id: string): Promise<boolean>;
}

export interface TargetCompaniesOptions {
  /** Where a company the Candidate adds is resolved. Default: none, so it is kept under the name given. */
  register?: CompanyRegister;
  /** Where a Spontaneous Application's Job Offer and Application are made. Default: none, so none is prepared. */
  jobOffers?: Pick<JobOffers, "capture">;
  applications?: Pick<Applications, "save">;
  /** The companies' Official domains: a Careers site on a company's own domain gives its domain (#1263). Default: kept, no logo queued. */
  officialDomains?: OfficialDomains;
  now?: () => Date;
}

/** The key a company is known by across Profiles and Candidates (its Company Dossier's, ADR-0122). */
export { companyKeyOf };

/** The company register did not answer (down, timed out): `resolve` with `unreachable: "throw"` says so, to try again later. */
export class CompanyRegisterUnreachable extends Error {
  constructor(cause: unknown) {
    super(`The company register did not answer: ${cause instanceof Error ? cause.message : String(cause)}`, { cause });
    this.name = "CompanyRegisterUnreachable";
  }
}

/**
 * What the company register says of a Target Company's name for a web search « title + company » (ADR-0007: a
 * company's, never a person's): `{ name }` when it may go; else `not_a_company`, the register's definite answer (a
 * sole trader's, a SIREN it does not list, a name holding a SIREN), or `register_unavailable`, to ask again later.
 */
export type WebSearchableName = { name: string } | { refused: "not_a_company" | "register_unavailable" };

/**
 * The name a web search « title + company » may carry for a Target Company: the company register is asked by its
 * SIREN when known, and the name goes only when it lists that SIREN as a company (a sole trader's, or one it does not
 * list, never); else by its name, which goes unless the register lists it as a sole trader's or it holds a SIREN, as
 * for a Company Dossier. The register unreachable: `register_unavailable`, no name either.
 */
export async function webSearchableName(register: CompanyRegister, company: Pick<TargetCompany, "companyKey" | "name">): Promise<WebSearchableName> {
  const notACompany = { refused: "not_a_company" } as const;
  try {
    const siren = /^siren:(\d{9})$/.exec(company.companyKey)?.[1];
    if (siren) {
      const { companies } = await register.search(siren);
      return companies.some((listed) => listed.siren === siren) ? { name: company.name } : notACompany;
    }
    if (sirenIn(company.name)) return notACompany;
    const { soleTraderNamed } = await register.search(company.name);
    return soleTraderNamed ? notACompany : { name: company.name };
  } catch {
    return { refused: "register_unavailable" };
  }
}

/**
 * The name a web search « title + company » may carry for a company `resolve` gave (the Employer lookup, ADR-0136),
 * without asking the register again: its registered name when the register lists it as a company; else the name given,
 * unless that name is a SIREN or a SIRET the register does not list (ADR-0007), as `webSearchableName` decides. A sole
 * trader's name never reaches here: `resolve` refuses it as `not_a_company`.
 */
export function resolvedWebSearchName(resolved: Extract<ResolvedTargetCompany, { ok: true }>): WebSearchableName {
  if (resolved.siren === null && sirenIn(resolved.name)) return { refused: "not_a_company" };
  return { name: resolved.name };
}

/** The longest name kept for a company. */
const MAX_NAME_LENGTH = 200;

interface Row {
  id: string;
  company_key: string;
  name: string;
  origin: TargetCompanyOrigin;
  search_source: TargetCompanySearchSource | null;
  hiring_score: number | null;
  city: string | null;
  activity: string | null;
  headcount_min: number | null;
  headcount_max: number | null;
  added_at: Date;
  last_visited_at: Date | null;
  not_a_company_at: Date | null;
  domain: string | null;
}

/** A Target Company row as the Profile's page reads it: with the Spontaneous Application the Candidate still has. */
type ShownRow = Row & { spontaneous_application_id: string | null };

const COLUMNS = "id, company_key, name, origin, search_source, hiring_score, city, activity, headcount_min, headcount_max, added_at, last_visited_at, not_a_company_at";
/** Its company's Official domain, the Target Company's table being `table` in the query. */
const DOMAIN = (table: string) => `${companyDomainSql(`${table}.company_key`)} AS domain`;

const companyOf = (row: Row): TargetCompany => ({
  id: row.id,
  companyKey: row.company_key,
  name: row.name,
  origin: row.origin,
  searchSource: row.search_source,
  hiringScore: row.hiring_score === null ? null : Number(row.hiring_score),
  city: row.city,
  activity: row.activity,
  headcount: row.headcount_min === null ? null : { min: row.headcount_min, max: row.headcount_max },
  addedAt: row.added_at,
  lastVisitedAt: row.last_visited_at,
  notACompanyAt: row.not_a_company_at,
  domain: row.domain,
});

/** A headcount band as stored: whole non-negative figures, `max` not below `min`; none when its source gave none that reads. */
function headcountOf(company: Pick<LaBonneBoiteEntry, "headcount">): [number | null, number | null] {
  const { min, max } = company.headcount ?? {};
  if (typeof min !== "number" || !Number.isInteger(min) || min < 0) return [null, null];
  return [min, typeof max === "number" && Number.isInteger(max) && max >= min ? max : null];
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function createTargetCompanies(database: Pick<Pool, "query" | "connect">, options: TargetCompaniesOptions = {}): TargetCompanies {
  const now = options.now ?? (() => new Date());
  const officialDomains = options.officialDomains ?? createOfficialDomains(database);

  /** Whether `profileId` is one of the Candidate's Profiles. */
  const owns = async (candidateId: string, profileId: string) =>
    UUID.test(profileId) && (await database.query("SELECT 1 FROM profile WHERE id = $1 AND candidate_id = $2", [profileId, candidateId])).rows.length > 0;

  /**
   * The company the register lists under `name`, its SIREN and registered name; null when it lists none or cannot
   * answer; "sole_trader" when it lists the name as a sole trader's (a private person's).
   */
  async function registered(name: string, unreachable: "name_given" | "throw" = "name_given"): Promise<{ siren: string; name: string } | "sole_trader" | null> {
    if (!options.register) return null;
    try {
      const { companies, soleTraderNamed } = await options.register.search(name);
      if (soleTraderNamed) return "sole_trader";
      const found = companies.find((company) => company.active) ?? null;
      return found ? { siren: found.siren, name: found.name } : null;
    } catch (error) {
      if (unreachable === "throw") throw new CompanyRegisterUnreachable(error);
      return null;
    }
  }

  /** A name as kept: its spaces collapsed, within MAX_NAME_LENGTH; empty when nothing tells a company. */
  const tidied = (name: string) => {
    const typed = name.replace(/\s+/g, " ").trim().slice(0, MAX_NAME_LENGTH);
    return nameKey(typed) ? typed : "";
  };

  async function resolve(name: string, resolving: { unreachable?: "name_given" | "throw" } = {}): Promise<ResolvedTargetCompany> {
    const typed = tidied(name);
    if (!typed) return { ok: false, error: "invalid" };
    const found = await registered(typed, resolving.unreachable);
    if (found === "sole_trader") return { ok: false, error: "not_a_company" };
    return found
      ? { ok: true, name: found.name, companyKey: companyKeyOf({ siren: found.siren, name: found.name }), siren: found.siren }
      : { ok: true, name: typed, companyKey: companyKeyOf({ name: typed }), siren: null };
  }

  /**
   * The Profile's Target Companies its page shows (or the one with `id`): neither set aside nor « not a company », the
   * Candidate's own first, the latest added on top (the one just added shows under the form that added it), then La
   * Bonne Boite's by hiring score, then by name; with their Spontaneous Application while it exists.
   */
  async function shown(profileId: string, id?: string): Promise<ShownRow[]> {
    const { rows } = await database.query<ShownRow>(
      `SELECT ${COLUMNS.split(", ").map((column) => `t.${column}`).join(", ")}, ${DOMAIN("t")}, a.id AS spontaneous_application_id
         FROM target_company t
         LEFT JOIN application a ON a.id = t.spontaneous_application_id AND a.candidate_id = t.candidate_id
        WHERE t.profile_id = $1 AND t.set_aside_at IS NULL AND t.not_a_company_at IS NULL AND ($2::uuid IS NULL OR t.id = $2::uuid)
        ORDER BY t.origin = 'candidate' DESC, CASE WHEN t.origin = 'candidate' THEN t.added_at END DESC NULLS LAST, t.hiring_score DESC NULLS LAST, t.name, t.id`,
      [profileId, id ?? null],
    );
    return rows;
  }

  /** The Job Offers the Profile's Job Searches found, with their employer, newest first. */
  async function foundByJobSearches(candidateId: string, profileId: string) {
    const { rows } = await database.query<{ id: string; title: string; employer: string }>(
      `SELECT o.id, ${offerTitleFor("o", "$2")} AS title, o.employer FROM job_offer o
        WHERE o.employer IS NOT NULL AND ${visibleTo("$2", "o")}
          AND o.id IN (SELECT unnest(job_offer_ids) FROM job_search WHERE profile_id = $1 AND candidate_id = $2)
        ORDER BY o.created_at DESC, o.id`,
      [profileId, candidateId],
    );
    return rows;
  }

  return {
    async onProfile(candidateId, profileId) {
      if (!(await owns(candidateId, profileId))) return null;
      const [rows, offers] = await Promise.all([shown(profileId), foundByJobSearches(candidateId, profileId)]);
      return rows.map((row) => {
        const key = nameKey(row.name);
        return {
          ...companyOf(row),
          jobOffers: offers.filter((offer) => nameKey(offer.employer) === key).map(({ id, title }) => ({ id, title })),
          spontaneousApplicationId: row.spontaneous_application_id,
        };
      });
    },

    async find(candidateId, profileId, id) {
      if (!UUID.test(id) || !(await owns(candidateId, profileId))) return null;
      const row = (await shown(profileId, id))[0];
      return row ? companyOf(row) : null;
    },

    async ofSpontaneousApplication(applicationId) {
      if (!UUID.test(applicationId)) return null;
      const { rows } = await database.query<{ company_key: string; name: string }>(
        `SELECT company_key, name FROM target_company WHERE spontaneous_application_id = $1 ORDER BY added_at LIMIT 1`,
        [applicationId],
      );
      return rows[0] ? { companyKey: rows[0].company_key, name: rows[0].name } : null;
    },

    async prepareSpontaneousApplication(candidateId, profileId, id) {
      const notFound = { ok: false, error: "not_found" } as const;
      if (!UUID.test(id) || !options.jobOffers || !options.applications || !(await owns(candidateId, profileId))) return notFound;
      const company = (await shown(profileId, id))[0];
      if (!company) return notFound;
      if (company.spontaneous_application_id) return { ok: true, applicationId: company.spontaneous_application_id };
      const { rows } = await database.query<{ target_role: string }>("SELECT target_role FROM profile WHERE id = $1", [profileId]);
      const job = rows[0]?.target_role.trim();
      if (!job) return notFound;
      const captured = await options.jobOffers.capture(
        {
          title: job,
          // Its own text, so each company's (and each job's) is one Job Offer: shared by whoever applies there for it.
          content: `Candidature spontanée : ${job} chez ${company.name}${company.city ? ` (${company.city})` : ""}.`,
          employer: company.name,
          ...(company.city && { location: company.city }),
        },
        "candidate",
        { spontaneous: true },
      );
      if (!captured.ok) return notFound;
      const saved = await options.applications.save(candidateId, { jobOfferId: captured.jobOffer.id, profileId });
      if (!saved.ok) return notFound;
      await database.query("UPDATE target_company SET spontaneous_application_id = $3 WHERE id = $1 AND profile_id = $2", [id, profileId, saved.application.id]);
      return { ok: true, applicationId: saved.application.id };
    },

    async list(profileId) {
      if (!UUID.test(profileId)) return [];
      const { rows } = await database.query<Row>(`SELECT ${COLUMNS}, ${DOMAIN("target_company")} FROM target_company WHERE profile_id = $1 AND set_aside_at IS NULL`, [profileId]);
      return rows.map(companyOf);
    },

    async lastRefresh(profileId) {
      if (!UUID.test(profileId)) return null;
      const { rows } = await database.query<{ listing_key: string; refreshed_at: Date }>("SELECT listing_key, refreshed_at FROM target_company_refresh WHERE profile_id = $1", [profileId]);
      return rows[0] ? { key: rows[0].listing_key, at: rows[0].refreshed_at } : null;
    },

    async refresh(candidateId, profileId, listing, at) {
      // One company per key: an establishment's best score stands for its company.
      const byKey = new Map<string, LaBonneBoiteEntry & { key: string }>();
      for (const company of listing.companies) {
        const key = companyKeyOf(company);
        const kept = byKey.get(key);
        if (!kept || kept.hiringScore < company.hiringScore) byKey.set(key, { ...company, key });
      }
      const companies = [...byKey.values()];
      const client = await database.connect();
      try {
        await client.query("BEGIN");
        await client.query(
          `DELETE FROM target_company WHERE profile_id = $1 AND origin = 'la_bonne_boite' AND set_aside_at IS NULL AND NOT (company_key = ANY($2::text[]))`,
          [profileId, companies.map((company) => company.key)],
        );
        for (const company of companies) {
          await client.query(
            `INSERT INTO target_company (profile_id, candidate_id, company_key, name, origin, hiring_score, city, activity, headcount_min, headcount_max, added_at)
             VALUES ($1, $2, $3, $4, 'la_bonne_boite', $5, $6, $7, $8, $9, $10)
             ON CONFLICT (profile_id, company_key) DO UPDATE
               SET hiring_score = EXCLUDED.hiring_score, city = EXCLUDED.city, activity = EXCLUDED.activity,
                   headcount_min = EXCLUDED.headcount_min, headcount_max = EXCLUDED.headcount_max
             WHERE target_company.origin = 'la_bonne_boite'`,
            [profileId, candidateId, company.key, company.name.slice(0, MAX_NAME_LENGTH), company.hiringScore, company.city ?? null, company.activity ?? null, ...headcountOf(company), at],
          );
        }
        await client.query(
          `INSERT INTO target_company_refresh (profile_id, listing_key, refreshed_at) VALUES ($1, $2, $3)
           ON CONFLICT (profile_id) DO UPDATE SET listing_key = EXCLUDED.listing_key, refreshed_at = EXCLUDED.refreshed_at`,
          [profileId, listing.key, at],
        );
        await client.query("COMMIT");
      } catch (error) {
        await client.query("ROLLBACK").catch(() => undefined);
        throw error;
      } finally {
        client.release();
      }
    },

    async knownKeys(profileId) {
      if (!UUID.test(profileId)) return new Set();
      const { rows } = await database.query<{ company_key: string }>("SELECT company_key FROM target_company WHERE profile_id = $1", [profileId]);
      return new Set(rows.map((row) => row.company_key));
    },

    async addFound(candidateId, profileId, companies, at) {
      if (!UUID.test(profileId) || companies.length === 0) return 0;
      let added = 0;
      for (const company of companies) {
        const { rowCount } = await database.query(
          `INSERT INTO target_company (profile_id, candidate_id, company_key, name, origin, search_source, hiring_score, city, activity, headcount_min, headcount_max, added_at)
           SELECT $1, $2, $3, $4, 'search', $5, $6, $7, $8, $9, $10, $11 FROM profile WHERE id = $1 AND candidate_id = $2
           ON CONFLICT (profile_id, company_key) DO NOTHING`,
          [profileId, candidateId, company.companyKey, company.name.slice(0, MAX_NAME_LENGTH), company.source, company.hiringScore, company.city ?? null, company.activity ?? null, ...headcountOf(company), at],
        );
        added += rowCount ?? 0;
      }
      return added;
    },

    async visited(profileId, ids, at) {
      const valid = ids.filter((id) => UUID.test(id));
      if (valid.length === 0) return;
      await database.query("UPDATE target_company SET last_visited_at = $3 WHERE profile_id = $1 AND id = ANY($2::uuid[])", [profileId, valid, at]);
    },

    async notACompany(profileId, ids, at) {
      const valid = ids.filter((id) => UUID.test(id));
      if (valid.length === 0) return;
      await database.query("UPDATE target_company SET not_a_company_at = $3 WHERE profile_id = $1 AND id = ANY($2::uuid[])", [profileId, valid, at]);
    },

    async careersSites(companyKeys) {
      if (companyKeys.length === 0) return new Map();
      const { rows } = await database.query<{ company_key: string; url: string }>("SELECT company_key, url FROM company_careers_site WHERE company_key = ANY($1::text[])", [[...companyKeys]]);
      return new Map(rows.map((row) => [row.company_key, row.url]));
    },

    async keepCareersSite(companyKey, url, at) {
      await database.query(
        `INSERT INTO company_careers_site (company_key, url, found_at) VALUES ($1, $2, $3)
         ON CONFLICT (company_key) DO UPDATE SET url = EXCLUDED.url, found_at = EXCLUDED.found_at`,
        [companyKey, url, at],
      );
      // On the company's own domain, it is its Official domain; on an ATS platform, it is the platform's (#1263).
      await officialDomains.keep(companyKey, url, "careers_site");
    },

    resolve,

    async add(candidateId, profileId, name) {
      if (!tidied(name) || !(await owns(candidateId, profileId))) return { ok: false, error: "invalid" };
      const resolved = await resolve(name);
      if (!resolved.ok) return resolved;
      const company = { name: resolved.name, key: resolved.companyKey };
      const { rows } = await database.query<Row>(
        `INSERT INTO target_company (profile_id, candidate_id, company_key, name, origin, added_at)
         VALUES ($1, $2, $3, $4, 'candidate', $5)
         ON CONFLICT (profile_id, company_key) DO UPDATE SET origin = 'candidate', search_source = NULL, hiring_score = NULL
           WHERE target_company.origin IN ('la_bonne_boite', 'search') AND target_company.set_aside_at IS NULL
         RETURNING ${COLUMNS}, ${DOMAIN("target_company")}`,
        [profileId, candidateId, company.key, company.name, now()],
      );
      return rows[0] ? { ok: true, company: companyOf(rows[0]) } : { ok: false, error: "exists" };
    },

    async setAside(candidateId, profileId, id) {
      if (!UUID.test(id) || !UUID.test(profileId)) return false;
      const { rowCount } = await database.query(
        "UPDATE target_company SET set_aside_at = $4 WHERE id = $1 AND profile_id = $2 AND candidate_id = $3 AND set_aside_at IS NULL",
        [id, profileId, candidateId, now()],
      );
      return (rowCount ?? 0) > 0;
    },
  };
}

/** Creates or upgrades the Target Company tables. Run after the Profile table. Safe to run repeatedly. */
export async function migrateTargetCompanies(database: Pick<Pool, "query">): Promise<void> {
  // The shared companies (ADR-0122), whose Official domain a Target Company reads (#1263).
  await migrateCompanies(database);
  await database.query(`
    CREATE TABLE IF NOT EXISTS target_company (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      profile_id uuid NOT NULL REFERENCES profile (id) ON DELETE CASCADE,
      candidate_id text NOT NULL REFERENCES candidate (id) ON DELETE CASCADE,
      company_key text NOT NULL,
      name text NOT NULL,
      origin text NOT NULL CHECK (origin IN ('la_bonne_boite', 'candidate', 'search')),
      hiring_score real,
      city text,
      activity text,
      added_at timestamptz NOT NULL DEFAULT now(),
      last_visited_at timestamptz,
      set_aside_at timestamptz,
      UNIQUE (profile_id, company_key)
    );
    -- When the company register said it is not a company (a sole trader's, a SIREN it does not list): never picked again.
    ALTER TABLE target_company ADD COLUMN IF NOT EXISTS not_a_company_at timestamptz;
    -- La Bonne Boite's headcount band for the company (#409): max NULL for « min and more ».
    ALTER TABLE target_company ADD COLUMN IF NOT EXISTS headcount_min integer;
    ALTER TABLE target_company ADD COLUMN IF NOT EXISTS headcount_max integer;
    -- The Candidate's Spontaneous Application to it (#409); one they deleted is no longer theirs (read through application).
    ALTER TABLE target_company ADD COLUMN IF NOT EXISTS spontaneous_application_id uuid;
    CREATE INDEX IF NOT EXISTS target_company_candidate_id_idx ON target_company (candidate_id);
    -- Found by the Candidate's search (#1214): origin 'search', from La Bonne Boite or the company register.
    ALTER TABLE target_company DROP CONSTRAINT IF EXISTS target_company_origin_check;
    ALTER TABLE target_company ADD CONSTRAINT target_company_origin_check CHECK (origin IN ('la_bonne_boite', 'candidate', 'search'));
    ALTER TABLE target_company ADD COLUMN IF NOT EXISTS search_source text CHECK (search_source IN ('la_bonne_boite', 'register'));
    -- What a Profile's La Bonne Boite companies were last fetched for (its job and area) and when.
    CREATE TABLE IF NOT EXISTS target_company_refresh (
      profile_id uuid PRIMARY KEY REFERENCES profile (id) ON DELETE CASCADE,
      listing_key text NOT NULL,
      refreshed_at timestamptz NOT NULL
    );
    -- Public facts about companies, shared by every Profile: no Candidate here.
    CREATE TABLE IF NOT EXISTS company_careers_site (
      company_key text PRIMARY KEY,
      url text NOT NULL,
      found_at timestamptz NOT NULL
    );
  `);
  // The Candidate's latest search for Target Companies on each Profile (#1214).
  await migrateTargetCompanySearches(database);
}
