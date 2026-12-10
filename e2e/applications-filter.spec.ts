import { readFileSync } from "node:fs";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { signInWithMagicLink } from "./support/candidate";
import { newAddress } from "./support/mailbox";
import { subscribe } from "./support/plan";

// Issue #1314: Mes candidatures has a filter section, on the Boîte de réception's model (FilterHeader): « N en cours ·
// M terminées » with a progress bar, the status chips with their counts (the end states last, which show their Archived
// Applications), the Profiles when the Applications are on several, and « Archivées », which replaced the link
// `archivees=1`. Each choice writes the address, which a shared link opens again. The Top Bar's filter icon folds the
// header on a computer or an iPad (kept on the device, apart from the Boîte de réception's) and opens it as a panel on a
// phone. At 390×844, 768×1024, 1024×768 and 1440×900: the chips on one line from 40rem, each a 44px target (ADR-0009),
// `aria-pressed` on each, `aria-expanded` and `aria-controls` on the icon, the keyboard enough, and no page scrolling
// sideways. Invented fixtures only: employers and sites on reserved domains (RFC 2606).
const fr = JSON.parse(readFileSync("packages/shared/src/i18n/locales/fr.json", "utf8"));
const origin = process.env.E2E_WEB_ORIGIN!;
const tag = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

const SIZES = [
  { name: "téléphone", width: 390, height: 844, phone: true },
  { name: "iPad portrait", width: 768, height: 1024, phone: false },
  { name: "iPad paysage", width: 1024, height: 768, phone: false },
  { name: "ordinateur", width: 1440, height: 900, phone: false },
];

test.use({ baseURL: origin, locale: "fr-FR" });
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

let offers = 0;

async function createProfile(page: Page, targetRole: string): Promise<string> {
  const created = await page.request.post("/api/profiles", { headers: { origin }, data: { masterCv, searchCriteria: { targetRole, locations: ["Nantes"] } } });
  expect(created.status(), await created.text()).toBe(201);
  return (await created.json()).id as string;
}

/** An Application of `title` on `profileId`, at `status`. */
async function application(page: Page, profileId: string, title: string, status: string) {
  const n = (offers += 1);
  const captured = await page.request.post("/api/job-offers", {
    headers: { origin },
    data: {
      source: { url: `https://emploi-e2e.example/${tag}/${n}` },
      title,
      content: `Atlantique Agro recrute (réf. ${tag}-${n}).\n\nVos missions :\n- Négocier les contrats\n- Suivre les fournisseurs`,
      employer: "Atlantique Agro",
      location: "Nantes",
      contractType: "cdi",
    },
  });
  expect(captured.status(), await captured.text()).toBe(200);
  const saved = await page.request.post("/api/applications", { headers: { origin }, data: { jobOfferId: (await captured.json()).id, profileId } });
  expect(saved.ok(), await saved.text()).toBe(true);
  const id = (await saved.json()).id as string;
  if (status !== "to_apply") expect((await page.request.patch(`/api/applications/${id}`, { headers: { origin }, data: { status } })).ok()).toBe(true);
}

/**
 * A Candidate with two Profiles: on « Acheteuse », 2 À postuler, 1 Postulée, 1 Entretien and 1 Refusée; on « Acheteuse
 * export », 1 Postulée and 1 Abandonnée. En cours 5, terminées 2.
 */
async function candidateWithApplications(page: Page) {
  const email = newAddress("applications-filter");
  await signInWithMagicLink(page, email);
  // Two Profiles: more than the Free Plan holds.
  await subscribe(page, email, "standard");
  const buyer = await createProfile(page, "Acheteuse");
  const exporter = await createProfile(page, "Acheteuse export");
  await application(page, buyer, "Acheteuse industrielle", "to_apply");
  await application(page, buyer, "Acheteuse projets", "to_apply");
  await application(page, buyer, "Responsable achats indirects", "applied");
  await application(page, buyer, "Acheteuse famille emballages", "interview");
  await application(page, buyer, "Acheteuse matières premières", "rejected");
  await application(page, exporter, "Acheteuse export Afrique", "applied");
  await application(page, exporter, "Acheteuse grands comptes", "abandoned");
}

const filterIconOf = (page: Page) => page.getByRole("banner").getByRole("button", { name: /^Filtrer les candidatures/ });
const headerOf = (page: Page) => page.getByRole("region", { name: fr.applicationsFilter.title, exact: true });
const statusesOf = (page: Page) => headerOf(page).getByRole("group", { name: fr.applicationsFilter.statuses });
// The Applications as cards (#1325): a list, one card each.
const listOf = (page: Page) => page.locator("#main").getByRole("list", { name: fr.applications.title });
const chip = (group: Locator, label: string) => group.getByRole("button", { name: new RegExp(`^${label},`) });

/** The header in view: unfolded by its icon where it is folded, opened as a panel on a phone; once the page is hydrated. */
async function headerShown(page: Page) {
  const icon = filterIconOf(page);
  await expect(icon).not.toHaveAttribute("aria-disabled", "true");
  if ((await icon.getAttribute("aria-expanded")) === "false") await icon.click();
  await expect(icon).toHaveAttribute("aria-expanded", "true");
  await expect(statusesOf(page)).toBeVisible();
}

/** Nothing scrolls sideways but a row of chips, within itself. */
function sideways(page: Page) {
  return page.evaluate(() =>
    [document.documentElement, document.body, ...document.querySelectorAll(".app-shell, .workspace, .workspace > .page, .applications-filter")]
      .filter((element) => element.scrollWidth > element.clientWidth + 0.5)
      .map((element) => `${element.tagName.toLowerCase()}.${element.className}: ${element.scrollWidth} > ${element.clientWidth}`),
  );
}

test.describe("Mes candidatures' filter section (#1314)", () => {
  test("its counts, its chips on one line from 40rem, a status chosen filtering the list into the address, an end state its archived", async ({ page }, testInfo) => {
    await candidateWithApplications(page);

    for (const size of SIZES) {
      const at = `${size.name} (${size.width}×${size.height})`;
      await page.setViewportSize(size);
      await page.goto("/candidatures");
      await expect(listOf(page)).toBeVisible();
      await headerShown(page);
      await page.screenshot({ path: testInfo.outputPath(`${size.width}x${size.height}.png`) });

      // The count line and its bar: 5 en cours, 2 terminées.
      const header = headerOf(page);
      await expect(header.locator(".filter-count b")).toHaveText("5");
      await expect(header.getByText(fr.applicationsFilter.ended_other.replace("{{count}}", "2"))).toBeVisible();
      await expect(header.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "2");

      // Each chip a toggle, a 44px target; « Toutes » chosen, counting what it shows.
      const chips = statusesOf(page).getByRole("button");
      await expect(chips).toHaveCount(9);
      await expect(chips.first()).toHaveAccessibleName(fr.applicationsFilter.statusCount_other.replace("{{status}}", fr.applicationsFilter.allStatuses).replace("{{count}}", "5"));
      for (const pressed of await chips.evaluateAll((buttons) => buttons.map((button) => button.getAttribute("aria-pressed")))) expect(pressed, `${at}: aria-pressed`).toMatch(/^(true|false)$/);
      await expect(chips.first()).toHaveAttribute("aria-pressed", "true");
      for (const height of await header.getByRole("button").evaluateAll((buttons) => buttons.map((button) => button.getBoundingClientRect().height))) {
        expect(height, `${at}: a 44px target`).toBeGreaterThanOrEqual(44);
      }
      if (!size.phone) {
        const rows = await chips.evaluateAll((buttons) => buttons.map((button) => Math.round(button.getBoundingClientRect().top)));
        expect(new Set(rows).size, `${at}: the status chips on one line (${rows.join(", ")})`).toBe(1);
      }
      expect(await sideways(page), `${at}: nothing scrolls sideways`).toEqual([]);

      // « Postulée »: the list holds the two Applications at Postulée, the address says so.
      await chip(statusesOf(page), fr.applicationStatuses.applied).click();
      await expect(page).toHaveURL(`${origin}/candidatures?statut=applied`);
      await expect(listOf(page).getByRole("listitem")).toHaveCount(2);
      await expect(listOf(page)).toContainText("Responsable achats indirects");
      await expect(listOf(page)).toContainText("Acheteuse export Afrique");
      await page.screenshot({ path: testInfo.outputPath(`${size.width}x${size.height}-applied.png`) });

      // « Refusée », an end state: its Archived Application listed, though the archived are hidden.
      await headerShown(page);
      await chip(statusesOf(page), fr.applicationStatuses.rejected).click();
      await expect(page).toHaveURL(`${origin}/candidatures?statut=rejected`);
      await expect(listOf(page).getByRole("listitem")).toHaveCount(1);
      await expect(listOf(page)).toContainText("Acheteuse matières premières");

      // A Profile chosen, the address shared: the same view opens again.
      await headerShown(page);
      const profiles = headerOf(page).getByRole("group", { name: fr.applicationsFilter.profiles });
      await chip(profiles, "Acheteuse export").click();
      await expect(page).toHaveURL(new RegExp(`/candidatures\\?statut=rejected&profil=[0-9a-f-]+$`));
      await expect(page.getByText(fr.applicationsFilter.none)).toBeVisible();
      await page.goto(page.url());
      await headerShown(page);
      await expect(chip(statusesOf(page), fr.applicationStatuses.rejected)).toHaveAttribute("aria-pressed", "true");
      await expect(chip(profiles, "Acheteuse export")).toHaveAttribute("aria-pressed", "true");
      await expect(filterIconOf(page).locator(".filter-dot"), `${at}: a filter on, shown on the icon`).toBeVisible();
      expect(await sideways(page), `${at}: nothing scrolls sideways, filtered`).toEqual([]);

      // « Archivées » shows the Archived Applications; back to no filter for the next size.
      await page.goto("/candidatures");
      await headerShown(page);
      await headerOf(page).getByRole("group", { name: fr.applicationsFilter.archivedGroup }).getByRole("button").click();
      await expect(page).toHaveURL(`${origin}/candidatures?archivees=1`);
      await expect(listOf(page).getByRole("listitem")).toHaveCount(7);
      await page.goto("/candidatures");
    }
  });

  test("the Top Bar's icon folds the header on a computer and an iPad, kept on the device apart from the Boîte de réception's; a phone's opens as a panel; all by keyboard", async ({ page }, testInfo) => {
    await candidateWithApplications(page);

    for (const [index, size] of SIZES.entries()) {
      const at = `${size.name} (${size.width}×${size.height})`;
      await page.setViewportSize(size);
      await page.goto("/candidatures");
      await expect(listOf(page)).toBeVisible();
      const icon = filterIconOf(page);
      await expect(icon).not.toHaveAttribute("aria-disabled", "true");
      const head = headerOf(page).locator(".filter-head");

      // The icon: a disclosure for the header, a 44 px target, in the tab order.
      expect(await icon.getAttribute("aria-controls"), `${at}: the icon controls the header`).toBe(await head.getAttribute("id"));
      await expect(icon).toHaveAttribute("aria-expanded", /^(true|false)$/);
      const target = (await icon.boundingBox())!;
      expect(target.width, `${at}: a 44px target`).toBeGreaterThanOrEqual(44);
      expect(target.height, `${at}: a 44px target`).toBeGreaterThanOrEqual(44);
      expect(await icon.evaluate((button) => (button as HTMLButtonElement).tabIndex), `${at}: in the tab order`).toBe(0);

      if (size.phone) {
        // Behind the icon; opened by the keyboard as a panel, the focus on the chip chosen; Échap closes it.
        await expect(icon).toHaveAttribute("aria-expanded", "false");
        await expect(statusesOf(page)).toBeHidden();
        await icon.focus();
        await page.keyboard.press("Enter");
        await expect(head).toHaveAttribute("data-open");
        await expect(chip(statusesOf(page), fr.applicationsFilter.allStatuses)).toBeFocused();
        await page.screenshot({ path: testInfo.outputPath(`${size.width}x${size.height}-panel.png`) });
        expect(await sideways(page), `${at}: nothing scrolls sideways, the panel open`).toEqual([]);
        await page.keyboard.press("Escape");
        await expect(head).not.toHaveAttribute("data-open");
        await expect(icon).toBeFocused();
        // Opened again, a chip chosen by the keyboard: the list filtered, the panel closed, the focus back on the icon.
        await page.keyboard.press("Enter");
        await page.keyboard.press("Tab");
        await page.keyboard.press("Tab");
        await expect(chip(statusesOf(page), fr.applicationStatuses.applied)).toBeFocused();
        await page.keyboard.press("Enter");
        await expect(page).toHaveURL(`${origin}/candidatures?statut=applied`);
        await expect(icon).toBeFocused();
        continue;
      }

      // The first visit: folded on an iPad held upright, unfolded wider.
      if (index === 1) await expect(icon, `${at}: folded by default`).toHaveAttribute("aria-expanded", "false");
      if (index === 3) await expect(icon, `${at}: unfolded by default`).toHaveAttribute("aria-expanded", "true");
      await headerShown(page);

      // Right under the Top Bar.
      const bar = (await page.getByRole("banner").boundingBox())!;
      const unfolded = (await head.boundingBox())!;
      expect(Math.abs(unfolded.y - (bar.y + bar.height)), `${at}: the header right under the Top Bar`).toBeLessThanOrEqual(1);

      // A chip chosen by the keyboard.
      await chip(statusesOf(page), fr.applicationStatuses.to_apply).focus();
      await page.keyboard.press("Enter");
      await expect(page).toHaveURL(`${origin}/candidatures?statut=to_apply`);
      await expect(listOf(page).getByRole("listitem")).toHaveCount(2);

      // Folded by the keyboard: its count line left, the chips gone.
      await icon.focus();
      await page.keyboard.press("Enter");
      await expect(icon).toHaveAttribute("aria-expanded", "false");
      await expect(statusesOf(page)).toBeHidden();
      await expect(headerOf(page).getByRole("progressbar")).toBeVisible();
      expect((await head.boundingBox())!.height, `${at}: folded to one line`).toBeLessThan(unfolded.height - 30);
      await page.screenshot({ path: testInfo.outputPath(`${size.width}x${size.height}-folded.png`) });

      // Kept from one visit to the next, its key apart from the Boîte de réception's.
      await page.reload();
      await expect(icon).not.toHaveAttribute("aria-disabled", "true");
      await expect(icon, `${at}: still folded`).toHaveAttribute("aria-expanded", "false");
      await expect(statusesOf(page)).toBeHidden();
      const keys = await page.evaluate(() => Object.keys(window.localStorage).filter((key) => key.startsWith("jobbbox.") && key.includes("Header")));
      expect(keys.some((key) => key.startsWith("jobbbox.applicationsHeader.")), `${at}: kept under its own key (${keys.join(", ")})`).toBe(true);
      expect(keys.some((key) => key.startsWith("jobbbox.offerBoxHeader.")), `${at}: the Boîte de réception's left alone`).toBe(false);

      // Unfolded again, for the next size.
      await icon.click();
      await expect(icon).toHaveAttribute("aria-expanded", "true");
      await page.evaluate(() => {
        for (const key of Object.keys(window.localStorage)) if (key.startsWith("jobbbox.applicationsHeader.")) window.localStorage.removeItem(key);
      });
    }
  });
});
