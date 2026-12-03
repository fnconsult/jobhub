import { readFileSync } from "node:fs";
import AxeBuilder from "@axe-core/playwright";
import { expect as baseExpect, test, type Page } from "@playwright/test";
import pg from "pg";
import { signInWithMagicLink } from "./support/candidate";
import { workPaneOf } from "./support/conversation";
import { newAddress } from "./support/mailbox";

// Issue #1218 (ADR-0122): a Company Dossier is the company's, shared by every Candidate, never an Application's. Two
// Candidates, one company: the first opens « Dossier entreprise » of a Target Company in the Profile's Work Pane and
// builds it, no Application created; the second, the same company among their Target Companies, reads it built, and so
// does their Application at that employer, nothing built again and nothing counted. Older than 90 days, the dossier says
// its date and « Mettre à jour ». The company is one of this run's (a foreign one, from the web search faked by
// e2e/support/fake-company-sources.mjs), so no other spec's dossier is in the way.
// Building a dossier calls the (faked) web search: allow it more than the default 5 s when the machine is busy.
const expect = baseExpect.configure({ timeout: 15_000 });

const fr = JSON.parse(readFileSync("packages/shared/src/i18n/locales/fr.json", "utf8"));
const t = fr.targetCompanies;
const d = fr.companyDossier;
const origin = process.env.E2E_WEB_ORIGIN!;
const databaseUrl = process.env.E2E_DATABASE_URL!;
const tr = (template: string, values: Record<string, string | number>) => template.replace(/\{\{(\w+)\}\}/g, (_, key: string) => String(values[key] ?? ""));

const masterCv = {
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

async function query<T extends pg.QueryResultRow>(sql: string, values: unknown[] = []): Promise<T[]> {
  const db = new pg.Client({ connectionString: databaseUrl });
  await db.connect();
  try {
    return (await db.query<T>(sql, values)).rows;
  } finally {
    await db.end();
  }
}

/** Signs a new Candidate in with one Profile; returns its id and the Candidate's. */
async function candidateWithProfile(page: Page, label: string): Promise<{ profileId: string; candidateId: string }> {
  await signInWithMagicLink(page, newAddress(label));
  const created = await page.request.post("/api/profiles", { headers: { origin }, data: { masterCv, searchCriteria: { targetRole: "Directeur financier", locations: ["Lyon"] } } });
  expect(created.status(), await created.text()).toBe(201);
  const profileId: string = (await created.json()).id;
  const [row] = await query<{ candidate_id: string }>("SELECT candidate_id FROM profile WHERE id = $1", [profileId]);
  return { profileId, candidateId: row!.candidate_id };
}

const sectionOf = (page: Page) => page.getByRole("region", { name: t.title });
const companyOf = (page: Page, name: string) => sectionOf(page).getByRole("list", { name: t.listLabel }).getByRole("listitem").filter({ has: page.getByRole("heading", { name, exact: true }) });

/** Adds `name` to the Profile's Target Companies from its « Entreprises cibles » Section. */
async function addTargetCompany(page: Page, profileId: string, name: string) {
  await page.goto(`/profils/${profileId}/entreprises-cibles`);
  await expect(sectionOf(page)).toBeVisible();
  await page.waitForLoadState("networkidle");
  await sectionOf(page).getByLabel(t.addLabel).fill(name);
  await sectionOf(page).getByRole("button", { name: t.add, exact: true }).click();
  await expect(companyOf(page, name)).toBeVisible();
}

/** Opens the company's « Dossier entreprise » from the Section: the Profile's Work Pane, no Application. */
async function openDossier(page: Page, profileId: string, name: string) {
  await companyOf(page, name).getByRole("link", { name: t.openDossier }).click();
  await expect(page).toHaveURL(new RegExp(`/profils/${profileId}/entreprises-cibles/[0-9a-f-]{36}$`));
  const pane = workPaneOf(page, tr(t.dossierTitle, { name }));
  await expect(pane).toBeVisible();
  await page.waitForLoadState("networkidle");
  return pane.getByRole("region", { name: d.title });
}

const applicationsOf = async (candidateId: string) => Number((await query<{ n: string }>("SELECT count(*) AS n FROM application WHERE candidate_id = $1", [candidateId]))[0]!.n);
const dossiersCounted = async (candidateId: string) =>
  Number((await query<{ n: string | null }>("SELECT sum(count) AS n FROM consumption_day WHERE candidate_id = $1 AND tool = 'companyDossier'", [candidateId]))[0]!.n ?? 0);

async function expectNoAxeViolations(page: Page) {
  const axe = await new AxeBuilder({ page }).include("main").withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  expect(axe.violations.map(({ id, nodes }) => ({ id, nodes: nodes.map((node) => node.target.join(" ")) }))).toEqual([]);
}

test("two Candidates, one company: the Company Dossier is built once, read by both with no Application created, and says « Mettre à jour » past 90 days", async ({ page, browser }) => {
  const company = `Partage Robotics ${Date.now().toString(36)}`;
  const key = `name:${company.toLowerCase()}`;

  // The first Candidate: « Dossier entreprise » of a Target Company opens in the Profile's Work Pane, and builds it there.
  const first = await candidateWithProfile(page, "shared-dossier-first");
  await addTargetCompany(page, first.profileId, company);
  const dossier = await openDossier(page, first.profileId, company);
  await expect(dossier.getByText(d.targetIntro)).toBeVisible();
  await dossier.getByRole("button", { name: d.build }).click();
  await expect(dossier.getByText(d.reliability.less_reliable)).toBeVisible();
  await expect(dossier.getByText(d.shared)).toBeVisible();
  // Fresh: nothing to update; never the form naming an employer, which is an Application's.
  await expect(dossier.getByRole("button", { name: d.rebuild })).toHaveCount(0);
  await expect(dossier.getByText(d.wrongEmployer)).toHaveCount(0);
  expect(await applicationsOf(first.candidateId)).toBe(0);
  expect(await dossiersCounted(first.candidateId)).toBe(1);
  await expectNoAxeViolations(page);
  const [built] = await query<{ built_at: Date }>("SELECT built_at FROM company_dossier_shared WHERE company_key = $1", [key]);
  expect(built).toBeDefined();

  // The second Candidate, the same company among their Target Companies: the dossier is there, built, nothing launched.
  const context = await browser.newContext({ baseURL: origin, locale: "en-US" });
  const second = await context.newPage();
  const other = await candidateWithProfile(second, "shared-dossier-second");
  await addTargetCompany(second, other.profileId, company);
  const theirs = await openDossier(second, other.profileId, company);
  await expect(theirs.getByText(d.reliability.less_reliable)).toBeVisible();
  await expect(theirs.getByRole("button", { name: d.build })).toHaveCount(0);
  await expectNoAxeViolations(second);

  // …and so does their Application at that employer: « Constituer » reads it, building nothing.
  const offer = await second.request.post("/api/job-offers", { headers: { origin }, data: { title: "DAF H/F", content: `(réf. ${Date.now()}) Poste de DAF.`, employer: company, location: "Lyon" } });
  expect(offer.status(), await offer.text()).toBe(200);
  const application = await second.request.post("/api/applications", { headers: { origin }, data: { jobOfferId: (await offer.json()).id, profileId: other.profileId } });
  expect(application.ok(), await application.text()).toBe(true);
  await second.goto(`/candidatures/${(await application.json()).id}/dossier`);
  await second.waitForLoadState("networkidle");
  const onApplication = second.getByRole("region", { name: d.title });
  await onApplication.getByRole("button", { name: d.build }).click();
  await expect(onApplication.getByText(d.reliability.less_reliable)).toBeVisible();
  const kept = await query<{ built_at: Date }>("SELECT built_at FROM company_dossier_shared WHERE company_key = $1", [key]);
  expect(kept).toEqual([{ built_at: built!.built_at }]);
  expect(await dossiersCounted(other.candidateId)).toBe(0);

  // Older than 90 days: its date, and « Mettre à jour ».
  await query("UPDATE company_dossier_shared SET built_at = built_at - interval '91 days' WHERE company_key = $1", [key]);
  await second.goto(`/profils/${other.profileId}/entreprises-cibles`);
  const outdated = await openDossier(second, other.profileId, company);
  await expect(outdated.getByText(/^Ce dossier date du .+, il y a plus de 90 jours/)).toBeVisible();
  await expect(outdated.getByRole("button", { name: d.rebuild })).toBeVisible();
  await expectNoAxeViolations(second);
  await context.close();
});

test("« Recherche en cours » shows the dossier once built, with no reload (#1221 review)", async ({ page }) => {
  const company = `Attente Robotics ${Date.now().toString(36)}`;
  const key = `name:${company.toLowerCase()}`;
  const { profileId } = await candidateWithProfile(page, "shared-dossier-waiting");
  await addTargetCompany(page, profileId, company);
  // Another Candidate's build of it is running.
  await query("INSERT INTO company_dossier_build (company_key, started_at) VALUES ($1, now())", [key]);

  const dossier = await openDossier(page, profileId, company);
  await expect(dossier.getByRole("status")).toHaveText(d.building);
  await expect(dossier.getByRole("button", { name: d.build })).toHaveCount(0);
  await expectNoAxeViolations(page);
  let reloaded = false;
  page.on("load", () => (reloaded = true));

  // That build ends: its dossier is kept, and the pane shows it by itself.
  const dossierJson = { source: "web", reliability: "less_reliable", employer: company, builtAt: new Date().toISOString(), country: "France", sources: [], suggestedContactRoles: ["hr_director"], news: [], newsSearched: true };
  await query("INSERT INTO company (company_key, name) VALUES ($1, $2) ON CONFLICT DO NOTHING", [key, company]);
  await query("INSERT INTO company_dossier_shared (company_key, dossier, built_at) VALUES ($1, $2, now())", [key, JSON.stringify(dossierJson)]);
  await query("DELETE FROM company_dossier_build WHERE company_key = $1", [key]);

  await expect(dossier.getByText(d.reliability.less_reliable)).toBeVisible({ timeout: 20_000 });
  await expect(dossier.getByRole("status")).toHaveCount(0);
  expect(reloaded).toBe(false);
});
