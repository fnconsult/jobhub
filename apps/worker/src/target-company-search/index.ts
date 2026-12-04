/**
 * « Rechercher des entreprises » (#1214): the worker's side of the Candidate's search for Target Companies by their
 * Profile's Search Criteria, queued by the web app (`target-companies.search`, apps/web/src/target-companies/search.ts).
 *
 *   const search = createTargetCompanySearch({ profiles, store, searches, laBonneBoite, register, places, domainJobs });
 *   await search.run({ candidateId, profileId }); // { added: 12 } | { failed: "sources_unavailable" | "profile_unavailable" }
 *
 * Two free sources, each place of the Search Criteria asked (up to 5), not only the first:
 *  - the Domains → La Bonne Boite, for the ROME jobs of those Domains (the reference data's), within 30 km of each
 *    place's commune (else around the place as it reads it), best hiring potential first;
 *  - the Sectors and Subsectors → the company register, the active companies of 10 employees or more in each place's
 *    département, by Subsector where one is chosen in a Sector, else by Sector; largest first.
 * At most MAX_FOUND_PER_SEARCH new companies, spread between the sources (La Bonne Boite at least half, all when the
 * register has too few) and between the places (each place's best in turn). A company the Profile holds already (by its
 * key, set aside ones included) is never added again; one both sources give is added once, with La Bonne Boite's
 * hiring potential. A sole trader La Bonne Boite gives (a private person's name) is never added: the register is asked
 * by its SIREN first (ADR-0007), the register itself never giving one. Only codes and places leave: nothing of the
 * Candidate. No AI, no Plan Quota: the web app's one search an hour per Profile is the bound.
 *
 * A source that fails is skipped; the search fails only when every source it asked failed, or none could be asked
 * (France Travail not configured for Domains alone). Never throws: the outcome is written to the Profile's search.
 */
import { sectorOf, type IndustryReference, type SearchCriteria } from "@jobhub/shared";
import type { FrenchRegister, RegisteredCompany } from "@jobhub/web/company-register";
import {
  companyKeyOf,
  MAX_FOUND_PER_SEARCH,
  webSearchableName,
  type FoundCompany,
  type TargetCompanySearches,
  type TargetCompanySearchOutcome,
  type TargetCompanyStore,
} from "@jobhub/web/target-companies";
import type { LaBonneBoite, LaBonneBoiteCompany } from "../job-discovery/france-travail/la-bonne-boite";
import { DEFAULT_RADIUS_KM, type CityCodes } from "../job-discovery/target-companies";

export interface TargetCompanySearchDeps {
  /** The Profile's Search Criteria, scoped to its Candidate. Satisfied by the web app's Profiles module. */
  profiles: { get(candidateId: string, profileId: string): Promise<{ archived: boolean; searchCriteria: SearchCriteria } | null> };
  store: Pick<TargetCompanyStore, "knownKeys" | "addFound">;
  searches: Pick<TargetCompanySearches, "finish">;
  /** La Bonne Boite, asked on each search: null without France Travail's credentials. */
  laBonneBoite: () => LaBonneBoite | null;
  register: FrenchRegister;
  places: Pick<CityCodes, "place">;
  /** The ROME jobs of the Domains (the reference data's `domainJobs`). */
  domainJobs: (domains: readonly string[]) => Promise<string[]>;
  /** The Subsectors' labels, a register company's activity is named by. Default: none, its NAF code then. */
  industries?: () => Promise<IndustryReference>;
  /** Default: MAX_FOUND_PER_SEARCH. */
  max?: number;
  now?: () => Date;
  log?: (line: string) => void;
}

export interface TargetCompanySearch {
  /** Runs the Profile's search and writes its outcome to it. Never throws. */
  run(target: { candidateId: string; profileId: string }): Promise<TargetCompanySearchOutcome>;
}

type Keyed = Pick<FoundCompany, "companyKey" | "name">;

/** Each list's best in turn (a place's), each company once, none of `excluded`. */
export function interleaved<T extends Keyed>(lists: readonly (readonly T[])[], excluded: ReadonlySet<string>): T[] {
  const seen = new Set(excluded);
  const out: T[] = [];
  for (let rank = 0; lists.some((list) => rank < list.length); rank++) {
    for (const list of lists) {
      const company = list[rank];
      if (!company || seen.has(company.companyKey)) continue;
      seen.add(company.companyKey);
      out.push(company);
    }
  }
  return out;
}

/** How many of the `max` La Bonne Boite gives: at least half, all those the register cannot fill, never more than it has. */
export function laBonneBoiteShare({ laBonneBoite, register, max }: { laBonneBoite: number; register: number; max: number }): number {
  return Math.min(laBonneBoite, Math.max(Math.ceil(max / 2), max - register));
}

const foundOfLaBonneBoite = (company: LaBonneBoiteCompany): FoundCompany => ({
  companyKey: companyKeyOf(company),
  name: company.name,
  source: "la_bonne_boite",
  hiringScore: company.hiringScore,
  ...(company.city && { city: company.city }),
  ...(company.activity && { activity: company.activity }),
  ...(company.headcount && { headcount: company.headcount }),
});

/** A Sector's own choice: its Subsectors chosen, else the Sector itself. */
function registerQueries(criteria: SearchCriteria): { sections?: string[]; divisions?: string[] }[] {
  const divisions = criteria.subsectors.filter((code) => sectorOf(code));
  const sections = criteria.sectors.filter((sector) => !divisions.some((code) => sectorOf(code) === sector));
  return [...(sections.length > 0 ? [{ sections }] : []), ...(divisions.length > 0 ? [{ divisions }] : [])];
}

export function createTargetCompanySearch(deps: TargetCompanySearchDeps): TargetCompanySearch {
  const log = deps.log ?? ((line: string) => console.info(line));
  const now = deps.now ?? (() => new Date());
  const max = deps.max ?? MAX_FOUND_PER_SEARCH;
  const message = (error: unknown) => (error instanceof Error ? error.message : String(error));

  /** La Bonne Boite's companies for the Domains, one list per place; null when it could not be asked or answered none of them. */
  async function fromLaBonneBoite(criteria: SearchCriteria, places: Awaited<ReturnType<CityCodes["place"]>>[]): Promise<FoundCompany[][] | null> {
    const laBonneBoite = deps.laBonneBoite();
    if (!laBonneBoite) return null;
    const codes = await deps.domainJobs(criteria.domains);
    if (codes.length === 0) {
      log("[target-company-search] the Domains' ROME jobs are not known yet: La Bonne Boite not asked");
      return null;
    }
    const lists: FoundCompany[][] = [];
    let answered = false;
    for (const [index, location] of criteria.locations.entries()) {
      const cityCode = places[index]?.cityCode;
      const area = cityCode ? { citycode: cityCode, distanceKm: DEFAULT_RADIUS_KM } : { location };
      const found = await laBonneBoite.search({ job: { by: "domains", codes }, area }, now());
      if (!found.ok) {
        log(`[target-company-search] La Bonne Boite ${found.reason}: ${found.detail}`);
        continue;
      }
      answered = true;
      lists.push([...found.companies].sort((a, b) => b.hiringScore - a.hiringScore).map(foundOfLaBonneBoite));
    }
    return answered ? lists : null;
  }

  /** The register's companies for the Sectors, one list per place with a département; null when it answered none of them. */
  async function fromRegister(criteria: SearchCriteria, places: Awaited<ReturnType<CityCodes["place"]>>[]): Promise<FoundCompany[][] | null> {
    const labels = new Map(((await deps.industries?.().catch(() => null))?.subsectors ?? []).map((entry) => [entry.code, entry.label.fr]));
    const activityOf = (company: RegisteredCompany) => (company.activity ? (labels.get(company.activity.slice(0, 2)) ?? company.activity) : undefined);
    const queries = registerQueries(criteria);
    const lists: FoundCompany[][] = [];
    let answered = false;
    for (const place of places) {
      if (!place?.departement) continue;
      const found: RegisteredCompany[] = [];
      for (const query of queries) {
        try {
          found.push(...(await deps.register.find({ ...query, departement: place.departement })));
          answered = true;
        } catch (error) {
          log(`[target-company-search] the company register could not answer: ${message(error)}`);
        }
      }
      lists.push(
        [...found]
          .sort((a, b) => (b.headcount?.min ?? 0) - (a.headcount?.min ?? 0))
          .map((company) => {
            const activity = activityOf(company);
            return {
              companyKey: companyKeyOf({ siren: company.siren, name: company.name }),
              name: company.name,
              source: "register" as const,
              hiringScore: null,
              ...(company.city && { city: company.city }),
              ...(activity && { activity }),
              ...(company.headcount && { headcount: company.headcount }),
            };
          }),
      );
    }
    return answered ? lists : null;
  }

  /** Up to `count` of `ordered`, in order, a sole trader the register names by its SIREN left out (ADR-0007). */
  async function companiesOnly(ordered: readonly FoundCompany[], count: number): Promise<FoundCompany[]> {
    const kept: FoundCompany[] = [];
    for (const company of ordered) {
      if (kept.length >= count) break;
      // The register unreachable: kept, as Job discovery asks it again before any web search of its name.
      const vetted = await webSearchableName(deps.register, company);
      if ("refused" in vetted && vetted.refused === "not_a_company") continue;
      kept.push(company);
    }
    return kept;
  }

  async function search({ candidateId, profileId }: { candidateId: string; profileId: string }): Promise<TargetCompanySearchOutcome> {
    const profile = await deps.profiles.get(candidateId, profileId);
    const criteria = profile && !profile.archived ? profile.searchCriteria : null;
    const wantsRegister = !!criteria && criteria.sectors.length + criteria.subsectors.length > 0;
    const wantsLaBonneBoite = !!criteria && criteria.domains.length > 0;
    if (!criteria || (!wantsRegister && !wantsLaBonneBoite)) return { failed: "profile_unavailable" };

    const places = await Promise.all(criteria.locations.map((location) => deps.places.place(location)));
    const [laBonneBoite, register] = await Promise.all([
      wantsLaBonneBoite ? fromLaBonneBoite(criteria, places) : null,
      wantsRegister ? fromRegister(criteria, places) : null,
    ]);
    if (!laBonneBoite && !register) return { failed: "sources_unavailable" };

    const known = await deps.store.knownKeys(profileId);
    const byLaBonneBoite = interleaved(laBonneBoite ?? [], known);
    // A company both give is La Bonne Boite's, with its hiring potential.
    const fromBoth = new Set((laBonneBoite ?? []).flat().map((company) => company.companyKey));
    const byRegister = interleaved(register ?? [], new Set([...known, ...fromBoth]));
    const share = laBonneBoiteShare({ laBonneBoite: byLaBonneBoite.length, register: byRegister.length, max });
    const picked = await companiesOnly(byLaBonneBoite, share);
    const found = [...picked, ...byRegister.slice(0, max - picked.length)];
    return { added: await deps.store.addFound(candidateId, profileId, found, now()) };
  }

  return {
    async run(target) {
      let outcome: TargetCompanySearchOutcome;
      try {
        outcome = await search(target);
      } catch (error) {
        log(`[target-company-search] profile ${target.profileId}: the search failed: ${message(error)}`);
        outcome = { failed: "error" };
      }
      log(`[target-company-search] profile ${target.profileId}: ${"added" in outcome ? `${outcome.added} new Target Companies` : `failed (${outcome.failed})`}`);
      await deps.searches.finish(target.profileId, outcome, now()).catch((error: unknown) => log(`[target-company-search] the outcome could not be recorded: ${message(error)}`));
      return outcome;
    },
  };
}
