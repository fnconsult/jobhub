import { spawn, type ChildProcess } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import pg from "pg";
import { signInWithMagicLink } from "./support/candidate";
import { newAddress } from "./support/mailbox";

// Issue #1263 (ADR-0126 point 4): the Official domain, from the worker's side. A Job Search started over the web app's
// HTTP API and worked by the real worker (apps/worker, `tsx src/main.ts`) on the same database gives:
//  - the domain of the company URL a job board's feed states (France Travail's `entreprise.url`, Fantastic.jobs'
//    `organization_url`): kept on the Job Offer (`employer_domain`) and as its company's domain (source `feed`), the
//    job boards' URLs ignored (e2e/support/fake-job-sites.mjs, invented feeds: INDUSTRIES DU RHONE <tag>, and Fantastic.jobs'
//    captured fixture with the run's tag on each organisation);
//  - the Careers site of a Target Company found on its own domain: its company's domain (source `careers_site`), one on an
//    ATS ignored (e2e/support/fake-la-bonne-boite.mjs, ALPHACIBLE <tag> found on its own site, or on its Greenhouse board);
// and each new domain has its logo queued, which the worker then fetches (the fake web has no such site: « none »).
// What the Candidate reads is checked over `/api`: the Job Offer's `employerDomain`.
const origin = process.env.E2E_WEB_ORIGIN!;
const databaseUrl = process.env.E2E_DATABASE_URL!;
const tag = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const workDir = path.join(os.tmpdir(), `jobhub-e2e-official-domain-${tag}`);

const masterCv = {
  fullName: "Bérénice Castafiore",
  headline: "Directrice administrative et financière",
  email: "berenice.castafiore@example.fr",
  phone: "",
  location: "Lyon",
  summary: "Vingt ans à la tête des finances d'un groupe industriel.",
  experience: [{ title: "Directrice financière", employer: "Moulinsart Industries", location: "Lyon", period: "2004 – 2024", description: "Pilotage financier du groupe." }],
  education: [],
  skills: ["Consolidation", "IFRS"],
  languages: [],
};
const searchCriteria = { targetRole: "Directrice administrative et financière", location: "Lyon", locations: ["Lyon"], contractType: "cdi", contractTypes: ["cdi"] };
const FANTASTIC_KEY = `e2e-fj-official-domain-${tag}`;
const keyOf = (name: string) => `name:${name.toLowerCase()}`;

test.use({ baseURL: origin });

async function query<T extends pg.QueryResultRow>(sql: string, params: unknown[] = []): Promise<T[]> {
  const client = new pg.Client({ connectionString: databaseUrl });
  await client.connect();
  try {
    return (await client.query<T>(sql, params)).rows;
  } finally {
    await client.end();
  }
}

const logoRow = async (domain: string) => (await query<{ status: string }>("SELECT status FROM entity_logo WHERE domain = $1", [domain]))[0];
const companyOf = async (key: string) => (await query<{ domain: string | null; domain_source: string | null }>("SELECT domain, domain_source FROM company WHERE company_key = $1", [key]))[0];

interface Run {
  page: Page;
  profileId: string;
  output: () => string;
}

/** One Job Search of a new Candidate's Profile, worked by a fresh worker started with `env`; `then` reads what it left. */
async function jobSearch<T>(page: Page, label: string, env: Record<string, string>, then: (run: Run) => Promise<T>): Promise<T> {
  await signInWithMagicLink(page, newAddress(`official-domain-${label}`));
  const created = await page.request.post("/api/profiles", { headers: { origin }, data: { masterCv, searchCriteria } });
  expect(created.status(), await created.text()).toBe(201);
  const profileId = (await created.json()).id as string;

  let output = "";
  const worker: ChildProcess = spawn(path.resolve("node_modules/.bin/tsx"), ["src/main.ts"], {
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
      // Whatever the machine's .env sets must not leak into the scenario.
      JOB_DISCOVERY_BUDGET_JOB_OFFERS: "",
      JOB_DISCOVERY_BUDGET_EUR: "",
      JOB_DISCOVERY_BUDGET_SECONDS: "",
      JOB_DISCOVERY_TARGET_COMPANIES_PER_RUN: "",
      JOB_DISCOVERY_COMPANY_REVISIT_DAYS: "",
      FRANCE_TRAVAIL_CLIENT_ID: "",
      FRANCE_TRAVAIL_CLIENT_SECRET: "",
      FANTASTIC_JOBS_API_KEY: "",
      FANTASTIC_JOBS_API_URL: "",
      FANTASTIC_JOBS_EUR_PER_JOB: "",
      FANTASTIC_JOBS_MAX_PER_SEARCH: "",
      E2E_DISCOVERY_TAG: tag,
      E2E_DISCOVERY_LOG: path.join(workDir, `requests-${label}.jsonl`),
      ...env,
      NODE_OPTIONS: [`--import=${path.resolve("e2e/support/fake-job-sites.mjs")}`, ...(env.E2E_TC_TAG ? [`--import=${path.resolve("e2e/support/fake-la-bonne-boite.mjs")}`] : [])].join(" "),
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  for (const stream of [worker.stdout!, worker.stderr!]) stream.on("data", (chunk) => (output += chunk));
  try {
    await expect.poll(() => output, { timeout: 60_000 }).toMatch(/\[worker\] running \d+ job\(s\)/);
    const started = await page.request.post("/api/job-searches", { headers: { origin }, data: { profileId } });
    expect(started.status(), await started.text()).toBe(201);
    const { id } = (await started.json()) as { id: string };
    await expect
      .poll(async () => (await query<{ status: string }>("SELECT status FROM job_search WHERE id = $1", [id]))[0]?.status, { timeout: 120_000, message: output })
      .toBe("done");
    return await then({ page, profileId, output: () => output });
  } finally {
    if (worker.exitCode === null) {
      const exited = new Promise((resolve) => worker.once("exit", resolve));
      worker.kill("SIGTERM");
      await Promise.race([exited, new Promise((resolve) => setTimeout(resolve, 10_000))]);
      if (worker.exitCode === null) worker.kill("SIGKILL");
    }
  }
}

/** What a Candidate reads of the Job Offer at `sourceUrl`: its `employerDomain`. */
async function employerDomainRead(page: Page, sourceUrl: string): Promise<string | null | undefined> {
  const [row] = await query<{ id: string }>("SELECT id FROM job_offer WHERE source_url = $1", [sourceUrl]);
  const read = await page.request.get(`/api/job-offers/${row!.id}`);
  expect(read.status()).toBe(200);
  return (await read.json()).employerDomain;
}

test.describe("The Official domain from a Job Search (#1263)", () => {
  test.describe.configure({ mode: "serial", timeout: 240_000 });

  test.beforeAll(() => {
    mkdirSync(workDir, { recursive: true });
  });
  test.afterAll(() => {
    if (!process.env.E2E_KEEP) rmSync(workDir, { recursive: true, force: true });
  });

  test("France Travail's company URL is the Job Offer's employer domain and, at the lowest reliability, its company's: a job board's URL and a feed with none give nothing", async ({ page }) => {
    const employer = `INDUSTRIES DU RHONE ${tag}`;
    const domain = `industries-du-rhone-${tag}.example`;
    await jobSearch(
      page,
      "ft",
      { FRANCE_TRAVAIL_CLIENT_ID: "e2e-ft-client-id", FRANCE_TRAVAIL_CLIENT_SECRET: "e2e-ft-client-secret", E2E_DISCOVERY_FT: "ok", E2E_DISCOVERY_FT_COUNT: "3", E2E_DISCOVERY_FT_EMPLOYER_URLS: "1" },
      async ({ output }) => {
        const url = (n: number) => `https://candidat.francetravail.fr/offres/recherche/detail/FT${tag}x${n}`;
        const stored = await query<{ source_url: string; employer: string; employer_domain: string | null }>(
          "SELECT source_url, employer, employer_domain FROM job_offer WHERE source_url LIKE $1 ORDER BY source_url",
          [`https://candidat.francetravail.fr/offres/recherche/detail/FT${tag}x%`],
        );
        expect(stored, output()).toEqual([1, 2, 3].map((n) => ({ source_url: url(n), employer, employer_domain: n === 1 ? domain : null })));

        // The employer's company has it, from the feed.
        expect(await companyOf(keyOf(employer))).toEqual({ domain, domain_source: "feed" });
        // Read as the Candidate does: the offer 1's, and the company's for the other two (the company attached comes first).
        expect(await employerDomainRead(page, url(1))).toBe(domain);
        expect(await employerDomainRead(page, url(2))).toBe(domain);
        expect(await employerDomainRead(page, url(3))).toBe(domain);

        // The new domain's logo was queued, and the worker has fetched it (the fake web has no such site).
        await expect.poll(async () => (await logoRow(domain))?.status, { timeout: 60_000, message: output() }).toMatch(/^(none|ok)$/);
        // The job board's domain is never a company's nor a Job Offer's (the employer_domain above). Its logo may be in the
        // store all the same: it is the France Travail Tool's Official domain, queued at the worker's startup (#1271),
        // and the site the Job Offer was saved from (#1269, ADR-0129).
        expect(await query("SELECT 1 FROM company WHERE domain LIKE '%francetravail%'")).toEqual([]);
        expect(await query("SELECT 1 FROM job_offer WHERE employer_domain LIKE '%francetravail%'")).toEqual([]);
      },
    );
  });

  test("a feed's domain never replaces a more reliable one: the company keeps its dossier's, the Job Offer keeps the feed's and reads the company's first", async ({ page }) => {
    const employer = `INDUSTRIES DU RHONE ${tag}`;
    const kept = `dossier-${tag}.example`;
    // A dossier gave the company its website since the first run: more reliable than the feed.
    await query("UPDATE company SET domain = $2, domain_source = 'dossier' WHERE company_key = $1", [keyOf(employer), kept]);
    const second = `${tag}2`;
    await jobSearch(
      page,
      "ft-again",
      {
        FRANCE_TRAVAIL_CLIENT_ID: "e2e-ft-client-id",
        FRANCE_TRAVAIL_CLIENT_SECRET: "e2e-ft-client-secret",
        E2E_DISCOVERY_FT: "ok",
        E2E_DISCOVERY_FT_COUNT: "3",
        E2E_DISCOVERY_FT_EMPLOYER_URLS: "1",
        // New postings of the same company, the feed giving another company URL.
        E2E_DISCOVERY_FT_EMPLOYER: employer,
        E2E_DISCOVERY_TAG: second,
      },
      async ({ output }) => {
        const sourceUrl = `https://candidat.francetravail.fr/offres/recherche/detail/FT${second}x1`;
        const [offer] = await query<{ employer: string; employer_domain: string | null }>("SELECT employer, employer_domain FROM job_offer WHERE source_url = $1", [sourceUrl]);
        expect(offer, output()).toEqual({ employer, employer_domain: `industries-du-rhone-${second}.example` });
        // The feed's domain did not replace the dossier's on the company...
        expect(await companyOf(keyOf(employer))).toEqual({ domain: kept, domain_source: "dossier" });
        // ... and the Candidate reads the company's before the Job Offer's own.
        expect(await employerDomainRead(page, sourceUrl)).toBe(kept);
      },
    );
  });

  test("Fantastic.jobs' organisation URL is the same: a company's own site is kept, a job board's (Workable) and none are not", async ({ page }) => {
    // The key is the worker's environment's: no Back Office row.
    await jobSearch(
      page,
      "fj",
      { FANTASTIC_JOBS_API_KEY: FANTASTIC_KEY, E2E_DISCOVERY_FJ: "ok", E2E_DISCOVERY_FJ_KEY: FANTASTIC_KEY, E2E_DISCOVERY_FJ_COUNT: "3", E2E_DISCOVERY_FJ_TAG_EMPLOYERS: "1" },
      async ({ output }) => {
        const stored = await query<{ source_url: string; employer: string; employer_domain: string | null }>(
          "SELECT source_url, employer, employer_domain FROM job_offer WHERE source_url LIKE $1 ORDER BY source_url",
          [`https://ats-e2e.example/fantastic/${tag}/%`],
        );
        expect(stored, output()).toHaveLength(3);
        const byEmployer = Object.fromEntries(stored.map((offer) => [offer.employer.replace(` ${tag}`, ""), offer]));
        // Its own site: kept as the Job Offer's domain and its company's, from the feed.
        expect(byEmployer["Fictiva Life Sciences"]!.employer_domain).toBe("recrutement.fictiva.example");
        expect(await companyOf(keyOf(byEmployer["Fictiva Life Sciences"]!.employer))).toEqual({ domain: "recrutement.fictiva.example", domain_source: "feed" });
        // A job board's URL (Workable) and none: no domain at all, never one guessed from the name.
        for (const name of ["Maison Exemple", "LABOFICTIF"]) {
          expect(byEmployer[name]!.employer_domain, name).toBeNull();
          expect(await companyOf(keyOf(byEmployer[name]!.employer)), name).toBeUndefined();
        }
        expect(await employerDomainRead(page, byEmployer["Fictiva Life Sciences"]!.source_url)).toBe("recrutement.fictiva.example");
        expect(await employerDomainRead(page, byEmployer["Maison Exemple"]!.source_url)).toBeNull();
        expect(await employerDomainRead(page, byEmployer["LABOFICTIF"]!.source_url)).toBeNull();
        await expect.poll(async () => (await logoRow("recrutement.fictiva.example"))?.status, { timeout: 60_000, message: output() }).toMatch(/^(pending|none|ok)$/);
        // The job board's company page gives no logo: never its domain. (Workable's apply.workable.com, a built-in Job Site
        // of Paramètres, has its own queued when the worker starts, #1269: not this feed's.)
        expect(await query("SELECT 1 FROM entity_logo WHERE domain IN ('jobs.workable.com', 'workable.com')")).toEqual([]);
      },
    );
  });

  for (const scenario of [
    { name: "a Careers site on the company's own domain is its Official domain (source careers_site), its logo queued", own: true },
    { name: "a Careers site on an ATS (its Greenhouse board) gives no domain: the platform's is not the company's", own: false },
  ]) {
    test(scenario.name, async ({ page }) => {
      const siren = String(100_000_000 + ((Date.now() * 7 + (scenario.own ? 1 : 2) * 104_729) % 800_000_000)).slice(0, 9);
      const label = scenario.own ? "own" : "ats";
      const runTag = `${tag}${label}`;
      const alpha = { siren, name: `ALPHACIBLE ${runTag}` };
      await jobSearch(
        page,
        `tc-${label}`,
        {
          FRANCE_TRAVAIL_CLIENT_ID: "e2e-tc-client-id",
          FRANCE_TRAVAIL_CLIENT_SECRET: "e2e-tc-client-secret",
          E2E_DISCOVERY_TAG: runTag,
          E2E_TC_TAG: runTag,
          E2E_TC_LOG: path.join(workDir, `requests-tc-${label}.jsonl`),
          E2E_TC_ALPHA_SIRET: `${siren}00011`,
          E2E_TC_BETA_SIRET: `${String(Number(siren) + 1).padStart(9, "0")}00022`,
          E2E_TC_SOLE_SIRET: `${String(Number(siren) + 2).padStart(9, "0")}00033`,
          ...(scenario.own ? { E2E_TC_ALPHA_OWN_SITE: "1" } : {}),
        },
        async ({ output }) => {
          const logFile = path.join(workDir, `requests-tc-${label}.jsonl`);
          const urls = existsSync(logFile) ? readFileSync(logFile, "utf8").trim().split("\n").filter(Boolean).map((line) => (JSON.parse(line) as { url: string }).url) : [];
          const sites = await query<{ url: string }>("SELECT url FROM company_careers_site WHERE company_key = $1", [`siren:${alpha.siren}`]);
          if (scenario.own) {
            const domain = `alphacible-${runTag}.fr`;
            expect(sites, output()).toEqual([{ url: `https://www.${domain}/carrieres` }]);
            expect(await companyOf(`siren:${alpha.siren}`)).toEqual({ domain, domain_source: "careers_site" });
            await expect.poll(async () => (await logoRow(domain))?.status, { timeout: 60_000, message: output() }).toMatch(/^(none|ok)$/);
            // Read by the Candidate: a Job Offer of that company says it.
            const offers = await query<{ source_url: string }>("SELECT source_url FROM job_offer WHERE employer = $1 AND source_url LIKE $2", [alpha.name, `https://www.${domain}/%`]);
            if (offers[0]) expect(await employerDomainRead(page, offers[0].source_url)).toBe(domain);
          } else {
            expect(sites.map((site) => site.url), output()).toEqual([`https://job-boards.greenhouse.io/alphacible-${runTag}`]);
            expect(urls.some((url) => url.includes("boards-api.greenhouse.io"))).toBe(true);
            // The ATS' domain is the platform's: no company has it, and the company gives it no logo. (job-boards.greenhouse.io,
            // a built-in Job Site of Paramètres, has its own logo queued when the worker starts, #1269: not this company's.)
            expect(await companyOf(`siren:${alpha.siren}`)).toBeUndefined();
            expect(await query("SELECT 1 FROM company WHERE domain LIKE '%greenhouse%' OR domain LIKE '%lever%'")).toEqual([]);
            expect(await logoRow("greenhouse.io")).toBeUndefined();
          }
        },
      );
    });
  }
});
