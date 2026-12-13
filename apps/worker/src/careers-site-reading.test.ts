import { createAiLayer } from "@jobhub/ai";
import { createFakeProvider, createMemoryUsageLog } from "@jobhub/ai/testing";
import { createPoliteFetcher } from "@jobhub/shared/page-reading";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { careersPagePostings, CareersPageUnread, careersPostingAt, careersSiteBoard, completedPosting } from "./careers-site-reading";
import { employerSites, fakeWeb } from "./email-intake/fixtures/employer-sites";

const NOW = new Date("2026-11-20T09:00:00Z");
const noClock = { now: () => NOW.getTime(), sleep: async () => {} };

function reader(pages = employerSites(NOW), reply = "{}") {
  const web = fakeWeb(pages);
  const fetcher = createPoliteFetcher({ fetch: web.fetch, userAgent: "JobbboxBot/test", forbiddenSites: ["linkedin.com"], timeoutMs: 1000, maxBytes: 1_000_000, clock: noClock });
  const steps: string[] = [];
  const step = async <T,>(tool: string, work: () => Promise<T>) => (steps.push(tool), work());
  const provider = createFakeProvider({ reply });
  const usage = createMemoryUsageLog();
  const ai = createAiLayer({ providers: [provider], routes: { offer_analysis: "anthropic" }, usage, warn: () => {} });
  return { web, fetcher, steps, step, ai, provider, usage };
}

describe("a company's Careers site, read as the Target Companies' visit and the Employer lookup read it", () => {
  it("a board on Greenhouse: its open postings through the ATS's API, as a step under its Tool", async () => {
    const { fetcher, step, steps } = reader();

    const board = await careersSiteBoard("https://job-boards.greenhouse.io/exemple-industrie", { atsApis: true, fetchJson: (url) => fetcher.json(url), now: NOW, step });

    expect(board).toMatchObject({ read: "board", tool: "greenhouse" });
    expect(board.read === "board" && board.postings.map((posting) => [posting.url, posting.details.title, posting.details.location])).toEqual([
      ["https://job-boards.greenhouse.io/exemple-industrie/jobs/7001", "Contrôleur de gestion industriel (H/F)", "Lyon"],
      ["https://job-boards.greenhouse.io/exemple-industrie/jobs/7002", "Comptable fournisseurs", "Lyon"],
      ["https://job-boards.greenhouse.io/exemple-industrie/jobs/7003", "Responsable consolidation", "Paris"],
      ["https://job-boards.greenhouse.io/exemple-industrie/jobs/7004", "Responsable consolidation", "Paris 8e"],
    ]);
    expect(steps).toEqual(["greenhouse"]);
  });

  it("a Teamtailor careers site: its employer's open postings through its RSS feed, as a step under its Tool (#1321)", async () => {
    const feed = readFileSync(new URL("./job-discovery/fixtures/ats/teamtailor-jobs.rss", import.meta.url), "utf8");
    const { fetcher, step, steps, web } = reader({ "https://exemple-industrie.teamtailor.com/jobs.rss": { body: feed, headers: { "content-type": "application/rss+xml" } } });

    const board = await careersSiteBoard("https://exemple-industrie.teamtailor.com/jobs", {
      atsApis: true,
      fetchJson: (url) => fetcher.json(url),
      fetchFeed: (url) => fetcher.feed(url),
      now: NOW,
      step,
    });

    expect(board.read === "board" && board.postings.map((posting) => [posting.url, posting.details.title])).toEqual([
      ["https://exemple-industrie.teamtailor.com/jobs/4821731-directeur-administratif-et-financier-h-f", "Directeur administratif et financier H/F"],
      ["https://exemple-industrie.teamtailor.com/jobs/4830450-comptable-fournisseurs-h-f", "Comptable fournisseurs H/F"],
    ]);
    expect(board).toMatchObject({ tool: "teamtailor" });
    expect(steps).toEqual(["teamtailor"]);
    expect(web.fetched).toEqual(["https://exemple-industrie.teamtailor.com/jobs.rss"]);
  });

  it("the ATS APIs source off, or no board: the page is to be read", async () => {
    const { fetcher, step, steps } = reader();
    const options = { fetchJson: (url: string) => fetcher.json(url), now: NOW, step };

    await expect(careersSiteBoard("https://job-boards.greenhouse.io/exemple-industrie", { ...options, atsApis: false })).resolves.toEqual({ read: "page", tool: null });
    await expect(careersSiteBoard("https://www.exemple-mecanique.test/carrieres", { ...options, atsApis: true })).resolves.toEqual({ read: "page", tool: null });
    expect(steps).toEqual([]);
  });

  it("a board whose API does not answer: its page is to be read, the ATS named", async () => {
    const { fetcher, step } = reader({ "https://boards-api.greenhouse.io/v1/boards/exemple-industrie/jobs?content=true": "down" });

    await expect(careersSiteBoard("https://job-boards.greenhouse.io/exemple-industrie", { atsApis: true, fetchJson: (url) => fetcher.json(url), now: NOW, step })).resolves.toEqual({ read: "page", tool: "greenhouse" });
  });

  it("a careers page on the company's own domain: the postings it lists, each read from its JSON-LD, no AI", async () => {
    const { fetcher, step, steps, ai, provider } = reader();

    const postings = await careersPagePostings("https://www.exemple-mecanique.test/carrieres", { fetcher, ai, step });

    expect(postings.map((posting) => [posting.url, posting.details.title, posting.details.location])).toEqual([
      ["https://www.exemple-mecanique.test/carrieres/offres/101-controleur-de-gestion-industriel", "Contrôleur de gestion industriel F/H", "Lyon (69)"],
      ["https://www.exemple-mecanique.test/carrieres/offres/102-technicien-de-maintenance", "Technicien de maintenance", "Vénissieux (69)"],
      ["https://www.exemple-mecanique.test/carrieres/offres/103-acheteur-industriel", "Acheteur industriel", "Lyon"],
    ]);
    expect(steps).toEqual(["job-site", "job-site", "job-site", "job-site"]);
    // What their JSON-LD does not state is read for the one kept only (`completedPosting`), never for each one listed (#1357).
    expect(provider.calls).toEqual([]);
  });

  it("a posting page stating its JobPosting twice, and linking to similar offers: that posting, no AI (#1359)", async () => {
    const URL = "https://www.exemple-entrepot.test/carrieres/responsable-logistique";
    const tag = `<script type="application/ld+json">${JSON.stringify({
      "@context": "https://schema.org",
      "@type": "JobPosting",
      title: "Responsable logistique",
      description: "<p>Exemple Entrepôt recrute un responsable logistique.</p>",
      url: URL,
    })}</script>`;
    const similar = [1, 2, 3].map((n) => `<a href="/offres/${n}0${n}-poste-similaire">Offre similaire ${n}</a>`).join("");
    const { fetcher, step, steps, ai, provider } = reader({ [URL]: { body: `<html><head>${tag}${tag}</head><body><h1>Responsable logistique</h1>${similar}</body></html>`, headers: { "content-type": "text/html; charset=utf-8" } } });

    const postings = await careersPagePostings(URL, { fetcher, ai, step });

    expect(postings.map((posting) => [posting.url, posting.details.title, posting.readByAi])).toEqual([[URL, "Responsable logistique", undefined]]);
    expect(steps).toEqual(["job-site"]);
    expect(provider.calls).toEqual([]);
  });

  describe("the posting kept, its JSON-LD or ATS lacking fields, completed by the AI from its text (#1357)", () => {
    const POSTING = "https://www.exemple-fictif.test/carrieres/offres/9001-controleur-de-gestion";
    /** An invented posting page whose JSON-LD states `data` beside its title, its description and its place. */
    const page = (data: Record<string, unknown> = {}) => ({
      [POSTING]: {
        body: `<!doctype html><html><head><script type="application/ld+json">${JSON.stringify({
          "@context": "https://schema.org",
          "@type": "JobPosting",
          title: "Contrôleur de gestion (H/F)",
          description: "<p>CDI à Villefranche-Exemple. Rémunération 45–55 k€ selon profil. 5 ans d'expérience en contrôle de gestion. Maîtrise de SAP.</p>",
          datePosted: "2026-11-18",
          jobLocation: { "@type": "Place", address: { "@type": "PostalAddress", addressLocality: "Villefranche-Exemple", addressCountry: "FR" } },
          ...data,
        })}</script></head><body><h1>Contrôleur de gestion (H/F)</h1></body></html>`,
        headers: { "content-type": "text/html; charset=utf-8" },
      },
    });
    const READ = JSON.stringify({ contractType: "cdi", salaryMin: 45000, salaryMax: 55000, requiredExperienceYears: 5, skills: ["SAP"], remoteWork: "on_site", location: "Lyon" });

    it("a JSON-LD with a title, a description and a place: a posting with its contract type, salary, years and skills, as offer_analysis of no Candidate", async () => {
      const { fetcher, step, ai, provider, usage } = reader(page(), READ);

      const posting = await completedPosting((await careersPostingAt(POSTING, { fetcher, ai, step }))!, ai);

      expect(posting.url).toBe(POSTING);
      expect(posting.details).toMatchObject({ title: "Contrôleur de gestion (H/F)", location: "Villefranche-Exemple", contractType: "cdi", salary: { min: 45000, max: 55000 }, requiredExperienceYears: 5, skills: ["SAP"] });
      expect(provider.calls).toHaveLength(1);
      expect(provider.calls[0]!.messages[0]!.content).toMatch(/^Contrôleur de gestion \(H\/F\)\n\nCDI à Villefranche-Exemple/);
      expect(usage.entries).toMatchObject([{ task: "offer_analysis", candidateId: null }]);
    });

    it("what the JSON-LD states is kept over what the AI reads", async () => {
      const { fetcher, step, ai } = reader(page({ employmentType: "CDD", baseSalary: { "@type": "MonetaryAmount", currency: "EUR", value: { "@type": "QuantitativeValue", minValue: 40000, maxValue: 42000, unitText: "YEAR" } } }), READ);

      const posting = await completedPosting((await careersPostingAt(POSTING, { fetcher, ai, step }))!, ai);

      expect(posting.details).toMatchObject({ location: "Villefranche-Exemple", contractType: "cdd", salary: { min: 40000, max: 42000 }, requiredExperienceYears: 5 });
    });

    it("a complete JSON-LD: no AI call", async () => {
      const complete = page({
        employmentType: "CDI",
        jobLocationType: "TELECOMMUTE",
        skills: "SAP, Contrôle de gestion",
        experienceRequirements: { "@type": "OccupationalExperienceRequirements", monthsOfExperience: 60 },
        baseSalary: { "@type": "MonetaryAmount", currency: "EUR", value: { "@type": "QuantitativeValue", minValue: 45000, maxValue: 55000, unitText: "YEAR" } },
      });
      const { fetcher, step, ai, provider } = reader(complete, READ);
      const read = (await careersPostingAt(POSTING, { fetcher, ai, step }))!;

      const posting = await completedPosting(read, ai);

      expect(posting).toBe(read);
      expect(posting.details).toMatchObject({ contractType: "cdi", remoteWork: "full_remote", requiredExperienceYears: 5, salary: { min: 45000, max: 55000 } });
      expect(posting.details.skills?.length).toBeGreaterThan(0);
      expect(provider.calls).toEqual([]);
    });

    it("the AI failing leaves the posting as its JSON-LD states it", async () => {
      const { fetcher, step, ai } = reader(page(), "pas du JSON");

      const posting = await completedPosting((await careersPostingAt(POSTING, { fetcher, ai, step }))!, ai);

      expect(posting.details).toMatchObject({ title: "Contrôleur de gestion (H/F)", location: "Villefranche-Exemple" });
      expect(posting.details.contractType).toBeUndefined();
    });

    it("an ATS posting stating no contract nor salary (Greenhouse): completed the same way", async () => {
      const { fetcher, step, ai, provider } = reader(employerSites(NOW), READ);
      const board = await careersSiteBoard("https://job-boards.greenhouse.io/exemple-industrie", { atsApis: true, fetchJson: (url) => fetcher.json(url), now: NOW, step });
      const kept = board.read === "board" ? board.postings[0]! : null;
      expect(provider.calls).toEqual([]);

      const posting = await completedPosting(kept!, ai);

      expect(posting.url).toBe("https://job-boards.greenhouse.io/exemple-industrie/jobs/7001");
      expect(posting.details).toMatchObject({ title: "Contrôleur de gestion industriel (H/F)", location: "Lyon", contractType: "cdi", salary: { min: 45000, max: 55000 }, requiredExperienceYears: 5, skills: ["SAP"] });
      expect(provider.calls).toHaveLength(1);
    });

    it("a posting the AI read from its page (no JSON-LD) is not read again", async () => {
      const pageRead = JSON.stringify({ isJobOffer: true, title: "Acheteur (H/F)", content: "Achats de pièces mécaniques à Lyon." });
      const { fetcher, step, ai, provider } = reader({ [POSTING]: { body: "<html><body><h1>Acheteur (H/F)</h1><p>Achats de pièces mécaniques à Lyon.</p></body></html>", headers: { "content-type": "text/html" } } }, pageRead);
      const read = (await careersPostingAt(POSTING, { fetcher, ai, step }))!;
      expect(provider.calls).toHaveLength(1);

      expect(await completedPosting(read, ai)).toBe(read);
      expect(provider.calls).toHaveLength(1);
    });
  });

  it("a company's home page (its Official domain): the careers page it links to, read the same way", async () => {
    const { fetcher, step, ai } = reader();

    const postings = await careersPagePostings("https://www.exemple-mecanique.test/", { fetcher, ai, step, home: true });

    expect(postings.map((posting) => posting.details.title)).toEqual(["Contrôleur de gestion industriel F/H", "Technicien de maintenance", "Acheteur industriel"]);
    // A home page linking to no careers page gives nothing: no path is guessed.
    const bare = reader({ "https://www.exemple-sans-carrieres.test/": { body: "<html><body><h1>Bienvenue</h1><a href='/contact'>Contact</a></body></html>" } });
    await expect(careersPagePostings("https://www.exemple-sans-carrieres.test/", { fetcher: bare.fetcher, ai: bare.ai, step: bare.step, home: true })).resolves.toEqual([]);
    expect(bare.web.fetched).toEqual(["https://www.exemple-sans-carrieres.test/"]);
  });

  it("a page that does not answer throws, to be tried again; one that is gone or refuses throws too, not to be tried again (#1322)", async () => {
    const { fetcher, step, ai } = reader({
      "https://www.exemple-mecanique.test/carrieres": "down",
      "https://www.exemple-protege.test/robots.txt": { body: "User-agent: *\nDisallow: /\n" },
    });

    const unread = (site: string) => careersPagePostings(site, { fetcher, ai, step }).then(() => null, (error: unknown) => error);
    expect(await unread("https://www.exemple-mecanique.test/carrieres")).toMatchObject({ reason: "unreachable", retryable: true });
    expect(await unread("https://www.exemple-mecanique.test/ailleurs")).toMatchObject({ reason: "gone", retryable: false });
    expect(await unread("https://www.exemple-protege.test/carrieres")).toMatchObject({ reason: "robots", retryable: false });
    expect(await unread("https://www.linkedin.com/company/exemple/jobs")).toMatchObject({ reason: "site_terms", retryable: false });
    expect(await unread("https://www.exemple-mecanique.test/ailleurs")).toBeInstanceOf(CareersPageUnread);
  });
});
