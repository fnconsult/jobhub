import { spawn, type ChildProcess } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { expect, test } from "@playwright/test";
import pg from "pg";
import { PgBoss } from "pg-boss";
import { signInWithMagicLink } from "./support/candidate";
import { newAddress } from "./support/mailbox";

// Issue #1321: a Teamtailor posting found by Job discovery is read through its careers site's public RSS feed
// (/jobs.rss), not its HTML page: the Job Offer carries the posting date the feed states, a posting absent from the feed
// (closed) or first published more than 30 days ago is dropped, and an anti-bot check on the feed makes it give up (ADR-0002). Driven through the
// public entry point: the worker (apps/worker, `tsx src/main.ts`) working the "job-discovery.run"
// queue on the app's database, then the web app's HTTP API (GET /api/job-offers/:id) for the result.
// The outside world is e2e/support/fake-job-sites.mjs in Teamtailor mode, which logs every request.
const origin = process.env.E2E_WEB_ORIGIN!;
const databaseUrl = process.env.E2E_DATABASE_URL!;
const tag = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const workDir = path.join(os.tmpdir(), `jobhub-e2e-discovery-teamtailor-${tag}`);
const requestLog = path.join(workDir, "requests.jsonl");
const DAY = 24 * 60 * 60 * 1000;

const masterCv = {
  fullName: "Bérénice Castafiore",
  headline: "Directrice financière",
  email: "berenice.castafiore@example.fr",
  phone: "",
  location: "Lyon",
  summary: "Vingt ans à la tête des finances d'un groupe industriel.",
  experience: [{ title: "Directrice financière", employer: "Moulinsart Industries", location: "Lyon", period: "2004 – 2024", description: "Pilotage financier du groupe." }],
  education: [],
  skills: ["Consolidation"],
  languages: [],
};
const searchCriteria = { targetRole: "Directeur financier", locations: ["Lyon"], contractTypes: ["cdi"] };

const ttCo = `exemple-tt-${tag}`;
const ttBlockedCo = `bloque-tt-${tag}`;
const posting = {
  fresh: `https://${ttCo}.teamtailor.com/jobs/4821731-directeur-financier`,
  old: `https://${ttCo}.teamtailor.com/jobs/4710002-ancien-poste`,
  closed: `https://${ttCo}.teamtailor.com/jobs/4600001-poste-clos`,
  blocked: `https://${ttBlockedCo}.teamtailor.com/jobs/5000001-poste-bloque`,
};
const dropped = [posting.old, posting.closed, posting.blocked];

type LoggedRequest = { url: string; method: string; headers: Record<string, string> };
const requests = (): LoggedRequest[] =>
  existsSync(requestLog) ? readFileSync(requestLog, "utf8").trim().split("\n").filter(Boolean).map((line) => JSON.parse(line)) : [];
const teamtailorRequests = () => requests().filter((r) => new URL(r.url).hostname.endsWith(".teamtailor.com"));

let worker: ChildProcess | undefined;
let workerOutput = "";
let candidateId = "";
let profileId = "";
let report = "";
let startedAt = 0;

async function stored(): Promise<{ id: string; source_url: string }[]> {
  const client = new pg.Client({ connectionString: databaseUrl });
  await client.connect();
  try {
    const { rows } = await client.query("SELECT id, source_url FROM job_offer WHERE source_url LIKE $1 ORDER BY source_url", [`%${tag}%`]);
    return rows;
  } finally {
    await client.end();
  }
}

test.describe("Job discovery reads Teamtailor postings through the RSS feed of their careers site (#1321)", () => {
  test.describe.configure({ mode: "serial", timeout: 180_000 });

  test.beforeAll(async ({ browser }) => {
    test.setTimeout(180_000);
    mkdirSync(workDir, { recursive: true });
    const page = await browser.newPage({ baseURL: origin });
    await signInWithMagicLink(page, newAddress("discovery-ats"));
    candidateId = (await (await page.request.get("/api/auth/get-session")).json()).user.id;
    const created = await page.request.post("/api/profiles", { headers: { origin }, data: { masterCv, searchCriteria } });
    expect(created.status(), await created.text()).toBe(201);
    profileId = (await created.json()).id;
    await page.close();

    worker = spawn(path.resolve("node_modules/.bin/tsx"), ["src/main.ts"], {
      cwd: path.resolve("apps/worker"),
      env: {
        ...process.env,
        NODE_ENV: "development",
        DATABASE_URL: databaseUrl,
        AI_FAKE: "",
        AI_SCORING_PROVIDER: "mistral",
        AI_WRITING_PROVIDER: "mistral",
        AI_COACHING_PROVIDER: "mistral",
        AI_CV_PARSING_PROVIDER: "mistral",
        AI_OFFER_ANALYSIS_PROVIDER: "mistral",
        AI_WEB_SEARCH_PROVIDER: "perplexity",
        MISTRAL_API_KEY: "e2e-mistral-key",
        PERPLEXITY_API_KEY: "e2e-perplexity-key",
        JOB_DISCOVERY_BUDGET_JOB_OFFERS: "",
        JOB_DISCOVERY_BUDGET_EUR: "",
        JOB_DISCOVERY_BUDGET_SECONDS: "",
        E2E_DISCOVERY_TAG: tag,
        E2E_DISCOVERY_LOG: requestLog,
        E2E_DISCOVERY_TEAMTAILOR: "1",
        NODE_OPTIONS: `--import=${path.resolve("e2e/support/fake-job-sites.mjs")}`,
      },
      stdio: ["ignore", "pipe", "pipe"],
    });
    for (const stream of [worker.stdout!, worker.stderr!]) stream.on("data", (chunk) => (workerOutput += chunk));
    await expect.poll(() => workerOutput, { timeout: 60_000 }).toMatch(/\[worker\] running \d+ job\(s\)/);

    startedAt = Date.now();
    const boss = new PgBoss({ connectionString: databaseUrl });
    await boss.start();
    try {
      await boss.send("job-discovery.run", { candidateId, profileId });
    } finally {
      await boss.stop({ graceful: false });
    }
    const line = () => workerOutput.split("\n").find((l) => l.startsWith(`[job-discovery] profile ${profileId}:`));
    await expect.poll(line, { timeout: 60_000, message: workerOutput }).toBeDefined();
    report = line()!;
  });

  test.afterAll(async () => {
    if (worker && worker.exitCode === null) {
      const exited = new Promise((resolve) => worker!.once("exit", resolve));
      worker.kill("SIGTERM");
      await Promise.race([exited, new Promise((resolve) => setTimeout(resolve, 10_000))]);
      if (worker.exitCode === null) worker.kill("SIGKILL");
    }
    rmSync(workDir, { recursive: true, force: true });
  });

  test("reads the posting through its careers site's feed, politely, and never fetches the posting's HTML page", () => {
    const urls = requests().map((r) => r.url);
    expect(urls).toContain(`https://${ttCo}.teamtailor.com/jobs.rss`);
    for (const url of Object.values(posting)) expect(urls, `HTML page ${url} fetched`).not.toContain(url);
    for (const host of [`${ttCo}.teamtailor.com`, `${ttBlockedCo}.teamtailor.com`]) {
      const own = requests().filter((r) => new URL(r.url).hostname === host);
      expect(own[0]!.url, host).toBe(`https://${host}/robots.txt`);
      for (const r of own) expect(r.headers["user-agent"]).toMatch(/bot/i);
      // The feed itself is asked for as RSS (the logo of a captured Job Offer's site may be fetched after it, as an image).
      const feed = own.filter((r) => new URL(r.url).pathname === "/jobs.rss");
      expect(feed.length, host).toBeGreaterThan(0);
      for (const r of feed) expect(r.headers.accept).toMatch(/rss|xml/);
    }
  });

  test("captures the open, recent posting as a Job Offer carrying the publication date the feed states", async ({ request }) => {
    const offers = await stored();
    expect(offers.map((o) => o.source_url)).toEqual([posting.fresh]);
    const offer = await (await request.get(`${origin}/api/job-offers/${offers[0]!.id}`)).json();
    expect(offer).toMatchObject({ source: { url: posting.fresh }, title: `Directeur financier TT – ${tag}` });
    expect(offer.content).toContain(tag);
    const postedAt = Date.parse(offer.postedAt);
    expect(Number.isFinite(postedAt), `postedAt: ${offer.postedAt}`).toBe(true);
    const days = (startedAt - postedAt) / DAY;
    expect(days).toBeGreaterThan(3.5);
    expect(days).toBeLessThan(4.5);
  });

  test("drops the closed posting, the one published more than 30 days ago, and gives up at the anti-bot check", async () => {
    const stored_ = (await stored()).map((o) => o.source_url);
    for (const url of dropped) expect(stored_, url).not.toContain(url);
    expect(report).toMatch(/: 1 Job Offer\(s\), 3 page\(s\) skipped/);
    expect(report).toMatch(/too_old: 1/);
    expect(report).toMatch(/gone: 1/);
  });

  test("reads only the employer's own feed: no HTML page, no listing of Teamtailor's employers", () => {
    const logoFetch = (url: string) => ["/", "/favicon.ico"].includes(new URL(url).pathname);
    const own = teamtailorRequests().filter((r) => !r.url.endsWith("/robots.txt") && !logoFetch(r.url));
    for (const r of own) {
      expect(r.method).toBe("GET");
      expect(new URL(r.url).pathname, r.url).toBe("/jobs.rss");
      expect(r.url.includes(tag), r.url).toBe(true);
    }
    // The anti-bot check is not retried, nor is its page read instead.
    expect(own.filter((r) => r.url.includes(ttBlockedCo))).toHaveLength(1);
    expect(requests().some((r) => new URL(r.url).hostname === "www.teamtailor.com" || new URL(r.url).hostname === "teamtailor.com")).toBe(false);
  });
});
