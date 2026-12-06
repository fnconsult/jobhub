import { spawn, type ChildProcess } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import AxeBuilder from "@axe-core/playwright";
import { expect as baseExpect, test, type Page } from "@playwright/test";
import pg from "pg";
import { signInWithMagicLink } from "./support/candidate";
import { newAddress } from "./support/mailbox";

// Issue #1214: « Rechercher des entreprises » on a Profile's « Entreprises cibles ». The real worker (apps/worker,
// `tsx src/main.ts`) runs the search the page queues on the same database: La Bonne Boite for the Profile's Domains (the
// ROME jobs of each, from the reference data), the company register for its Sectors, each place of its Search Criteria
// asked. La Bonne Boite, France Travail's token endpoint, the register and geo.api.gouv.fr are
// e2e/support/fake-target-company-search.mjs; France Travail's ROME open data is e2e/support/fake-reference-data.mjs.
// At most 20 new companies, La Bonne Boite's first, none twice, each marked « Trouvée par votre recherche »; one search
// an hour per Profile; no Plan Quota used. A Profile without Sectors, Subsectors nor Domains is asked for them first.
const expect = baseExpect.configure({ timeout: 20_000 });

const fr = JSON.parse(readFileSync("packages/shared/src/i18n/locales/fr.json", "utf8"));
const t = fr.targetCompanies;
const origin = process.env.E2E_WEB_ORIGIN!;
const databaseUrl = process.env.E2E_DATABASE_URL!;
const tag = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const workDir = path.join(os.tmpdir(), `jobhub-e2e-target-company-search-${tag}`);
const requestLog = path.join(workDir, "requests.jsonl");
/** This run's SIRENs start here, so its companies are its own in the suite's database. */
const sirenBase = 100_000_000 + ((Date.now() * 7) % 700_000_000);

const masterCv = {
  fullName: "Bérénice Castafiore",
  headline: "Directrice financière",
  email: "berenice.castafiore@example.fr",
  phone: "",
  location: "Lyon",
  summary: "",
  experience: [],
  education: [],
  skills: ["Consolidation"],
  languages: [],
};

test.use({ baseURL: origin });

type LoggedRequest = { url: string; method: string; body: string };
const requests = (): LoggedRequest[] =>
  existsSync(requestLog) ? readFileSync(requestLog, "utf8").trim().split("\n").filter(Boolean).map((line) => JSON.parse(line)) : [];

async function query<T extends pg.QueryResultRow>(sql: string, params: unknown[] = []): Promise<T[]> {
  const client = new pg.Client({ connectionString: databaseUrl });
  await client.connect();
  try {
    return (await client.query<T>(sql, params)).rows;
  } finally {
    await client.end();
  }
}

/** Signs a new Candidate in with one Profile (Directeur financier, Lyon) of these Search Criteria; returns its id. */
async function candidateWithProfile(page: Page, label: string, criteria: Record<string, unknown>): Promise<string> {
  await signInWithMagicLink(page, newAddress(label));
  const created = await page.request.post("/api/profiles", { headers: { origin }, data: { masterCv, searchCriteria: { targetRole: "Directeur financier", locations: ["Lyon"], ...criteria } } });
  expect(created.status(), await created.text()).toBe(201);
  return (await created.json()).id;
}

const sectionOf = (page: Page) => page.getByRole("region", { name: t.title });
const companiesOf = (page: Page) => sectionOf(page).getByRole("list", { name: t.listLabel });
const companyOf = (page: Page, name: string) => companiesOf(page).getByRole("listitem").filter({ has: page.getByRole("heading", { name, exact: true }) });
const searchButton = (page: Page) => sectionOf(page).getByRole("button", { name: t.search.button, exact: true });
const tr = (template: string, values: Record<string, string | number>) => template.replace(/\{\{(\w+)\}\}/g, (_, key: string) => String(values[key] ?? ""));

async function openSection(page: Page, profileId: string) {
  await page.goto(`/profils/${profileId}/entreprises-cibles`);
  await expect(sectionOf(page)).toBeVisible();
  await page.waitForLoadState("networkidle");
}

/** What the Candidate's Plan Quotas and Consumption hold: a search changes neither. */
async function quotaAndConsumption(profileId: string) {
  const [quota, consumption] = await Promise.all([
    query("SELECT q.* FROM quota_usage q JOIN profile p ON p.candidate_id = q.candidate_id WHERE p.id = $1 ORDER BY 1, 2", [profileId]),
    query("SELECT c.* FROM consumption_day c JOIN profile p ON p.candidate_id = c.candidate_id WHERE p.id = $1 ORDER BY 1, 2, 3", [profileId]),
  ]);
  return JSON.stringify({ quota, consumption });
}

let worker: ChildProcess | undefined;
let workerOutput = "";

test.describe("« Rechercher des entreprises » (#1214)", () => {
  test.describe.configure({ mode: "serial", timeout: 180_000 });

  test.beforeAll(async () => {
    test.setTimeout(120_000);
    mkdirSync(workDir, { recursive: true });
    worker = spawn(path.resolve("node_modules/.bin/tsx"), ["src/main.ts"], {
      cwd: path.resolve("apps/worker"),
      env: {
        ...process.env,
        NODE_ENV: "development",
        DATABASE_URL: databaseUrl,
        FRANCE_TRAVAIL_CLIENT_ID: "e2e-tcs-client-id",
        FRANCE_TRAVAIL_CLIENT_SECRET: "e2e-tcs-client-secret",
        E2E_TCS_TAG: tag,
        E2E_TCS_LOG: requestLog,
        E2E_TCS_SIREN_BASE: String(sirenBase),
        NODE_OPTIONS: [`--import=${path.resolve("e2e/support/fake-reference-data.mjs")}`, `--import=${path.resolve("e2e/support/fake-target-company-search.mjs")}`].join(" "),
      },
      stdio: ["ignore", "pipe", "pipe"],
    });
    for (const stream of [worker.stdout!, worker.stderr!]) stream.on("data", (chunk) => (workerOutput += chunk));
    await expect.poll(() => workerOutput, { timeout: 60_000 }).toMatch(/\[worker\] running \d+ job\(s\)/);
  });

  test.afterAll(async () => {
    if (worker && worker.exitCode === null) {
      const exited = new Promise((resolve) => worker!.once("exit", resolve));
      worker.kill("SIGTERM");
      await Promise.race([exited, new Promise((resolve) => setTimeout(resolve, 10_000))]);
      if (worker.exitCode === null) worker.kill("SIGKILL");
    }
    if (!process.env.E2E_KEEP) rmSync(workDir, { recursive: true, force: true });
  });

  test("adds at most 20 companies, none twice, ahead of the register's La Bonne Boite's, marked « Trouvée par votre recherche », using no Plan Quota", async ({ page }) => {
    const profileId = await candidateWithProfile(page, "target-company-search", { sectors: ["C"], subsectors: ["29"], domains: ["M13"] });
    // La Bonne Boite gave its 2nd company to this Profile already, in a Job Search: not added twice.
    await query(
      `INSERT INTO target_company (profile_id, candidate_id, company_key, name, origin, hiring_score) SELECT id, candidate_id, $2, $3, 'la_bonne_boite', 98 FROM profile WHERE id = $1`,
      [profileId, `siren:${sirenBase + 2}`, `LBB 2 ${tag}`],
    );
    const before = await quotaAndConsumption(profileId);
    await openSection(page, profileId);

    await searchButton(page).click();

    await expect(sectionOf(page).getByText(tr(t.search.added_other, { count: 20 }), { exact: true })).toBeVisible({ timeout: 60_000 });
    // The list is read again right after the outcome is said.
    await expect(companiesOf(page).getByRole("heading")).toHaveCount(21);
    const names = await companiesOf(page).locator(".row-title .ds-entity-name__text").allTextContents();
    expect(names, workerOutput).toHaveLength(21);
    expect(new Set(names).size).toBe(21);
    // La Bonne Boite's first, by hiring potential (the one a Job Search gave among them), then the register's.
    expect(names.slice(0, 11)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map((n) => `LBB ${n} ${tag}`));
    expect(names.slice(11).every((name) => name.startsWith("REG "))).toBe(true);
    const found = companyOf(page, `LBB 1 ${tag}`);
    await expect(found.getByText(t.found, { exact: true })).toBeVisible();
    await expect(found.getByText(t.foundSource.la_bonne_boite, { exact: true })).toBeVisible();
    // Given by both sources: once, with La Bonne Boite's hiring potential.
    await expect(found.getByText(tr(t.hiringScore, { score: 99 }), { exact: true })).toBeVisible();
    const fromRegister = companyOf(page, `REG 1 ${tag}`);
    await expect(fromRegister.getByText(t.foundSource.register, { exact: true })).toBeVisible();
    await expect(fromRegister.getByText(tr(fr.companyDossier.headcountRange, { min: 1000, max: 1999 }), { exact: true })).toBeVisible();
    await expect(companyOf(page, `LBB 2 ${tag}`).getByText(t.found, { exact: true })).toHaveCount(0);

    // Only codes and a place left: La Bonne Boite asked for the Domain's ROME jobs around Lyon, the register for the
    // Subsector in the Rhône, no name.
    const searches = requests().filter((request) => request.url.startsWith("https://api.francetravail.io/partenaire/labonneboite/v2/recherche"));
    expect(searches.map((request) => Object.fromEntries(new URL(request.url).searchParams))).toEqual([{ rome: "M1301", citycode: "69123", distance: "30", page_size: "20" }]);
    const byActivity = requests().filter((request) => request.url.startsWith("https://recherche-entreprises.api.gouv.fr/search") && !new URL(request.url).searchParams.has("q"));
    expect(byActivity.map((request) => Object.fromEntries(new URL(request.url).searchParams))).toEqual([
      { activite_principale: "29", departement: "69", etat_administratif: "A", tranche_effectif_salarie: "11,12,21,22,31,32,41,42,51,52,53", per_page: "25" },
    ]);
    expect(JSON.stringify(requests())).not.toMatch(/Castafiore|Bérénice/);
    // The register's people are neither read nor kept.
    expect(JSON.stringify(await query("SELECT * FROM target_company WHERE profile_id = $1", [profileId]))).not.toMatch(/PERSONNE|PRIVEE/);
    expect(await quotaAndConsumption(profileId)).toBe(before);

    const axe = await new AxeBuilder({ page }).include("main").withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
    expect(axe.violations.map(({ id, nodes }) => ({ id, nodes: nodes.map((node) => node.target.join(" ")) }))).toEqual([]);

    // One search an hour per Profile.
    await page.reload();
    await searchButton(page).click();
    await expect(sectionOf(page).getByRole("alert")).toHaveText(t.search.tooSoon);

    // In the Data export, in the same form, with their origin.
    const exported = await page.request.get("/api/account/export");
    expect(exported.status()).toBe(200);
    const profile = (await exported.json()).profiles.find((each: { id: string }) => each.id === profileId);
    const inExport = profile.targetCompanies.filter((company: { origin: string }) => company.origin === "search");
    expect(inExport).toHaveLength(20);
    expect(Object.keys(inExport[0]).sort()).toEqual(["activity", "addedAt", "city", "companyDossier", "headcount", "hiringScore", "lastVisitedAt", "name", "notACompanyAt", "origin", "searchSource", "setAsideAt"]);
    // Each with the source that gave it, as the privacy register says.
    expect(new Set(inExport.map((company: { searchSource: string }) => company.searchSource))).toEqual(new Set(["la_bonne_boite", "register"]));
    expect(profile.targetCompanySearch).toMatchObject({ status: "done", added: 20 });
  });

  test("asks for the Sectors, Subsectors or Domains when the Profile has none, saves them in its Search Criteria, then searches", async ({ page }) => {
    const profileId = await candidateWithProfile(page, "target-company-search-criteria", {});
    await openSection(page, profileId);

    await searchButton(page).click();

    const drawer = page.getByRole("dialog", { name: t.search.criteriaTitle });
    await expect(drawer).toBeVisible();
    await drawer.getByRole("combobox", { name: fr.cvReview.industryInputs.domains }).click();
    await drawer.getByRole("option", { name: "Direction d'entreprise" }).click();
    const axe = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
    expect(axe.violations.map(({ id, nodes }) => ({ id, nodes: nodes.map((node) => node.target.join(" ")) }))).toEqual([]);
    await drawer.getByRole("button", { name: t.search.criteriaSubmit }).click();

    await expect(drawer).toBeHidden();
    const [saved] = await query<{ sectors: string[]; subsectors: string[]; domains: string[] }>("SELECT sectors, subsectors, domains FROM profile WHERE id = $1", [profileId]);
    expect(saved).toEqual({ sectors: [], subsectors: [], domains: ["M13"] });
    // Domains alone: La Bonne Boite's 15, none from the register.
    await expect(sectionOf(page).getByText(tr(t.search.added_other, { count: 15 }), { exact: true })).toBeVisible({ timeout: 60_000 });
    await expect(companiesOf(page).getByRole("heading")).toHaveCount(15);
  });

  test("runs one search at a time: while one is running, the button is off and a second start is refused", async ({ page }) => {
    const profileId = await candidateWithProfile(page, "target-company-search-one-at-a-time", { sectors: ["C"], domains: ["M13"] });
    await query("INSERT INTO target_company_search (profile_id, status, requested_at) VALUES ($1, 'running', now())", [profileId]);
    const before = requests().length;

    await openSection(page, profileId);

    await expect(sectionOf(page).getByRole("button", { name: t.search.running, exact: true })).toBeDisabled();
    await expect(sectionOf(page).locator("#target-companies-search-said")).toHaveText(t.search.running);
    const second = await page.request.post(`/api/profiles/${profileId}/target-companies/search`, { headers: { origin }, data: {} });
    expect(second.status()).toBe(409);
    expect(await second.json()).toMatchObject({ error: "running" });
    expect(requests().length).toBe(before);
    expect(await query("SELECT 1 FROM target_company WHERE profile_id = $1", [profileId])).toHaveLength(0);
  });
});
