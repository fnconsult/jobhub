// Runs the worker's `email-intake.read` job once for each Received offer email id given, with the Employer lookup
// (« Recherche chez l'employeur », ADR-0136, #1316) wired as apps/worker/src/main.ts wires it: the Job discovery
// sources as the Back Office sets them (search-sites), the shared lookup memory and the daily caps, the company
// register and the Careers sites of the Target Companies. Only the Internet is a stand-in: the invented employers'
// sites of apps/worker/src/email-intake/fixtures/employer-sites.ts, and a company register that lists no company.
//
//   tsx e2e/support/worker-employer-lookup.ts <id>…
//   E2E_CAREERS_SITES   JSON { "<company name>": "<careers site url>" }, kept for the company before the reading
//   E2E_REGISTER_DOWN   "1": the company register does not answer (a transient failure)
//   E2E_LOOKUP_CAPS     JSON { perMailbox, platform }: the daily caps (default 30 and 1000)
//   E2E_EXTRA_GREENHOUSE_JOBS  JSON [{ id, title, location }]: more jobs on the Exemple Industrie board
// Prints `FETCHED <json>` (the URLs the sites were asked), `REGISTER <json>` (the names the register was asked) and, for
// a try that fails, `READ_FAILED <id> <message>` (the runner would try again); exits 1 then.
import { createAiLayerFromEnv } from "@jobhub/ai";
import pg from "pg";
import type { CompanyRegister } from "@jobhub/web/company-register";
import { createEmployerLookups } from "@jobhub/web/email-intake/employer-lookups";
import { createEmailReadings } from "@jobhub/web/email-intake/reading";
import { workerGuardrails } from "@jobhub/web/guardrails/checks";
import { createJobOffers } from "@jobhub/web/job-offers";
import { createOfficialDomains } from "@jobhub/web/official-domains";
import { createProfiles } from "@jobhub/web/profiles";
import { secretCipherFromEnv } from "@jobhub/web/provider-secrets";
import { createSearchSites } from "@jobhub/web/search-sites";
import { companyKeyOf, createTargetCompanies } from "@jobhub/web/target-companies";
import { taskPlaybooksReader } from "@jobhub/web/task-playbooks";
import { createEmailReading } from "../../apps/worker/src/email-intake";
import { createEmployerLookup, knownCompanies } from "../../apps/worker/src/email-intake/employer-lookup";
import { employerSites, fakeWeb } from "../../apps/worker/src/email-intake/fixtures/employer-sites";
import { createEmailSourceReader } from "../../apps/worker/src/email-intake/source-reading";
import { createJobs } from "../../apps/worker/src/jobs";
import { emailSourceFetch } from "./email-source-pages";

const database = new pg.Pool({ connectionString: process.env.DATABASE_URL });
const cipher = secretCipherFromEnv(process.env);
const ai = createAiLayerFromEnv(process.env);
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
      content: `&lt;p&gt;${job.title} en CDI à ${job.location} : IFRS, consolidation.&lt;/p&gt;`,
    });
  }
  pages[BOARD] = { body: JSON.stringify(board), headers: { "content-type": "application/json" } };
}
const web = fakeWeb(pages);
const registerAsked: string[] = [];
const register: CompanyRegister = {
  async search(query) {
    registerAsked.push(query);
    if (process.env.E2E_REGISTER_DOWN === "1") throw new Error("register down");
    return { companies: [], soleTraderNamed: false };
  },
};
const targets = createTargetCompanies(database, { register });
const officialDomains = createOfficialDomains(database);
for (const [name, url] of Object.entries(JSON.parse(process.env.E2E_CAREERS_SITES ?? "{}") as Record<string, string>)) await targets.keepCareersSite(companyKeyOf({ name }), url, now);
const caps = JSON.parse(process.env.E2E_LOOKUP_CAPS ?? '{"perMailbox":30,"platform":1000}') as { perMailbox: number; platform: number };
const searchSites = createSearchSites(database);

const jobs = createJobs({
  database,
  discovery: { unavailable: "not run by e2e/support/worker-employer-lookup.ts" },
  profiles: { get: async () => null },
  jobSearches: { record: async () => {} },
  emailReading: createEmailReading({
    readings: createEmailReadings(database, { cipher: () => cipher }),
    readSource: createEmailSourceReader({ fetch: emailSourceFetch, clock: { now: () => Date.now(), sleep: async () => {} } }),
    jobOffers: createJobOffers(database),
    profiles: createProfiles(database),
    ai,
    guardrails: workerGuardrails(database, ai),
    taskPlaybooks: taskPlaybooksReader(database, process.env),
    employerLookup: createEmployerLookup({
      sources: () => searchSites.jobDiscoverySources(),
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
  await database.end();
}
process.exit(failed ? 1 : 0);
