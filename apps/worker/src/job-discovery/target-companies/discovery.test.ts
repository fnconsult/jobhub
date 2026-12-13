import { createAiLayer } from "@jobhub/ai";
import { createFakeProvider, createMemoryUsageLog, type FakeProviderOptions } from "@jobhub/ai/testing";
import { DEFAULT_JOB_DISCOVERY_SETTINGS, type JobDiscoverySettings, type JobOffer, type SearchCriteria } from "@jobhub/shared";
import type { CompanyRegister } from "@jobhub/web/company-register";
import { describe, expect, it } from "vitest";
import type { LaBonneBoite, LaBonneBoiteCompany, LaBonneBoiteSearch } from "../france-travail/la-bonne-boite";
import { createJobDiscovery, type JobDiscoveryBudget, type JobOfferStore } from "../index";
import { createTargetCompanies } from "./index";
import { memoryTargetCompanies, type MemoryTargetCompanyStore } from "./testing";

const NOW = new Date("2026-10-26T08:00:00Z");
const DAY = 24 * 60 * 60 * 1000;

const criteria: SearchCriteria = { targetRole: "Directeur financier", locations: ["Lyon"], contractTypes: ["cdi"], remoteWorkOptions: [], sectors: [], subsectors: [], domains: [] };

const ACME: LaBonneBoiteCompany = { siret: "55210055400013", name: "ACME INDUSTRIE", hiringScore: 90, city: "Lyon" };
const BETA: LaBonneBoiteCompany = { siret: "38012986600025", name: "BETA LOGISTIQUE", hiringScore: 70, city: "Vénissieux" };
/** A sole trader La Bonne Boite gives: its name is a private person's (ADR-0007). */
const DUPONT: LaBonneBoiteCompany = { siret: "81234567800019", name: "JEAN DUPONT", hiringScore: 95, city: "Lyon" };

/**
 * The company register: ACME and BETA listed as companies under their SIREN or name, JEAN DUPONT as a sole trader
 * (so not among its companies, `soleTraderNamed` instead), anything else unknown. The queries it was asked.
 */
function fakeRegister(soleTraders: { siren: string; name: string }[] = [{ siren: "812345678", name: "JEAN DUPONT" }]): CompanyRegister & { asked: string[] } {
  const listed = [
    { siren: "552100554", name: "ACME INDUSTRIE" },
    { siren: "380129866", name: "BETA LOGISTIQUE" },
  ];
  const named = (query: string) => (company: { siren: string; name: string }) => company.siren === query.trim() || company.name.toLowerCase() === query.trim().toLowerCase();
  const register = {
    asked: [] as string[],
    async search(query: string) {
      register.asked.push(query);
      return {
        companies: listed.filter(named(query)).map((company) => ({ ...company, active: true, financials: [], executiveRoles: [] })),
        soleTraderNamed: soleTraders.some(named(query)),
      };
    },
  };
  return register;
}

const greenhouseJob = (id: number, title: string, company: string, daysAgo = 3) => ({
  id,
  title,
  absolute_url: `https://job-boards.greenhouse.io/acme/jobs/${id}`,
  company_name: company,
  location: { name: "Lyon" },
  first_published: new Date(NOW.getTime() - daysAgo * DAY).toISOString(),
  content: `&lt;p&gt;${title} chez ${company}, à Lyon.&lt;/p&gt;`,
});

const json = (data: unknown) => ({ body: JSON.stringify(data), headers: { "content-type": "application/json" } });

/** A pretend Internet answering `pages` by URL, robots.txt allowing everything, and the URLs asked. */
function fakeWeb(pages: Record<string, { body: string; status?: number; headers?: Record<string, string> }>) {
  const fetched: string[] = [];
  const fetch = async (input: string | URL | Request) => {
    const url = String(input);
    fetched.push(url);
    if (url.endsWith("/robots.txt")) return new Response("User-agent: *\nAllow: /\n", { headers: { "content-type": "text/plain" } });
    const page = pages[url];
    return page ? new Response(page.body, { status: page.status ?? 200, headers: page.headers ?? { "content-type": "text/html" } }) : new Response("introuvable", { status: 404 });
  };
  return { fetch: fetch as typeof globalThis.fetch, fetched };
}

/** Job Offers kept in memory, deduplicated by source URL. */
function memoryJobOffers(): JobOfferStore & { all: JobOffer[] } {
  const all: JobOffer[] = [];
  return {
    all,
    async findBySourceUrl(url) {
      return all.find((offer) => offer.source.url === url) ?? null;
    },
    async capture(input, _by, trusted) {
      const same = all.find((offer) => offer.source.url === input.source.url);
      if (same) return { ok: true, jobOffer: same, created: false };
      const { provenance, ...facts } = trusted ?? {};
      void provenance;
      const jobOffer = { id: `offer-${all.length + 1}`, ...(input as Omit<JobOffer, "id">), ...facts };
      all.push(jobOffer);
      return { ok: true, jobOffer, created: true };
    },
  };
}

const lbb = (answer: LaBonneBoiteSearch): LaBonneBoite & { asked: number } => {
  const fake = {
    asked: 0,
    async search() {
      fake.asked++;
      return answer;
    },
  };
  return fake;
};

function setup(options: {
  /** What the web search finds for a query (by its text). */
  sources?: (query: string) => string[];
  pages?: Record<string, { body: string; status?: number; headers?: Record<string, string> }>;
  laBonneBoite?: LaBonneBoite | null;
  store?: MemoryTargetCompanyStore;
  settings?: JobDiscoverySettings;
  budget?: Partial<JobDiscoveryBudget>;
  max?: number;
  register?: CompanyRegister;
  /** What the LLM answers (the offer_analysis task's provider). Default: a page that is no job offer. */
  llmReply?: FakeProviderOptions["reply"];
}) {
  const search = createFakeProvider({ id: "perplexity", residency: "outside_eu", sources: (query) => options.sources?.(query) ?? [] });
  const llm = createFakeProvider({ id: "anthropic", reply: options.llmReply ?? '{"isJobOffer": false}' });
  const titles = createFakeProvider({ id: "mistral", reply: "{}" });
  const ai = createAiLayer({ providers: [search, llm, titles], routes: { web_search: "perplexity", offer_analysis: "anthropic", job_titles: "mistral" }, usage: createMemoryUsageLog() });
  const web = fakeWeb(options.pages ?? {});
  let time = NOW.getTime();
  const clock = { now: () => time, sleep: async (ms: number) => void (time += ms) };
  const store = options.store ?? memoryTargetCompanies();
  const laBonneBoite = options.laBonneBoite === undefined ? lbb({ ok: true, companies: [ACME, BETA], calls: 2 }) : options.laBonneBoite;
  const targets = createTargetCompanies({
    store,
    franceTravail: () => (laBonneBoite ? { laBonneBoite, romeo: null } : null),
    cityCodes: { cityCode: async () => "69123" },
    register: options.register ?? fakeRegister(),
    settings: () => ({ max: options.max ?? 5, revisitDays: 7 }),
  });
  const jobOffers = memoryJobOffers();
  const discovery = createJobDiscovery({
    ai,
    jobOffers,
    fetch: web.fetch,
    clock,
    budget: options.budget,
    targetCompanies: targets,
    ...(options.settings ? { settings: async () => options.settings! } : {}),
  });
  return { discovery, search, web, store, jobOffers, llm };
}

const ACME_BOARD_API = "https://boards-api.greenhouse.io/v1/boards/acme/jobs?content=true";

/** An invented posting page carrying its JobPosting in JSON-LD, stating what `stated` gives beside its title and place. */
function jsonLdPosting(title: string, stated: Record<string, unknown> = {}) {
  const data = {
    "@context": "https://schema.org",
    "@type": "JobPosting",
    title,
    description: `<p>${title} chez Acme Industrie, à Lyon. CDI, 70 à 80 k€ par an, 8 ans d'expérience en finance.</p>`,
    datePosted: new Date(NOW.getTime() - 2 * DAY).toISOString().slice(0, 10),
    hiringOrganization: { "@type": "Organization", name: "Acme Industrie" },
    jobLocation: { "@type": "Place", address: { "@type": "PostalAddress", addressLocality: "Lyon", addressCountry: "FR" } },
    ...stated,
  };
  return { body: `<!doctype html><html><head><title>${title}</title><script type="application/ld+json">${JSON.stringify(data)}</script></head><body><h1>${title}</h1></body></html>` };
}

/** What an invented posting's JSON-LD may state of every field the AI would otherwise read. */
const EVERY_FIELD = {
  employmentType: "PERMANENT",
  baseSalary: { "@type": "MonetaryAmount", currency: "EUR", value: { "@type": "QuantitativeValue", minValue: 70000, maxValue: 80000, unitText: "YEAR" } },
  experienceRequirements: { "@type": "OccupationalExperienceRequirements", monthsOfExperience: 96 },
  skills: ["IFRS", "Consolidation"],
};

/** Acme Industrie's careers page on its own domain (no ATS), listing its invented postings. */
const ACME_CAREERS = "https://www.acme-industrie.test/carrieres";
const careersPage = (postings: string[]) => ({
  body: `<!doctype html><html><head><title>Nos offres</title></head><body><h1>Nos offres</h1><ul>${postings.map((href) => `<li><a href="${href}">${href}</a></li>`).join("")}</ul></body></html>`,
});

describe("Job discovery visits the Profile's Target Companies (#406)", () => {
  it("after the plan's queries and before the Job discovery sites, one web search « title + company » for each without a careers site", async () => {
    const { discovery, search } = setup({
      settings: { ...DEFAULT_JOB_DISCOVERY_SETTINGS, sites: [{ domain: "apec.fr", enabled: true }] } as JobDiscoverySettings,
    });

    const report = await discovery.discover({ candidateId: "candidate-1", profileId: "profile-1", criteria });

    expect(search.queries).toEqual([
      "Offre d'emploi « Directeur financier » à Lyon, CDI",
      'Job offer "Directeur financier" in Lyon, permanent contract',
      'Directeur financier "ACME INDUSTRIE"',
      'Directeur financier "BETA LOGISTIQUE"',
      "Offre d'emploi « Directeur financier » à Lyon, CDI",
    ]);
    expect(report.targetCompanies).toEqual({ laBonneBoite: "searched", calls: 2, visited: 2, offers: 0 });
  });

  it("counts the cost of visiting them apart, as the run's Target Companies item (#408)", async () => {
    const { discovery } = setup({});

    const report = await discovery.discover({ candidateId: "candidate-1", profileId: "profile-1", criteria });

    // One Perplexity search ($0.001) per Target Company without a careers site, at €0.86 per $.
    expect(report.costByItem.target_companies).toBeCloseTo(2 * 0.001 * 0.86, 9);
    expect(report.costByItem.web_search).toBeCloseTo(2 * 0.001 * 0.86, 9);
    expect(Object.values(report.costByItem).reduce((sum, eur) => sum + eur, 0)).toBeCloseTo(report.costEur, 12);
  });

  it("finds a company's ATS board through that search, captures its posting, and keeps the board for every Profile", async () => {
    const store = memoryTargetCompanies();
    const posting = "https://job-boards.greenhouse.io/acme/jobs/1001";
    const { discovery, jobOffers, search, web } = setup({
      store,
      sources: (query) => (query.includes("ACME") ? [posting] : []),
      pages: { "https://boards-api.greenhouse.io/v1/boards/acme/jobs/1001": json(greenhouseJob(1001, "Directeur administratif et financier (H/F)", "Acme Industrie")) },
    });

    const report = await discovery.discover({ candidateId: "candidate-1", profileId: "profile-1", criteria });

    expect(jobOffers.all.map((offer) => ({ url: offer.source.url, title: offer.title, employer: offer.employer }))).toEqual([
      { url: posting, title: "Directeur administratif et financier (H/F)", employer: "Acme Industrie" },
    ]);
    expect(report.targetCompanies.offers).toBe(1);
    expect(store.sites).toEqual(new Map([["siren:552100554", "https://job-boards.greenhouse.io/acme"]]));
    expect(web.fetched).not.toContain(posting);
    expect(search.queries.filter((query) => query.includes("ACME"))).toHaveLength(1);
  });

  it("lists each Target Company's web search among the run's searches, for Activité › Recherches (#404)", async () => {
    const posting = "https://job-boards.greenhouse.io/acme/jobs/1001";
    const { discovery } = setup({
      sources: (query) => (query.includes("ACME") ? [posting] : []),
      pages: { "https://boards-api.greenhouse.io/v1/boards/acme/jobs/1001": json(greenhouseJob(1001, "Directeur administratif et financier (H/F)", "Acme Industrie")) },
    });

    const report = await discovery.discover({ candidateId: "candidate-1", profileId: "profile-1", criteria });

    const targetSearches = report.searches.filter((each) => each.kind === "target_company");
    expect(targetSearches.map(({ site, queries, page, results, newJobOffers }) => ({ site, queries, page, results, newJobOffers }))).toEqual([
      { site: "ACME INDUSTRIE", queries: ['Directeur financier "ACME INDUSTRIE"'], page: 1, results: 1, newJobOffers: 1 },
      { site: "BETA LOGISTIQUE", queries: ['Directeur financier "BETA LOGISTIQUE"'], page: 1, results: 0, newJobOffers: 0 },
    ]);
    expect(report.newJobOffers).toBe(1);
  });

  it("reuses a careers site found for another Profile: its board is read, with no web search, and only postings for the job are captured", async () => {
    const store = memoryTargetCompanies();
    await store.keepCareersSite("siren:552100554", "https://job-boards.greenhouse.io/acme", NOW);
    const { discovery, jobOffers, search, web, llm } = setup({
      store,
      pages: {
        [ACME_BOARD_API]: json({
          jobs: [
            greenhouseJob(2001, "Directrice financière Groupe", "Acme Industrie"),
            greenhouseJob(2002, "Commercial terrain", "Acme Industrie"),
            greenhouseJob(2003, "Directeur financier adjoint", "Acme Industrie", 45),
          ],
        }),
      },
    });

    const report = await discovery.discover({ candidateId: "candidate-2", profileId: "profile-2", criteria });

    expect(search.queries.some((query) => query.includes("ACME"))).toBe(false);
    expect(search.queries.filter((query) => query.includes("BETA"))).toHaveLength(1);
    expect(web.fetched).toContain(ACME_BOARD_API);
    expect(jobOffers.all.map((offer) => offer.source.url)).toEqual(["https://job-boards.greenhouse.io/acme/jobs/2001"]);
    // What Greenhouse does not state is read by the AI for the posting captured alone, never for each one of the board (#1357).
    expect(llm.calls.map((call) => String(call.messages[0]!.content).split("\n\n")[0])).toEqual(["Directrice financière Groupe"]);
    expect(report.targetCompanies).toMatchObject({ visited: 2, offers: 1 });
  });

  describe("a careers page without ATS: what its postings' JSON-LD does not state read by the AI before they are captured (#1363)", () => {
    const POSTINGS = [1, 2, 3].map((n) => `${ACME_CAREERS}/offres/30${n}-poste`);
    /** What the AI reads in the posting's text (invented). */
    const READ = JSON.stringify({ contractType: "cdi", salaryMin: 70000, salaryMax: 80000, requiredExperienceYears: 8, skills: ["IFRS"] });

    it("a posting stating neither contract nor salary is captured with those the AI read; postings stating every field call no AI", async () => {
      const store = memoryTargetCompanies();
      await store.keepCareersSite("siren:552100554", ACME_CAREERS, NOW);
      const { discovery, jobOffers, llm } = setup({
        store,
        llmReply: READ,
        pages: {
          [ACME_CAREERS]: careersPage(POSTINGS),
          [POSTINGS[0]!]: jsonLdPosting("Directrice financière Groupe", { experienceRequirements: EVERY_FIELD.experienceRequirements, skills: EVERY_FIELD.skills }),
          [POSTINGS[1]!]: jsonLdPosting("Directeur financier adjoint", EVERY_FIELD),
          [POSTINGS[2]!]: jsonLdPosting("Responsable comptable", EVERY_FIELD),
        },
      });

      await discovery.discover({ candidateId: "candidate-2", profileId: "profile-2", criteria });

      const lacking = jobOffers.all.find((offer) => offer.source.url === POSTINGS[0]);
      // What its JSON-LD states wins (its place, its skills); what it does not, the AI read from its text.
      expect(lacking).toMatchObject({ title: "Directrice financière Groupe", location: "Lyon", contractType: "cdi", salary: { min: 70000, max: 80000 }, requiredExperienceYears: 8, skills: ["IFRS", "Consolidation"] });
      expect(jobOffers.all.find((offer) => offer.source.url === POSTINGS[1])).toMatchObject({ contractType: "cdi", salary: { min: 70000, max: 80000 } });
      // One call, for the posting lacking fields alone, from its own title and text.
      expect(llm.calls.map((call) => String(call.messages[0]!.content).split("\n\n")[0])).toEqual(["Directrice financière Groupe"]);
    });

    it("a careers page whose postings' JSON-LD state every field makes no AI call", async () => {
      const store = memoryTargetCompanies();
      await store.keepCareersSite("siren:552100554", ACME_CAREERS, NOW);
      const { discovery, jobOffers, llm } = setup({
        store,
        llmReply: READ,
        pages: Object.fromEntries([[ACME_CAREERS, careersPage(POSTINGS)], ...POSTINGS.map((url, n) => [url, jsonLdPosting(`Directeur financier ${n + 1}`, EVERY_FIELD)])]),
      });

      await discovery.discover({ candidateId: "candidate-2", profileId: "profile-2", criteria });

      expect(jobOffers.all.map((offer) => offer.source.url)).toEqual(POSTINGS);
      expect(llm.calls).toEqual([]);
    });
  });

  describe("a careers page without ATS: only its postings for the job, at most 5, are read, captured and completed by the AI, as from an ATS board (#1366)", () => {
    const posting = (n: number) => `${ACME_CAREERS}/offres/40${n}-poste`;
    /** Acme Industrie's careers page linking to each posting under its title (invented). */
    const titledCareersPage = (titles: string[]) => ({
      body: `<!doctype html><html><head><title>Nos offres</title></head><body><h1>Nos offres</h1><ul>${titles.map((title, n) => `<li><a href="${posting(n)}">${title}</a></li>`).join("")}</ul></body></html>`,
    });
    /** What a posting's JSON-LD states beside its title: neither contract nor salary, for the AI to read. */
    const LACKING = { experienceRequirements: EVERY_FIELD.experienceRequirements, skills: EVERY_FIELD.skills };
    const READ = JSON.stringify({ contractType: "cdi", salaryMin: 70000, salaryMax: 80000, requiredExperienceYears: 8, skills: ["IFRS"] });
    const TEN = [
      "Responsable comptable",
      "Contrôleur de gestion industriel",
      "Juriste droit des affaires",
      "Acheteur projets",
      "Développeur web",
      "Directrice financière Groupe",
      "Responsable qualité",
      "Chef de produit",
      "Directeur administratif et financier (H/F)",
      "Directeur logistique",
    ];
    const withPostings = (titles: string[], stated: (title: string) => { body: string } = (title) => jsonLdPosting(title, LACKING)) =>
      Object.fromEntries([[ACME_CAREERS, titledCareersPage(titles)], ...titles.map((title, n) => [posting(n), stated(title)])]);
    const keptCareersPage = async () => {
      const store = memoryTargetCompanies();
      await store.keepCareersSite("siren:552100554", ACME_CAREERS, NOW);
      return store;
    };

    it("a careers page listing 10 postings, 2 for the job, captures and has the AI complete those 2 alone, never reading the others", async () => {
      const { discovery, jobOffers, llm, web } = setup({ store: await keptCareersPage(), llmReply: READ, pages: withPostings(TEN) });

      const report = await discovery.discover({ candidateId: "candidate-2", profileId: "profile-2", criteria });

      // Those 2 come after the first 5 a listing page follows: the titles are told apart before any posting is followed.
      expect(jobOffers.all.map((offer) => offer.source.url)).toEqual([posting(5), posting(8)]);
      expect(jobOffers.all[0]).toMatchObject({ title: "Directrice financière Groupe", contractType: "cdi", salary: { min: 70000, max: 80000 } });
      expect(llm.calls.map((call) => String(call.messages[0]!.content).split("\n\n")[0])).toEqual(["Directrice financière Groupe", "Directeur administratif et financier (H/F)"]);
      // A link naming another job is never followed: its posting is not read.
      expect(TEN.map((_, n) => posting(n)).filter((url) => web.fetched.includes(url))).toEqual([posting(5), posting(8)]);
      expect(report.targetCompanies).toMatchObject({ offers: 2 });
      // Set aside as on an ATS board: no posting skipped for it (the careers page itself is a listing page, no Job Offer).
      expect(report.skipped.filter(({ url }) => url.startsWith(ACME_CAREERS))).toEqual([{ url: ACME_CAREERS, reason: "not_a_job_offer" }]);
    });

    it("captures no more than 5 postings for the job from a careers page, as from an ATS board", async () => {
      const seven = [1, 2, 3, 4, 5, 6, 7].map((n) => `Directeur financier ${n === 1 ? "Groupe" : `filiale ${n}`}`);
      const { discovery, jobOffers, llm, web } = setup({ store: await keptCareersPage(), llmReply: READ, pages: withPostings(seven) });

      await discovery.discover({ candidateId: "candidate-2", profileId: "profile-2", criteria });

      expect(jobOffers.all.map((offer) => offer.source.url)).toEqual([0, 1, 2, 3, 4].map(posting));
      expect(llm.calls).toHaveLength(5);
      expect(web.fetched).not.toContain(posting(5));
      expect(web.fetched).not.toContain(posting(6));
    });

    it("reads a posting whose link does not name its job (« Voir l'offre »), and captures it only when its own title is for the job", async () => {
      const page = { body: `<!doctype html><html><body><h1>Nos offres</h1><ul>${[0, 1, 2].map((n) => `<li><a href="${posting(n)}">Voir l'offre</a></li>`).join("")}</ul></body></html>` };
      const { discovery, jobOffers, llm, web } = setup({
        store: await keptCareersPage(),
        llmReply: READ,
        pages: { [ACME_CAREERS]: page, [posting(0)]: jsonLdPosting("Responsable comptable", LACKING), [posting(1)]: jsonLdPosting("Directrice financière Groupe", LACKING), [posting(2)]: jsonLdPosting("Juriste", LACKING) },
      });

      await discovery.discover({ candidateId: "candidate-2", profileId: "profile-2", criteria });

      expect([0, 1, 2].every((n) => web.fetched.includes(posting(n)))).toBe(true);
      expect(jobOffers.all.map((offer) => offer.source.url)).toEqual([posting(1)]);
      expect(llm.calls.map((call) => String(call.messages[0]!.content).split("\n\n")[0])).toEqual(["Directrice financière Groupe"]);
    });

    describe("a posting stored by an earlier run is taken only when its title is for the job, as on an ATS board", () => {
      const seeLinks = (count: number) => ({
        body: `<!doctype html><html><body><h1>Nos offres</h1><ul>${Array.from({ length: count }, (_, n) => `<li><a href="${posting(n)}">Voir l'offre</a></li>`).join("")}</ul></body></html>`,
      });
      /** Off-target Job Offers an earlier run stored (invented), each at `url(n)`. */
      const storedOffTheJob = (url: (n: number) => string): JobOffer[] =>
        TEN.slice(0, 5).map((title, n) => ({ id: `stored-${n}`, source: { url: url(n) }, title, content: `${title} chez Acme Industrie.`, postedAt: new Date(NOW.getTime() - 4 * DAY) }));
      const forTheJob = { [posting(5)]: jsonLdPosting("Directrice financière Groupe", LACKING), [posting(6)]: jsonLdPosting("Directeur administratif et financier (H/F)", LACKING) };

      it("neither lists 5 stored postings for other jobs nor lets them stop the postings for the job being read", async () => {
        const { discovery, jobOffers } = setup({ store: await keptCareersPage(), llmReply: READ, pages: { [ACME_CAREERS]: seeLinks(7), ...forTheJob } });
        jobOffers.all.push(...storedOffTheJob(posting));

        const report = await discovery.discover({ candidateId: "candidate-2", profileId: "profile-2", criteria });

        expect(report.jobOffers.map((offer) => offer.source.url)).toEqual([posting(5), posting(6)]);
        expect(report.targetCompanies).toMatchObject({ offers: 2 });
      });

      it("nor when its link redirects to them", async () => {
        const earlier = (n: number) => `${ACME_CAREERS}/anciennes/30${n}`;
        const redirects = Object.fromEntries([0, 1, 2, 3, 4].map((n) => [posting(n), { body: "", status: 302, headers: { location: earlier(n) } }]));
        const { discovery, jobOffers } = setup({ store: await keptCareersPage(), llmReply: READ, pages: { [ACME_CAREERS]: seeLinks(7), ...redirects, ...forTheJob } });
        jobOffers.all.push(...storedOffTheJob(earlier));

        const report = await discovery.discover({ candidateId: "candidate-2", profileId: "profile-2", criteria });

        expect(report.jobOffers.map((offer) => offer.source.url)).toEqual([posting(5), posting(6)]);
        expect(report.targetCompanies).toMatchObject({ offers: 2 });
      });
    });

    it("never has the AI read a posting without JSON-LD whose heading names another job", async () => {
      const page = { body: `<!doctype html><html><body><h1>Nos offres</h1><ul>${[0, 1, 2].map((n) => `<li><a href="${posting(n)}">Voir l'offre</a></li>`).join("")}</ul></body></html>` };
      const plain = (title: string) => ({ body: `<!doctype html><html><head><title>${title}</title></head><body><main><h1>${title}</h1><p>${title} chez Acme Industrie, à Lyon. CDI.</p></main></body></html>` });
      const { discovery, jobOffers, llm } = setup({
        store: await keptCareersPage(),
        pages: { [ACME_CAREERS]: page, [posting(0)]: plain("Responsable comptable"), [posting(1)]: plain("Juriste droit social"), [posting(2)]: plain("Acheteur projets") },
      });

      await discovery.discover({ candidateId: "candidate-2", profileId: "profile-2", criteria });

      expect(jobOffers.all).toEqual([]);
      expect(llm.calls).toEqual([]);
    });
  });

  it("finds a company's Teamtailor careers site through that search, reads its feed, and keeps the site (#1321)", async () => {
    const store = memoryTargetCompanies();
    const posting = "https://acme-industrie.teamtailor.com/jobs/4821731-directeur-administratif-et-financier-h-f";
    const feed = "https://acme-industrie.teamtailor.com/jobs.rss";
    const item = (id: number, title: string, daysAgo: number) =>
      `<item><title>${title}</title><description><![CDATA[<p>${title} chez Acme Industrie, à Lyon.</p>]]></description>` +
      `<link>https://acme-industrie.teamtailor.com/jobs/${id}-poste</link><pubDate>${new Date(NOW.getTime() - daysAgo * DAY).toUTCString()}</pubDate></item>`;
    const { discovery, jobOffers, web } = setup({
      store,
      sources: (query) => (query.includes("ACME") ? [posting] : []),
      pages: {
        [feed]: {
          body: `<?xml version="1.0"?><rss version="2.0"><channel><title>Acme Industrie</title>${item(4821731, "Directeur administratif et financier (H/F)", 3)}${item(4821732, "Commercial terrain", 2)}</channel></rss>`,
          headers: { "content-type": "application/rss+xml; charset=utf-8" },
        },
      },
    });

    const report = await discovery.discover({ candidateId: "candidate-1", profileId: "profile-1", criteria });

    expect(jobOffers.all.map((offer) => ({ url: offer.source.url, title: offer.title }))).toEqual([{ url: posting, title: "Directeur administratif et financier (H/F)" }]);
    expect(report.targetCompanies.offers).toBe(1);
    expect(store.sites).toEqual(new Map([["siren:552100554", "https://acme-industrie.teamtailor.com/jobs"]]));
    expect(web.fetched).not.toContain(posting);
  });

  it("records the visits, so the next run within the delay visits the others", async () => {
    const store = memoryTargetCompanies();
    const { discovery, search } = setup({ store, max: 1 });

    await discovery.discover({ candidateId: "candidate-1", profileId: "profile-1", criteria });
    await discovery.discover({ candidateId: "candidate-1", profileId: "profile-1", criteria });

    expect(search.queries.filter((query) => query.endsWith('"ACME INDUSTRIE"') || query.endsWith('"BETA LOGISTIQUE"'))).toEqual(['Directeur financier "ACME INDUSTRIE"', 'Directeur financier "BETA LOGISTIQUE"']);
  });

  it("never sends a sole trader's name, a private person's, to the web search (ADR-0007)", async () => {
    const register = fakeRegister();
    const { discovery, search } = setup({ register, laBonneBoite: lbb({ ok: true, companies: [DUPONT, ACME], calls: 1 }) });

    const report = await discovery.discover({ candidateId: "candidate-1", profileId: "profile-1", criteria });

    expect(search.queries.filter((query) => /dupont/i.test(query))).toEqual([]);
    expect(search.queries).toContain('Directeur financier "ACME INDUSTRIE"');
    // The register was asked by SIREN, never by the person's name.
    expect(register.asked).toEqual(expect.arrayContaining(["812345678", "552100554"]));
    expect(register.asked.some((query) => /dupont/i.test(query))).toBe(false);
    // Not searched, so not visited.
    expect(report.targetCompanies).toMatchObject({ visited: 1 });
  });

  it("keeps the register's « not a company », so a sole trader with the best hiring score takes no run's place again, even after the revisit delay", async () => {
    const register = fakeRegister();
    const store = memoryTargetCompanies();
    const { discovery, search } = setup({ register, store, max: 1, laBonneBoite: lbb({ ok: true, companies: [DUPONT, ACME], calls: 1 }) });
    const run = () => discovery.discover({ candidateId: "candidate-1", profileId: "profile-1", criteria });

    const first = await run();
    const second = await run();
    // The revisit delay passes for every one visited.
    for (const company of store.rows.get("profile-1")!) if (company.lastVisitedAt) company.lastVisitedAt = new Date(company.lastVisitedAt.getTime() - 8 * DAY);
    const third = await run();

    // The first run's only place went to the sole trader, refused; every later run's goes to ACME.
    expect(first.targetCompanies).toMatchObject({ visited: 0 });
    expect(second.targetCompanies).toMatchObject({ visited: 1 });
    expect(third.targetCompanies).toMatchObject({ visited: 1 });
    expect(search.queries.filter((query) => query === 'Directeur financier "ACME INDUSTRIE"')).toHaveLength(2);
    // The register was asked about the sole trader once.
    expect(register.asked.filter((query) => query === "812345678")).toHaveLength(1);
  });

  it("leaves a Target Company due when the register cannot answer, so the next run asks again and searches it", async () => {
    const working = fakeRegister();
    let down = true;
    const register: CompanyRegister = {
      search: async (query) => {
        if (down) throw new Error("register down");
        return working.search(query);
      },
    };
    const { discovery, search } = setup({ register, max: 1, laBonneBoite: lbb({ ok: true, companies: [ACME, BETA], calls: 1 }) });

    const first = await discovery.discover({ candidateId: "candidate-1", profileId: "profile-1", criteria });
    down = false;
    await discovery.discover({ candidateId: "candidate-1", profileId: "profile-1", criteria });

    expect(first.targetCompanies).toMatchObject({ visited: 0 });
    expect(search.queries.filter((query) => /ACME|BETA/.test(query))).toEqual(['Directeur financier "ACME INDUSTRIE"']);
  });

  it("never sends the name of a company the register does not list under its SIREN, nor a name it lists as a sole trader's", async () => {
    const store = memoryTargetCompanies();
    // A SIREN the register lists nothing under, and a name the Candidate typed that it lists as a sole trader.
    const unknown: LaBonneBoiteCompany = { siret: "99999999900011", name: "GHOST SARL", hiringScore: 80 };
    store.addOwn("profile-1", { name: "Marie Curie" }, NOW);
    store.addOwn("profile-1", { name: "Globex Robotics GmbH" }, NOW);
    const { discovery, search } = setup({
      store,
      register: fakeRegister([{ siren: "123123123", name: "Marie Curie" }]),
      laBonneBoite: lbb({ ok: true, companies: [unknown], calls: 1 }),
    });

    await discovery.discover({ candidateId: "candidate-1", profileId: "profile-1", criteria });

    expect(search.queries.filter((query) => /ghost|curie/i.test(query))).toEqual([]);
    // A name the register does not list as a sole trader (a foreign company, mostly) is searched, as for a Company Dossier.
    expect(search.queries).toContain('Directeur financier "Globex Robotics GmbH"');
  });

  it("sends no Target Company's name when the register cannot answer", async () => {
    const { discovery, search } = setup({
      register: {
        search: async () => {
          throw new Error("register down");
        },
      },
    });

    await discovery.discover({ candidateId: "candidate-1", profileId: "profile-1", criteria });

    expect(search.queries.filter((query) => /ACME|BETA/.test(query))).toEqual([]);
  });

  it("goes on when La Bonne Boite is refused, like an unavailable source, and says so", async () => {
    const { discovery } = setup({ laBonneBoite: lbb({ ok: false, reason: "refused", detail: "token refused", calls: 1 }) });

    const report = await discovery.discover({ candidateId: "candidate-1", profileId: "profile-1", criteria });

    expect(report.targetCompanies).toEqual({ laBonneBoite: "refused", calls: 1, visited: 0, offers: 0 });
  });

  it("stays within the Job discovery budget", async () => {
    const { discovery, search } = setup({ budget: { seconds: 0 } });

    await discovery.discover({ candidateId: "candidate-1", profileId: "profile-1", criteria });

    expect(search.queries.some((query) => query.includes("ACME"))).toBe(false);
  });

  it("visits none without a Profile to visit them for", async () => {
    const laBonneBoite = lbb({ ok: true, companies: [ACME], calls: 2 });
    const { discovery } = setup({ laBonneBoite });

    const report = await discovery.discover({ candidateId: "candidate-1", criteria });

    expect(laBonneBoite.asked).toBe(0);
    expect(report.targetCompanies).toEqual({ laBonneBoite: "off", calls: 0, visited: 0, offers: 0 });
  });
});
