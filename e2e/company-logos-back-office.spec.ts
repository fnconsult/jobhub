import { readFileSync } from "node:fs";
import { expect, test, type Browser, type Locator, type Page } from "@playwright/test";
import pg from "pg";
import sharp from "sharp";
import AxeBuilder from "./support/axe";
import { setUpTwoStepVerificationIfAsked, signInWithMagicLink } from "./support/candidate";
import { newAddress } from "./support/mailbox";

// Issue #1264 (ADR-0126 point 4): an Administrator corrects a company's Official domain in Activité › Entreprises.
// Fixtures: invented companies on reserved domains (RFC 2606), each known by its name, its domain given by a job board's
// feed (as Job discovery leaves it) and its logo kept in `entity_logo` (as the worker's fetch leaves it). Correcting the
// domain queues its logo's fetch and the Back Office Audit records it (« Logos des entreprises »); « Aucun logo » makes
// the Candidate's Boîte de réception show the company's Monogram. Super-admins and Support correct; Technique cannot.
const fr = JSON.parse(readFileSync("packages/shared/src/i18n/locales/fr.json", "utf8"));
const admin = fr.admin;
const companies = admin.companies;
const origin = process.env.E2E_WEB_ORIGIN!;
// Its own permanent super-admin (playwright.config.ts): two sign-ins of one address at once can pick up each other's link.
const SUPER_ADMIN = "company-logos-office@e2e.jobbbox.test";

const tag = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
/** A company with a fixture's name, its feed's domain and a logo kept for it. */
const company = (label: string) => ({ name: `Atelier ${label} ${tag}`, key: `name:atelier ${label} ${tag}`, domain: `atelier-${label}-${tag}.test` });
const CORRECTED = company("corrige");
const NO_LOGO = company("sanslogo");
const SUPPORTED = company("support");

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

const database = new pg.Pool({ connectionString: process.env.E2E_DATABASE_URL, max: 2 });
test.afterAll(async () => {
  await database.end();
});
test.describe.configure({ mode: "serial", timeout: 180_000 });

/** A logo kept for `domain` in the logo store, as the worker's fetch leaves it. */
async function keepLogo(domain: string) {
  const png = (side: number) => sharp({ create: { width: side, height: side, channels: 4, background: { r: 40, g: 90, b: 200, alpha: 1 } } }).png().toBuffer();
  const [png64, png128] = await Promise.all([png(64), png(128)]);
  await database.query(
    `INSERT INTO entity_logo (domain, status, png_64, png_128, source_url, fetched_at) VALUES ($1, 'ok', $2, $3, $4, now())
     ON CONFLICT (domain) DO UPDATE SET status = 'ok', png_64 = EXCLUDED.png_64, png_128 = EXCLUDED.png_128, fetched_at = now(), requested_at = NULL`,
    [domain, png64, png128, `https://${domain}/apple-touch-icon.png`],
  );
}

/** The company as Job discovery leaves it: known by its name, its feed's domain, its logo kept. */
async function knownCompany(fixture: ReturnType<typeof company>) {
  await database.query(
    `INSERT INTO company (company_key, name, domain, domain_source, updated_at) VALUES ($1, $2, $3, 'feed', now())
     ON CONFLICT (company_key) DO UPDATE SET name = EXCLUDED.name, domain = EXCLUDED.domain, domain_source = 'feed'`,
    [fixture.key, fixture.name, fixture.domain],
  );
  await keepLogo(fixture.domain);
}

/** A signed-in page of its own (cookies apart), as for another person on another computer. */
async function personPage(browser: Browser, email: string): Promise<Page> {
  const context = await browser.newContext({ baseURL: origin, locale: "fr-FR" });
  const page = await context.newPage();
  await signInWithMagicLink(page, email);
  return page;
}

/** A signed-in Administrator holding only `role`. */
async function holding(browser: Browser, role: string): Promise<Page> {
  const email = newAddress(`company-logos-${role}`);
  const page = await personPage(browser, email);
  await database.query("INSERT INTO administrator_role (candidate_id, role) SELECT id, $2 FROM candidate WHERE lower(email) = lower($1)", [email, role]);
  await page.goto("/admin");
  await setUpTwoStepVerificationIfAsked(page);
  return page;
}

/** The company's sheet, opened from Activité › Entreprises searched by its name. */
async function openSheet(office: Page, fixture: ReturnType<typeof company>) {
  await office.goto("/admin/activite/entreprises");
  await expect(office.getByRole("navigation", { name: admin.activity.tabsLabel }).getByRole("link", { name: admin.activity.tabs.companies })).toHaveAttribute("aria-current", "page");
  const search = office.getByRole("form", { name: companies.filter });
  await search.getByLabel(companies.name).fill(fixture.name);
  await search.getByRole("button", { name: companies.apply }).click();
  const row = office.getByTestId("companies").locator("tbody tr");
  await expect(row).toHaveCount(1);
  await expect(row).toContainText(fixture.domain);
  await expect(row).toContainText(companies.sources.feed);
  await expectNoAxeViolations(office);
  await row.getByRole("link", { name: fixture.name }).click();
  await expect(office.getByRole("heading", { name: fixture.name })).toBeVisible();
}

/** No WCAG 2.1 AA violation in the page's main content. */
async function expectNoAxeViolations(page: Page) {
  const results = await new AxeBuilder({ page }).include("main").withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  expect(results.violations.map(({ id, nodes }) => ({ id, nodes: nodes.map((node) => node.target.join(" ")) }))).toEqual([]);
}

/** `logo` shows the logo Jobbbox serves for `domain`, loaded. */
async function expectLogo(logo: Locator, domain: string, size: string) {
  await logo.scrollIntoViewIfNeeded();
  await expect(logo).toHaveAttribute("data-size", size);
  const img = logo.locator("img");
  await expect(img).toHaveAttribute("src", `/logos/d/${domain}.png?s=64`);
  await expect.poll(() => img.evaluate((element: HTMLImageElement) => (element.complete ? element.naturalWidth : 0))).toBeGreaterThan(0);
}

/** `logo` shows its Monogram: no image. */
async function expectMonogram(logo: Locator, size: string) {
  await expect(logo).toHaveAttribute("data-size", size);
  await expect(logo).toHaveAttribute("data-monogram", /^monogram[1-8]$/);
  await expect(logo.locator("img")).toHaveCount(0);
}

test.describe("An Administrator corrects a company's Official domain (#1264, ADR-0126 point 4)", () => {
  test.beforeAll(async () => {
    for (const fixture of [CORRECTED, NO_LOGO, SUPPORTED]) await knownCompany(fixture);
  });

  test("« Modifier le domaine » keeps it from the Administrator, queues its logo's fetch, and the Back Office Audit records it", async ({ browser }) => {
    const office = await personPage(browser, SUPER_ADMIN);
    await openSheet(office, CORRECTED);

    // The domain, its source and its current logo, large.
    await expect(office.getByTestId("company-domain")).toHaveText(CORRECTED.domain);
    await expect(office.getByTestId("company-source")).toHaveText(companies.sources.feed);
    await expectLogo(office.getByTestId("company-logo").locator(".ds-entity-logo"), CORRECTED.domain, "lg");
    await expect(office.getByTestId("company-logo")).toContainText(companies.logoStatuses.ok);
    await expectNoAxeViolations(office);

    const corrected = `groupe-${tag}.test`;
    await office.getByLabel(companies.domain, { exact: true }).fill(`https://www.${corrected}/fr`);
    await office.getByRole("button", { name: companies.save }).click();

    await expect(office.locator(".activite").getByRole("status")).toHaveText(companies.saved);
    await expect(office.getByTestId("company-domain")).toHaveText(corrected);
    await expect(office.getByTestId("company-source")).toHaveText(companies.sources.admin);
    await expect(office.getByTestId("company-logo")).toContainText(companies.logoStatuses.pending);
    // Kept with its source; its logo's fetch claimed in the logo store and queued for the worker.
    const kept = await database.query("SELECT domain, domain_source FROM company WHERE company_key = $1", [CORRECTED.key]);
    expect(kept.rows[0]).toEqual({ domain: corrected, domain_source: "admin" });
    const claimed = await database.query("SELECT status FROM entity_logo WHERE domain = $1", [corrected]);
    expect(claimed.rows[0]?.status).toBe("pending");

    // A job board's domain is refused, and changes nothing.
    await office.getByLabel(companies.domain, { exact: true }).fill("https://jobs.lever.co/atelier");
    await office.getByRole("button", { name: companies.save }).click();
    await expect(office.locator(".activite").getByRole("alert")).toHaveText(companies.invalid);
    await expect(office.getByTestId("company-domain")).toHaveText(corrected);

    // « Récupérer à nouveau » while its fetch is queued: said so.
    await office.getByRole("button", { name: companies.refetch }).click();
    await expect(office.locator(".activite").getByRole("status")).toHaveText(companies.refetchNotDue);

    // The Back Office Audit, section « Logos des entreprises »: who, the company, the domain and source before and after.
    await office.goto("/admin/activite/actions?section=company_logos");
    const entry = office.getByRole("row").filter({ hasText: CORRECTED.key });
    await expect(entry).toHaveCount(1);
    await expect(entry).toContainText(admin.journal.sections.company_logos);
    await expect(entry).toContainText(admin.journal.actions.updated);
    await expect(entry).toContainText(SUPER_ADMIN);
    await expect(entry).toContainText(CORRECTED.domain);
    await expect(entry).toContainText(corrected);
    await office.context().close();
  });

  test("« Aucun logo » makes the Candidate's Boîte de réception show the company's Monogram", async ({ browser }) => {
    // The Candidate's Offer box holds a Job Offer at the company: its logo shows.
    const candidate = await personPage(browser, newAddress("company-logos-candidate"));
    const candidateId = (await (await candidate.request.get("/api/auth/get-session")).json()).user.id as string;
    const profile = await candidate.request.post("/api/profiles", { headers: { origin }, data: { masterCv, searchCriteria: { targetRole: "DAF", locations: ["Lyon"], contractTypes: ["cdi"] } } });
    expect(profile.status(), await profile.text()).toBe(201);
    const title = "Directrice administrative et financière H/F";
    const offer = await candidate.request.post("/api/job-offers", { headers: { origin }, data: { title, content: `(réf. ${tag}) ${title} chez ${NO_LOGO.name}.`, employer: NO_LOGO.name, location: "Lyon" } });
    expect(offer.status(), await offer.text()).toBe(200);
    await database.query(
      `INSERT INTO offer_box_entry (candidate_id, job_offer_id, profile_id, first_arrival_at, arrival_sources)
       VALUES ($1, $2, $3, now(), '{"job_offer_link":"2026-01-01T00:00:00.000Z"}'::jsonb) ON CONFLICT DO NOTHING`,
      [candidateId, (await offer.json()).id, (await profile.json()).id],
    );
    const entryLogo = () => candidate.locator("li.offer-box-entry", { hasText: NO_LOGO.name }).locator(".offer-box-facts .ds-entity-logo");
    await candidate.goto("/recherches");
    await expectLogo(entryLogo(), NO_LOGO.domain, "sm");

    // A super-admin chooses « Aucun logo ».
    const office = await personPage(browser, SUPER_ADMIN);
    await openSheet(office, NO_LOGO);
    await office.getByRole("button", { name: companies.noLogo }).click();
    await expect(office.locator(".activite").getByRole("status")).toHaveText(companies.noLogoSaved);
    await expect(office.getByTestId("company-source")).toHaveText(companies.sources.admin);
    await expect(office.getByTestId("company-logo")).toContainText(companies.noLogoChosen);
    await expectMonogram(office.getByTestId("company-logo").locator(".ds-entity-logo"), "lg");
    await office.goto("/admin/activite/actions?section=company_logos");
    await expect(office.getByRole("row").filter({ hasText: NO_LOGO.key })).toContainText(admin.journal.actions.updated);
    await office.context().close();

    // The Candidate's Boîte de réception: its Monogram, the logo still kept for its domain no longer read.
    await candidate.goto("/recherches");
    await expectMonogram(entryLogo(), "sm");
    await candidate.context().close();
  });

  test("Support corrects a company's logo too; Technique, which reads Activité, does not see Entreprises", async ({ browser }) => {
    const support = await holding(browser, "support");
    await openSheet(support, SUPPORTED);
    await support.getByRole("button", { name: companies.refetch }).click();
    await expect(support.locator(".activite").getByRole("status")).toHaveText(companies.refetchQueued);
    const claimed = await database.query("SELECT status FROM entity_logo WHERE domain = $1", [SUPPORTED.domain]);
    expect(claimed.rows[0]?.status).toBe("pending");
    await support.context().close();

    const technique = await holding(browser, "platform-manager");
    await technique.goto("/admin/activite/recherches");
    await expect(technique.getByRole("navigation", { name: admin.activity.tabsLabel }).getByRole("link", { name: admin.activity.tabs.companies })).toHaveCount(0);
    const denied = await technique.goto("/admin/activite/entreprises");
    expect(denied?.status()).toBe(404);
    await technique.context().close();
  });
});
