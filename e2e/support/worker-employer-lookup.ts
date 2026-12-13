// Runs the worker's `email-intake.read` job once for each Received offer email id given, with the Employer lookup
// (« Recherche chez l'employeur », ADR-0136, #1316) wired as apps/worker/src/main.ts wires it: the Job discovery
// sources as the Back Office sets them (search-sites), the shared lookup memory and the daily caps, the company
// register and the Careers sites of the Target Companies. Only the Internet is a stand-in: the invented employers'
// sites of apps/worker/src/email-intake/fixtures/employer-sites.ts, and a company register that lists only its
// REGISTERED_COMPANIES (the web search goes only under a name it lists as a company).
//
//   tsx e2e/support/worker-employer-lookup.ts <id>…
//   E2E_CAREERS_SITES   JSON { "<company name>": "<careers site url>" }, kept for the company before the reading
//   E2E_REGISTER_DOWN   "1": the company register does not answer (a transient failure)
//   E2E_LOOKUP_CAPS     JSON { perMailbox, platform }: the daily caps (default 30 and 1000)
//   E2E_EXTRA_GREENHOUSE_JOBS  JSON [{ id, title, location }]: more jobs on the Exemple Industrie board
//   E2E_SOLE_TRADERS    JSON [name]: the names the register says are a sole trader's (ADR-0007)
//   E2E_WEB_SEARCH      the Search provider (#1317): "on" (default; Perplexity answers WEB_SEARCH_RESULTS by company),
//                       "no_key" (no key: the web search is unavailable) or "down" (it answers 503, a transient failure)
//   E2E_WEB_SOURCE      "0": the « Recherche web » source is off in the Back Office (default on)
//   E2E_FANTASTIC       Fantastic.jobs, the last resort (#1318): none = its key is missing (the step is skipped); else JSON
//                       { jobs: [{ id, title, organization, place, daysAgo, organizationUrl? }], status?, remaining? }: what its
//                       `active-ats` answers (invented), its HTTP status (default 200) and the Jobs credits its headers state left.
//                       Its client is Job discovery's, its calls recorded in external_api_usage; the most jobs asked is the Platform
//                       Setting EMAIL_INTAKE_EMPLOYER_LOOKUP_FANTASTIC_MAX as the Back Office holds it. The « Fantastic.jobs »
//                       source is the Back Office's (job_discovery_source).
// Prints `FETCHED <json>` (the URLs the sites were asked), `REGISTER <json>` (the names the register was asked),
// `SEARCHED <json>` (the queries the Search provider was asked, nothing of which names a Candidate),
// `FANTASTIC <json>` (the `active-ats` searches asked, as URLs) and, for
// a try that fails, `READ_FAILED <id> <message>` (the runner would try again); exits 1 then.
import { createAiLayerFromEnv } from "@jobhub/ai";
import pg from "pg";
import type { CompanyRegister } from "@jobhub/web/company-register";
import { createEmployerLookups } from "@jobhub/web/email-intake/employer-lookups";
import { emailIntakeLimits } from "@jobhub/web/email-intake/domain";
import { createEmailReadings } from "@jobhub/web/email-intake/reading";
import { workerGuardrails } from "@jobhub/web/guardrails/checks";
import { withEmployerDomains } from "@jobhub/web/employer-domains";
import { createJobOffers } from "@jobhub/web/job-offers";
import { createOfficialDomains } from "@jobhub/web/official-domains";
import { createProfiles } from "@jobhub/web/profiles";
import { secretCipherFromEnv } from "@jobhub/web/provider-secrets";
import { createSearchSites } from "@jobhub/web/search-sites";
import { companyKeyOf, createTargetCompanies } from "@jobhub/web/target-companies";
import { taskPlaybooksReader } from "@jobhub/web/task-playbooks";
import { createPostgresExternalApiLog } from "../../apps/web/src/ai-usage";
import { watchPlatformSettings } from "../../apps/web/src/platform-settings/watch";
import { recordingFetch } from "@jobhub/shared";
import { chargedCostEur, createFantasticJobs, DEFAULT_EUR_PER_JOB } from "../../apps/worker/src/job-discovery/fantastic-jobs";
import { createEmailReading } from "../../apps/worker/src/email-intake";
import { createEmployerLookup, knownCompanies } from "../../apps/worker/src/email-intake/employer-lookup";
import { DEFAULT_WEB_SEARCH_SETTINGS } from "../../apps/worker/src/job-discovery/search-settings";
import { employerSites, fakeFantasticJobs, fakeWeb, fantasticJob, registeredCompanies, WEB_SEARCH_RESULTS } from "../../apps/worker/src/email-intake/fixtures/employer-sites";
import { createEmailSourceReader } from "../../apps/worker/src/email-intake/source-reading";
import { createJobs } from "../../apps/worker/src/jobs";
import { emailSourceFetch } from "./email-source-pages";

// The Search provider's API (Perplexity, outside the EU): never the real one. It answers each company's invented
// results (WEB_SEARCH_RESULTS) by the company the query names, and notes every query asked.
const searched: string[] = [];
const searchMode = process.env.E2E_WEB_SEARCH ?? "on";
const realFetch = globalThis.fetch;
globalThis.fetch = async (input, init) => {
  const request = input instanceof Request ? input : new Request(String(input), init);
  if (new URL(request.url).origin !== "https://api.perplexity.ai") return realFetch(input, init);
  const body = (await request.json()) as { query?: string | string[] };
  const queries = ([] as string[]).concat(body.query ?? []);
  searched.push(...queries);
  if (searchMode === "down") return Response.json({ error: "unavailable" }, { status: 503 });
  const urls = queries.flatMap((query) => Object.entries(WEB_SEARCH_RESULTS).find(([company]) => query.includes(`"${company}"`))?.[1] ?? []);
  return Response.json({ id: "pplx_e2e", results: urls.map((url) => ({ title: "Offre", url, snippet: "", date: null, last_updated: null })) });
};

const database = new pg.Pool({ connectionString: process.env.DATABASE_URL });
const cipher = secretCipherFromEnv(process.env);
const ai = createAiLayerFromEnv({ ...process.env, ...(searchMode === "no_key" ? {} : { PERPLEXITY_API_KEY: "e2e-perplexity-key" }) });
const now = new Date();
const BOARD = "https://boards-api.greenhouse.io/v1/boards/exemple-industrie/jobs?content=true";

const pages = employerSites(now);
const extra = JSON.parse(process.env.E2E_EXTRA_GREENHOUSE_JOBS ?? "[]") as { id: number; title: string; location: string }[];
const served = pages[BOARD];
if (extra.length && served && served !== "down") {
  const board = JSON.parse(served.body) as { jobs: unknown[] };
  for (const job of extra) {
    board.jobs.push({
      id: job.id,
      title: job.title,
      absolute_url: `https://job-boards.greenhouse.io/exemple-industrie/jobs/${job.id}`,
      company_name: "Société Exemple Industrie",
      location: { name: job.location },
      first_published: new Date(now.getTime() - 2 * 86_400_000).toISOString(),
      // What its text says, read by the (fake) AI as a real reading would (#1376): its Match Score then compares enough
      // criteria to have a figure.
      content: `&lt;p&gt;${job.title} en CDI à ${job.location} : IFRS, consolidation. E2E_OFFER_FIELDS=${JSON.stringify({ skills: ["IFRS", "Consolidation"], contractType: "cdi" })} &lt;/p&gt;`,
    });
  }
  pages[BOARD] = { body: JSON.stringify(board), headers: { "content-type": "application/json" } };
}
const web = fakeWeb(pages);
const registerAsked: string[] = [];
const soleTraders = new Set(JSON.parse(process.env.E2E_SOLE_TRADERS ?? "[]") as string[]);
const register: CompanyRegister = {
  async search(query) {
    registerAsked.push(query);
    if (process.env.E2E_REGISTER_DOWN === "1") throw new Error("register down");
    return { companies: registeredCompanies(query), soleTraderNamed: soleTraders.has(query) };
  },
};
const targets = createTargetCompanies(database, { register });
const officialDomains = createOfficialDomains(database);
for (const [name, url] of Object.entries(JSON.parse(process.env.E2E_CAREERS_SITES ?? "{}") as Record<string, string>)) await targets.keepCareersSite(companyKeyOf({ name }), url, now);
const caps = JSON.parse(process.env.E2E_LOOKUP_CAPS ?? '{"perMailbox":30,"platform":1000}') as { perMailbox: number; platform: number };
const searchSites = createSearchSites(database);

// Fantastic.jobs (#1318): Job discovery's client on a pretend `active-ats`, each call recorded as the worker's is.
const fantasticSetup = process.env.E2E_FANTASTIC
  ? (JSON.parse(process.env.E2E_FANTASTIC) as {
      jobs: { id: number; title: string; organization: string; place: string; daysAgo: number; organizationUrl?: string }[];
      status?: number;
      remaining?: number;
    })
  : null;
const fantasticApi = fantasticSetup
  ? fakeFantasticJobs({
      jobs: () => fantasticSetup.jobs.map((job) => fantasticJob({ ...job, postedAt: new Date(now.getTime() - job.daysAgo * 86_400_000) })),
      status: () => fantasticSetup.status ?? 200,
      jobsRemaining: () => fantasticSetup.remaining,
    })
  : null;
const externalApis = createPostgresExternalApiLog(database);
const fantasticClient = fantasticApi
  ? createFantasticJobs({
      apiKey: "e2e-fantastic-key",
      apiUrl: "https://fantastic.e2e.test/v1",
      fetch: recordingFetch(fantasticApi.fetch, externalApis, { provider: "fantastic_jobs", costEur: (_, __, response) => (response ? chargedCostEur(response.headers, DEFAULT_EUR_PER_JOB) : null) }),
      externalApis,
    })
  : null;
const platformSettings = watchPlatformSettings({ database, env: {} });
await platformSettings.ready;

const jobs = createJobs({
  database,
  discovery: { unavailable: "not run by e2e/support/worker-employer-lookup.ts" },
  profiles: { get: async () => null },
  jobSearches: { record: async () => {} },
  emailReading: createEmailReading({
    readings: createEmailReadings(database, { cipher: () => cipher }),
    readSource: createEmailSourceReader({ fetch: emailSourceFetch, clock: { now: () => Date.now(), sleep: async () => {} } }),
    // As the worker's: a feed's organisation URL kept as its company's Official domain `feed` (#1263, #1318).
    jobOffers: withEmployerDomains(createJobOffers(database), database, officialDomains),
    profiles: createProfiles(database),
    ai,
    guardrails: workerGuardrails(database, ai),
    taskPlaybooks: taskPlaybooksReader(database, process.env),
    employerLookup: createEmployerLookup({
      sources: async () => ({ ...(await searchSites.jobDiscoverySources()), ...(process.env.E2E_WEB_SOURCE === "0" ? { web_search: false } : {}) }),
      webSearch: async () => ({ settings: DEFAULT_WEB_SEARCH_SETTINGS }),
      fantasticJobs: { client: () => fantasticClient, max: () => emailIntakeLimits(platformSettings.resolver.current()).employerLookups.fantasticJobsMax },
      memory: createEmployerLookups(database),
      caps: () => caps,
      companies: knownCompanies(targets, officialDomains),
      fetch: web.fetch,
      clock: { now: () => Date.now(), sleep: async () => {} },
    }),
  }),
} as Parameters<typeof createJobs>[0]);
let failed = false;
try {
  for (const id of process.argv.slice(2)) {
    try {
      await jobs["email-intake.read"]!.handler({ receivedOfferEmailId: id });
    } catch (error) {
      failed = true;
      console.log(`READ_FAILED ${id} ${error instanceof Error ? error.message : String(error)}`);
    }
  }
} finally {
  console.log(`FETCHED ${JSON.stringify(web.fetched)}`);
  console.log(`REGISTER ${JSON.stringify(registerAsked)}`);
  console.log(`SEARCHED ${JSON.stringify(searched)}`);
  console.log(`FANTASTIC ${JSON.stringify((fantasticApi?.asked ?? []).map((url) => url.toString()))}`);
  await platformSettings.stop();
  await database.end();
}
process.exit(failed ? 1 : 0);
