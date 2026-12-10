import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import pg from "pg";
import { signInWithMagicLink } from "./support/candidate";
import { newAddress } from "./support/mailbox";

// Issue #1332 (ADR-0138): on a phone, a card of « Mes candidatures » opens its Application on its Fiche, and an entry of
// the Boîte de réception its Job Offer in the Work Pane (« Voir la candidature », once followed, its Application on its
// Fiche), instead of the conversation; as it opens, the list's coach box leaves by the bottom (a fade under reduced
// motion), and the focus goes to the column's title. « Vers le coach » then shows the conversation, and a reload opens it
// on the conversation: the card's link is not replayed. No page scrolling sideways, light and dark. Invented fixtures
// only: employers and sites on reserved domains (RFC 2606).
const fr = JSON.parse(readFileSync("packages/shared/src/i18n/locales/fr.json", "utf8"));
const origin = process.env.E2E_WEB_ORIGIN!;
const databaseUrl = process.env.E2E_DATABASE_URL!;
const tag = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const SIZES = [
  { width: 390, height: 844 },
  { width: 375, height: 667 },
];

test.use({ baseURL: origin, locale: "fr-FR", timezoneId: "Europe/Paris" });
test.describe.configure({ timeout: 180_000 });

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

type Fixtures = { applicationId: string; followed: string; toHandle: string };

/**
 * A Candidate with a Profile and two entries in their Offer box, arrived today: « Acheteuse industrielle », à traiter, and
 * « Acheteuse famille emballages », followed: its Application is also the one card of « Mes candidatures ».
 */
async function candidate(page: Page, label: string): Promise<Fixtures> {
  await signInWithMagicLink(page, newAddress(label));
  const candidateId = (await (await page.request.get("/api/auth/get-session")).json()).user.id as string;
  const created = await page.request.post("/api/profiles", { headers: { origin }, data: { masterCv, searchCriteria: { targetRole: "Acheteuse", locations: ["Nantes"] } } });
  expect(created.status(), await created.text()).toBe(201);
  const profileId = (await created.json()).id as string;
  const toHandle = `Acheteuse industrielle ${tag}-${label}`;
  const followed = `Acheteuse famille emballages ${tag}-${label}`;
  const db = new pg.Client({ connectionString: databaseUrl });
  await db.connect();
  const offers: string[] = [];
  try {
    for (const [n, title] of [toHandle, followed].entries()) {
      const offer = await db.query(
        `INSERT INTO job_offer (url_key, content_fingerprint, source_url, title, employer, location, content, posted_at) VALUES ($1, $1, $2, $3, 'Atlantique Agro', 'Nantes (44)', 'Un poste.', now() - interval '1 day') RETURNING id`,
        [`card-${tag}-${label}-${n}`, `https://emploi-e2e.example/${tag}/${label}/${n}`, title],
      );
      offers.push(offer.rows[0].id as string);
      await db.query(
        `INSERT INTO offer_box_entry (candidate_id, job_offer_id, profile_id, first_arrival_at, arrival_sources)
         VALUES ($1, $2, $3, now(), jsonb_build_object('job_search', to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')))`,
        [candidateId, offer.rows[0].id, profileId],
      );
    }
  } finally {
    await db.end();
  }
  const saved = await page.request.post("/api/applications", { headers: { origin }, data: { jobOfferId: offers[1], profileId } });
  expect(saved.ok(), await saved.text()).toBe(true);
  return { applicationId: (await saved.json()).id as string, followed, toHandle };
}

const conversation = (page: Page) => page.getByRole("region", { name: fr.conversationFirst.label });
const ficheOf = (page: Page) => page.getByRole("complementary", { name: fr.fiche.label });
const workPaneOf = (page: Page, title: string) => page.getByRole("complementary", { name: title });
const toCoachOf = (column: ReturnType<Page["locator"]>) => column.getByRole("button", { name: fr.conversationFirst.toCoach, exact: true });
const offerBoxOf = (page: Page) => page.getByRole("region", { name: /^Offres à traiter/ });
const sideways = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth);

/** The list's box's motions as a card is tapped (#1332), from now on: each keyframes' name. */
async function recordBoxMotions(page: Page) {
  await page.evaluate(() => {
    const seen: string[] = [];
    (window as unknown as { boxMotions: string[] }).boxMotions = seen;
    document.documentElement.addEventListener("animationstart", (event) => {
      if (event.animationName.startsWith("card-box-")) seen.push(event.animationName);
    });
  });
}
const boxMotionsOf = (page: Page) => page.evaluate(() => (window as unknown as { boxMotions: string[] }).boxMotions);

/** The column a card opened: in view, its title focused, the page behind out of reach, the box back, nothing sideways. */
async function openedOver(page: Page, column: ReturnType<Page["locator"]>, width: number) {
  await expect(column).toBeVisible();
  await expect(column.locator(".column-head > h2")).toBeFocused();
  await expect(page.locator("main")).toHaveAttribute("inert", "");
  await expect(page.locator("html")).not.toHaveAttribute("data-card-opening");
  expect(await sideways(page)).toBeLessThanOrEqual(width);
}

/** « Vers le coach »: the conversation shown again over the column, nothing sideways. */
async function toTheCoach(page: Page, column: ReturnType<Page["locator"]>, width: number) {
  await toCoachOf(column).click();
  await expect(column).toHaveCount(0);
  await expect(page.locator("html")).not.toHaveAttribute("data-coach-motion");
  await expect(conversation(page)).toBeInViewport();
  await expect(page.locator("main")).not.toHaveAttribute("inert", "");
  expect(await sideways(page)).toBeLessThanOrEqual(width);
}

/** Reloaded, the page opens on its conversation: the card's link is not replayed. */
async function reloadedOnTheConversation(page: Page, width: number) {
  await page.reload();
  await expect(conversation(page)).toBeInViewport();
  await expect(ficheOf(page)).toHaveCount(0);
  expect(await sideways(page)).toBeLessThanOrEqual(width);
}

test.describe("on a phone, a card opens on its Fiche (#1332, ADR-0138)", () => {
  for (const size of SIZES)
    for (const colorScheme of ["light", "dark"] as const)
      test(`${size.width}×${size.height}, ${colorScheme}: from Mes candidatures and the Boîte de réception, what the card opens shows first`, async ({ page }) => {
        await page.setViewportSize(size);
        await page.emulateMedia({ colorScheme });
        const { applicationId, followed, toHandle } = await candidate(page, `card-${size.width}-${colorScheme}`);

        // « Mes candidatures »: the card opens its Application on its Fiche, the list's box leaving by the bottom.
        await page.goto("/candidatures");
        await expect(conversation(page)).toBeVisible();
        expect(await sideways(page)).toBeLessThanOrEqual(size.width);
        await recordBoxMotions(page);
        await page.getByRole("link", { name: new RegExp(`^${followed}`) }).click();
        await expect(page).toHaveURL(new RegExp(`/candidatures/${applicationId}$`));
        await openedOver(page, ficheOf(page), size.width);
        expect(await boxMotionsOf(page)).toEqual(["card-box-leave"]);
        await toTheCoach(page, ficheOf(page), size.width);
        await reloadedOnTheConversation(page, size.width);

        // The Boîte de réception: an entry opens its Job Offer in the Work Pane, over the list.
        await page.goto("/recherches");
        await expect(offerBoxOf(page)).toBeVisible();
        await recordBoxMotions(page);
        await offerBoxOf(page).getByRole("link", { name: toHandle, exact: true }).click();
        await openedOver(page, workPaneOf(page, toHandle), size.width);
        expect(await boxMotionsOf(page)).toEqual(["card-box-leave"]);
        await toTheCoach(page, workPaneOf(page, toHandle), size.width);

        // Followed, under « Suivies aujourd'hui », « Voir la candidature » opens its Application on its Fiche.
        await offerBoxOf(page).getByText(fr.offerBox.followedToday.replace("{{count}}", "1"), { exact: true }).click();
        await recordBoxMotions(page);
        await offerBoxOf(page).getByRole("link", { name: fr.offerBox.seeApplication }).click();
        await expect(page).toHaveURL(new RegExp(`/candidatures/${applicationId}$`));
        await openedOver(page, ficheOf(page), size.width);
        expect(await boxMotionsOf(page)).toEqual(["card-box-leave"]);
        await toTheCoach(page, ficheOf(page), size.width);
        await reloadedOnTheConversation(page, size.width);
      });

  test("390×844: under reduced motion, the list's box fades out instead of sliding", async ({ page }) => {
    await page.setViewportSize(SIZES[0]!);
    await page.emulateMedia({ reducedMotion: "reduce" });
    const { applicationId, followed } = await candidate(page, "card-reduced");

    await page.goto("/candidatures");
    await expect(conversation(page)).toBeVisible();
    await recordBoxMotions(page);
    await page.getByRole("link", { name: new RegExp(`^${followed}`) }).click();
    await expect(page).toHaveURL(new RegExp(`/candidatures/${applicationId}$`));
    await openedOver(page, ficheOf(page), SIZES[0]!.width);
    expect(await boxMotionsOf(page)).toEqual(["card-box-fade-out"]);
  });

  test("390×844: the Application's address typed opens on its conversation", async ({ page }) => {
    await page.setViewportSize(SIZES[0]!);
    const { applicationId } = await candidate(page, "card-typed");

    await page.goto(`/candidatures/${applicationId}`);

    await expect(conversation(page)).toBeInViewport();
    await expect(ficheOf(page)).toHaveCount(0);
  });

  test("1280×800: a card opens its Application with the Fiche beside the conversation, as it always has", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    const { applicationId, followed } = await candidate(page, "card-wide");

    await page.goto("/candidatures");
    await page.getByRole("link", { name: new RegExp(`^${followed}`) }).click();

    await expect(page).toHaveURL(new RegExp(`/candidatures/${applicationId}$`));
    await expect(ficheOf(page)).toBeVisible();
    await expect(conversation(page)).toBeVisible();
    await expect(page.locator("main")).not.toHaveAttribute("inert", "");
  });
});
