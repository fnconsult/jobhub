import { AiProviderError, contentText, createAiLayer, type AiLayer, type TextInput } from "@jobhub/ai";
import { createFakeProvider, createMemoryUsageLog, type FakeProvider, type MemoryUsageLog } from "@jobhub/ai/testing";
import type { MasterCvContent, ProvenanceEvent } from "@jobhub/shared";
import type { Pool } from "pg";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createApplications, migrateApplications, type Applications } from "../applications";
import { connectionString, signInWithMagicLink, startTestAuth, type TestAuth } from "../auth/test-support";
import { consumptionOf } from "../consumption";
import { createJobOffers, migrateJobOffers, type JobOffers } from "../job-offers";
import { createProfiles, migrateProfiles } from "../profiles";
import { createTargetCompanies, migrateTargetCompanies } from "../target-companies";
import { servedTasks, taskAgent } from "../task-playbooks/test-support";
import { CompanyRegisterUnavailable, type CompanyRegister, type RegisteredCompany } from "./french-register";
import { createCompanyDossiers, dossierSites, migrateCompanyDossiers, type CompanyDossiers } from "./index";
import { createOfficialDomains } from "./official-domains";

const masterCv: MasterCvContent = {
  fullName: "Marie Dupont",
  headline: "Directrice financière",
  email: "marie.dupont@example.fr",
  phone: "",
  location: "Lyon",
  summary: "",
  experience: [],
  education: [],
  skills: ["IFRS"],
  languages: [],
};

/** A made-up company as the register adapter gives it. */
const acme: RegisteredCompany = {
  siren: "552100554",
  name: "ACME INDUSTRIE",
  acronym: "ACME",
  active: true,
  legalForm: "SAS",
  activity: "28.29B",
  address: "12 RUE DE LA REPUBLIQUE 69002 LYON",
  headcount: { min: 250, max: 499 },
  category: "ETI",
  financials: [{ year: 2024, revenue: 45_500_000, netIncome: -300_000 }],
  executiveRoles: ["Président de SAS", "Directeur Général"],
};

/** Another company registered under ACME INDUSTRIE: a small one, as homonyms of large employers are. */
const smallHomonym: RegisteredCompany = {
  siren: "814000001",
  name: "ACME INDUSTRIE",
  active: true,
  category: "PME",
  financials: [],
  executiveRoles: [],
};

/** A register that answers every query with the same companies (or, for a SIREN in `bySiren`, with that one), and records the queries. */
function fakeRegister(companies: RegisteredCompany[] = []) {
  const queries: string[] = [];
  const register: CompanyRegister & {
    queries: string[];
    companies: RegisteredCompany[];
    bySiren: Record<string, RegisteredCompany>;
    soleTraderNamed: boolean;
    down: boolean;
  } = {
    queries,
    companies,
    bySiren: {},
    soleTraderNamed: false,
    down: false,
    async search(query) {
      queries.push(query);
      if (register.down) throw new CompanyRegisterUnavailable("down");
      const listed = register.bySiren[query.replace(/\s/g, "")];
      return { companies: listed ? [listed] : register.companies, soleTraderNamed: register.soleTraderNamed };
    },
  };
  return register;
}

/** Whether a text call is the company-facts-search agent reading the pages found (#405). */
const readsPages = (input: TextInput) => input.messages.some((message) => contentText(message.content).includes("<pages>"));

describe.skipIf(!connectionString)("Company Dossiers (needs Postgres: DATABASE_URL)", () => {
  let testAuth: TestAuth;
  let jobOffers: JobOffers;
  let applications: Applications;
  let dossiers: CompanyDossiers;
  let register: ReturnType<typeof fakeRegister>;
  let mistral: FakeProvider;
  let perplexity: FakeProvider;
  let ai: AiLayer;
  let candidateId: string;
  let otherCandidateId: string;
  let profileId: string;
  /** What the offer analysis answers: is the posting from a recruiting agency, and for whom. */
  let analysis: { recruitingAgency: boolean; presumedEmployer: string | null; presumedEmployerDescription?: string | null } | string;
  /** What the company-facts-search task Playbook's agent writes, reading the pages (#405). */
  let webAnswer: string;
  /** The pages the company web search returns, as a Search provider lists them; and their addresses. */
  let webPages: string;
  let webSources: string[];
  let usage: MemoryUsageLog;
  /** What the Company News search answers, or an error it fails with; its queries are kept apart from the company search's. */
  let newsAnswer: string | Error;
  let newsQueries: string[];
  /** The domains whose logo was queued (ADR-0126, #1263). */
  let queuedLogos: string[];

  async function signIn(email: string) {
    const cookie = await signInWithMagicLink(testAuth, email);
    return (await (await testAuth.request("/api/auth/get-session", { cookie })).json()).user.id as string;
  }

  /** Saves a Job Offer with these details as an Application of the Candidate. */
  async function applicationFor(details: { employer?: string; content?: string; title?: string }, owner = candidateId, ownerProfileId = profileId) {
    const captured = await jobOffers.capture({
      title: details.title ?? "DAF H/F",
      content: details.content ?? `Poste de DAF ${Math.random()}`,
      employer: details.employer,
      location: "Lyon",
    });
    if (!captured.ok) throw new Error("fixture Job Offer refused");
    const saved = await applications.save(owner, { jobOfferId: captured.jobOffer.id, profileId: ownerProfileId });
    if (!saved.ok) throw new Error("fixture Application refused");
    return saved.application.id;
  }

  beforeEach(async () => {
    testAuth = await startTestAuth();
    const database = testAuth.auth.options.database as Pool;
    await migrateProfiles(database);
    await migrateJobOffers(database);
    await migrateApplications(database);
    await migrateCompanyDossiers(database);
    const profiles = createProfiles(database);
    jobOffers = createJobOffers(database);
    applications = createApplications(database, { jobOffers, profiles });
    register = fakeRegister([acme]);
    analysis = { recruitingAgency: false, presumedEmployer: null };
    webAnswer = "{}";
    webPages = "About\nhttps://example.com/about\nA company.";
    webSources = ["https://example.com/about"];
    mistral = createFakeProvider({
      id: "mistral",
      models: ["fake-mistral", "mistral-small-latest"],
      reply: (input) => (readsPages(input) ? webAnswer : typeof analysis === "string" ? analysis : JSON.stringify(analysis)),
    });
    perplexity = createFakeProvider({ id: "perplexity", residency: "outside_eu", sources: ["https://example.com/about"] });
    newsAnswer = JSON.stringify({ articles: [] });
    newsQueries = [];
    perplexity.search = async (asked) => {
      const query = [asked].flat().join("\n");
      if (query.startsWith("Articles de presse")) {
        newsQueries.push(query);
        if (newsAnswer instanceof Error) throw newsAnswer;
        return { answer: newsAnswer, sources: [], model: "fake", usage: { inputTokens: 1, outputTokens: 1 } };
      }
      perplexity.queries.push(query);
      return { answer: webPages, sources: webSources, model: "fake", usage: { inputTokens: 1, outputTokens: 1 } };
    };
    usage = createMemoryUsageLog();
    ai = createAiLayer({ providers: [mistral, perplexity], routes: { offer_analysis: "mistral", web_search: "perplexity" }, usage });
    queuedLogos = [];
    const officialDomains = createOfficialDomains(database, { enqueue: async (domain) => void queuedLogos.push(domain) });
    dossiers = createCompanyDossiers(database, { applications, register, ai, officialDomains });
    candidateId = await signIn("marie.dupont@example.fr");
    otherCandidateId = await signIn("paul.martin@example.fr");
    const created = await profiles.create(candidateId, { masterCv, searchCriteria: { targetRole: "DAF", locations: ["Lyon"] } });
    if (!created.ok) throw new Error("fixture Profile refused");
    profileId = created.profile.id;
  });
  afterEach(async () => {
    await testAuth.stop();
  });

  describe("French employers", () => {
    it("matches the employer to its SIREN in the register and shows its identity, address and financials", async () => {
      const applicationId = await applicationFor({ employer: "Acme Industrie SAS" });

      const result = await dossiers.build(candidateId, applicationId);

      expect(result).toMatchObject({
        ok: true,
        state: {
          status: "built",
          dossier: {
            source: "french_register",
            reliability: "official",
            employer: "Acme Industrie SAS",
            siren: "552100554",
            name: "ACME INDUSTRIE",
            legalForm: "SAS",
            activity: "28.29B",
            address: "12 RUE DE LA REPUBLIQUE 69002 LYON",
            headcount: { min: 250, max: 499 },
            financials: [{ year: 2024, revenue: 45_500_000, netIncome: -300_000 }],
          },
        },
      });
      expect(register.queries).toEqual(["Acme Industrie SAS"]);
      expect(perplexity.queries).toEqual([]);
    });

    it("gives the dossier without financials when the register publishes none", async () => {
      register.companies = [{ ...acme, financials: [] }];
      const applicationId = await applicationFor({ employer: "ACME" });

      const result = await dossiers.build(candidateId, applicationId);

      expect(result).toMatchObject({ ok: true, state: { status: "built", dossier: { siren: "552100554", financials: [] } } });
    });

    it("never takes a fuzzy match: a company with another name is not the employer", async () => {
      register.companies = [{ ...acme, name: "ACME INDUSTRIE SERVICES", acronym: undefined }];
      const applicationId = await applicationFor({ employer: "Acme Industrie" });

      const result = await dossiers.build(candidateId, applicationId);

      expect(result).toMatchObject({ ok: true, state: { status: "built", dossier: { source: "web", reliability: "less_reliable" } } });
      expect(JSON.stringify(result)).not.toContain("552100554");
    });

    it("never picks between several companies registered under the employer's name", async () => {
      register.companies = [acme, { ...acme, siren: "999888777" }];
      const applicationId = await applicationFor({ employer: "Acme Industrie" });

      const result = await dossiers.build(candidateId, applicationId);

      expect(result).toMatchObject({ ok: true, state: { status: "built", dossier: { source: "web" } } });
    });

    it("takes the one large company among the small ones registered under the employer's name", async () => {
      register.companies = [smallHomonym, acme, { ...smallHomonym, siren: "814000002", category: undefined }];
      const applicationId = await applicationFor({ employer: "Acme Industrie" });

      const result = await dossiers.build(candidateId, applicationId);

      expect(result).toMatchObject({ ok: true, state: { status: "built", dossier: { source: "french_register", siren: "552100554" } } });
      expect(perplexity.queries).toEqual([]);
    });

    it("prefers the company registered under the employer's name to one whose acronym it is", async () => {
      const store: RegisteredCompany = { ...acme, siren: "814000004", name: "ACME HYPERMARCHES", acronym: "ACME INDUSTRIE", category: "GE" };
      register.companies = [smallHomonym, acme, store];
      const applicationId = await applicationFor({ employer: "Acme Industrie" });

      const result = await dossiers.build(candidateId, applicationId);

      expect(result).toMatchObject({ ok: true, state: { dossier: { source: "french_register", siren: "552100554" } } });
    });

    it("never picks between small companies registered under the employer's name", async () => {
      register.companies = [{ ...smallHomonym, headcount: { min: 20, max: 49 } }, { ...smallHomonym, siren: "814000002" }];
      const applicationId = await applicationFor({ employer: "Acme Industrie" });

      const result = await dossiers.build(candidateId, applicationId);

      expect(result).toMatchObject({ ok: true, state: { status: "built", dossier: { source: "web" } } });
    });

    it("tells the employer apart from its French subsidiary", async () => {
      const subsidiary: RegisteredCompany = { ...acme, siren: "814000003", name: "ACME INDUSTRIE FRANCE", acronym: undefined };
      register.companies = [acme, subsidiary];

      const parent = await dossiers.build(candidateId, await applicationFor({ employer: "Acme Industrie" }));
      const french = await dossiers.build(candidateId, await applicationFor({ employer: "Acme Industrie France" }));

      expect(parent).toMatchObject({ ok: true, state: { dossier: { source: "french_register", siren: "552100554" } } });
      expect(french).toMatchObject({ ok: true, state: { dossier: { source: "french_register", siren: "814000003" } } });
    });

    describe("known by another name than the registered one (Michelin, BlaBlaCar)", () => {
      /** The group, registered under a longer name than it is known by; homonyms hold the short name. */
      const group: RegisteredCompany = { ...acme, siren: "855200887", name: "COMPAGNIE GENERALE DES ETABLISSEMENTS ACME", acronym: "CGEA", category: "GE" };

      it("takes the SIREN the web search gives once the register lists it under a name bearing the employer's", async () => {
        register.companies = [smallHomonym];
        register.bySiren = { [group.siren]: group };
        webAnswer = JSON.stringify({ country: "France", siren: "855 200 887", website: "acme.example" });
        const applicationId = await applicationFor({ employer: "Acme" });

        const result = await dossiers.build(candidateId, applicationId);

        expect(result).toMatchObject({
          ok: true,
          state: { dossier: { source: "french_register", reliability: "official", employer: "Acme", siren: "855200887", name: group.name } },
        });
        expect(register.queries).toEqual(["Acme", "855200887"]);
      });

      it("takes it when the employer's name is the company's shop sign", async () => {
        register.companies = [];
        register.bySiren = { "491904546": { ...acme, siren: "491904546", name: "COMUTO", acronym: undefined, shopSigns: ["ACMECAR"] } };
        webAnswer = JSON.stringify({ country: "France", siren: "491904546" });
        const applicationId = await applicationFor({ employer: "AcmeCar" });

        const result = await dossiers.build(candidateId, applicationId);

        expect(result).toMatchObject({ ok: true, state: { dossier: { source: "french_register", siren: "491904546", name: "COMUTO" } } });
      });

      it("keeps the web dossier when the SIREN given is listed under a name that does not bear the employer's", async () => {
        register.companies = [];
        register.bySiren = { "521724336": { ...acme, siren: "521724336", name: "LBC FRANCE", acronym: undefined } };
        webAnswer = JSON.stringify({ country: "France", siren: "521724336" });
        const applicationId = await applicationFor({ employer: "Acmecoin" });

        const result = await dossiers.build(candidateId, applicationId);

        expect(result).toMatchObject({ ok: true, state: { dossier: { source: "web", reliability: "less_reliable", country: "France" } } });
        expect(JSON.stringify(result)).not.toContain("521724336");
      });

      it("keeps the web dossier when the SIREN given is only a small company's whose name holds the employer's among other words", async () => {
        register.companies = [];
        register.bySiren = { [group.siren]: { ...group, category: "PME" } };
        webAnswer = JSON.stringify({ siren: group.siren });
        const applicationId = await applicationFor({ employer: "Acme" });

        const result = await dossiers.build(candidateId, applicationId);

        expect(result).toMatchObject({ ok: true, state: { dossier: { source: "web" } } });
      });
    });

    it("matches the SIREN the Candidate gives as the employer", async () => {
      register.companies = [acme, { ...acme, siren: "999888777" }];
      const applicationId = await applicationFor({ employer: "Acme Industrie" });

      const result = await dossiers.confirmEmployer(candidateId, applicationId, { employer: "552 100 554" });

      expect(result).toMatchObject({ ok: true, state: { status: "built", dossier: { source: "french_register", siren: "552100554" } } });
    });

    it("suggests contact roles by the employer's size, and lists executives by role only", async () => {
      const applicationId = await applicationFor({ employer: "Acme Industrie" });

      const result = await dossiers.build(candidateId, applicationId);

      expect(result).toMatchObject({
        ok: true,
        state: { dossier: { suggestedContactRoles: ["hiring_manager", "talent_acquisition", "hr_director"], executiveRoles: ["Président de SAS", "Directeur Général"] } },
      });
    });

    it("keeps the dossier for the next visit", async () => {
      const applicationId = await applicationFor({ employer: "Acme Industrie" });
      await dossiers.build(candidateId, applicationId);

      const state = await dossiers.get(candidateId, applicationId);

      expect(state).toMatchObject({ status: "built", dossier: { siren: "552100554", builtAt: expect.any(Date) } });
    });

    it("changes nothing when the register is unavailable", async () => {
      const applicationId = await applicationFor({ employer: "Acme Industrie" });
      register.down = true;

      expect(await dossiers.build(candidateId, applicationId)).toEqual({ ok: false, error: "unavailable", reason: "provider_unavailable" });
      expect(await dossiers.get(candidateId, applicationId)).toEqual({ status: "not_built" });
    });

    it("says why when the AI layer could not answer: its Failure Reason, never the provider's words (#367)", async () => {
      const applicationId = await applicationFor({ employer: "Globex Robotics" });
      register.companies = [];
      perplexity.search = async () => {
        throw new AiProviderError("perplexity", "429 Too Many Requests: slow down, Marie Dupont", 429);
      };

      expect(await dossiers.build(candidateId, applicationId)).toEqual({ ok: false, error: "unavailable", reason: "rate_limited" });
      expect(await dossiers.get(candidateId, applicationId)).toEqual({ status: "not_built" });
    });
  });

  describe("without the key of the active Search provider (#399)", () => {
    beforeEach(() => {
      ai = createAiLayer({ providers: [mistral], routes: { offer_analysis: "mistral", web_search: "perplexity" }, usage: createMemoryUsageLog() });
      dossiers = createCompanyDossiers(testAuth.auth.options.database as Pool, { applications, register, ai });
    });

    it("refuses a foreign employer's dossier, saying web search is unavailable, and changes nothing", async () => {
      const applicationId = await applicationFor({ employer: "Globex Robotics GmbH" });
      register.companies = [];

      expect(await dossiers.build(candidateId, applicationId)).toEqual({ ok: false, error: "web_search_unavailable" });
      expect(await dossiers.get(candidateId, applicationId)).toEqual({ status: "not_built" });
      expect(perplexity.queries).toEqual([]);
    });

    it("still builds a French employer's dossier from the register, without Company News", async () => {
      const applicationId = await applicationFor({ employer: "Acme Industrie SAS" });

      expect(await dossiers.build(candidateId, applicationId)).toMatchObject({ ok: true, state: { status: "built", dossier: { siren: "552100554", news: [] } } });
    });
  });

  describe("foreign employers", () => {
    it("reads the facts in the pages the web search returned with the company-facts-search task Playbook's agent, its call kept in Provenance and AI Usage (#405)", async () => {
      register.companies = [];
      webPages = "About Globex\nhttps://globex.example/about\nIndustrial robotics, Munich, Germany. CEO: Hans Müller.";
      webSources = ["https://globex.example/about"];
      webAnswer = JSON.stringify({ country: "Allemagne", headquarters: "Munich", industry: "Robotique industrielle", siren: null });
      const applicationId = await applicationFor({ employer: "Globex GmbH" });

      const result = await dossiers.build(candidateId, applicationId);

      expect(result).toMatchObject({
        ok: true,
        state: {
          dossier: { source: "web", reliability: "less_reliable", country: "Allemagne", address: "Munich", industry: "Robotique industrielle", sources: ["https://globex.example/about"] },
          provenance: {
            steps: [
              { kind: "ai", activity: "think", task: "offer_analysis" },
              { kind: "tool", tool: "recherche-entreprises" },
              { kind: "ai", activity: "web_search", task: "web_search", provider: "perplexity", count: 2 },
              { kind: "ai", activity: "read", task: "offer_analysis", provider: "mistral", outcome: "ok", count: 1 },
            ],
          },
        },
      });
      // The agent read the pages; the search was asked for pages only, never the JSON.
      const reading = mistral.calls.filter(readsPages);
      expect(reading).toHaveLength(1);
      expect(reading[0]!.messages.at(-1)!.content).toContain("Industrial robotics, Munich, Germany.");
      expect(perplexity.queries[0]).toMatch(/^« Globex GmbH » entreprise/);
      expect(perplexity.queries[0]).not.toMatch(/JSON/);
      expect(JSON.stringify(result)).not.toContain("Müller");
      expect(usage.entries.map((entry) => entry.task)).toEqual(["offer_analysis", "web_search", "offer_analysis", "web_search"]);
    });

    it("runs the reading on the Playbook Agent the served version names (#405)", async () => {
      register.companies = [];
      webAnswer = JSON.stringify({ country: "Allemagne" });
      const database = testAuth.auth.options.database as Pool;
      const content = "## requête\n\nSociété {{entreprise}}\n\n## lecture\n\nLis les pages.";
      const taskPlaybooks = servedTasks({ "company-facts-search": { content, agent: taskAgent("mistral", "mistral-small-latest") } });
      const served = createCompanyDossiers(database, { applications, register, ai, taskPlaybooks });

      const result = await served.build(candidateId, await applicationFor({ employer: "Globex GmbH" }));

      expect(result).toMatchObject({ ok: true, state: { dossier: { country: "Allemagne" } } });
      expect(perplexity.queries[0]).toBe("Société « Globex GmbH »");
      const [reading] = mistral.calls.filter(readsPages);
      expect(reading).toMatchObject({ model: "mistral-small-latest", system: expect.stringMatching(/^Lis les pages\./) });
    });

    it("with a version 1 served (production, until a person validates version 2) searches as before and reads no page: a Search provider's pages then give no facts (#405)", async () => {
      register.companies = [];
      webPages = "About Globex\nhttps://globex.example/about\nIndustrial robotics, Munich, Germany.";
      webAnswer = JSON.stringify({ country: "Allemagne" });
      const database = testAuth.auth.options.database as Pool;
      const taskPlaybooks = servedTasks({ "company-facts-search": { content: "Fiche d'entreprise de {{entreprise}}." } });
      const served = createCompanyDossiers(database, { applications, register, ai, taskPlaybooks });

      const result = await served.build(candidateId, await applicationFor({ employer: "Globex GmbH" }));

      expect(result).toMatchObject({ ok: true, state: { status: "built", dossier: { source: "web", reliability: "less_reliable", sources: ["https://example.com/about"] } } });
      if (!result.ok || result.state.status !== "built" || result.state.dossier.source !== "web") throw new Error("no web dossier");
      expect(result.state.dossier).not.toHaveProperty("country");
      expect(perplexity.queries[0]).toMatch(/^Fiche d'entreprise de « Globex GmbH »\. Réponds uniquement par un objet JSON/);
      expect(mistral.calls.filter(readsPages)).toEqual([]);
    });

    it("changes nothing when the agent could not read the pages: its Failure Reason, as for the search (#405)", async () => {
      register.companies = [];
      const generate = mistral.generate!;
      mistral.generate = async (input) => {
        if (readsPages(input)) throw new AiProviderError("mistral", "503 Service Unavailable", 503);
        return generate(input);
      };
      const applicationId = await applicationFor({ employer: "Globex GmbH" });

      expect(await dossiers.build(candidateId, applicationId)).toMatchObject({ ok: false, error: "unavailable" });
      expect(await dossiers.get(candidateId, applicationId)).toEqual({ status: "not_built" });
    });

    it("builds a dossier from web sources, labelled less reliable, keeping only the facts asked for", async () => {
      register.companies = [];
      webAnswer = JSON.stringify({
        country: "Allemagne",
        headquarters: "Berlin",
        industry: "Robotique",
        headcount: "1 200 salariés",
        revenue: "300 M€ (2024)",
        website: "acme-robotics.example",
        ceo: "Hans Müller",
      });
      const applicationId = await applicationFor({ employer: "Acme Robotics GmbH" });

      const result = await dossiers.build(candidateId, applicationId);

      expect(result).toEqual({
        ok: true,
        state: {
          status: "built",
          outdated: false,
          building: false,
          dossier: {
            source: "web",
            reliability: "less_reliable",
            employer: "Acme Robotics GmbH",
            builtAt: expect.any(Date),
            country: "Allemagne",
            address: "Berlin",
            industry: "Robotique",
            headcount: "1 200 salariés",
            revenue: "300 M€ (2024)",
            website: "https://acme-robotics.example",
            sources: ["https://example.com/about"],
            suggestedContactRoles: ["hiring_manager", "talent_acquisition", "hr_director"],
            news: [],
            newsSearched: true,
          },
          domain: "acme-robotics.example",
          provenance: expect.objectContaining({ v: 1 }),
        },
      });
      expect(perplexity.queries[0]).toContain("« Acme Robotics GmbH »");
      expect(JSON.stringify(result)).not.toContain("Müller");
      // Its Company News is searched with its website, to tell it apart from namesakes.
      expect(newsQueries).toHaveLength(1);
      expect(newsQueries[0]).toContain("« Acme Robotics GmbH »");
      expect(newsQueries[0]).toContain("site web acme-robotics.example");
    });

    it("drops web facts that name a person or give a street address", async () => {
      register.companies = [];
      webAnswer = JSON.stringify({
        country: "États-Unis",
        headquarters: "Home office of John Smith, 12 Elm St, Austin",
        industry: "Software, founded by Jane Doe",
        headcount: "Jane Doe and 3 employees",
        revenue: "2 M$",
      });
      const applicationId = await applicationFor({ employer: "PersonLeak Inc" });

      const result = await dossiers.build(candidateId, applicationId);

      expect(result).toMatchObject({ ok: true, state: { dossier: { source: "web", country: "États-Unis", revenue: "2 M$" } } });
      const dossier = JSON.stringify(result);
      expect(dossier).not.toMatch(/Smith|Doe|Elm/);
    });

    it("never gives a person's profile as the company's website", async () => {
      register.companies = [];
      for (const website of ["https://www.linkedin.com/in/sarah-connor", "facebook.com/sarah.connor", "javascript:alert(1)"]) {
        webAnswer = JSON.stringify({ country: "United Kingdom", headcount: "about 40 employees", website });
        const applicationId = await applicationFor({ employer: "Leaky Consulting Ltd" });

        const result = await dossiers.build(candidateId, applicationId);

        expect(result).toMatchObject({ ok: true, state: { dossier: { source: "web", country: "United Kingdom" } } });
        expect(JSON.stringify(result)).not.toMatch(/connor|javascript/i);
      }
    });

    it("keeps a LinkedIn company page as the website", async () => {
      register.companies = [];
      webAnswer = JSON.stringify({ website: "https://www.linkedin.com/company/leaky-consulting" });
      const applicationId = await applicationFor({ employer: "Leaky Consulting Ltd" });

      const result = await dossiers.build(candidateId, applicationId);

      expect(result).toMatchObject({ ok: true, state: { dossier: { website: "https://www.linkedin.com/company/leaky-consulting" } } });
    });

    it("keeps only web pages as sources, never a person's profile", async () => {
      register.companies = [];
      webSources = [
        "https://www.linkedin.com/in/john-smith-austin",
        "https://fr.linkedin.com/pub/jane-doe/1/2/3",
        "https://www.facebook.com/john.smith",
        "javascript:alert(1)",
        "not a url",
        "https://www.linkedin.com/company/personleak",
        "https://personleak.example/about",
      ];
      const applicationId = await applicationFor({ employer: "PersonLeak Inc" });

      const result = await dossiers.build(candidateId, applicationId);

      expect(result).toMatchObject({
        ok: true,
        state: { dossier: { sources: ["https://www.linkedin.com/company/personleak", "https://personleak.example/about"] } },
      });
    });

    it("still gives a labelled dossier with its sources when the web answer is not readable", async () => {
      register.companies = [];
      webAnswer = "Je n'ai rien trouvé de fiable.";
      const applicationId = await applicationFor({ employer: "Obscure Ltd" });

      const result = await dossiers.build(candidateId, applicationId);

      expect(result).toMatchObject({
        ok: true,
        state: { status: "built", dossier: { source: "web", reliability: "less_reliable", sources: ["https://example.com/about"] } },
      });
    });
  });

  describe("Presumed Employer", () => {
    it("only proposes the Presumed Employer of a recruiting agency's posting, without looking anything up", async () => {
      analysis = { recruitingAgency: true, presumedEmployer: "Acme Industrie" };
      const applicationId = await applicationFor({ employer: "Cabinet Recrutement Conseil", content: "Notre client, leader lyonnais de l'équipement..." });

      const result = await dossiers.build(candidateId, applicationId);

      expect(result).toEqual({
        ok: true,
        state: { status: "awaiting_confirmation", presumedEmployer: "Acme Industrie", agency: "Cabinet Recrutement Conseil" },
      });
      expect(register.queries).toEqual([]);
      expect(perplexity.queries).toEqual([]);
      expect(mistral.calls[0]!.messages[0]!.content).toContain("Notre client, leader lyonnais");
    });

    it("names the agency and the Presumed Employer each with its own Official domain when known, for its logo (ADR-0126, #1266)", async () => {
      const database = testAuth.auth.options.database as Pool;
      await createOfficialDomains(database).keep("name:acme industrie", "https://www.acme-industrie.fr", "dossier");
      await createOfficialDomains(database).keep("name:cabinet recrutement conseil", "https://cabinet-rc.example", "feed");
      analysis = { recruitingAgency: true, presumedEmployer: "Acme Industrie" };
      const applicationId = await applicationFor({ employer: "Cabinet Recrutement Conseil" });

      const result = await dossiers.build(candidateId, applicationId);

      expect(result).toMatchObject({
        ok: true,
        state: { status: "awaiting_confirmation", presumedEmployer: "Acme Industrie", presumedEmployerDomain: "acme-industrie.fr", agency: "Cabinet Recrutement Conseil", agencyDomain: "cabinet-rc.example" },
      });
      expect(await dossiers.get(candidateId, applicationId)).toMatchObject({ presumedEmployerDomain: "acme-industrie.fr", agencyDomain: "cabinet-rc.example" });
    });

    it("gives the agency the domain its Job Offer's feed gave, and neither a domain when none is known", async () => {
      analysis = { recruitingAgency: true, presumedEmployer: "Orbital Conseil" };
      const fed = await applicationFor({ employer: "Cabinet Flux" });
      const database = testAuth.auth.options.database as Pool;
      await database.query("UPDATE job_offer SET employer_domain = 'cabinet-flux.example' WHERE id = (SELECT job_offer_id FROM application WHERE id = $1)", [fed]);
      expect(await dossiers.build(candidateId, fed)).toMatchObject({ ok: true, state: { agencyDomain: "cabinet-flux.example" } });

      const unknown = await applicationFor({ employer: "Cabinet Sans Site" });
      const result = await dossiers.build(candidateId, unknown);
      expect(result).toEqual({ ok: true, state: { status: "awaiting_confirmation", presumedEmployer: "Orbital Conseil", agency: "Cabinet Sans Site" } });
    });

    it("keeps waiting for the Candidate's confirmation when the dossier is built again", async () => {
      analysis = { recruitingAgency: true, presumedEmployer: "Acme Industrie" };
      const applicationId = await applicationFor({ employer: "Cabinet Recrutement Conseil" });
      await dossiers.build(candidateId, applicationId);

      const again = await dossiers.build(candidateId, applicationId);

      expect(again).toMatchObject({ ok: true, state: { status: "awaiting_confirmation" } });
      expect(await dossiers.get(candidateId, applicationId)).toMatchObject({ status: "awaiting_confirmation", presumedEmployer: "Acme Industrie" });
      expect(register.queries).toEqual([]);
      expect(perplexity.queries).toEqual([]);
    });

    it("builds the dossier once the Candidate confirms the Presumed Employer, and keeps it as the employer", async () => {
      analysis = { recruitingAgency: true, presumedEmployer: "Acme Industrie" };
      const applicationId = await applicationFor({ employer: "Cabinet Recrutement Conseil" });
      await dossiers.build(candidateId, applicationId);

      const confirmed = await dossiers.confirmEmployer(candidateId, applicationId, { employer: "Acme Industrie" });
      const rebuilt = await dossiers.build(candidateId, applicationId);

      expect(confirmed).toMatchObject({ ok: true, state: { status: "built", dossier: { employer: "Acme Industrie", siren: "552100554" } } });
      expect(rebuilt).toMatchObject({ ok: true, state: { status: "built", dossier: { employer: "Acme Industrie", siren: "552100554" } } });
      // Built again within 90 days: the company's dossier is still fresh, nothing is searched (ADR-0122).
      expect(register.queries).toEqual(["Acme Industrie"]);
    });

    it("each dossier saved counts one in Consumption (#799): not the Presumed Employer awaiting confirmation, nor a build that changed nothing", async () => {
      const database = testAuth.auth.options.database as Pool;
      const counted = async () => (await consumptionOf(database, candidateId)).filter((row) => row.tool === "companyDossier").reduce((sum, row) => sum + row.count, 0);
      analysis = { recruitingAgency: true, presumedEmployer: "Acme Industrie" };
      const applicationId = await applicationFor({ employer: "Cabinet Recrutement Conseil" });
      await dossiers.build(candidateId, applicationId);
      expect(await counted()).toBe(0);

      await dossiers.confirmEmployer(candidateId, applicationId, { employer: "Acme Industrie" });
      expect(await counted()).toBe(1);
      register.down = true;
      await dossiers.build(candidateId, applicationId);
      await dossiers.build(otherCandidateId, applicationId);

      expect(await counted()).toBe(1);
      expect(await consumptionOf(database, otherCandidateId)).toEqual([]);
    });

    it("lets the Candidate name another employer than the one presumed", async () => {
      analysis = { recruitingAgency: true, presumedEmployer: "Acme Industrie" };
      register.companies = [];
      const applicationId = await applicationFor({ employer: "Cabinet Recrutement Conseil" });
      await dossiers.build(candidateId, applicationId);

      const result = await dossiers.confirmEmployer(candidateId, applicationId, { employer: "Globex Corp" });

      expect(result).toMatchObject({ ok: true, state: { status: "built", dossier: { employer: "Globex Corp", source: "web" } } });
      expect(perplexity.queries[0]).toContain("« Globex Corp »");
    });

    describe("unnamed (the posting only describes the agency's client)", () => {
      const description = "Entreprise française spécialisée dans l'agencement et l'aménagement de pharmacies (nom non précisé)";

      it("proposes no name, and keeps the description apart from it", async () => {
        analysis = { recruitingAgency: true, presumedEmployer: null, presumedEmployerDescription: description };
        const applicationId = await applicationFor({ employer: "Talents Business" });

        const result = await dossiers.build(candidateId, applicationId);

        expect(result).toEqual({
          ok: true,
          state: { status: "awaiting_confirmation", presumedEmployer: null, presumedEmployerDescription: description, agency: "Talents Business" },
        });
        expect(await dossiers.get(candidateId, applicationId)).toMatchObject({ presumedEmployer: null, presumedEmployerDescription: description });
      });

      it("never takes a description the analysis gives as the name for a name", async () => {
        analysis = { recruitingAgency: true, presumedEmployer: description };
        const applicationId = await applicationFor({ employer: "Talents Business" });

        const result = await dossiers.build(candidateId, applicationId);

        expect(result).toMatchObject({ ok: true, state: { status: "awaiting_confirmation", presumedEmployer: null, presumedEmployerDescription: description } });
      });

      it.each([
        "Groupe industriel international (confidentiel)",
        "Client non communiqué",
        "Acteur majeur de la distribution pharmaceutique en France et en Europe",
      ])("reads %j as a description, not a name", async (given) => {
        analysis = { recruitingAgency: true, presumedEmployer: given };
        const applicationId = await applicationFor({ employer: "Talents Business" });

        expect(await dossiers.build(candidateId, applicationId)).toMatchObject({ state: { presumedEmployer: null, presumedEmployerDescription: given } });
      });

      it.each(["Société Générale", "Compagnie Générale des Établissements Michelin", "Groupe SEB", "552 100 554"])("keeps %j as a name", async (given) => {
        analysis = { recruitingAgency: true, presumedEmployer: given };
        const applicationId = await applicationFor({ employer: "Talents Business" });

        const result = await dossiers.build(candidateId, applicationId);

        expect(result).toMatchObject({ state: { presumedEmployer: given } });
        expect(result).not.toHaveProperty("state.presumedEmployerDescription");
      });

      it("builds the dossier from the employer name the Candidate types, never from the description", async () => {
        analysis = { recruitingAgency: true, presumedEmployer: description };
        const applicationId = await applicationFor({ employer: "Talents Business" });
        await dossiers.build(candidateId, applicationId);

        const result = await dossiers.confirmEmployer(candidateId, applicationId, { employer: "Acme Industrie" });

        expect(result).toMatchObject({ ok: true, state: { status: "built", dossier: { employer: "Acme Industrie", siren: "552100554" } } });
        expect(register.queries).toEqual(["Acme Industrie"]);
        expect(perplexity.queries).toEqual([]);
      });
    });

    it("asks the Candidate to name the employer when the Job Offer names none", async () => {
      const applicationId = await applicationFor({});

      expect(await dossiers.build(candidateId, applicationId)).toEqual({ ok: true, state: { status: "employer_unknown" } });
      expect(register.queries).toEqual([]);
    });

    it("treats an unreadable offer analysis as a posting by the employer itself", async () => {
      analysis = "désolé";
      const applicationId = await applicationFor({ employer: "Acme Industrie" });

      expect(await dossiers.build(candidateId, applicationId)).toMatchObject({ ok: true, state: { status: "built", dossier: { siren: "552100554" } } });
    });

    it("refuses a SIREN the register lists no company under, without searching the web", async () => {
      register.companies = [];
      const applicationId = await applicationFor({});

      const result = await dossiers.confirmEmployer(candidateId, applicationId, { employer: "988 402 277" });

      expect(result).toEqual({ ok: false, errors: [{ field: "employer", code: "not_a_company" }] });
      expect(perplexity.queries).toEqual([]);
      expect(await dossiers.get(candidateId, applicationId)).toEqual({ status: "not_built" });
    });

    it("refuses a sole trader's name, a private person's, without searching the web", async () => {
      register.companies = [];
      register.soleTraderNamed = true;
      const applicationId = await applicationFor({});

      const result = await dossiers.confirmEmployer(candidateId, applicationId, { employer: "Damien Dupont" });

      expect(result).toEqual({ ok: false, errors: [{ field: "employer", code: "not_a_company" }] });
      expect(perplexity.queries).toEqual([]);
    });

    it("asks the Candidate to name the employer when the Job Offer's employer is a sole trader", async () => {
      register.companies = [];
      register.soleTraderNamed = true;
      const applicationId = await applicationFor({ employer: "Damien Dupont" });

      expect(await dossiers.build(candidateId, applicationId)).toEqual({ ok: true, state: { status: "employer_unknown" } });
      expect(perplexity.queries).toEqual([]);
    });

    it("names the missing employer", async () => {
      const applicationId = await applicationFor({});

      expect(await dossiers.confirmEmployer(candidateId, applicationId, { employer: "  " })).toEqual({
        ok: false,
        errors: [{ field: "employer", code: "required" }],
      });
    });
  });

  describe("Company News", () => {
    /** The day `days` before today, YYYY-MM-DD. */
    const daysAgo = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10);
    const article = (fields: Record<string, unknown>) => ({ outlet: "Les Echos", date: daysAgo(30), url: "https://news.example/a", namesPerson: false, ...fields });

    it("searches the employer's news when the dossier is built, by its registered name, and keeps it with the dossier", async () => {
      newsAnswer = JSON.stringify({
        articles: [
          article({ title: "Acme Industrie ouvre une usine à Lyon", url: "https://news.example/usine", date: daysAgo(10) }),
          article({ title: "Acme Industrie publie ses résultats", url: "https://news.example/resultats", date: daysAgo(40) }),
          article({ title: "Acme Industrie déménage", url: "https://news.example/ancien", date: daysAgo(400) }),
          article({ title: "Pauline Martin quitte Acme Industrie", url: "https://news.example/depart" }),
        ],
      });
      const applicationId = await applicationFor({ employer: "Acme" });

      const result = await dossiers.build(candidateId, applicationId);

      const news = [
        { title: "Acme Industrie ouvre une usine à Lyon", outlet: "Les Echos", publishedAt: daysAgo(10), url: "https://news.example/usine" },
        { title: "Acme Industrie publie ses résultats", outlet: "Les Echos", publishedAt: daysAgo(40), url: "https://news.example/resultats" },
      ];
      expect(result).toMatchObject({ ok: true, state: { status: "built", dossier: { source: "french_register", news } } });
      expect(newsQueries).toHaveLength(1);
      expect(newsQueries[0]).toContain("raison sociale « ACME INDUSTRIE »");
      expect(JSON.stringify(result)).not.toContain("Pauline");
      expect(await dossiers.get(candidateId, applicationId)).toMatchObject({ status: "built", dossier: { news } });
    });

    it("drops a title the dossier's own safeguards take for one about a person", async () => {
      newsAnswer = JSON.stringify({ articles: [article({ title: "Acme Industrie, l'entreprise fondée par un ingénieur lyonnais, grandit" })] });
      const applicationId = await applicationFor({ employer: "Acme Industrie" });

      expect(await dossiers.build(candidateId, applicationId)).toMatchObject({ ok: true, state: { dossier: { news: [] } } });
    });

    it("still builds the dossier, without news, when the news search fails", async () => {
      newsAnswer = new Error("HTTP 503");
      const applicationId = await applicationFor({ employer: "Acme Industrie" });

      const result = await dossiers.build(candidateId, applicationId);

      expect(result).toMatchObject({ ok: true, state: { status: "built", dossier: { siren: "552100554", news: [] } } });
      expect(newsQueries).toHaveLength(1);
    });

    it("searches the news again when the dossier is built again", async () => {
      const applicationId = await applicationFor({ employer: "Acme Industrie" });
      await dossiers.build(candidateId, applicationId);
      // Outdated (ADR-0122): built again, rather than read as it is.
      await (testAuth.auth.options.database as Pool).query(`UPDATE company_dossier_shared SET built_at = built_at - interval '91 days'`);
      newsAnswer = JSON.stringify({ articles: [article({ title: "Acme Industrie recrute 200 personnes en 2027" })] });

      const result = await dossiers.build(candidateId, applicationId);

      expect(newsQueries).toHaveLength(2);
      expect(result).toMatchObject({ ok: true, state: { dossier: { news: [{ title: "Acme Industrie recrute 200 personnes en 2027" }] } } });
    });

    it("searches no news for an employer that is not a company, nor before the Candidate confirms a Presumed Employer", async () => {
      register.soleTraderNamed = true;
      register.companies = [];
      await dossiers.build(candidateId, await applicationFor({ employer: "Damien Dupont" }));
      analysis = { recruitingAgency: true, presumedEmployer: "Acme Industrie" };
      await dossiers.build(candidateId, await applicationFor({ employer: "Cabinet Talents" }));

      expect(newsQueries).toEqual([]);
    });

    it("gives a dossier built before Company News no news", async () => {
      const applicationId = await applicationFor({ employer: "Acme Industrie" });
      const database = testAuth.auth.options.database as Pool;
      await database.query(`INSERT INTO company_dossier (application_id, dossier) VALUES ($1, $2)`, [
        applicationId,
        { source: "web", reliability: "less_reliable", employer: "Acme", builtAt: "2026-01-01T09:00:00.000Z", suggestedContactRoles: [], sources: [] },
      ]);

      expect(await dossiers.get(candidateId, applicationId)).toMatchObject({ status: "built", dossier: { employer: "Acme", news: [] } });
    });
  });

  it("words both web searches as their served version 1 task Playbooks say, the employer cleaned, the JSON asked and no person named (ADR-0026)", async () => {
    const database = testAuth.auth.options.database as Pool;
    const taskPlaybooks = servedTasks({
      "company-facts-search": { content: "Fiche courte de {{entreprise}}." },
      "company-news-search": { content: "Articles de presse sur {{entreprise}}, 2 au plus." },
    });
    const served = createCompanyDossiers(database, { applications, register, ai, taskPlaybooks });
    const applicationId = await applicationFor({ employer: "Globex Ltd" });

    await served.build(candidateId, applicationId);

    expect(perplexity.queries[0]).toMatch(/^Fiche courte de « Globex Ltd »\. Réponds uniquement par un objet JSON avec les clés .*Ne nomme aucune personne\.$/);
    expect(newsQueries[0]).toMatch(/^Articles de presse sur « Globex Ltd », 2 au plus\. Réponds uniquement par un objet JSON .*N'inclus aucun article dont le titre nomme une personne\.$/);
    expect(taskPlaybooks.reads).toEqual(expect.arrayContaining(["company-facts-search", "company-news-search"]));
  });

  it("searches on the web-search provider each served task Playbook names, else the configured one (ADR-0026)", async () => {
    const database = testAuth.auth.options.database as Pool;
    const tavily = createFakeProvider({ id: "tavily", residency: "outside_eu", answer: "{}" });
    const withTavily = createAiLayer({ providers: [mistral, perplexity, tavily], routes: { offer_analysis: "mistral", web_search: "perplexity" }, usage: createMemoryUsageLog() });
    const taskPlaybooks = servedTasks({
      "company-facts-search": { content: "Fiche courte de {{entreprise}}.", search: { provider: "tavily", model: null } },
      "company-news-search": { content: "Articles de presse sur {{entreprise}}, 2 au plus." },
    });
    const served = createCompanyDossiers(database, { applications, register, ai: withTavily, taskPlaybooks });

    await served.build(candidateId, await applicationFor({ employer: "Globex Ltd" }));

    expect(tavily.queries).toEqual([expect.stringMatching(/^Fiche courte de « Globex Ltd »/)]);
    expect(perplexity.queries).toEqual([]);
    expect(newsQueries).toEqual([expect.stringMatching(/^Articles de presse sur « Globex Ltd »/)]);
  });

  describe("Provenance (ADR-0034, #335)", () => {
    const REGISTER_PAGE = "https://annuaire-entreprises.data.gouv.fr/entreprise/552100554";

    it("keeps what served a new dossier: the offer read, the register searched, the news searched, with the register's page and the articles as its sites", async () => {
      newsAnswer = JSON.stringify({
        articles: [{ title: "Acme Industrie ouvre une usine", outlet: "Les Echos", date: new Date().toISOString().slice(0, 10), url: "https://news.example/usine?utm_source=feed", namesPerson: false }],
      });
      const applicationId = await applicationFor({ employer: "Acme Industrie" });

      const result = await dossiers.build(candidateId, applicationId);

      const provenance = {
        v: 1,
        steps: [
          { kind: "ai", activity: "think", task: "offer_analysis", provider: "mistral", outcome: "ok", count: 1 },
          { kind: "tool", activity: "search", tool: "recherche-entreprises", outcome: "ok", count: 1 },
          { kind: "ai", activity: "web_search", task: "web_search", provider: "perplexity", outcome: "ok", count: 1 },
        ],
        sites: [
          { kind: "web", domain: "annuaire-entreprises.data.gouv.fr", links: [REGISTER_PAGE] },
          { kind: "web", domain: "news.example", links: ["https://news.example/usine"] },
        ],
      };
      expect(result).toMatchObject({ ok: true, state: { status: "built", provenance } });
      expect(await dossiers.get(candidateId, applicationId)).toMatchObject({ status: "built", provenance });
    });

    it("keeps the web pages a dossier from the web was built from as its sites, never a person's profile", async () => {
      register.companies = [];
      webSources = ["https://globex.example/about?ref=search", "https://www.linkedin.com/in/jean-dupont"];
      const applicationId = await applicationFor({ employer: "Globex Corp" });

      const result = await dossiers.build(candidateId, applicationId);

      expect(result).toMatchObject({
        ok: true,
        state: {
          provenance: {
            steps: [
              { kind: "ai", task: "offer_analysis" },
              { kind: "tool", tool: "recherche-entreprises" },
              { kind: "ai", activity: "web_search", task: "web_search", provider: "perplexity", count: 2 },
              { kind: "ai", activity: "read", task: "offer_analysis", provider: "mistral" },
            ],
            sites: [{ kind: "web", domain: "globex.example", links: ["https://globex.example/about"] }],
          },
        },
      });
    });

    it("joins the offer's reading that presumed the employer with the dossier built once the Candidate confirms it", async () => {
      analysis = { recruitingAgency: true, presumedEmployer: "Acme Industrie" };
      const applicationId = await applicationFor({ employer: "Cabinet Recrutement Conseil" });
      await dossiers.build(candidateId, applicationId);

      const confirmed = await dossiers.confirmEmployer(candidateId, applicationId, { employer: "Acme Industrie" });

      expect(confirmed).toMatchObject({
        ok: true,
        state: { provenance: { steps: [{ task: "offer_analysis" }, { tool: "recherche-entreprises" }, { task: "web_search" }], sites: [{ links: [REGISTER_PAGE] }] } },
      });
    });

    it("tells each step as it starts and ends", async () => {
      const events: ProvenanceEvent[] = [];
      const applicationId = await applicationFor({ employer: "Acme Industrie" });

      await dossiers.build(candidateId, applicationId, { onEvent: (event) => events.push(event) });

      // One action: its live steps numbered as one, the offer's reading and the company's build alike.
      expect(new Set(events.map((event) => event.id)).size).toBe(3);
      expect(events.map((event) => [event.type, event.step.activity])).toEqual([
        ["step_started", "think"],
        ["step_ended", "think"],
        ["step_started", "search"],
        ["step_ended", "search"],
        ["step_started", "web_search"],
        ["step_ended", "web_search"],
      ]);
    });

    it("shows a dossier built before Provenance was kept as none, and the sites its own source names", async () => {
      const applicationId = await applicationFor({ employer: "Acme Industrie" });
      const other = await applicationFor({ employer: "Globex Corp" });
      const database = testAuth.auth.options.database as Pool;
      const built = { reliability: "official", employer: "Acme", builtAt: "2026-01-01T09:00:00.000Z", suggestedContactRoles: [] };
      await database.query(`INSERT INTO company_dossier (application_id, dossier) VALUES ($1, $2), ($3, $4)`, [
        applicationId,
        { ...built, source: "french_register", siren: "552100554", name: "ACME INDUSTRIE", financials: [], executiveRoles: [], news: [{ title: "Acme", outlet: "Les Echos", publishedAt: "2025-12-01", url: "https://news.example/a" }] },
        other,
        { ...built, source: "web", reliability: "less_reliable", sources: ["https://globex.example/about", "https://www.linkedin.com/in/jean-dupont"] },
      ]);

      const fromRegister = await dossiers.get(candidateId, applicationId);
      const fromWeb = await dossiers.get(candidateId, other);

      expect(fromRegister).toMatchObject({ status: "built", provenance: null });
      if (fromRegister?.status !== "built" || fromWeb?.status !== "built") throw new Error("not built");
      expect(dossierSites(fromRegister.dossier)).toEqual([
        { kind: "web", domain: "annuaire-entreprises.data.gouv.fr", links: [REGISTER_PAGE] },
        { kind: "web", domain: "news.example", links: ["https://news.example/a"] },
      ]);
      expect(dossierSites(fromWeb.dossier)).toEqual([{ kind: "web", domain: "globex.example", links: ["https://globex.example/about"] }]);
    });

    describe("Stop", () => {
      /** The web search stops the build when it is asked `what` (the news, or any search). */
      function stoppedBy(stop: AbortController, what: "news" | "any") {
        const search = perplexity.search!;
        perplexity.search = async (query, options) => {
          if (what === "news" && ![query].flat().join("\n").startsWith("Articles de presse")) return search(query, options);
          stop.abort();
          throw stop.signal.reason;
        };
      }

      it("keeps the finished parts when stopped during the news search: the dossier's facts, its news not searched", async () => {
        const stop = new AbortController();
        const applicationId = await applicationFor({ employer: "Acme Industrie" });
        stoppedBy(stop, "news");

        const result = await dossiers.build(candidateId, applicationId, { signal: stop.signal });

        const state = {
          status: "built",
          dossier: { siren: "552100554", news: [], newsSearched: false },
          provenance: { steps: [{ task: "offer_analysis", outcome: "ok" }, { tool: "recherche-entreprises", outcome: "ok" }, { task: "web_search", outcome: "stopped" }] },
        };
        expect(result).toMatchObject({ ok: false, error: "stopped", state });
        expect(await dossiers.get(candidateId, applicationId)).toMatchObject(state);
      });

      it("keeps the facts as soon as they are found: read while the news is still searched, as the page does once stopped (#1221)", async () => {
        const stop = new AbortController();
        const applicationId = await applicationFor({ employer: "Acme Industrie" });
        const search = perplexity.search!;
        let readMeanwhile: unknown;
        perplexity.search = async (query, options) => {
          if (![query].flat().join("\n").startsWith("Articles de presse")) return search(query, options);
          // The page, refreshed the moment the Candidate stops, reads the dossier before this build has ended.
          readMeanwhile = await dossiers.get(candidateId, applicationId);
          stop.abort();
          throw stop.signal.reason;
        };

        await dossiers.build(candidateId, applicationId, { signal: stop.signal });

        expect(readMeanwhile).toMatchObject({ status: "built", dossier: { siren: "552100554", news: [], newsSearched: false } });
      });

      it("keeps nothing new when stopped before the dossier's facts were found: the dossier stays as it was", async () => {
        register.companies = [];
        const applicationId = await applicationFor({ employer: "Globex Corp" });
        await dossiers.build(candidateId, applicationId);
        // Outdated (ADR-0122): built again, rather than read as it is.
        await (testAuth.auth.options.database as Pool).query(`UPDATE company_dossier_shared SET built_at = built_at - interval '91 days'`);
        const before = await dossiers.get(candidateId, applicationId);
        const stop = new AbortController();
        stoppedBy(stop, "any");

        const result = await dossiers.build(candidateId, applicationId, { signal: stop.signal });

        expect(result).toEqual({ ok: false, error: "stopped", state: before });
        expect(await dossiers.get(candidateId, applicationId)).toEqual(before);
      });

      it("keeps nothing when stopped while the offer is read", async () => {
        const stop = new AbortController();
        mistral.generate = async () => {
          stop.abort();
          throw stop.signal.reason;
        };
        const applicationId = await applicationFor({ employer: "Acme Industrie" });

        const result = await dossiers.build(candidateId, applicationId, { signal: stop.signal });

        expect(result).toEqual({ ok: false, error: "stopped", state: { status: "not_built" } });
        expect(register.queries).toEqual([]);
      });
    });
  });

  describe("the company's Official domain (ADR-0126, #1263)", () => {
    const db = () => testAuth.auth.options.database as Pool;
    const company = async (key: string) => (await db().query(`SELECT domain, domain_source FROM company WHERE company_key = $1`, [key])).rows[0];

    it("keeps the website of a dossier from the web as its company's domain, queues its logo, and shows it with the dossier", async () => {
      register.companies = [];
      webAnswer = JSON.stringify({ country: "Allemagne", website: "https://www.acme-robotics.example/de" });

      const result = await dossiers.build(candidateId, await applicationFor({ employer: "Acme Robotics GmbH" }));

      expect(result).toMatchObject({ ok: true, state: { status: "built", domain: "acme-robotics.example" } });
      expect(await company("name:acme robotics gmbh")).toEqual({ domain: "acme-robotics.example", domain_source: "dossier" });
      expect(queuedLogos).toEqual(["acme-robotics.example"]);
      expect(await dossiers.ofCompany({ companyKey: "name:acme robotics gmbh", name: "Acme Robotics" })).toMatchObject({ status: "built", domain: "acme-robotics.example" });
    });

    it("keeps no domain from a website on a job board, and none for a dossier from the register, which names no website", async () => {
      register.companies = [];
      webAnswer = JSON.stringify({ website: "https://www.linkedin.com/company/leaky-consulting" });
      expect(await dossiers.build(candidateId, await applicationFor({ employer: "Leaky Consulting Ltd" }))).toMatchObject({ ok: true, state: { status: "built", domain: null } });
      register.companies = [acme];
      expect(await dossiers.build(candidateId, await applicationFor({ employer: "Acme Industrie" }))).toMatchObject({ ok: true, state: { status: "built", domain: null } });

      expect(queuedLogos).toEqual([]);
      expect((await db().query(`SELECT count(*)::int AS n FROM company WHERE domain IS NOT NULL`)).rows[0].n).toBe(0);
    });

    it("shows the domain another source gave the company with its dossier from the register", async () => {
      await createOfficialDomains(db()).keep("siren:552100554", "https://carrieres.acme-industrie.fr", "careers_site");

      const result = await dossiers.build(candidateId, await applicationFor({ employer: "Acme Industrie" }));

      expect(result).toMatchObject({ ok: true, state: { status: "built", dossier: { siren: "552100554" }, domain: "carrieres.acme-industrie.fr" } });
    });

    it("follows the company known by name into its SIREN: its dossier's domain goes with it", async () => {
      register.companies = [];
      webAnswer = JSON.stringify({ website: "acme-industrie.fr" });
      const byName = await applicationFor({ employer: "Acme Industrie" });
      await dossiers.build(candidateId, byName);
      await db().query(`UPDATE company_dossier_shared SET built_at = built_at - interval '91 days'`);
      register.companies = [acme];

      await dossiers.build(candidateId, byName);

      expect(await company("siren:552100554")).toEqual({ domain: "acme-industrie.fr", domain_source: "dossier" });
      expect(await dossiers.get(candidateId, byName)).toMatchObject({ status: "built", dossier: { siren: "552100554" }, domain: "acme-industrie.fr" });
    });
  });

  describe("shared by every Candidate, kept by company (ADR-0122, #1218)", () => {
    const db = () => testAuth.auth.options.database as Pool;
    const counted = async (owner: string) => (await consumptionOf(db(), owner)).filter((row) => row.tool === "companyDossier").reduce((sum, row) => sum + row.count, 0);
    /** Ages every shared dossier by `days`. */
    const age = (days: number) => db().query(`UPDATE company_dossier_shared SET built_at = built_at - make_interval(days => $1)`, [days]);
    const sharedRows = async () => (await db().query<{ company_key: string }>(`SELECT company_key FROM company_dossier_shared ORDER BY company_key`)).rows.map((row) => row.company_key);
    const applicationCount = async () => Number((await db().query<{ n: string }>(`SELECT count(*) AS n FROM application`)).rows[0]!.n);
    /** Holds every register search until the returned `release` is called. */
    function holdRegister() {
      let release!: () => void;
      const held = new Promise<void>((resolve) => (release = resolve));
      const search = register.search;
      register.search = async (query) => {
        await held;
        return search(query);
      };
      return release;
    }
    const ACME = { companyKey: "siren:552100554", name: "ACME INDUSTRIE" };
    let otherProfileId: string;

    beforeEach(async () => {
      const created = await createProfiles(db()).create(otherCandidateId, { masterCv, searchCriteria: { targetRole: "DAF", locations: ["Lyon"] } });
      if (!created.ok) throw new Error("fixture Profile refused");
      otherProfileId = created.profile.id;
    });

    it("gives a second Candidate's Application at the same employer the dossier built, nothing searched again and nothing counted", async () => {
      await dossiers.build(candidateId, await applicationFor({ employer: "Acme Industrie" }));
      const theirs = await applicationFor({ employer: "ACME INDUSTRIE" }, otherCandidateId, otherProfileId);

      const result = await dossiers.build(otherCandidateId, theirs);

      expect(result).toMatchObject({ ok: true, state: { status: "built", outdated: false, building: false, dossier: { siren: "552100554", employer: "ACME INDUSTRIE" } } });
      expect(register.queries).toEqual(["Acme Industrie"]);
      expect(newsQueries).toHaveLength(1);
      expect(await counted(otherCandidateId)).toBe(0);
      expect(await counted(candidateId)).toBe(1);
      expect(await sharedRows()).toEqual(["siren:552100554"]);
    });

    it("tells the company an Application's dossier is of, where its Enriched Contacts are kept (#1219), merges followed", async () => {
      const mine = await applicationFor({ employer: "Acme Industrie" });
      expect(await dossiers.companyOf(candidateId, mine)).toBeNull();

      await dossiers.build(candidateId, mine);

      expect(await dossiers.companyOf(candidateId, mine)).toEqual({ companyKey: "siren:552100554", name: "Acme Industrie" });
      expect(await dossiers.companyOf(otherCandidateId, mine)).toBeNull();
      expect(await dossiers.canonical({ companyKey: "name:acme industrie", name: "Acme" })).toEqual({ companyKey: "siren:552100554", name: "Acme" });
    });

    it("never names the Candidate who built it, nor carries their offer's reading, to another", async () => {
      const mine = await applicationFor({ employer: "Acme Industrie SAS" });
      await dossiers.build(candidateId, mine);
      const theirs = await applicationFor({ employer: "Acme Industrie" }, otherCandidateId, otherProfileId);

      const state = await dossiers.build(otherCandidateId, theirs);

      expect(state).toMatchObject({ ok: true, state: { dossier: { employer: "Acme Industrie" } } });
      const stored = await db().query(`SELECT * FROM company_dossier_shared`);
      expect(JSON.stringify(stored.rows)).not.toMatch(new RegExp(`${candidateId}|${mine}|offer_analysis|Acme Industrie SAS`));
      // Nor does the company itself (its Official domain included, #1263).
      const companies = await db().query(`SELECT * FROM company`);
      expect(JSON.stringify(companies.rows)).not.toMatch(new RegExp(`${candidateId}|${otherCandidateId}|${mine}|${theirs}|Acme Industrie SAS|marie|paul`, "i"));
      // Their own reading of their offer, then the shared build's register and news searches.
      expect(state).toMatchObject({ ok: true, state: { provenance: { steps: [{ task: "offer_analysis" }, { tool: "recherche-entreprises" }, { task: "web_search" }] } } });
    });

    it("builds a Target Company's dossier without any Application, which another Candidate's Target Company or Application at that employer then reads", async () => {
      const before = await applicationCount();

      const built = await dossiers.buildForCompany(candidateId, ACME);

      expect(built).toMatchObject({ ok: true, state: { status: "built", dossier: { siren: "552100554", employer: "ACME INDUSTRIE" } } });
      expect(await applicationCount()).toBe(before);
      expect(register.queries).toEqual(["552100554"]);
      expect(await dossiers.ofCompany(ACME)).toMatchObject({ status: "built", outdated: false, dossier: { siren: "552100554" } });
      expect(await dossiers.buildForCompany(otherCandidateId, { companyKey: "siren:552100554", name: "Acme" })).toMatchObject({ ok: true, state: { dossier: { employer: "Acme" } } });
      await dossiers.build(otherCandidateId, await applicationFor({ employer: "Acme Industrie" }, otherCandidateId, otherProfileId));
      // The register tells the name's SIREN; its dossier is read as it is.
      expect(register.queries).toEqual(["552100554", "Acme Industrie"]);
      expect(newsQueries).toHaveLength(1);
      expect(await counted(otherCandidateId)).toBe(0);
      expect(await counted(candidateId)).toBe(1);
    });

    it("shows a Spontaneous Application the dossier of its Target Company without a build, by the company's key, never another of its name", async () => {
      const database = db();
      await migrateTargetCompanies(database);
      // A small company shares the Target Company's registered name: the name alone would not tell them apart.
      register.companies = [smallHomonym, acme];
      const targets = createTargetCompanies(database, { jobOffers, applications });
      await targets.refresh(otherCandidateId, otherProfileId, { key: "k", companies: [{ siret: "81400000100012", name: "ACME INDUSTRIE", hiringScore: 50 }] }, new Date());
      const [target] = await targets.list(otherProfileId);
      const withTargets = createCompanyDossiers(database, { applications, register, ai, spontaneousApplications: { companyOf: (id) => targets.ofSpontaneousApplication(id) } });
      await withTargets.buildForCompany(candidateId, { companyKey: "siren:814000001", name: "ACME INDUSTRIE" });
      register.queries.length = 0;
      const prepared = await targets.prepareSpontaneousApplication(otherCandidateId, otherProfileId, target!.id);
      if (!prepared.ok) throw new Error("fixture Spontaneous Application refused");
      const analysed = mistral.calls.length;

      expect(await withTargets.get(otherCandidateId, prepared.applicationId)).toMatchObject({ status: "built", dossier: { siren: "814000001", employer: "ACME INDUSTRIE" } });
      // Built again from it: its Target Company's, the offer not read (no posting, no agency).
      await age(91);
      expect(await withTargets.build(otherCandidateId, prepared.applicationId)).toMatchObject({ ok: true, state: { status: "built", outdated: false, dossier: { siren: "814000001" } } });
      expect(register.queries).toEqual(["814000001"]);
      expect(mistral.calls).toHaveLength(analysed);
      // An Application at « Acme Industrie » is the large company's, as the register matches the name.
      expect(await withTargets.build(candidateId, await applicationFor({ employer: "Acme Industrie" }))).toMatchObject({ ok: true, state: { dossier: { siren: "552100554" } } });
    });

    it("reads the fresh dossier of the SIREN a name is matched to in the register, its news not searched again", async () => {
      await dossiers.buildForCompany(candidateId, ACME);
      const [built] = (await db().query<{ built_at: Date }>(`SELECT built_at FROM company_dossier_shared`)).rows;
      const theirs = await applicationFor({ employer: "Acme Industrie" }, otherCandidateId, otherProfileId);

      const result = await dossiers.build(otherCandidateId, theirs);

      expect(result).toMatchObject({ ok: true, state: { status: "built", dossier: { siren: "552100554", employer: "Acme Industrie" } } });
      expect(register.queries).toEqual(["552100554", "Acme Industrie"]);
      expect(newsQueries).toHaveLength(1);
      expect(perplexity.queries).toEqual([]);
      expect((await db().query(`SELECT built_at FROM company_dossier_shared`)).rows).toEqual([{ built_at: built!.built_at }]);
      expect(await counted(otherCandidateId)).toBe(0);
      // Its name is now known as that SIREN: the next one reads it with no lookup at all.
      await dossiers.build(otherCandidateId, await applicationFor({ employer: "ACME INDUSTRIE" }, otherCandidateId, otherProfileId));
      expect(register.queries).toEqual(["552100554", "Acme Industrie"]);
    });

    it("is not_a_company for a Target Company whose SIREN the register does not list", async () => {
      register.companies = [];

      expect(await dossiers.buildForCompany(candidateId, { companyKey: "siren:988402277", name: "Exemple" })).toEqual({ ok: false, errors: [{ field: "employer", code: "not_a_company" }] });
      expect(await dossiers.ofCompany({ companyKey: "siren:988402277", name: "Exemple" })).toEqual({ status: "not_built" });
      expect(perplexity.queries).toEqual([]);
    });

    it("shows a dossier older than 90 days as outdated, with its date, and builds it again on the next build", async () => {
      const applicationId = await applicationFor({ employer: "Acme Industrie" });
      await dossiers.build(candidateId, applicationId);
      await age(91);

      const outdated = await dossiers.get(candidateId, applicationId);
      const rebuilt = await dossiers.build(candidateId, applicationId);

      expect(outdated).toMatchObject({ status: "built", outdated: true, dossier: { builtAt: expect.any(Date) } });
      expect(rebuilt).toMatchObject({ ok: true, state: { status: "built", outdated: false } });
      // Built again by its SIREN, now known.
      expect(register.queries).toEqual(["Acme Industrie", "552100554"]);
      expect(await sharedRows()).toEqual(["siren:552100554"]);
    });

    it("keeps one build at a time per company: another Candidate meanwhile sees « building », and nothing is searched for them", async () => {
      const release = holdRegister();
      const first = dossiers.buildForCompany(candidateId, ACME);
      await new Promise((resolve) => setTimeout(resolve, 50));

      const second = await dossiers.buildForCompany(otherCandidateId, ACME);
      const meanwhile = await dossiers.ofCompany(ACME);
      const theirs = await applicationFor({ employer: "552 100 554" }, otherCandidateId, otherProfileId);
      const viaApplication = await dossiers.build(otherCandidateId, theirs);
      release();
      await first;

      expect(second).toEqual({ ok: true, state: { status: "building" } });
      expect(meanwhile).toEqual({ status: "building" });
      expect(viaApplication).toEqual({ ok: true, state: { status: "building" } });
      expect(register.queries).toEqual(["552100554"]);
      // Once built, the second Candidate's Application reads it.
      expect(await dossiers.get(otherCandidateId, theirs)).toMatchObject({ status: "built", dossier: { siren: "552100554" } });
    });

    it("holds the SIREN a name resolves to: a build by name meanwhile a build by SIREN runs searches nothing more (#1221 review)", async () => {
      // The SIREN's build is held at its news search, after the register.
      let release!: () => void;
      const held = new Promise<void>((resolve) => (release = resolve));
      const search = perplexity.search;
      perplexity.search = async (...asked) => {
        if ([asked[0]].flat().join("\n").startsWith("Articles de presse")) await held;
        return search!(...asked);
      };
      const first = dossiers.buildForCompany(candidateId, ACME);
      await new Promise((resolve) => setTimeout(resolve, 50));

      const byName = await dossiers.build(otherCandidateId, await applicationFor({ employer: "Acme Industrie" }, otherCandidateId, otherProfileId));
      release();
      await first;

      // Its facts kept before its news search (#1242): read as built, still building.
      expect(byName).toMatchObject({ ok: true, state: { status: "built", building: true } });
      expect(newsQueries).toHaveLength(1);
      expect(await sharedRows()).toEqual(["siren:552100554"]);
      // And the other way round: a build by name holds the SIREN it resolves to.
      await age(91);
      let releaseName!: () => void;
      const heldName = new Promise<void>((resolve) => (releaseName = resolve));
      perplexity.search = async (...asked) => {
        if ([asked[0]].flat().join("\n").startsWith("Articles de presse")) await heldName;
        return search!(...asked);
      };
      const byNameFirst = dossiers.build(candidateId, await applicationFor({ employer: "Acme Industrie" }));
      await new Promise((resolve) => setTimeout(resolve, 50));
      expect(await dossiers.buildForCompany(otherCandidateId, ACME)).toMatchObject({ ok: true, state: { status: "built", building: true } });
      releaseName();
      await byNameFirst;
      expect(newsQueries).toHaveLength(2);
    });

    it("still shows an outdated dossier while it is built again, saying so", async () => {
      await dossiers.buildForCompany(candidateId, ACME);
      await age(100);
      const release = holdRegister();
      const rebuilding = dossiers.buildForCompany(candidateId, ACME);
      await new Promise((resolve) => setTimeout(resolve, 50));

      expect(await dossiers.ofCompany(ACME)).toMatchObject({ status: "built", outdated: true, building: true });
      release();
      await rebuilding;
      expect(await dossiers.ofCompany(ACME)).toMatchObject({ status: "built", outdated: false, building: false });
    });

    it("merges a company known by name into its SIREN once the register gives it: one dossier, every link following it", async () => {
      register.companies = [];
      const byName = await applicationFor({ employer: "Acme Industrie" });
      await dossiers.build(candidateId, byName);
      expect(await dossiers.buildForCompany(otherCandidateId, { companyKey: "name:acme industrie", name: "Acme Industrie" })).toMatchObject({ ok: true, state: { dossier: { source: "web" } } });
      expect(await sharedRows()).toEqual(["name:acme industrie"]);
      await age(91);
      register.companies = [acme];

      const rebuilt = await dossiers.buildForCompany(otherCandidateId, { companyKey: "name:acme industrie", name: "Acme Industrie" });

      expect(rebuilt).toMatchObject({ ok: true, state: { status: "built", outdated: false, dossier: { source: "french_register", siren: "552100554" } } });
      expect(await sharedRows()).toEqual(["siren:552100554"]);
      expect(await dossiers.get(candidateId, byName)).toMatchObject({ status: "built", dossier: { siren: "552100554", employer: "Acme Industrie" } });
      expect(await dossiers.ofCompany({ companyKey: "name:acme industrie", name: "Acme Industrie" })).toMatchObject({ status: "built", dossier: { siren: "552100554" } });
      const { rows } = await db().query(`SELECT company_key, siren, merged_into FROM company ORDER BY company_key`);
      expect(rows).toEqual([
        { company_key: "name:acme industrie", siren: null, merged_into: "siren:552100554" },
        { company_key: "siren:552100554", siren: "552100554", merged_into: null },
      ]);
      const linked = await db().query(`SELECT company_key FROM company_dossier WHERE application_id = $1`, [byName]);
      expect(linked.rows).toEqual([{ company_key: "siren:552100554" }]);
    });
  });

  describe("taking over the dossiers kept by Application (ADR-0122, #1218)", () => {
    const db = () => testAuth.auth.options.database as Pool;
    const registerDossier = (builtAt: string, employer: string) => ({
      source: "french_register",
      reliability: "official",
      employer,
      builtAt,
      siren: "552100554",
      name: "ACME INDUSTRIE",
      financials: [],
      executiveRoles: [],
      suggestedContactRoles: ["hiring_manager"],
      news: [],
    });
    const OFFER_URL = "https://jobs.example/daf-42";
    const legacyProvenance = {
      v: 1,
      steps: [
        { kind: "ai", activity: "think", task: "offer_analysis", provider: "mistral", model: "fake-mistral", ms: 10, at: "2026-01-01T09:00:00.000Z", outcome: "ok", count: 1 },
        { kind: "tool", activity: "search", tool: "recherche-entreprises", ms: 10, at: "2026-01-01T09:00:01.000Z", outcome: "ok", count: 1 },
      ],
      sites: [
        { kind: "web", domain: "jobs.example", links: [OFFER_URL] },
        { kind: "web", domain: "annuaire-entreprises.data.gouv.fr", links: ["https://annuaire-entreprises.data.gouv.fr/entreprise/552100554"] },
      ],
      startedAt: "2026-01-01T09:00:00.000Z",
      wallMs: 20,
    };

    it("moves each Application's dossier to its company, the newest kept for each, nothing lost nor duplicated; run again, it changes nothing", async () => {
      const older = await applicationFor({ employer: "Acme Industrie" });
      const newer = await applicationFor({ employer: "Exemple Holding" });
      const web = await applicationFor({ employer: "Globex Corp" });
      const agency = await applicationFor({ employer: "Cabinet Talents" });
      const captured = await jobOffers.capture({ title: "DAF", content: `DAF ${Math.random()}`, employer: "Acme Industrie", source: { url: OFFER_URL } });
      if (!captured.ok) throw new Error("fixture Job Offer refused");
      const saved = await applications.save(candidateId, { jobOfferId: captured.jobOffer.id, profileId });
      if (!saved.ok) throw new Error("fixture Application refused");
      const withOffer = saved.application.id;
      await db().query(
        `INSERT INTO company_dossier (application_id, confirmed_employer, dossier, provenance) VALUES
           ($1, NULL, $2, NULL), ($3, 'ACME', $4, NULL), ($5, NULL, $6, NULL), ($7, NULL, $8, $9)`,
        [
          older,
          registerDossier("2026-03-01T09:00:00.000Z", "Acme Industrie"),
          newer,
          registerDossier("2026-06-01T09:00:00.000Z", "ACME"),
          web,
          { source: "web", reliability: "less_reliable", employer: "Globex Corp", builtAt: "2026-05-01T09:00:00.000Z", suggestedContactRoles: [], sources: ["https://globex.example/about"], country: "USA" },
          withOffer,
          registerDossier("2026-01-01T09:00:00.000Z", "Acme Industrie"),
          legacyProvenance,
        ],
      );
      await db().query(`INSERT INTO company_dossier (application_id, awaiting_confirmation, presumed_employer, agency) VALUES ($1, true, 'Acme Industrie', 'Cabinet Talents')`, [agency]);
      const before = { web: await dossiers.get(candidateId, web), agency: await dossiers.get(candidateId, agency) };

      await migrateCompanyDossiers(db());
      await migrateCompanyDossiers(db());

      const shared = await db().query<{ company_key: string; built_at: Date }>(`SELECT company_key, built_at FROM company_dossier_shared ORDER BY company_key`);
      expect(shared.rows.map((row) => [row.company_key, row.built_at.toISOString()])).toEqual([
        ["name:globex corp", "2026-05-01T09:00:00.000Z"],
        ["siren:552100554", "2026-06-01T09:00:00.000Z"],
      ]);
      const left = await db().query<{ n: number }>(`SELECT count(*)::int AS n FROM company_dossier WHERE dossier IS NOT NULL`);
      expect(left.rows[0]!.n).toBe(0);
      // Each Application reads its company's newest dossier, under its own employer's name.
      expect(await dossiers.get(candidateId, older)).toMatchObject({ status: "built", dossier: { siren: "552100554", employer: "Acme Industrie", builtAt: new Date("2026-06-01T09:00:00.000Z") } });
      expect(await dossiers.get(candidateId, newer)).toMatchObject({ status: "built", dossier: { siren: "552100554", employer: "ACME" } });
      expect(await dossiers.get(candidateId, web)).toMatchObject({ status: "built", dossier: { source: "web", country: "USA", employer: "Globex Corp" } });
      expect(before.web).toMatchObject({ status: "built", dossier: { source: "web", country: "USA" } });
      expect(await dossiers.get(candidateId, agency)).toEqual(before.agency);
      // The offer read stays with its Application; the shared dossier keeps only the register's and the web's steps.
      expect(await dossiers.get(candidateId, withOffer)).toMatchObject({
        status: "built",
        provenance: { steps: [{ task: "offer_analysis" }], sites: [{ domain: "jobs.example" }] },
      });
      const all = await db().query(`SELECT * FROM company_dossier_shared`);
      expect(JSON.stringify(all.rows)).not.toMatch(/jobs\.example|offer_analysis/);
    });
  });

  it("shows and builds a dossier only for the Candidate's own Application", async () => {
    const applicationId = await applicationFor({ employer: "Acme Industrie" });

    expect(await dossiers.get(otherCandidateId, applicationId)).toBeNull();
    expect(await dossiers.build(otherCandidateId, applicationId)).toEqual({ ok: false, error: "not_found" });
    expect(await dossiers.confirmEmployer(otherCandidateId, applicationId, { employer: "Acme" })).toEqual({ ok: false, error: "not_found" });
    expect(await dossiers.get(candidateId, "not-an-id")).toBeNull();
    expect(register.queries).toEqual([]);
  });
});
