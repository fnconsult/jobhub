import type { SearchCriteria } from "@jobhub/shared";
import type { FrenchRegister, RegisterCriteria, RegisteredCompany } from "@jobhub/web/company-register";
import type { TargetCompanySearchOutcome } from "@jobhub/web/target-companies";
import { describe, expect, it } from "vitest";
import type { LaBonneBoite, LaBonneBoiteArea, LaBonneBoiteCompany } from "../job-discovery/france-travail/la-bonne-boite";
import type { RomeResolution } from "../job-discovery/france-travail/rome-resolution";
import { memoryTargetCompanies } from "../job-discovery/target-companies/testing";
import { createTargetCompanySearch, interleaved, laBonneBoiteShare } from "./index";

const NOW = new Date("2026-12-02T09:00:00Z");

const criteria = (more: Partial<SearchCriteria>): SearchCriteria => ({
  targetRole: "Directeur financier",
  locations: ["Lyon"],
  contractTypes: [],
  remoteWorkOptions: [],
  sectors: [],
  subsectors: [],
  domains: [],
  ...more,
});

/** A SIRET of the n-th made-up company. */
const siretOf = (n: number) => `${String(300_000_000 + n)}00011`;
const lbbCompany = (n: number, hiringScore: number, more: Partial<LaBonneBoiteCompany> = {}): LaBonneBoiteCompany => ({ siret: siretOf(n), name: `LBB ${n}`, hiringScore, city: "Lyon", ...more });
const registered = (n: number, min: number, more: Partial<RegisteredCompany> = {}): RegisteredCompany => ({
  siren: siretOf(n).slice(0, 9),
  name: `REG ${n}`,
  active: true,
  activity: "29.10Z",
  city: "LYON",
  headcount: { min, max: min * 2 },
  financials: [],
  executiveRoles: [],
  ...more,
});

interface World {
  criteria?: SearchCriteria;
  archived?: boolean;
  /** La Bonne Boite's companies by commune code (or place); null: France Travail off; "refused": it refuses. */
  laBonneBoite?: Record<string, LaBonneBoiteCompany[]> | null | "refused";
  /** The register's companies by département. */
  register?: Record<string, RegisteredCompany[]>;
  registerDown?: boolean;
  /** SIRENs the register lists as sole traders. */
  soleTraders?: string[];
  /** Places by name. */
  places?: Record<string, { cityCode: string | null; departement: string | null }>;
}

function world(given: World = {}) {
  const store = memoryTargetCompanies();
  const asked = { laBonneBoite: [] as { job: RomeResolution; area: LaBonneBoiteArea }[], register: [] as RegisterCriteria[], bySiren: [] as string[], domainJobs: [] as string[][] };
  const finished: TargetCompanySearchOutcome[] = [];
  const laBonneBoite: LaBonneBoite = {
    async search(query) {
      asked.laBonneBoite.push(query);
      if (given.laBonneBoite === "refused") return { ok: false, reason: "refused", detail: "401", calls: 1 };
      const area = "citycode" in query.area ? query.area.citycode : query.area.location;
      return { ok: true, companies: (given.laBonneBoite as Record<string, LaBonneBoiteCompany[]>)?.[area] ?? [], calls: 1 };
    },
  };
  const register: FrenchRegister = {
    async find(query) {
      asked.register.push(query);
      if (given.registerDown) throw new Error("register down");
      return given.register?.[query.departement] ?? [];
    },
    async search(siren) {
      asked.bySiren.push(siren);
      const soleTrader = given.soleTraders?.includes(siren) ?? false;
      return { companies: soleTrader ? [] : [registered(0, 10, { siren })], soleTraderNamed: soleTrader };
    },
  };
  const search = createTargetCompanySearch({
    profiles: { get: async (candidateId, profileId) => (candidateId === "marie" && profileId === "p-daf" ? { archived: given.archived ?? false, searchCriteria: given.criteria ?? criteria({ domains: ["M12"] }) } : null) },
    store,
    searches: { finish: async (_profileId, outcome) => void finished.push(outcome) },
    laBonneBoite: () => (given.laBonneBoite === null ? null : laBonneBoite),
    register,
    places: { place: async (location) => given.places?.[location] ?? { Lyon: { cityCode: "69123", departement: "69" }, Grenoble: { cityCode: "38185", departement: "38" } }[location] ?? null },
    domainJobs: async (domains) => {
      asked.domainJobs.push([...domains]);
      return domains.flatMap((domain) => [`${domain}01`, `${domain}02`]);
    },
    industries: async () => ({ sectors: [], subsectors: [{ code: "29", parent: "C", label: { fr: "Industrie automobile" } }], domains: [] }),
    now: () => NOW,
    log: () => {},
  });
  const run = async () => {
    const outcome = await search.run({ candidateId: "marie", profileId: "p-daf" });
    return { outcome, finished, companies: await store.list("p-daf") };
  };
  return { store, asked, run };
}

describe("spreading the companies found between the sources and the places", () => {
  it("takes each place's best in turn, each company once, none already held", () => {
    const key = (name: string) => ({ companyKey: name, name });
    expect(interleaved([[key("a1"), key("a2"), key("a3")], [key("b1"), key("a1"), key("b2")]], new Set(["b2"])).map((company) => company.name)).toEqual(["a1", "b1", "a2", "a3"]);
  });

  it("gives La Bonne Boite at least half of the companies, all when the register has too few, and the register the rest", () => {
    expect(laBonneBoiteShare({ laBonneBoite: 30, register: 30, max: 20 })).toBe(10);
    expect(laBonneBoiteShare({ laBonneBoite: 30, register: 4, max: 20 })).toBe(16);
    expect(laBonneBoiteShare({ laBonneBoite: 3, register: 30, max: 20 })).toBe(3);
    expect(laBonneBoiteShare({ laBonneBoite: 30, register: 0, max: 20 })).toBe(20);
    expect(laBonneBoiteShare({ laBonneBoite: 30, register: 30, max: 5 })).toBe(3);
  });
});

describe("the Candidate's search for Target Companies (#1214)", () => {
  it("asks La Bonne Boite for the Domains' ROME jobs within 30 km of each place, and adds its companies found by the search", async () => {
    const { asked, run } = world({
      criteria: criteria({ domains: ["M12", "M13"], locations: ["Lyon", "Grenoble"] }),
      laBonneBoite: { "69123": [lbbCompany(1, 90, { activity: "Conseil", headcount: { min: 50, max: 99 } }), lbbCompany(2, 70)], "38185": [lbbCompany(3, 80)] },
    });

    const { outcome, finished, companies } = await run();

    expect(asked.domainJobs).toEqual([["M12", "M13"]]);
    expect(asked.laBonneBoite).toEqual([
      { job: { by: "domains", codes: ["M1201", "M1202", "M1301", "M1302"] }, area: { citycode: "69123", distanceKm: 30 } },
      { job: { by: "domains", codes: ["M1201", "M1202", "M1301", "M1302"] }, area: { citycode: "38185", distanceKm: 30 } },
    ]);
    expect(outcome).toEqual({ added: 3 });
    expect(finished).toEqual([{ added: 3 }]);
    expect(companies.map(({ name, origin, searchSource, hiringScore, activity, headcount, addedAt }) => ({ name, origin, searchSource, hiringScore, activity, headcount, addedAt }))).toEqual([
      { name: "LBB 1", origin: "search", searchSource: "la_bonne_boite", hiringScore: 90, activity: "Conseil", headcount: { min: 50, max: 99 }, addedAt: NOW },
      { name: "LBB 3", origin: "search", searchSource: "la_bonne_boite", hiringScore: 80, activity: null, headcount: null, addedAt: NOW },
      { name: "LBB 2", origin: "search", searchSource: "la_bonne_boite", hiringScore: 70, activity: null, headcount: null, addedAt: NOW },
    ]);
    // Never asked of the register: no Sector.
    expect(asked.register).toEqual([]);
  });

  it("asks the company register for the Sectors in each place's département, by Subsector where one is chosen, naming each by its Subsector", async () => {
    const { asked, run } = world({
      criteria: criteria({ sectors: ["C", "K"], subsectors: ["29"], locations: ["Lyon", "Grenoble"] }),
      register: { "69": [registered(1, 250), registered(2, 50)], "38": [registered(3, 1000)] },
    });

    const { outcome, companies } = await run();

    expect(asked.register).toEqual([
      { sections: ["K"], departement: "69" },
      { divisions: ["29"], departement: "69" },
      { sections: ["K"], departement: "38" },
      { divisions: ["29"], departement: "38" },
    ]);
    expect(outcome).toEqual({ added: 3 });
    expect(companies.map(({ name, companyKey, searchSource, hiringScore, city, activity, headcount }) => ({ name, companyKey, searchSource, hiringScore, city, activity, headcount }))).toEqual([
      { name: "REG 1", companyKey: "siren:300000001", searchSource: "register", hiringScore: null, city: "LYON", activity: "Industrie automobile", headcount: { min: 250, max: 500 } },
      { name: "REG 3", companyKey: "siren:300000003", searchSource: "register", hiringScore: null, city: "LYON", activity: "Industrie automobile", headcount: { min: 1000, max: 2000 } },
      { name: "REG 2", companyKey: "siren:300000002", searchSource: "register", hiringScore: null, city: "LYON", activity: "Industrie automobile", headcount: { min: 50, max: 100 } },
    ]);
    // Neither La Bonne Boite nor the ROME jobs: no Domain.
    expect(asked.laBonneBoite).toEqual([]);
    expect(asked.domainJobs).toEqual([]);
  });

  it("adds at most 20 new companies, La Bonne Boite's first, none the Profile holds already (set aside included), a company given by both once with La Bonne Boite's hiring potential", async () => {
    const { store, run } = world({
      criteria: criteria({ domains: ["M12"], sectors: ["C"] }),
      laBonneBoite: { "69123": Array.from({ length: 15 }, (_, index) => lbbCompany(index + 1, 99 - index)) },
      register: { "69": [registered(1, 5000), ...Array.from({ length: 15 }, (_, index) => registered(100 + index, 1000 - index))] },
    });
    store.addOwn("p-daf", { name: "LBB 2", siren: siretOf(2).slice(0, 9) }, NOW);
    const held = store.addOwn("p-daf", { name: "REG 100", siren: siretOf(100).slice(0, 9) }, NOW);
    store.setAside("p-daf", held.id);

    const { outcome, companies } = await run();

    expect(outcome).toEqual({ added: 20 });
    const found = companies.filter((company) => company.origin === "search");
    expect(found).toHaveLength(20);
    expect(new Set(found.map((company) => company.companyKey)).size).toBe(20);
    expect(found.filter((company) => company.searchSource === "la_bonne_boite").map((company) => company.name)).toEqual(["LBB 1", "LBB 3", "LBB 4", "LBB 5", "LBB 6", "LBB 7", "LBB 8", "LBB 9", "LBB 10", "LBB 11"]);
    expect(found.find((company) => company.name === "LBB 1")?.hiringScore).toBe(99);
    expect(found.filter((company) => company.searchSource === "register").map((company) => company.name)).toEqual(["REG 101", "REG 102", "REG 103", "REG 104", "REG 105", "REG 106", "REG 107", "REG 108", "REG 109", "REG 110"]);
  });

  it("never adds a sole trader La Bonne Boite gives, the register asked by SIREN alone (ADR-0007)", async () => {
    const { asked, run } = world({ laBonneBoite: { "69123": [lbbCompany(1, 90), lbbCompany(2, 80)] }, soleTraders: [siretOf(1).slice(0, 9)] });

    const { outcome, companies } = await run();

    expect(outcome).toEqual({ added: 1 });
    expect(companies.map((company) => company.name)).toEqual(["LBB 2"]);
    expect(asked.bySiren).toEqual([siretOf(1).slice(0, 9), siretOf(2).slice(0, 9)]);
  });

  it("goes on with the other source when one fails, and fails when every source asked failed", async () => {
    const partly = world({ criteria: criteria({ domains: ["M12"], sectors: ["C"] }), laBonneBoite: "refused", register: { "69": [registered(1, 100)] } });
    expect((await partly.run()).outcome).toEqual({ added: 1 });

    const failing = world({ criteria: criteria({ domains: ["M12"], sectors: ["C"] }), laBonneBoite: "refused", registerDown: true });
    const { outcome, finished, companies } = await failing.run();
    expect(outcome).toEqual({ failed: "sources_unavailable" });
    expect(finished).toEqual([{ failed: "sources_unavailable" }]);
    expect(companies).toEqual([]);
  });

  it("fails without France Travail for Domains alone, and adds nothing new when every company is held already", async () => {
    expect((await world({ laBonneBoite: null }).run()).outcome).toEqual({ failed: "sources_unavailable" });

    const held = world({ laBonneBoite: { "69123": [lbbCompany(1, 90)] } });
    held.store.addOwn("p-daf", { name: "LBB 1", siren: siretOf(1).slice(0, 9) }, NOW);
    expect((await held.run()).outcome).toEqual({ added: 0 });
  });

  it("asks La Bonne Boite around the place itself when it names no commune, and the register only where a département is known", async () => {
    const { asked, run } = world({ criteria: criteria({ domains: ["M12"], sectors: ["C"], locations: ["Île-de-France"] }), laBonneBoite: {}, places: {} });

    await run();

    expect(asked.laBonneBoite.map((query) => query.area)).toEqual([{ location: "Île-de-France" }]);
    expect(asked.register).toEqual([]);
  });

  it("does nothing for a Profile gone, archived, or with no Sector, Subsector nor Domain", async () => {
    for (const given of [{ archived: true }, { criteria: criteria({}) }]) {
      const { asked, run } = world(given);
      expect((await run()).outcome).toEqual({ failed: "profile_unavailable" });
      expect(asked.laBonneBoite).toEqual([]);
    }
  });
});
