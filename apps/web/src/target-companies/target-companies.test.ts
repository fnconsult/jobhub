import type { MasterCvContent } from "@jobhub/shared";
import type { Pool } from "pg";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { CompanyRegister, RegisteredCompany } from "../company-dossiers/french-register";
import { createApplications, migrateApplications, type Applications } from "../applications";
import { createJobOffers, migrateJobOffers, type JobOffers } from "../job-offers";
import { migrateJobSearches } from "../job-searches";
import { createProfiles, migrateProfiles } from "../profiles";
import { createThrowawayDatabase, type ThrowawayDatabase } from "../test-support/throwaway-database";
import { createOfficialDomains } from "../company-dossiers/official-domains";
import { companyKeyOf, CompanyRegisterUnreachable, createTargetCompanies, migrateTargetCompanies, resolvedWebSearchName, webSearchableName, type TargetCompanies } from "./index";

const connectionString = process.env.DATABASE_URL;
const NOW = new Date("2026-10-26T08:00:00Z");
const LATER = new Date("2026-11-30T08:00:00Z");

const masterCv: MasterCvContent = {
  fullName: "Marie Dupont",
  headline: "Directrice financière",
  email: "marie.dupont@example.fr",
  phone: "",
  location: "Lyon",
  summary: "",
  experience: [],
  education: [],
  skills: [],
  languages: [],
};

const acme = { siret: "55210055400013", name: "ACME INDUSTRIE", hiringScore: 82.5, city: "Lyon", activity: "Fabrication de machines" };
const beta = { siret: "38012986600025", name: "BETA LOGISTIQUE", hiringScore: 64, city: "Vénissieux" };
const gamma = { siret: "41234567800011", name: "GAMMA CONSEIL", hiringScore: 70 };

/** The register listing `companies` under any name. */
const register = (companies: Partial<RegisteredCompany>[]): CompanyRegister => ({
  search: async () => ({ companies: companies.map((company) => ({ siren: "", name: "", active: true, financials: [], executiveRoles: [], ...company })), soleTraderNamed: false }),
});

describe("companyKeyOf", () => {
  it("knows a company by its SIREN, from an establishment's SIRET too, else by its name without case, accents or legal form", () => {
    expect(companyKeyOf({ siret: "55210055400013", name: "ACME" })).toBe("siren:552100554");
    expect(companyKeyOf({ siren: "552100554", name: "Acme" })).toBe("siren:552100554");
    expect(companyKeyOf({ name: "Société Générale SA" })).toBe("name:societe generale");
  });
});

describe("webSearchableName: a Target Company's name goes to the web search only as a company's (ADR-0007)", () => {
  /** The register: ACME a company (SIREN 552100554), JEAN DUPONT a sole trader (SIREN 812345678); the queries asked. */
  const asked: string[] = [];
  const fake: CompanyRegister = {
    search: async (query) => {
      asked.push(query);
      const q = query.trim().toLowerCase();
      return {
        companies: q === "552100554" || q === "acme industrie" ? [{ siren: "552100554", name: "ACME INDUSTRIE", active: true, financials: [], executiveRoles: [] }] : [],
        soleTraderNamed: q === "812345678" || q === "jean dupont",
      };
    },
  };

  it("sends a company's name when the register lists its SIREN as a company, asking it by SIREN alone", async () => {
    asked.length = 0;
    expect(await webSearchableName(fake, { companyKey: "siren:552100554", name: "ACME" })).toEqual({ name: "ACME" });
    expect(asked).toEqual(["552100554"]);
  });

  it("never sends the name of a sole trader, nor of a SIREN the register does not list", async () => {
    asked.length = 0;
    expect(await webSearchableName(fake, { companyKey: "siren:812345678", name: "JEAN DUPONT" })).toEqual({ refused: "not_a_company" });
    expect(await webSearchableName(fake, { companyKey: "siren:999999999", name: "GHOST SARL" })).toEqual({ refused: "not_a_company" });
    expect(asked).toEqual(["812345678", "999999999"]);
  });

  it("for a name without SIREN, sends it unless the register lists it as a sole trader's or it holds a SIREN", async () => {
    expect(await webSearchableName(fake, { companyKey: "name:globex robotics", name: "Globex Robotics GmbH" })).toEqual({ name: "Globex Robotics GmbH" });
    expect(await webSearchableName(fake, { companyKey: "name:jean dupont", name: "Jean Dupont" })).toEqual({ refused: "not_a_company" });
    expect(await webSearchableName(fake, { companyKey: "name:812 345 678", name: "812 345 678" })).toEqual({ refused: "not_a_company" });
  });

  it("sends nothing when the register cannot answer", async () => {
    const down: CompanyRegister = {
      search: async () => {
        throw new Error("register down");
      },
    };
    expect(await webSearchableName(down, { companyKey: "siren:552100554", name: "ACME" })).toEqual({ refused: "register_unavailable" });
    expect(await webSearchableName(down, { companyKey: "name:globex robotics", name: "Globex Robotics" })).toEqual({ refused: "register_unavailable" });
  });
});

describe("resolvedWebSearchName: the name a company `resolve` gave carries to the web search (the Employer lookup, ADR-0007, ADR-0136)", () => {
  it("its registered name when the register lists it as a company", () => {
    expect(resolvedWebSearchName({ ok: true, name: "EXEMPLE ROBOTIQUE", companyKey: "siren:552100554", siren: "552100554" })).toEqual({ name: "EXEMPLE ROBOTIQUE" });
  });

  it("no name when the register does not list it: neither the name given, nor a SIREN or a SIRET (#1317)", () => {
    expect(resolvedWebSearchName({ ok: true, name: "Exemple Robotique", companyKey: "name:exemple robotique", siren: null })).toEqual({ refused: "not_a_company" });
    expect(resolvedWebSearchName({ ok: true, name: "812 345 678", companyKey: "name:812 345 678", siren: null })).toEqual({ refused: "not_a_company" });
    expect(resolvedWebSearchName({ ok: true, name: "812 345 678 00014", companyKey: "name:812 345 678 00014", siren: null })).toEqual({ refused: "not_a_company" });
  });
});

describe("resolve: the company a name would be added as, without adding it (#1157)", () => {
  /** No database: resolving reads only the company register. */
  const noDatabase = {} as Pool;

  it("gives the register's name and SIREN when it lists the company, else the name given, tidied", async () => {
    expect(await createTargetCompanies(noDatabase, { register: register([{ siren: "552100554", name: "ACME INDUSTRIE" }]) }).resolve(" acme ")).toEqual({
      ok: true,
      name: "ACME INDUSTRIE",
      companyKey: "siren:552100554",
      siren: "552100554",
    });
    expect(await createTargetCompanies(noDatabase, { register: register([]) }).resolve("  Tisserands   du Rhône ")).toEqual({
      ok: true,
      name: "Tisserands du Rhône",
      companyKey: "name:tisserands du rhone",
      siren: null,
    });
    expect(await createTargetCompanies(noDatabase).resolve("Exemple Industrie")).toMatchObject({ ok: true, name: "Exemple Industrie", siren: null });
  });

  it("refuses an empty name, and one the register lists as a sole trader's, a private person's (ADR-0007)", async () => {
    const soleTrader = createTargetCompanies(noDatabase, { register: { search: async () => ({ companies: [], soleTraderNamed: true }) } });

    expect(await soleTrader.resolve("Jean Dupont")).toEqual({ ok: false, error: "not_a_company" });
    expect(await soleTrader.resolve("  ")).toEqual({ ok: false, error: "invalid" });
  });

  it("keeps the name given when the register cannot answer", async () => {
    const down = createTargetCompanies(noDatabase, { register: { search: async () => Promise.reject(new Error("register down")) } });

    expect(await down.resolve("Exemple Industrie")).toMatchObject({ ok: true, name: "Exemple Industrie", companyKey: "name:exemple industrie" });
  });

  it("says the register did not answer when asked to (the Employer lookup tries again later, ADR-0136)", async () => {
    const down = createTargetCompanies(noDatabase, { register: { search: async () => Promise.reject(new Error("register down")) } });

    await expect(down.resolve("Exemple Industrie", { unreachable: "throw" })).rejects.toBeInstanceOf(CompanyRegisterUnreachable);
    // Its answers are the same otherwise.
    const listed = createTargetCompanies(noDatabase, { register: register([{ siren: "552100554", name: "ACME INDUSTRIE" }]) });
    expect(await listed.resolve(" acme ", { unreachable: "throw" })).toMatchObject({ ok: true, companyKey: "siren:552100554" });
  });
});

describe.skipIf(!connectionString)("Target Companies (needs Postgres: DATABASE_URL)", () => {
  let throwaway: ThrowawayDatabase;
  let database: Pool;
  let targets: TargetCompanies;
  let profileId: string;
  let otherProfileId: string;

  async function newProfile(candidateId: string): Promise<string> {
    await database.query("INSERT INTO candidate (id) VALUES ($1) ON CONFLICT DO NOTHING", [candidateId]);
    const created = await createProfiles(database).create(candidateId, { masterCv, searchCriteria: { targetRole: "Directeur financier", locations: ["Lyon"] } });
    if (!created.ok) throw new Error("fixture Profile refused");
    return created.profile.id;
  }

  beforeEach(async () => {
    throwaway = await createThrowawayDatabase("test_target_companies");
    database = throwaway.pool;
    // The candidate table as far as Profiles need it.
    await database.query("CREATE TABLE IF NOT EXISTS candidate (id text PRIMARY KEY)");
    await migrateProfiles(database);
    await migrateJobOffers(database);
    await migrateApplications(database);
    await migrateJobSearches(database);
    await migrateTargetCompanies(database);
    await migrateTargetCompanies(database);
    targets = createTargetCompanies(database, { now: () => NOW, register: register([{ siren: "552100554", name: "ACME INDUSTRIE" }]) });
    profileId = await newProfile("candidate-1");
    otherProfileId = await newProfile("candidate-2");
  }, 60_000);
  afterEach(async () => {
    await throwaway.drop();
  }, 60_000);

  it("keeps La Bonne Boite's companies for the Profile, with what they were fetched for and when", async () => {
    expect(await targets.lastRefresh(profileId)).toBeNull();

    await targets.refresh("candidate-1", profileId, { key: "directeur financier|lyon", companies: [acme, beta] }, NOW);

    expect(await targets.lastRefresh(profileId)).toEqual({ key: "directeur financier|lyon", at: NOW });
    const listed = await targets.list(profileId);
    expect(listed.map(({ name, companyKey, origin, hiringScore, city }) => ({ name, companyKey, origin, hiringScore, city })).sort((a, b) => a.name.localeCompare(b.name))).toEqual([
      { name: "ACME INDUSTRIE", companyKey: "siren:552100554", origin: "la_bonne_boite", hiringScore: 82.5, city: "Lyon" },
      { name: "BETA LOGISTIQUE", companyKey: "siren:380129866", origin: "la_bonne_boite", hiringScore: 64, city: "Vénissieux" },
    ]);
    expect(await targets.list(otherProfileId)).toEqual([]);
  });

  it("keeps La Bonne Boite's headcount band for each company, none for the Candidate's own (#409)", async () => {
    await targets.refresh("candidate-1", profileId, { key: "k", companies: [{ ...acme, headcount: { min: 250, max: 499 } }, { ...beta, headcount: { min: 10000 } }, gamma] }, NOW);
    await createTargetCompanies(database, { now: () => NOW, register: register([]) }).add("candidate-1", profileId, "Tisserands du Rhône");

    const headcounts = Object.fromEntries((await targets.list(profileId)).map((company) => [company.name, company.headcount]));
    expect(headcounts).toEqual({
      "ACME INDUSTRIE": { min: 250, max: 499 },
      "BETA LOGISTIQUE": { min: 10000, max: null },
      "GAMMA CONSEIL": null,
      "Tisserands du Rhône": null,
    });
  });

  it("drops the companies La Bonne Boite no longer gives, but never brings back one set aside", async () => {
    await targets.refresh("candidate-1", profileId, { key: "k", companies: [acme, beta] }, NOW);
    const betaId = (await targets.list(profileId)).find((company) => company.name === "BETA LOGISTIQUE")!.id;
    expect(await targets.setAside("candidate-1", profileId, betaId)).toBe(true);

    await targets.refresh("candidate-1", profileId, { key: "k2", companies: [beta, gamma] }, LATER);

    expect((await targets.list(profileId)).map((company) => company.name).sort()).toEqual(["GAMMA CONSEIL"]);
    expect(await targets.lastRefresh(profileId)).toEqual({ key: "k2", at: LATER });
  });

  it("adds the Candidate's own company as the company register lists it, kept through La Bonne Boite's refreshes", async () => {
    const added = await targets.add("candidate-1", profileId, "acme");
    expect(added).toMatchObject({ ok: true, company: { name: "ACME INDUSTRIE", companyKey: "siren:552100554", origin: "candidate", hiringScore: null } });

    await targets.refresh("candidate-1", profileId, { key: "k", companies: [acme, beta] }, NOW);
    await targets.refresh("candidate-1", profileId, { key: "k", companies: [] }, LATER);

    expect((await targets.list(profileId)).map(({ name, origin }) => ({ name, origin }))).toEqual([{ name: "ACME INDUSTRIE", origin: "candidate" }]);
  });

  it("keeps a company the register does not list under the name given, and refuses one listed already or another's Profile", async () => {
    const unregistered = createTargetCompanies(database, { now: () => NOW, register: register([]) });

    expect(await unregistered.add("candidate-1", profileId, "  Tisserands   du Rhône ")).toMatchObject({ ok: true, company: { name: "Tisserands du Rhône", companyKey: "name:tisserands du rhone" } });
    expect(await unregistered.add("candidate-1", profileId, "TISSERANDS DU RHONE")).toEqual({ ok: false, error: "exists" });
    expect(await unregistered.add("candidate-1", otherProfileId, "Tisserands")).toEqual({ ok: false, error: "invalid" });
    expect(await unregistered.add("candidate-1", profileId, "  ")).toEqual({ ok: false, error: "invalid" });
    expect(await unregistered.setAside("candidate-2", profileId, (await unregistered.list(profileId))[0]!.id)).toBe(false);
  });

  it("refuses a name the company register lists as a sole trader's, a private person's (ADR-0007)", async () => {
    const soleTrader = createTargetCompanies(database, { now: () => NOW, register: { search: async () => ({ companies: [], soleTraderNamed: true }) } });

    expect(await soleTrader.add("candidate-1", profileId, "Jean Dupont")).toEqual({ ok: false, error: "not_a_company" });
    expect(await soleTrader.list(profileId)).toEqual([]);
  });

  describe("on the Profile's page (#409)", () => {
    let jobOffers: JobOffers;
    let applications: Applications;
    beforeEach(() => {
      jobOffers = createJobOffers(database);
      applications = createApplications(database, { jobOffers, profiles: createProfiles(database) });
      targets = createTargetCompanies(database, { now: () => NOW, register: register([{ siren: "552100554", name: "ACME INDUSTRIE" }]), jobOffers, applications });
    });

    /** A Job Offer at `employer`, found by a Job Search of the Profile. */
    async function foundBy(profile: string, candidateId: string, title: string, employer: string): Promise<string> {
      const captured = await jobOffers.capture({ title, content: `${title} chez ${employer}`, employer, source: { url: `https://jobs.example/${encodeURIComponent(title + employer)}` } });
      if (!captured.ok) throw new Error("fixture Job Offer refused");
      await database.query("INSERT INTO job_search (candidate_id, profile_id, status, job_offer_ids, started_at) VALUES ($1, $2, 'done', $3, $4)", [candidateId, profile, [captured.jobOffer.id], NOW]);
      return captured.jobOffer.id;
    }

    it("shows the Candidate's own first, then La Bonne Boite's by hiring score, none set aside nor « not a company »", async () => {
      await targets.refresh("candidate-1", profileId, { key: "k", companies: [beta, acme, gamma, { siret: "81234567800012", name: "JEAN DUPONT", hiringScore: 99 }] }, NOW);
      await createTargetCompanies(database, { now: () => NOW, register: register([]) }).add("candidate-1", profileId, "Tisserands du Rhône");
      const listed = await targets.list(profileId);
      await targets.setAside("candidate-1", profileId, listed.find((company) => company.name === "GAMMA CONSEIL")!.id);
      await targets.notACompany(profileId, [listed.find((company) => company.name === "JEAN DUPONT")!.id], NOW);

      const shown = await targets.onProfile("candidate-1", profileId);

      expect(shown?.map((company) => company.name)).toEqual(["Tisserands du Rhône", "ACME INDUSTRIE", "BETA LOGISTIQUE"]);
      expect(await targets.onProfile("candidate-2", profileId)).toBeNull();
    });

    it("shows the company the Candidate added last on top, under the form that added it", async () => {
      await targets.refresh("candidate-1", profileId, { key: "k", companies: [acme] }, NOW);
      await createTargetCompanies(database, { now: () => NOW, register: register([]) }).add("candidate-1", profileId, "Atelier Zéphyr");
      await createTargetCompanies(database, { now: () => LATER, register: register([]) }).add("candidate-1", profileId, "Brasserie Aval");

      const shown = await targets.onProfile("candidate-1", profileId);

      expect(shown?.map((company) => company.name)).toEqual(["Brasserie Aval", "Atelier Zéphyr", "ACME INDUSTRIE"]);
    });

    it("lists the Job Offers the Profile's Job Searches found there, by the employer's name", async () => {
      await targets.refresh("candidate-1", profileId, { key: "k", companies: [acme, beta] }, NOW);
      const atAcme = await foundBy(profileId, "candidate-1", "Directeur financier", "Acme Industrie SAS");
      await foundBy(profileId, "candidate-1", "Contrôleur de gestion", "Autre Société");
      await foundBy(otherProfileId, "candidate-2", "Responsable comptable", "ACME INDUSTRIE");

      const shown = await targets.onProfile("candidate-1", profileId);

      expect(shown?.find((company) => company.name === "ACME INDUSTRIE")?.jobOffers).toEqual([{ id: atAcme, title: "Directeur financier" }]);
      expect(shown?.find((company) => company.name === "BETA LOGISTIQUE")?.jobOffers).toEqual([]);
    });

    it("prepares one Spontaneous Application per Target Company: the Profile's job at the company, no posting", async () => {
      await targets.refresh("candidate-1", profileId, { key: "k", companies: [acme, beta] }, NOW);
      const acmeId = (await targets.list(profileId)).find((company) => company.name === "ACME INDUSTRIE")!.id;

      const prepared = await targets.prepareSpontaneousApplication("candidate-1", profileId, acmeId);
      if (!prepared.ok) throw new Error("not prepared");
      const application = await applications.get("candidate-1", prepared.applicationId);
      expect(application).toMatchObject({ status: "to_apply", profile: { id: profileId }, jobOffer: { title: "Directeur financier", employer: "ACME INDUSTRIE", location: "Lyon" } });
      expect(application?.jobOffer.source.url).toBeUndefined();
      const shown = await targets.onProfile("candidate-1", profileId);
      expect(shown?.find((company) => company.id === acmeId)?.spontaneousApplicationId).toBe(prepared.applicationId);
      expect(shown?.find((company) => company.name === "BETA LOGISTIQUE")?.spontaneousApplicationId).toBeNull();

      // Prepared once: asked again, the same one.
      expect(await targets.prepareSpontaneousApplication("candidate-1", profileId, acmeId)).toEqual(prepared);
    });

    it("prepares one Spontaneous Application only, however many clicks ask for it at once", async () => {
      await targets.refresh("candidate-1", profileId, { key: "k", companies: [acme] }, NOW);
      const acmeId = (await targets.list(profileId))[0]!.id;

      const results = await Promise.all([1, 2, 3].map(() => targets.prepareSpontaneousApplication("candidate-1", profileId, acmeId)));

      const ids = new Set(results.map((result) => (result.ok ? result.applicationId : result.error)));
      expect(ids.size).toBe(1);
      const { rows } = await database.query("SELECT id FROM application WHERE candidate_id = 'candidate-1'");
      expect(rows).toHaveLength(1);
    });

    it("prepares it again once the Candidate deleted it, and never for another's Profile or a company set aside", async () => {
      await targets.refresh("candidate-1", profileId, { key: "k", companies: [acme, beta] }, NOW);
      const [first, second] = await targets.list(profileId);
      const prepared = await targets.prepareSpontaneousApplication("candidate-1", profileId, first!.id);
      if (!prepared.ok) throw new Error("not prepared");
      await database.query("DELETE FROM application WHERE id = $1", [prepared.applicationId]);

      expect((await targets.onProfile("candidate-1", profileId))?.find((company) => company.id === first!.id)?.spontaneousApplicationId).toBeNull();
      const again = await targets.prepareSpontaneousApplication("candidate-1", profileId, first!.id);
      expect(again.ok && again.applicationId).not.toBe(prepared.applicationId);

      expect(await targets.prepareSpontaneousApplication("candidate-2", profileId, second!.id)).toEqual({ ok: false, error: "not_found" });
      await targets.setAside("candidate-1", profileId, second!.id);
      expect(await targets.prepareSpontaneousApplication("candidate-1", profileId, second!.id)).toEqual({ ok: false, error: "not_found" });
    });
  });

  describe("found by the Candidate's search (#1214)", () => {
    const found = (name: string, siren: string, source: "la_bonne_boite" | "register", hiringScore: number | null) => ({
      companyKey: `siren:${siren}`,
      name,
      source,
      hiringScore,
      city: "Lyon",
      activity: "Fabrication de machines",
      headcount: { min: 50, max: 99 },
    });

    it("knows every company the Profile holds, set aside ones too, by its key", async () => {
      await targets.refresh("candidate-1", profileId, { key: "k", companies: [acme, beta] }, NOW);
      await createTargetCompanies(database, { now: () => NOW, register: register([]) }).add("candidate-1", profileId, "Tisserands du Rhône");
      await targets.setAside("candidate-1", profileId, (await targets.list(profileId)).find((company) => company.name === "BETA LOGISTIQUE")!.id);

      expect(await targets.knownKeys(profileId)).toEqual(new Set(["siren:552100554", "siren:380129866", "name:tisserands du rhone"]));
      expect(await targets.knownKeys(otherProfileId)).toEqual(new Set());
    });

    it("adds those the Profile does not hold yet, marked found by the search with their source; one held already stays as it is", async () => {
      await targets.refresh("candidate-1", profileId, { key: "k", companies: [acme] }, NOW);

      const added = await targets.addFound(
        "candidate-1",
        profileId,
        [found("DELTA INDUSTRIE", "323456789", "la_bonne_boite", 77), found("EPSILON SA", "334567890", "register", null), found("ACME AUTRE NOM", "552100554", "register", null)],
        LATER,
      );

      expect(added).toBe(2);
      const listed = await targets.list(profileId);
      expect(listed.map(({ name, origin, searchSource, hiringScore, headcount, addedAt }) => ({ name, origin, searchSource, hiringScore, headcount, addedAt })).sort((a, b) => a.name.localeCompare(b.name))).toEqual([
        { name: "ACME INDUSTRIE", origin: "la_bonne_boite", searchSource: null, hiringScore: 82.5, headcount: null, addedAt: NOW },
        { name: "DELTA INDUSTRIE", origin: "search", searchSource: "la_bonne_boite", hiringScore: 77, headcount: { min: 50, max: 99 }, addedAt: LATER },
        { name: "EPSILON SA", origin: "search", searchSource: "register", hiringScore: null, headcount: { min: 50, max: 99 }, addedAt: LATER },
      ]);
    });

    it("keeps them through La Bonne Boite's monthly refresh, and shows them after the Candidate's own, by hiring score then by name", async () => {
      await targets.refresh("candidate-1", profileId, { key: "k", companies: [acme, beta] }, NOW);
      await targets.addFound("candidate-1", profileId, [found("DELTA INDUSTRIE", "323456789", "la_bonne_boite", 77), found("AAA REGISTRE", "334567890", "register", null)], NOW);
      await createTargetCompanies(database, { now: () => NOW, register: register([]) }).add("candidate-1", profileId, "Tisserands du Rhône");

      await targets.refresh("candidate-1", profileId, { key: "k", companies: [acme] }, LATER);

      const shown = await targets.onProfile("candidate-1", profileId);
      expect(shown?.map((company) => company.name)).toEqual(["Tisserands du Rhône", "ACME INDUSTRIE", "DELTA INDUSTRIE", "AAA REGISTRE"]);
    });

    it("becomes the Candidate's own when they add it by name", async () => {
      await targets.addFound("candidate-1", profileId, [found("ACME INDUSTRIE", "552100554", "register", null)], NOW);

      expect(await targets.add("candidate-1", profileId, "acme")).toMatchObject({ ok: true, company: { origin: "candidate", searchSource: null } });
    });
  });

  it("finds one of the Profile's Target Companies shown on its page, never another's, one set aside or « not a company » (#1218)", async () => {
    await targets.refresh("candidate-1", profileId, { key: "k", companies: [acme, beta] }, NOW);
    const [first, second] = await targets.list(profileId);

    expect(await targets.find("candidate-1", profileId, first!.id)).toMatchObject({ id: first!.id, companyKey: first!.companyKey, name: first!.name });
    expect(await targets.find("candidate-2", profileId, first!.id)).toBeNull();
    expect(await targets.find("candidate-1", otherProfileId, first!.id)).toBeNull();
    expect(await targets.find("candidate-1", profileId, "not-an-id")).toBeNull();
    await targets.setAside("candidate-1", profileId, second!.id);
    expect(await targets.find("candidate-1", profileId, second!.id)).toBeNull();
    await targets.notACompany(profileId, [first!.id], NOW);
    expect(await targets.find("candidate-1", profileId, first!.id)).toBeNull();
  });

  it("records the visits of Job discovery", async () => {
    await targets.refresh("candidate-1", profileId, { key: "k", companies: [acme, beta] }, NOW);
    const [first] = await targets.list(profileId);

    await targets.visited(profileId, [first!.id], LATER);

    expect((await targets.list(profileId)).find((company) => company.id === first!.id)!.lastVisitedAt).toEqual(LATER);
  });

  it("keeps the company register's « not a company » for the Profile's Target Company, through La Bonne Boite's refreshes", async () => {
    await targets.refresh("candidate-1", profileId, { key: "k", companies: [acme, beta] }, NOW);
    const [first, second] = await targets.list(profileId);

    await targets.notACompany(profileId, [first!.id], LATER);
    await targets.refresh("candidate-1", profileId, { key: "k", companies: [acme, beta] }, LATER);

    const listed = await targets.list(profileId);
    expect(listed.find((company) => company.id === first!.id)!.notACompanyAt).toEqual(LATER);
    expect(listed.find((company) => company.id === second!.id)!.notACompanyAt).toBeNull();
  });

  it("keeps one careers site per company, for every Profile", async () => {
    await targets.keepCareersSite("siren:552100554", "https://boards.greenhouse.io/acme", NOW);
    await targets.keepCareersSite("siren:552100554", "https://jobs.lever.co/acme", LATER);

    expect(await targets.careersSites(["siren:552100554", "siren:380129866"])).toEqual(new Map([["siren:552100554", "https://jobs.lever.co/acme"]]));
    expect(await targets.careersSites([])).toEqual(new Map());
  });

  describe("the company's Official domain (ADR-0126, #1263)", () => {
    let queued: string[];
    beforeEach(() => {
      queued = [];
      targets = createTargetCompanies(database, {
        now: () => NOW,
        officialDomains: createOfficialDomains(database, { enqueue: async (domain) => void queued.push(domain) }),
      });
    });

    it("takes a Careers site on the company's own domain as its domain, and queues its logo", async () => {
      await targets.keepCareersSite("siren:552100554", "https://carrieres.acme-industrie.fr/offres", NOW);

      const { rows } = await database.query("SELECT domain, domain_source FROM company WHERE company_key = 'siren:552100554'");
      expect(rows).toEqual([{ domain: "carrieres.acme-industrie.fr", domain_source: "careers_site" }]);
      expect(queued).toEqual(["carrieres.acme-industrie.fr"]);
    });

    it("ignores a Careers site on an ATS platform: its domain is the platform's", async () => {
      await targets.keepCareersSite("siren:552100554", "https://boards.greenhouse.io/acme", NOW);
      await targets.keepCareersSite("siren:380129866", "https://acme.teamtailor.com/jobs", NOW);

      expect((await database.query("SELECT count(*)::int AS n FROM company WHERE domain IS NOT NULL")).rows[0].n).toBe(0);
      expect(queued).toEqual([]);
      expect((await targets.careersSites(["siren:552100554"])).size).toBe(1);
    });

    it("gives each Target Company its company's domain beside its name, none when it has none", async () => {
      await targets.refresh("candidate-1", profileId, { key: "k", companies: [acme, beta] }, NOW);
      await targets.keepCareersSite("siren:552100554", "https://www.acme-industrie.fr/carrieres", NOW);

      const listed = await targets.list(profileId);
      expect(listed.map(({ name, domain }) => ({ name, domain })).sort((a, b) => a.name.localeCompare(b.name))).toEqual([
        { name: acme.name, domain: "acme-industrie.fr" },
        { name: beta.name, domain: null },
      ]);
      const shown = await targets.onProfile("candidate-1", profileId);
      expect(shown!.find((company) => company.name === acme.name)).toMatchObject({ domain: "acme-industrie.fr" });
      const one = await targets.find("candidate-1", profileId, listed.find((company) => company.name === acme.name)!.id);
      expect(one).toMatchObject({ domain: "acme-industrie.fr" });
    });
  });

  it("goes with its Profile", async () => {
    await targets.refresh("candidate-1", profileId, { key: "k", companies: [acme] }, NOW);
    await targets.keepCareersSite("siren:552100554", "https://boards.greenhouse.io/acme", NOW);

    await database.query("DELETE FROM profile WHERE id = $1", [profileId]);

    expect(await targets.list(profileId)).toEqual([]);
    expect(await targets.lastRefresh(profileId)).toBeNull();
    expect((await targets.careersSites(["siren:552100554"])).size).toBe(1);
  });
});
