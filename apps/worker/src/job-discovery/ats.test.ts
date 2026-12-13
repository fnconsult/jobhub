import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { createPoliteFetcher, type FeedResult } from "@jobhub/shared/page-reading";
import { atsBoardNameOf, atsBoardOf, atsBoardToolOf, atsToolOf, readAtsBoard, readAtsPosting, type JsonResult } from "./ats";

const text = (name: string): string => readFileSync(new URL(`./fixtures/ats/${name}`, import.meta.url), "utf8");
const fixture = (name: string): unknown => JSON.parse(text(name));

/** A pretend set of ATS APIs: what each API URL answers, and the URLs asked. */
function fakeApis(answers: Record<string, JsonResult>) {
  const asked: string[] = [];
  return {
    asked,
    fetchJson: async (url: string): Promise<JsonResult> => {
      asked.push(url);
      return answers[url] ?? { ok: false, reason: "gone" };
    },
  };
}

const days = (n: number) => n * 24 * 60 * 60 * 1000;

describe("Reading a Greenhouse, Lever or Ashby posting through its JSON API", () => {
  describe("Greenhouse", () => {
    const API = "https://boards-api.greenhouse.io/v1/boards/exemple-logiciel/jobs/8860302002";
    const firstPublished = new Date("2026-10-02T11:31:50-04:00");

    it("reads the posting from the Job Board API, with its first publication as the posting date", async () => {
      const apis = fakeApis({ [API]: { ok: true, data: fixture("greenhouse-job.json") } });

      const reading = await readAtsPosting("https://job-boards.greenhouse.io/exemple-logiciel/jobs/8860302002", {
        ...apis,
        now: new Date(firstPublished.getTime() + days(3)),
      });

      expect(apis.asked).toEqual([API]);
      expect(reading).toEqual({
        ok: true,
        details: {
          title: "Account Executive - France",
          content: expect.stringContaining("As an Account Executive for France, you will grow a portfolio"),
          employer: "Exemple Logiciel",
          location: "Remote, France",
          postedAt: firstPublished,
        },
      });
      expect(reading?.ok && reading.details.content).not.toMatch(/<|&lt;/);
    });

    it("drops a closed posting: the API no longer has it", async () => {
      const apis = fakeApis({ [API]: { ok: false, reason: "gone" } });

      const reading = await readAtsPosting("https://boards.greenhouse.io/exemple-logiciel/jobs/8860302002", { ...apis, now: firstPublished });

      expect(reading).toEqual({ ok: false, reason: "gone" });
    });

    it("drops a posting whose application deadline has passed", async () => {
      const apis = fakeApis({ [API]: { ok: true, data: { ...(fixture("greenhouse-job.json") as object), application_deadline: "2026-10-10" } } });
      const read = (now: string) => readAtsPosting("https://job-boards.greenhouse.io/exemple-logiciel/jobs/8860302002", { ...apis, now: new Date(now) });

      expect(await read("2026-10-10T20:00:00Z")).toMatchObject({ ok: true });
      expect(await read("2026-10-11T12:00:00Z")).toEqual({ ok: false, reason: "gone" });
    });

    it("drops a posting first published more than 30 days ago", async () => {
      const apis = fakeApis({ [API]: { ok: true, data: fixture("greenhouse-job.json") } });
      const read = (age: number) =>
        readAtsPosting("https://job-boards.greenhouse.io/exemple-logiciel/jobs/8860302002", { ...apis, now: new Date(firstPublished.getTime() + age) });

      expect(await read(days(30))).toMatchObject({ ok: true });
      expect(await read(days(30) + 1000)).toEqual({ ok: false, reason: "too_old" });
    });
  });

  describe("Lever", () => {
    const ID = "ad208490-4052-4f91-a57e-433f2d1e484b";
    const API = `https://api.lever.co/v0/postings/leverdemo/${ID}`;
    const createdAt = new Date("2026-08-31T18:12:19.703Z");

    it("reads the posting from the Postings API, with its creation as the posting date", async () => {
      const apis = fakeApis({ [API]: { ok: true, data: fixture("lever-posting.json") } });

      const reading = await readAtsPosting(`https://jobs.lever.co/leverdemo/${ID}`, { ...apis, now: new Date("2026-09-10T08:00:00Z") });

      expect(apis.asked).toEqual([API]);
      expect(reading).toEqual({
        ok: true,
        details: {
          title: "Customer Success Manager",
          content: expect.stringMatching(/Customer Success Manager to own a portfolio[\s\S]*Skill Set:[\s\S]*3\+ years of account management[\s\S]*equal opportunity employer/),
          location: "Atlanta, Georgia",
          remoteWork: "hybrid",
          postedAt: createdAt,
        },
      });
    });

    it("asks the EU API for a posting on Lever's EU site, and reads the apply page's posting too", async () => {
      const EU_API = `https://api.eu.lever.co/v0/postings/leverdemo/${ID}`;
      const apis = fakeApis({ [EU_API]: { ok: true, data: fixture("lever-posting.json") } });

      const reading = await readAtsPosting(`https://jobs.eu.lever.co/leverdemo/${ID}/apply?lever-source=jobbbox`, {
        ...apis,
        now: new Date("2026-09-10T08:00:00Z"),
      });

      expect(apis.asked).toEqual([EU_API]);
      expect(reading).toMatchObject({ ok: true, details: { title: "Customer Success Manager" } });
    });

    it("keeps a salary stated in euros per year, and leaves another currency out", async () => {
      const posting = fixture("lever-posting.json") as object;
      const salaryOf = async (salaryRange: object) => {
        const apis = fakeApis({ [API]: { ok: true, data: { ...posting, salaryRange } } });
        const reading = await readAtsPosting(`https://jobs.lever.co/leverdemo/${ID}`, { ...apis, now: createdAt });
        return reading?.ok ? reading.details.salary : "dropped";
      };

      expect(await salaryOf({ min: 90000, max: 110000, currency: "EUR", interval: "per-year-salary" })).toEqual({ min: 90000, max: 110000 });
      expect(await salaryOf({ min: 7000, max: 8000, currency: "EUR", interval: "per-month-salary" })).toEqual({ min: 84000, max: 96000 });
      expect(await salaryOf({ min: 85000, max: 175000, currency: "USD", interval: "per-year-salary" })).toBeUndefined();
    });

    it("reads the contract type its commitment names (`categories.commitment`, #1357), and none from a working time alone", async () => {
      const posting = fixture("lever-posting.json") as { categories: object };
      const contractOf = async (commitment: unknown) => {
        const apis = fakeApis({ [API]: { ok: true, data: { ...posting, categories: { ...posting.categories, commitment } } } });
        const reading = await readAtsPosting(`https://jobs.lever.co/leverdemo/${ID}`, { ...apis, now: createdAt });
        return reading?.ok ? reading.details.contractType : "dropped";
      };

      expect(await contractOf("CDI")).toBe("cdi");
      expect(await contractOf("Permanent - Full time")).toBe("cdi");
      expect(await contractOf("CDD - 6 mois")).toBe("cdd");
      expect(await contractOf("Fixed-term")).toBe("cdd");
      expect(await contractOf("Freelance")).toBe("freelance");
      expect(await contractOf("Contractor")).toBe("freelance");
      expect(await contractOf("Intérim")).toBe("interim");
      // A working time says nothing of the contract: left to the AI reading of the kept posting's text.
      expect(await contractOf("Regular Full Time (Salary)")).toBeUndefined();
      expect(await contractOf("Intern")).toBeUndefined();
      expect(await contractOf(undefined)).toBeUndefined();
      // « Non-permanent » is not a permanent contract.
      expect(await contractOf("Non-permanent")).toBeUndefined();
      expect(await contractOf("Non permanent")).toBeUndefined();
    });

    it("drops a posting no longer published (Lever hides it from the API) or created more than 30 days ago", async () => {
      const closed = fakeApis({});
      expect(await readAtsPosting(`https://jobs.lever.co/leverdemo/${ID}`, { ...closed, now: createdAt })).toEqual({ ok: false, reason: "gone" });

      const apis = fakeApis({ [API]: { ok: true, data: fixture("lever-posting.json") } });
      expect(await readAtsPosting(`https://jobs.lever.co/leverdemo/${ID}`, { ...apis, now: new Date(createdAt.getTime() + days(31)) })).toEqual({
        ok: false,
        reason: "too_old",
      });
    });
  });

  describe("Ashby", () => {
    const API = "https://api.ashbyhq.com/posting-api/job-board/plateforme-fictive";
    const FRESH = "86a60834-ba64-484d-9658-afa1bc97a957";
    const OLD = "7458d4e9-da2e-47bd-98cb-adfda43d42b2";
    const now = new Date("2026-09-20T08:00:00Z");

    it("finds the posting on its employer's job board, with its publication as the posting date", async () => {
      const apis = fakeApis({ [API]: { ok: true, data: fixture("ashby-job-board.json") } });

      const reading = await readAtsPosting(`https://jobs.ashbyhq.com/plateforme-fictive/${FRESH}`, { ...apis, now });

      expect(apis.asked).toEqual([API]);
      expect(reading).toEqual({
        ok: true,
        details: {
          title: "Mid Market Account Executive - EMEA (French Speaking)",
          content: expect.stringContaining("to lead a team of engineers across Europe"),
          location: "France",
          remoteWork: "full_remote",
          postedAt: new Date("2026-09-08T16:27:26.694Z"),
        },
      });
    });

    it("reads the application page's posting too", async () => {
      const apis = fakeApis({ [API]: { ok: true, data: fixture("ashby-job-board.json") } });

      expect(await readAtsPosting(`https://jobs.ashbyhq.com/plateforme-fictive/${FRESH}/application`, { ...apis, now })).toMatchObject({ ok: true });
    });

    it("drops a posting no longer on the board, or published more than 30 days ago", async () => {
      const apis = fakeApis({ [API]: { ok: true, data: fixture("ashby-job-board.json") } });

      expect(await readAtsPosting("https://jobs.ashbyhq.com/plateforme-fictive/00000000-0000-0000-0000-000000000000", { ...apis, now })).toEqual({
        ok: false,
        reason: "gone",
      });
      expect(await readAtsPosting(`https://jobs.ashbyhq.com/plateforme-fictive/${OLD}`, { ...apis, now })).toEqual({ ok: false, reason: "too_old" });
    });
  });

  describe("Teamtailor", () => {
    const FEED = "https://exemple-industrie.teamtailor.com/jobs.rss";
    const POSTING = "https://exemple-industrie.teamtailor.com/jobs/4821731-directeur-administratif-et-financier-h-f";
    const now = new Date("2026-11-20T08:00:00Z");
    /** A pretend Teamtailor careers site: what each feed URL answers, and the URLs asked. */
    const fakeFeeds = (answers: Record<string, FeedResult>) => {
      const asked: string[] = [];
      return {
        asked,
        fetchJson: async (url: string): Promise<JsonResult> => {
          asked.push(url);
          return { ok: false, reason: "unreachable" };
        },
        fetchFeed: async (url: string): Promise<FeedResult> => {
          asked.push(url);
          return answers[url] ?? { ok: false, reason: "gone" };
        },
      };
    };
    const feed = (): FeedResult => ({ ok: true, xml: text("teamtailor-jobs.rss") });

    it("finds the posting in its employer's own feed, with its publication as the posting date", async () => {
      const feeds = fakeFeeds({ [FEED]: feed() });

      const reading = await readAtsPosting(POSTING, { ...feeds, now });

      expect(feeds.asked).toEqual([FEED]);
      expect(reading).toEqual({
        ok: true,
        details: {
          title: "Directeur administratif et financier H/F",
          content: expect.stringContaining("Rattaché au directeur général, vous pilotez la finance de nos trois usines."),
          location: "Lyon",
          remoteWork: "hybrid",
          postedAt: new Date("2026-11-10T08:30:00Z"),
        },
      });
      expect(reading?.ok && reading.details.content).toContain("Trésorerie & financement");
      expect(reading?.ok && reading.details.content).not.toMatch(/<|&lt;|CDATA/);
    });

    it("reads a description whose HTML is escaped inside its CDATA into paragraphs, with no tag (#1353)", async () => {
      const description = "<![CDATA[&lt;p&gt;Vous pilotez la finance.&lt;/p&gt;&lt;ul&gt;&lt;li&gt;Budget &amp;amp; clôtures&lt;/li&gt;&lt;/ul&gt;]]>";
      const xml =
        `<rss version="2.0"><channel><item><title>Directeur administratif et financier H/F</title><description>${description}</description>` +
        `<link>${POSTING}</link><pubDate>Tue, 17 Nov 2026 09:00:00 +0100</pubDate></item></channel></rss>`;

      const reading = await readAtsPosting(POSTING, { ...fakeFeeds({ [FEED]: { ok: true, xml } }), now });

      expect(reading?.ok && reading.details.content).toBe("Vous pilotez la finance.\n\n• Budget & clôtures");
    });

    it("reads the posting from its application page, or a page in another language, on the same feed", async () => {
      const feeds = fakeFeeds({ [FEED]: feed() });

      expect(await readAtsPosting(`${POSTING}/applications/new`, { ...feeds, now })).toMatchObject({ ok: true });
      expect(await readAtsPosting("https://exemple-industrie.teamtailor.com/fr/jobs/4821731-directeur-administratif-et-financier-h-f", { ...feeds, now })).toMatchObject({ ok: true });
      expect(feeds.asked).toEqual([FEED, FEED]);
    });

    it("drops a closed posting: no longer in its employer's feed", async () => {
      const closed = "https://exemple-industrie.teamtailor.com/jobs/4999999-acheteur-h-f";
      expect(await readAtsPosting(closed, { ...fakeFeeds({ [FEED]: feed() }), now })).toEqual({ ok: false, reason: "gone" });
    });

    it("says nothing of a posting when its feed is gone, or lists only another site's postings (a careers site moved to the employer's own domain): its page is read instead", async () => {
      const moved = text("teamtailor-jobs.rss").replaceAll("https://exemple-industrie.teamtailor.com/", "https://carrieres.exemple-industrie.test/");

      expect(await readAtsPosting(POSTING, { ...fakeFeeds({}), now })).toBeNull();
      expect(await readAtsPosting(POSTING, { ...fakeFeeds({ [FEED]: { ok: true, xml: moved } }), now })).toBeNull();
      // An empty feed lists no posting at all: the posting is closed.
      expect(await readAtsPosting(POSTING, { ...fakeFeeds({ [FEED]: { ok: true, xml: '<rss version="2.0"><channel></channel></rss>' } }), now })).toEqual({ ok: false, reason: "gone" });
    });

    it("drops a posting published more than 30 days ago", async () => {
      const old = "https://exemple-industrie.teamtailor.com/jobs/4710002-controleur-de-gestion-industriel-h-f";

      expect(await readAtsPosting(old, { ...fakeFeeds({ [FEED]: feed() }), now })).toEqual({ ok: false, reason: "too_old" });
    });

    it("gives up at an anti-bot check instead of its feed (ADR-0002)", async () => {
      const fetch = (async (input: string) =>
        input.endsWith("/robots.txt")
          ? new Response("User-agent: *\nAllow: /\n")
          : new Response(text("teamtailor-challenge.html"), { status: 403, headers: { "content-type": "text/html" } })) as typeof globalThis.fetch;
      const fetcher = createPoliteFetcher({ fetch, userAgent: "JobbboxBot/1.0", forbiddenSites: [], timeoutMs: 1000, maxBytes: 100_000 });

      const reading = await readAtsPosting(POSTING, { fetchJson: fetcher.json, fetchFeed: fetcher.feed, now });

      expect(reading).toEqual({ ok: false, reason: "bot_protection" });
    });

    it("says nothing of a posting missing from a full page of the feed, or when its feed cannot be read: its page is read instead", async () => {
      const item = (id: number) => `<item><title>Poste ${id}</title><description>Description ${id}</description><link>https://exemple-industrie.teamtailor.com/jobs/${id}-poste</link><pubDate>Tue, 17 Nov 2026 09:00:00 +0100</pubDate></item>`;
      const full = `<rss version="2.0"><channel>${Array.from({ length: 100 }, (_, i) => item(1000 + i)).join("")}</channel></rss>`;

      expect(await readAtsPosting(POSTING, { ...fakeFeeds({ [FEED]: { ok: true, xml: full } }), now })).toBeNull();
      expect(await readAtsPosting(POSTING, { ...fakeFeeds({ [FEED]: { ok: false, reason: "unreachable" } }), now })).toBeNull();
      expect(await readAtsPosting(POSTING, { ...fakeFeeds({ [FEED]: { ok: true, xml: "<html>pas un flux</html>" } }), now })).toBeNull();
      // A caller that cannot read feeds.
      expect(await readAtsPosting(POSTING, { ...fakeApis({}), now })).toBeNull();
    });

    it("is the Tool reading a posting or a board on a Teamtailor careers site, never Teamtailor's own site", () => {
      expect(atsToolOf(POSTING)).toBe("teamtailor");
      expect(atsToolOf("https://exemple-industrie.teamtailor.com/jobs")).toBeNull();
      expect(atsBoardToolOf("https://exemple-industrie.teamtailor.com/jobs")).toBe("teamtailor");
      expect(atsToolOf("https://www.teamtailor.com/jobs/4821731-directeur")).toBeNull();
      expect(atsBoardToolOf("https://app.teamtailor.com/jobs")).toBeNull();
      expect(atsToolOf("https://exemple-industrie.teamtailor.com.evil.test/jobs/4821731-directeur")).toBeNull();
    });
  });

  describe("other addresses", () => {
    it("are not ATS postings: a board's own page, another site, or something that is not a URL", async () => {
      const apis = fakeApis({});
      const read = (url: string) => readAtsPosting(url, { ...apis, now: new Date() });

      expect(await read("https://job-boards.greenhouse.io/exemple-logiciel")).toBeNull();
      expect(await read("https://jobs.lever.co/leverdemo")).toBeNull();
      expect(await read("https://jobs.ashbyhq.com/plateforme-fictive")).toBeNull();
      expect(await read("https://emplois.example.fr/offres/daf-lyon")).toBeNull();
      expect(await read("https://evil.example/jobs.lever.co/leverdemo/ad208490-4052-4f91-a57e-433f2d1e484b")).toBeNull();
      expect(await read("pas une adresse")).toBeNull();
      expect(apis.asked).toEqual([]);
    });
  });
});

describe("Reading a company's whole board on Greenhouse, Lever or Ashby, for a Target Company (#406)", () => {
  it("knows a company's board from any of its postings' or board's addresses", () => {
    expect(atsBoardOf("https://job-boards.greenhouse.io/exemple-logiciel/jobs/8860302002")).toBe("https://job-boards.greenhouse.io/exemple-logiciel");
    expect(atsBoardOf("https://boards.greenhouse.io/exemple-logiciel")).toBe("https://job-boards.greenhouse.io/exemple-logiciel");
    expect(atsBoardOf("https://jobs.lever.co/leverdemo/ad208490-4052-4f91-a57e-433f2d1e484b/apply")).toBe("https://jobs.lever.co/leverdemo");
    expect(atsBoardOf("https://jobs.eu.lever.co/acme")).toBe("https://jobs.eu.lever.co/acme");
    expect(atsBoardOf("https://jobs.ashbyhq.com/plateforme-fictive/7458d4e9-da2e-47bd-98cb-adfda43d42b2/application")).toBe("https://jobs.ashbyhq.com/plateforme-fictive");
    expect(atsBoardOf("https://exemple-industrie.teamtailor.com/jobs/4821731-directeur-administratif-et-financier-h-f")).toBe("https://exemple-industrie.teamtailor.com/jobs");
    expect(atsBoardOf("https://exemple-industrie.teamtailor.com/")).toBe("https://exemple-industrie.teamtailor.com/jobs");
    expect(atsBoardOf("https://exemple-industrie.na.teamtailor.com/en/jobs")).toBe("https://exemple-industrie.na.teamtailor.com/jobs");
    expect(atsBoardOf("https://www.teamtailor.com/en/")).toBeNull();
    expect(atsBoardOf("https://boards.greenhouse.io/embed/job_board?for=exemple-logiciel")).toBeNull();
    expect(atsBoardOf("https://www.acme.fr/carrieres")).toBeNull();
    expect(atsBoardOf("not a url")).toBeNull();
  });

  it("knows the name a company's board bears: its path's on Greenhouse, Lever or Ashby, its careers site's on Teamtailor", () => {
    expect(atsBoardNameOf("https://jobs.lever.co/leverdemo/ad208490-4052-4f91-a57e-433f2d1e484b")).toBe("leverdemo");
    expect(atsBoardNameOf("https://Exemple-Industrie.teamtailor.com/jobs/4821731-daf")).toBe("exemple-industrie");
    expect(atsBoardNameOf("https://www.acme.fr/carrieres")).toBeNull();
  });

  const greenhouseJob = fixture("greenhouse-job.json") as Record<string, unknown>;
  const leverPosting = fixture("lever-posting.json") as Record<string, unknown>;
  const ashbyBoard = fixture("ashby-job-board.json") as { jobs: Record<string, unknown>[] };

  it("reads a Greenhouse board's open postings, each at its own address", async () => {
    const API = "https://boards-api.greenhouse.io/v1/boards/exemple-logiciel/jobs?content=true";
    const old = { ...greenhouseJob, id: 1, absolute_url: "https://job-boards.greenhouse.io/exemple-logiciel/jobs/1", first_published: "2026-01-02T00:00:00Z" };
    const apis = fakeApis({ [API]: { ok: true, data: { jobs: [greenhouseJob, old] } } });

    const board = await readAtsBoard("https://job-boards.greenhouse.io/exemple-logiciel", { ...apis, now: new Date("2026-10-05T00:00:00Z") });

    expect(apis.asked).toEqual([API]);
    expect(board).toEqual({
      ok: true,
      tool: "greenhouse",
      postings: [{ url: "https://job-boards.greenhouse.io/exemple-logiciel/jobs/8860302002", details: expect.objectContaining({ title: "Account Executive - France", employer: "Exemple Logiciel" }) }],
    });
  });

  it("reads a Lever board, on Lever's EU host for an EU board", async () => {
    const API = "https://api.eu.lever.co/v0/postings/leverdemo?mode=json";
    const apis = fakeApis({ [API]: { ok: true, data: [leverPosting] } });

    const board = await readAtsBoard("https://jobs.eu.lever.co/leverdemo", { ...apis, now: new Date(Number(leverPosting.createdAt) + days(2)) });

    expect(board).toEqual({
      ok: true,
      tool: "lever",
      postings: [{ url: "https://jobs.lever.co/leverdemo/ad208490-4052-4f91-a57e-433f2d1e484b", details: expect.objectContaining({ title: leverPosting.text }) }],
    });
  });

  it("reads an Ashby board's listed postings only", async () => {
    const API = "https://api.ashbyhq.com/posting-api/job-board/plateforme-fictive";
    const listed = ashbyBoard.jobs[1]!;
    const unlisted = { ...listed, id: "00000000-0000-4000-8000-000000000001", jobUrl: "https://jobs.ashbyhq.com/plateforme-fictive/00000000-0000-4000-8000-000000000001", isListed: false };
    const apis = fakeApis({ [API]: { ok: true, data: { jobs: [listed, unlisted] } } });

    const board = await readAtsBoard("https://jobs.ashbyhq.com/plateforme-fictive", { ...apis, now: new Date(Date.parse(String(listed.publishedAt)) + days(1)) });

    expect(board).toMatchObject({ ok: true, tool: "ashby", postings: [{ url: listed.jobUrl, details: { title: listed.title } }] });
  });

  it("reads a Teamtailor careers site's feed: its employer's postings alone, those published more than 30 days ago left out", async () => {
    const FEED = "https://exemple-industrie.teamtailor.com/jobs.rss";
    const asked: string[] = [];
    const fetchFeed = async (url: string): Promise<FeedResult> => (asked.push(url), url === FEED ? { ok: true, xml: text("teamtailor-jobs.rss") } : { ok: false, reason: "gone" });

    const board = await readAtsBoard("https://exemple-industrie.teamtailor.com/jobs", { ...fakeApis({}), fetchFeed, now: new Date("2026-11-20T08:00:00Z") });

    expect(asked).toEqual([FEED]);
    expect(board).toEqual({
      ok: true,
      tool: "teamtailor",
      postings: [
        {
          url: "https://exemple-industrie.teamtailor.com/jobs/4821731-directeur-administratif-et-financier-h-f",
          details: expect.objectContaining({ title: "Directeur administratif et financier H/F", location: "Lyon", remoteWork: "hybrid" }),
        },
        {
          url: "https://exemple-industrie.teamtailor.com/jobs/4830450-comptable-fournisseurs-h-f",
          details: expect.objectContaining({ title: "Comptable fournisseurs H/F", content: "Vous tenez la comptabilité fournisseurs, à distance.", remoteWork: "full_remote" }),
        },
      ],
    });
  });

  it("leaves out a feed's item on another site than its employer's careers site", async () => {
    const xml = text("teamtailor-jobs.rss").replace(
      "https://exemple-industrie.teamtailor.com/jobs/4830450-comptable-fournisseurs-h-f</link>",
      "https://autre-employeur.teamtailor.com/jobs/4830450-comptable-fournisseurs-h-f</link>",
    );
    const board = await readAtsBoard("https://exemple-industrie.teamtailor.com/jobs", { ...fakeApis({}), fetchFeed: async () => ({ ok: true, xml }), now: new Date("2026-11-20T08:00:00Z") });

    expect(board).toMatchObject({ ok: true, postings: [{ url: "https://exemple-industrie.teamtailor.com/jobs/4821731-directeur-administratif-et-financier-h-f" }] });
    expect(board?.ok && board.postings).toHaveLength(1);
  });

  it("says a Teamtailor careers site's anti-bot check, and gives null when its feed cannot be read", async () => {
    const board = (answer: FeedResult) => readAtsBoard("https://exemple-industrie.teamtailor.com/jobs", { ...fakeApis({}), fetchFeed: async () => answer, now: new Date() });

    expect(await board({ ok: false, reason: "bot_protection" })).toEqual({ ok: false, reason: "bot_protection" });
    expect(await board({ ok: false, reason: "robots" })).toBeNull();
    // A feed gone, or listing only another site's postings (a careers site moved to the employer's own domain), is not the board's.
    expect(await board({ ok: false, reason: "gone" })).toBeNull();
    expect(await board({ ok: true, xml: text("teamtailor-jobs.rss").replaceAll("https://exemple-industrie.teamtailor.com/", "https://carrieres.exemple-industrie.test/") })).toBeNull();
    expect(await readAtsBoard("https://exemple-industrie.teamtailor.com/jobs", { ...fakeApis({}), now: new Date() })).toBeNull();
  });

  it("gives null for no board, or a board whose API cannot be read; an anti-bot check is said", async () => {
    expect(await readAtsBoard("https://www.acme.fr/carrieres", { ...fakeApis({}), now: new Date() })).toBeNull();
    expect(await readAtsBoard("https://jobs.lever.co/acme", { fetchJson: async () => ({ ok: false, reason: "unreachable" }), now: new Date() })).toBeNull();
    expect(await readAtsBoard("https://jobs.lever.co/acme", { fetchJson: async () => ({ ok: false, reason: "bot_protection" }), now: new Date() })).toEqual({ ok: false, reason: "bot_protection" });
    expect(await readAtsBoard("https://jobs.lever.co/acme", { fetchJson: async () => ({ ok: false, reason: "gone" }), now: new Date() })).toEqual({ ok: false, reason: "gone" });
  });
});
