import { readFileSync } from "node:fs";
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Locator, type Page } from "@playwright/test";
import pg from "pg";
import { signInWithMagicLink } from "./support/candidate";
import { newAddress } from "./support/mailbox";
import { subscribe } from "./support/plan";

// Issue #1325: Mes candidatures lists each Application as a card, on the Boîte de réception's model (OfferEntry): its
// Match Score at the left, its title and status, its employer, the date of its Job Offer (« publiée le 3 déc. », else
// « enregistrée le … »), « Entretien le … », its Profile and what is à traiter, « Voir l'offre sur <site> ». The whole
// card opens the Application from its one link, named by its title, its employer and its status; « Trier » orders the
// cards into the address (`tri=`, `ordre=`). At 390×844, 768×1024 and 1440×900: no page scrolling sideways, the card
// opening its Application, the dates shown, #1314's filter still filtering, the keyboard enough, 44px targets
// (ADR-0009). Invented fixtures only: employers and sites on reserved domains (RFC 2606).
const fr = JSON.parse(readFileSync("packages/shared/src/i18n/locales/fr.json", "utf8"));
const origin = process.env.E2E_WEB_ORIGIN!;
const tag = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

const SIZES = [
  { name: "téléphone", width: 390, height: 844, phone: true },
  { name: "iPad portrait", width: 768, height: 1024, phone: false },
  { name: "ordinateur", width: 1440, height: 900, phone: false },
];

test.use({ baseURL: origin, locale: "fr-FR", timezoneId: "Europe/Paris" });
test.describe.configure({ timeout: 240_000 });

const masterCv = {
  fullName: "Inès Garnier",
  headline: "Responsable des achats",
  email: "ines.garnier@example.fr",
  phone: "",
  location: "Nantes",
  summary: "",
  experience: [{ title: "Responsable des achats", employer: "Atlantique Agro", location: "Nantes", period: "2014 – 2026", description: "Achats indirects." }],
  education: [],
  skills: ["Négociation", "SAP Ariba"],
  languages: [],
};

/** A day as the cards write it, in French time: « 3 déc. ». */
const parisDay = (instant: Date) => new Intl.DateTimeFormat("fr", { day: "numeric", month: "short", timeZone: "Europe/Paris" }).format(instant);

let offers = 0;

/** An Application of `title` at `employer`, at `status`; its id. */
async function application(page: Page, profileId: string, title: string, employer: string, status: string): Promise<string> {
  const n = (offers += 1);
  const captured = await page.request.post("/api/job-offers", {
    headers: { origin },
    data: {
      source: { url: `https://emploi-e2e.example/${tag}/${n}` },
      title,
      content: `${employer} recrute (réf. ${tag}-${n}).\n\nVos missions :\n- Négocier les contrats\n- Suivre les fournisseurs`,
      employer,
      location: "Nantes",
      contractType: "cdi",
    },
  });
  expect(captured.status(), await captured.text()).toBe(200);
  const saved = await page.request.post("/api/applications", { headers: { origin }, data: { jobOfferId: (await captured.json()).id, profileId } });
  expect(saved.ok(), await saved.text()).toBe(true);
  const id = (await saved.json()).id as string;
  if (status !== "to_apply") expect((await page.request.patch(`/api/applications/${id}`, { headers: { origin }, data: { status } })).ok()).toBe(true);
  return id;
}

/** The Posting date a job board stated (TrustedFacts: never from the browser), set as the worker would. */
async function posted(applicationId: string, at: Date) {
  const db = new pg.Client({ connectionString: process.env.E2E_DATABASE_URL });
  await db.connect();
  try {
    await db.query("UPDATE job_offer SET posted_at = $2 WHERE id = (SELECT job_offer_id FROM application WHERE id::text = $1)", [applicationId, at]);
  } finally {
    await db.end();
  }
}

/**
 * A Candidate with three Applications on « Acheteuse »: « Acheteuse industrielle » (Postulée, its posting dated 3 days
 * ago), « Responsable achats indirects » (À postuler, no Posting date), « Acheteuse famille emballages » (Entretien), saved
 * in that order.
 */
async function candidateWithApplications(page: Page) {
  const email = newAddress("applications-cards");
  await signInWithMagicLink(page, email);
  await subscribe(page, email, "standard");
  const created = await page.request.post("/api/profiles", { headers: { origin }, data: { masterCv, searchCriteria: { targetRole: "Acheteuse", locations: ["Nantes"] } } });
  expect(created.status(), await created.text()).toBe(201);
  const profileId = (await created.json()).id as string;
  const industrielle = await application(page, profileId, "Acheteuse industrielle", "Atlantique Agro", "applied");
  const indirects = await application(page, profileId, "Responsable achats indirects", "Brasserie Océane", "to_apply");
  const emballages = await application(page, profileId, "Acheteuse famille emballages", "Conserverie du Port", "interview");
  const postedAt = new Date(Date.now() - 3 * 24 * 60 * 60 * 1000);
  await posted(industrielle, postedAt);
  return { industrielle, indirects, emballages, postedOn: parisDay(postedAt), savedOn: parisDay(new Date()) };
}

const listOf = (page: Page) => page.locator("#main").getByRole("list", { name: fr.applications.title });
const cardOf = (page: Page, title: string, employer: string, status: string) => listOf(page).getByRole("listitem", { name: `${title}, ${employer}, ${fr.applicationStatuses[status]}` });
const filterIconOf = (page: Page) => page.getByRole("banner").getByRole("button", { name: /^Filtrer les candidatures/ });
const headerOf = (page: Page) => page.getByRole("region", { name: fr.applicationsFilter.title, exact: true });

/** The filter header in view: unfolded where it is folded, opened as a panel on a phone; once the page is hydrated. */
async function headerShown(page: Page) {
  const icon = filterIconOf(page);
  await expect(icon).not.toHaveAttribute("aria-disabled", "true");
  if ((await icon.getAttribute("aria-expanded")) === "false") await icon.click();
  await expect(icon).toHaveAttribute("aria-expanded", "true");
}

/** Nothing scrolls sideways: the page, its column, the card, each Application's card. */
function sideways(page: Page) {
  return page.evaluate(() =>
    [document.documentElement, document.body, ...document.querySelectorAll(".app-shell, .workspace, .workspace > .page, .chat-card, .applications-entries, .offer-box-entry")]
      .filter((element) => element.scrollWidth > element.clientWidth + 0.5)
      .map((element) => `${element.tagName.toLowerCase()}.${element.className}: ${element.scrollWidth} > ${element.clientWidth}`),
  );
}

/** A box at least 44px each way (ADR-0009). */
async function target(locator: Locator, at: string) {
  const box = (await locator.boundingBox())!;
  expect(box.width, `${at}: a 44px target`).toBeGreaterThanOrEqual(44);
  expect(box.height, `${at}: a 44px target`).toBeGreaterThanOrEqual(44);
}

test.describe("Mes candidatures' cards (#1325)", () => {
  test("each Application a card: named by title, employer and status, dated, opening its Application from anywhere on it, at each size", async ({ page }, testInfo) => {
    const { industrielle, indirects, postedOn, savedOn } = await candidateWithApplications(page);

    for (const size of SIZES) {
      const at = `${size.name} (${size.width}×${size.height})`;
      await page.setViewportSize(size);
      await page.goto("/candidatures");
      await expect(listOf(page)).toBeVisible();
      await expect(filterIconOf(page)).not.toHaveAttribute("aria-disabled", "true");

      // No table any more: three cards, the latest saved first.
      await expect(page.getByRole("table")).toHaveCount(0);
      const cards = listOf(page).getByRole("listitem");
      await expect(cards).toHaveCount(3);
      await expect(cards.nth(0)).toHaveAccessibleName(`Acheteuse famille emballages, Conserverie du Port, ${fr.applicationStatuses.interview}`);
      const dated = cardOf(page, "Acheteuse industrielle", "Atlantique Agro", "applied");
      const undated = cardOf(page, "Responsable achats indirects", "Brasserie Océane", "to_apply");

      // Each its Match Score at the left, on the Boîte de réception's scale, and its status in words.
      await expect(dated.getByRole("img", { name: /^Match Score (\d{1,3}|non calculable|incomplet : \d critères? sur 5 comparés?)$/ })).toBeVisible();
      await expect(dated.locator(".ds-pill").filter({ hasText: fr.applicationStatuses.applied })).toBeVisible();

      // The date of its Job Offer, else the day it was saved.
      await expect(dated.getByText(`publiée le ${postedOn}`, { exact: true })).toBeVisible();
      await expect(undated.getByText(`enregistrée le ${savedOn}`, { exact: true })).toBeVisible();
      // « Voir l'offre sur <site> », a link of its own.
      await expect(dated.getByRole("link", { name: /^Voir l'offre sur emploi-e2e\.example/ })).toBeVisible();

      // One link to the Application per card, the card itself a 44px target.
      await expect(dated.getByRole("link", { name: `Acheteuse industrielle, Atlantique Agro, ${fr.applicationStatuses.applied}` })).toHaveCount(1);
      for (const card of await cards.all()) await target(card, at);
      await target(dated.getByRole("link", { name: /^Voir l'offre sur/ }), `${at}, « Voir l'offre sur »`);

      expect(await sideways(page), `${at}: nothing scrolls sideways`).toEqual([]);
      const axe = await new AxeBuilder({ page }).include(".applications-entries").withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
      expect(axe.violations.map(({ id, nodes }) => `${id}: ${nodes.map((node) => node.target.join(" ")).join(", ")}`), at).toEqual([]);
      await page.screenshot({ path: testInfo.outputPath(`${size.width}x${size.height}.png`), fullPage: true });

      // Clicked away from its title (its bottom right corner, beside « Voir l'offre sur »): the whole card opens the
      // Application, its link stretched over it taking the click.
      const box = (await dated.boundingBox())!;
      const corner = { x: box.width - 12, y: box.height - 8 };
      await dated.click({ position: corner });
      await expect(page).toHaveURL(`${origin}/candidatures/${industrielle}`);

      // By the keyboard: Tab reaches the card's link, Entrée opens it.
      await page.goto("/candidatures");
      await expect(listOf(page)).toBeVisible();
      const link = undated.getByRole("link", { name: `Responsable achats indirects, Brasserie Océane, ${fr.applicationStatuses.to_apply}` });
      await expect(filterIconOf(page)).not.toHaveAttribute("aria-disabled", "true");
      await link.focus();
      await expect(link).toBeFocused();
      const ring = await undated.evaluate((card) => getComputedStyle(card).outlineStyle);
      expect(ring, `${at}: the focus drawn round the card`).toBe("solid");
      await page.keyboard.press("Tab");
      await expect(undated.getByRole("link", { name: /^Voir l'offre sur/ }), `${at}: then its offer's link, once`).toBeFocused();
      await page.keyboard.press("Shift+Tab");
      await page.keyboard.press("Enter");
      await expect(page).toHaveURL(`${origin}/candidatures/${indirects}`);
    }
  });

  test("#1314's filter still filters the cards; « Trier » orders them into the address, the latest saved first by default", async ({ page }) => {
    await candidateWithApplications(page);

    for (const size of SIZES) {
      const at = `${size.name} (${size.width}×${size.height})`;
      await page.setViewportSize(size);
      await page.goto("/candidatures");
      await expect(listOf(page)).toBeVisible();
      const titles = () => listOf(page).locator(".offer-box-title a");

      // A status chip: the cards at that status, the address saying so.
      await headerShown(page);
      await headerOf(page).getByRole("group", { name: fr.applicationsFilter.statuses }).getByRole("button", { name: new RegExp(`^${fr.applicationStatuses.applied},`) }).click();
      await expect(page).toHaveURL(`${origin}/candidatures?statut=applied`);
      await expect(listOf(page).getByRole("listitem")).toHaveCount(1);
      await expect(cardOf(page, "Acheteuse industrielle", "Atlantique Agro", "applied")).toBeVisible();

      // Back to all of them; « Trier », a 44px select, the latest saved first.
      await page.goto("/candidatures");
      await headerShown(page);
      const sort = headerOf(page).getByRole("combobox", { name: fr.applicationsFilter.sort });
      await expect(sort).toBeVisible();
      await target(sort, `${at}, « Trier »`);
      await expect(titles()).toHaveText(["Acheteuse famille emballages", "Responsable achats indirects", "Acheteuse industrielle"]);
      expect(await sideways(page), `${at}: nothing scrolls sideways, the header shown`).toEqual([]);

      await sort.selectOption({ label: fr.applicationsFilter.sorts.offre_asc });
      await expect(page).toHaveURL(`${origin}/candidatures?tri=offre`);
      await expect(titles()).toHaveText(["Acheteuse famille emballages", "Acheteuse industrielle", "Responsable achats indirects"]);

      // A chip chosen keeps the sort.
      await headerShown(page);
      await headerOf(page).getByRole("group", { name: fr.applicationsFilter.statuses }).getByRole("button", { name: new RegExp(`^${fr.applicationsFilter.allStatuses},`) }).click();
      await expect(page).toHaveURL(`${origin}/candidatures?tri=offre`);
      await headerShown(page);
      await headerOf(page).getByRole("combobox", { name: fr.applicationsFilter.sort }).selectOption({ label: fr.applicationsFilter.sorts.statut_asc });
      await expect(page).toHaveURL(`${origin}/candidatures?tri=statut`);
      await expect(titles()).toHaveText(["Responsable achats indirects", "Acheteuse industrielle", "Acheteuse famille emballages"]);
    }
  });
});
