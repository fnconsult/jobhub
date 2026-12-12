import { createAiLayer } from "@jobhub/ai";
import { createFakeProvider, createMemoryUsageLog } from "@jobhub/ai/testing";
import { createPoliteFetcher } from "@jobhub/shared/page-reading";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { careersPagePostings, CareersPageUnread, careersSiteBoard } from "./careers-site-reading";
import { employerSites, fakeWeb } from "./email-intake/fixtures/employer-sites";

const NOW = new Date("2026-11-20T09:00:00Z");
const noClock = { now: () => NOW.getTime(), sleep: async () => {} };

function reader(pages = employerSites(NOW)) {
  const web = fakeWeb(pages);
  const fetcher = createPoliteFetcher({ fetch: web.fetch, userAgent: "JobbboxBot/test", forbiddenSites: ["linkedin.com"], timeoutMs: 1000, maxBytes: 1_000_000, clock: noClock });
  const steps: string[] = [];
  const step = async <T,>(tool: string, work: () => Promise<T>) => (steps.push(tool), work());
  const provider = createFakeProvider({ reply: "{}" });
  const ai = createAiLayer({ providers: [provider], routes: { offer_analysis: "anthropic" }, usage: createMemoryUsageLog(), warn: () => {} });
  return { web, fetcher, steps, step, ai, provider };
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
      ["https://www.exemple-mecanique.test/carrieres/offres/101-controleur-de-gestion-industriel", "Contrôleur de gestion industriel F/H", "Lyon (69007)"],
      ["https://www.exemple-mecanique.test/carrieres/offres/102-technicien-de-maintenance", "Technicien de maintenance", "Vénissieux (69200)"],
      ["https://www.exemple-mecanique.test/carrieres/offres/103-acheteur-industriel", "Acheteur industriel", "Lyon"],
    ]);
    expect(steps).toEqual(["job-site", "job-site", "job-site", "job-site"]);
    expect(provider.calls).toEqual([]);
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
