import { readFileSync } from "node:fs";
import AxeBuilder from "@axe-core/playwright";
import { expect as baseExpect, test, type Locator, type Page } from "@playwright/test";
import pg from "pg";
import sharp from "sharp";
import { signInWithMagicLink } from "./support/candidate";
import { workPaneOf } from "./support/conversation";
import { newAddress } from "./support/mailbox";

// Issue #1266 (ADR-0126 point 9.3): each Target Company's Entity Logo beside its name on « Entreprises cibles », and
// the company's logo heading its Company Dossier and the titles of its dossier and contacts in the Work Pane, as seen
// from the browser. Fixtures: a company with an Official domain (an Administrator's, written in `company`) whose logo is
// kept in `entity_logo`, as the worker's fetch leaves it; a company with none, shown with its Monogram until its
// dossier is built: the web search faked by e2e/support/fake-company-sources.mjs gives « Enseigne Logo » a dossier
// whose website, enseigne-logo.example, becomes its Official domain, its logo kept here as the worker's fetch leaves it. Every request the browser makes goes to Jobbbox's own origin, never to a third party (ADR-0126 point 2).
// Building a dossier calls the (faked) web search: allow it more than the default 5 s when the machine is busy.
const expect = baseExpect.configure({ timeout: 15_000 });

const fr = JSON.parse(readFileSync("packages/shared/src/i18n/locales/fr.json", "utf8"));
const t = fr.targetCompanies;
const d = fr.companyDossier;
const origin = process.env.E2E_WEB_ORIGIN!;
const tag = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const KNOWN = { name: `Atelier Exemple ${tag}`, domain: `atelier-${tag}.test` };
const BUILT = { name: `Enseigne Logo ${tag}`, domain: "enseigne-logo.example" };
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

const database = new pg.Pool({ connectionString: process.env.E2E_DATABASE_URL, max: 2 });
test.afterAll(async () => {
  await database.end();
});
test.describe.configure({ timeout: 120_000 });

/** A logo kept for `domain` in the logo store, as the worker's fetch leaves it. */
async function keepLogo(domain: string) {
  const png = (side: number) => sharp({ create: { width: side, height: side, channels: 4, background: { r: 200, g: 90, b: 40, alpha: 1 } } }).png().toBuffer();
  const [png64, png128] = await Promise.all([png(64), png(128)]);
  await database.query(
    `INSERT INTO entity_logo (domain, status, png_64, png_128, source_url, fetched_at) VALUES ($1, 'ok', $2, $3, $4, now())
     ON CONFLICT (domain) DO UPDATE SET status = 'ok', png_64 = EXCLUDED.png_64, png_128 = EXCLUDED.png_128, fetched_at = now()`,
    [domain, png64, png128, `https://${domain}/apple-touch-icon.png`],
  );
}

/** The company named `name` given `domain` as its Official domain by an Administrator. */
async function companyDomain(name: string, domain: string) {
  const key = `name:${name.toLowerCase()}`;
  await database.query(
    `INSERT INTO company (company_key, name, domain, domain_source) VALUES ($1, $2, $3, 'admin')
     ON CONFLICT (company_key) DO UPDATE SET domain = EXCLUDED.domain, domain_source = 'admin'`,
    [key, name, domain],
  );
}

async function signedIn(page: Page) {
  await signInWithMagicLink(page, newAddress("target-company-logos"));
  const profile = await page.request.post("/api/profiles", { headers: { origin }, data: { masterCv, searchCriteria: { targetRole: "DAF", locations: ["Lyon"] } } });
  expect(profile.status(), await profile.text()).toBe(201);
  return (await profile.json()).id as string;
}

async function addTargetCompany(page: Page, profileId: string, name: string) {
  const added = await page.request.post(`/api/profiles/${profileId}/target-companies`, { headers: { origin }, data: { name } });
  expect(added.ok(), await added.text()).toBe(true);
}

/** Every address the page's browser asks for, from now on. */
function requestsOf(page: Page): string[] {
  const urls: string[] = [];
  page.on("request", (request) => urls.push(request.url()));
  return urls;
}

/** The addresses that leave Jobbbox's origin: none. */
const offOrigin = (urls: readonly string[]) => urls.filter((url) => !/^(data|blob|about):/.test(url) && new URL(url).origin !== origin);

/** `logo` shows the company's logo: Jobbbox's address for its domain, loaded. */
async function expectLogo(logo: Locator, domain: string, size: string) {
  await logo.scrollIntoViewIfNeeded();
  await expect(logo).toHaveAttribute("data-size", size);
  await expect(logo).toHaveAttribute("aria-hidden", "true");
  const img = logo.locator("img");
  await expect(img).toHaveAttribute("src", `/logos/d/${domain}.png?s=64`);
  await expect(img).toHaveAttribute("alt", "");
  await expect.poll(() => img.evaluate((element: HTMLImageElement) => (element.complete ? element.naturalWidth : 0))).toBeGreaterThan(0);
}

/** `logo` shows the company's Monogram: no image. */
async function expectMonogram(logo: Locator, size: string) {
  await expect(logo).toHaveAttribute("data-size", size);
  await expect(logo).toHaveAttribute("data-monogram", /^monogram[1-8]$/);
  await expect(logo.locator("img")).toHaveCount(0);
}

async function expectNoAxeViolations(page: Page) {
  const axe = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  expect(axe.violations.map(({ id, nodes }) => ({ id, nodes: nodes.map((node) => node.target.join(" ")) }))).toEqual([]);
}

test.describe("Each Target Company's logo beside its name (#1266, ADR-0126)", () => {
  test("shows the logo Jobbbox serves for a company's domain, else its Monogram until its Company Dossier gives it one, never asking another site", async ({ page }) => {
    await keepLogo(KNOWN.domain);
    await companyDomain(KNOWN.name, KNOWN.domain);
    const profileId = await signedIn(page);
    await addTargetCompany(page, profileId, KNOWN.name);
    await addTargetCompany(page, profileId, BUILT.name);
    const urls = requestsOf(page);

    // « Entreprises cibles »: each company's line, its logo small before its name, which is all its heading says.
    await page.goto(`/profils/${profileId}/entreprises-cibles`);
    const section = page.getByRole("region", { name: t.title });
    const title = (name: string) => section.getByRole("list", { name: t.listLabel }).getByRole("heading", { name, exact: true });
    await expectLogo(title(KNOWN.name).locator(".ds-entity-logo"), KNOWN.domain, "sm");
    await expectMonogram(title(BUILT.name).locator(".ds-entity-logo"), "sm");
    await page.waitForLoadState("networkidle");
    await expectNoAxeViolations(page);

    // Its dossier, in the Work Pane: the title headed by the company's logo, large; the dossier, before it is built, none.
    await page.goto(`/profils/${profileId}/entreprises-cibles`);
    const row = (name: string) => section.getByRole("list", { name: t.listLabel }).getByRole("listitem").filter({ has: page.getByRole("heading", { name, exact: true }) });
    await row(KNOWN.name).getByRole("link", { name: t.openDossier }).click();
    const knownPane = workPaneOf(page, tr(t.dossierTitle, { name: KNOWN.name }));
    await expectLogo(knownPane.getByRole("heading", { level: 2, name: tr(t.dossierTitle, { name: KNOWN.name }) }).locator(".ds-entity-logo"), KNOWN.domain, "lg");

    // The company with no domain: its Monogram, in the pane's title, until its dossier is built.
    await page.goto(`/profils/${profileId}/entreprises-cibles`);
    await row(BUILT.name).getByRole("link", { name: t.openDossier }).click();
    const paneTitle = tr(t.dossierTitle, { name: BUILT.name });
    const pane = workPaneOf(page, paneTitle);
    await expectMonogram(pane.getByRole("heading", { level: 2, name: paneTitle }).locator(".ds-entity-logo"), "lg");
    await page.waitForLoadState("networkidle");
    // The logo of the site its dossier will name is already in the store (a 404 is cached an hour: a logo stored later
    // would show on the next visit only).
    await keepLogo(BUILT.domain);
    const dossier = pane.getByRole("region", { name: d.title });
    await dossier.getByRole("button", { name: d.build }).click();
    await expect(dossier.getByText(d.reliability.less_reliable)).toBeVisible();

    // Built, the dossier gave the company its website's domain, whose logo the store holds: it shows, with no reload.
    const built = workPaneOf(page, paneTitle);
    await expectLogo(built.getByRole("heading", { level: 2, name: paneTitle }).locator(".ds-entity-logo"), BUILT.domain, "lg");
    const builtDossier = built.getByRole("region", { name: d.title });
    await expectLogo(builtDossier.locator(".company-dossier-head .ds-entity-logo"), BUILT.domain, "lg");
    await expect(builtDossier.locator(".company-dossier-head")).toHaveText(BUILT.name);
    // The « site web » fact stays a text link, with no logo.
    const website = builtDossier.locator(".dossier-facts div").filter({ hasText: d.facts.website });
    await expect(website.getByRole("link", { name: "https://www.enseigne-logo.example" })).toBeVisible();
    await expect(website.locator(".ds-entity-logo")).toHaveCount(0);
    await page.waitForLoadState("networkidle");
    await expectNoAxeViolations(page);

    // Its contacts' title too.
    await page.goto(`/profils/${profileId}/entreprises-cibles`);
    await row(BUILT.name).getByRole("link", { name: t.findContacts }).click();
    const contactsTitle = tr(t.contactsTitle, { name: BUILT.name });
    await expectLogo(workPaneOf(page, contactsTitle).getByRole("heading", { level: 2, name: contactsTitle }).locator(".ds-entity-logo"), BUILT.domain, "lg");

    // And its line on « Entreprises cibles ».
    await page.goto(`/profils/${profileId}/entreprises-cibles`);
    await expectLogo(title(BUILT.name).locator(".ds-entity-logo"), BUILT.domain, "sm");

    // Every logo came from Jobbbox, and nothing else left its origin.
    expect(urls.some((url) => url.startsWith(`${origin}/logos/d/${KNOWN.domain}.png`))).toBe(true);
    expect(urls.some((url) => url.startsWith(`${origin}/logos/d/${BUILT.domain}.png`))).toBe(true);
    expect(offOrigin(urls)).toEqual([]);
  });
});
