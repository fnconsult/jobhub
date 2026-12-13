import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import pg from "pg";
import AxeBuilder from "./support/axe";
import { signInWithMagicLink } from "./support/candidate";
import { panelIconOf } from "./support/conversation";
import { newAddress } from "./support/mailbox";

// A Job Digest's « Offres trouvées » shows its Job Offers as Recherches d'offres does (the Offer box's lines: Match Score,
// title, employer and place, source and age, « Suivre », « Écarter », « Plus tard », « Lire l'offre »), without the box's
// header and source chips. « Lire l'offre » opens the Job Offer in the Work Pane on the Job Digest's page, where its
// left edge resizes it.
const fr = JSON.parse(readFileSync("packages/shared/src/i18n/locales/fr.json", "utf8"));
const origin = process.env.E2E_WEB_ORIGIN!;
const DESKTOP = { width: 1440, height: 900 };

async function query<T extends pg.QueryResultRow>(sql: string, values: unknown[]): Promise<T[]> {
  const db = new pg.Client({ connectionString: process.env.E2E_DATABASE_URL });
  await db.connect();
  try {
    return (await db.query<T>(sql, values)).rows;
  } finally {
    await db.end();
  }
}

/** A Candidate with a Job Digest that brought two Job Offers, each in the Offer box, à traiter; the Job Digest's id. */
async function jobDigestWithOffers(page: Page): Promise<{ digestId: string; jobOfferIds: string[] }> {
  await signInWithMagicLink(page, newAddress("found-offers"));
  const candidateId = (await (await page.request.get("/api/auth/get-session")).json()).user.id as string;
  const profile = await page.request.post("/api/profiles", {
    data: {
      masterCv: { fullName: "Hélène Garnier", headline: "Head of BU", email: "helene.garnier@example.fr", phone: "", location: "Paris", summary: "", experience: [], education: [], skills: [], languages: [] },
      searchCriteria: { targetRole: "Head of BU / Professional Services", locations: ["Paris"] },
    },
    headers: { origin },
  });
  expect(profile.status(), await profile.text()).toBe(201);
  const profileId = (await profile.json()).id as string;
  const jobOfferIds: string[] = [];
  for (const [title, employer] of [
    ["Service Delivery Director", "nLighten"],
    ["Programmatic Account Manager H/F - CDI", "wppmedia"],
  ]) {
    const captured = await page.request.post("/api/job-offers", {
      data: { source: { url: `https://jobs.example.fr/${Date.now()}-${Math.random().toString(36).slice(2, 8)}` }, title, content: `${title} chez ${employer}.`, employer, location: "Paris" },
      headers: { origin },
    });
    expect(captured.status(), await captured.text()).toBe(200);
    jobOfferIds.push((await captured.json()).id);
  }
  // What the worker leaves behind, which no public endpoint stores: the Job Digest, and its arrivals in the Offer box.
  const [digest] = await query<{ id: string }>("INSERT INTO job_digest (candidate_id, profile_id, job_offer_ids, sent_at) VALUES ($1, $2, $3, now()) RETURNING id", [candidateId, profileId, jobOfferIds]);
  await query(
    `INSERT INTO offer_box_entry (candidate_id, job_offer_id, profile_id, first_arrival_at, arrival_sources)
     SELECT $1, id, $2, now(), jsonb_build_object('job_digest', to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'))
       FROM unnest($3::uuid[]) AS found (id)`,
    [candidateId, profileId, jobOfferIds],
  );
  return { digestId: digest!.id, jobOfferIds };
}

test.describe("a Job Digest's « Offres trouvées », as Recherches d'offres shows them", () => {
  test("lists its Job Offers as the Offer box's lines, without its filters; « Lire l'offre » opens one in the Work Pane", async ({ page }) => {
    await page.setViewportSize(DESKTOP);
    const { digestId, jobOfferIds } = await jobDigestWithOffers(page);
    await page.goto(`/job-digests/${digestId}`);
    await panelIconOf(page, fr.fiche.views.offers).click();
    const panel = page.getByRole("complementary", { name: fr.fiche.views.offers, exact: true });
    await expect(panel).toBeVisible();

    const line = panel.getByRole("listitem", { name: "Service Delivery Director" });
    await expect(line).toBeVisible();
    await expect(line.getByText("nLighten · Paris")).toBeVisible();
    await expect(line.getByText(fr.offerBox.sources.job_digest, { exact: true })).toBeVisible();
    await expect(line.getByRole("button", { name: new RegExp(`^${fr.offerBox.later}`) })).toBeVisible();
    await expect(panel.getByRole("listitem", { name: "Programmatic Account Manager H/F - CDI" })).toBeVisible();
    // No header: no count, no progress, no source chips.
    await expect(panel.getByRole("progressbar")).toHaveCount(0);
    await expect(panel.getByRole("group", { name: fr.offerBox.chips })).toHaveCount(0);
    // Nothing runs past the panel at its narrowest.
    expect(await panel.evaluate((el) => el.querySelector(".fiche-body")!.scrollWidth <= el.querySelector(".fiche-body")!.clientWidth + 1)).toBe(true);

    const axe = await new AxeBuilder({ page }).include(".side-panel").withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
    expect(axe.violations.map(({ id }) => id)).toEqual([]);

    await line.getByRole("link", { name: fr.offerBox.read }).click();
    await expect(page).toHaveURL(new RegExp(`/job-digests/${digestId}/offres/${jobOfferIds[0]}$`));
    const pane = page.locator("aside.work-pane");
    await expect(pane.getByRole("heading", { level: 2, name: "Service Delivery Director" })).toBeFocused();
    const handle = page.getByRole("separator", { name: fr.conversationFirst.resize });
    await handle.focus();
    const before = Math.round((await pane.boundingBox())!.width);
    await page.keyboard.press("ArrowLeft");
    expect(Math.round((await pane.boundingBox())!.width)).toBeGreaterThan(before);

    // « Plus tard » acts as it does in Recherches d'offres: the entry leaves what is à traiter until Monday.
    await page.goto(`/job-digests/${digestId}`);
    await panelIconOf(page, fr.fiche.views.offers).click();
    await panel.getByRole("listitem", { name: "Programmatic Account Manager H/F - CDI" }).getByRole("button", { name: new RegExp(`^${fr.offerBox.later}`) }).click();
    await expect.poll(async () => (await (await page.request.get("/api/offer-box")).json()).entries.find((entry: { jobOffer: { id: string } }) => entry.jobOffer.id === jobOfferIds[1])?.state).toBe("later");
  });
});

// Issue #1377: on a phone, in the page of a Job Offer a Job Search found, « Enregistrer en candidature » stays within reach
// while its text is read. Once its place under the Match Score has scrolled out of sight it is docked at the bottom of the
// Work Pane's body, one action only, and works there; after saving, « Voir ma candidature » takes its place. At the end of
// the text it rests under it, covering none of it. Beside the conversation, on a wide screen, the same. Invented fixtures
// only: an employer and a site on a reserved domain (RFC 2606).
const PHONE = { width: 390, height: 844 };
const SAVE = fr.jobSearch.save as string;
const LAST_LINE = "Dernier paragraphe de cette offre inventée : rien après lui.";

/** A Candidate with a Profile, and its Job Search done with one long Job Offer; the page of that Job Offer. */
async function jobSearchWithLongOffer(page: Page, { detailed = false } = {}): Promise<{ address: string; jobOfferId: string; profileId: string }> {
  await signInWithMagicLink(page, newAddress("docked-action"));
  const candidateId = (await (await page.request.get("/api/auth/get-session")).json()).user.id as string;
  const profile = await page.request.post("/api/profiles", {
    data: {
      masterCv: { fullName: "Camille Ferrand", headline: "Contrôleuse de gestion", email: "camille.ferrand@example.fr", phone: "", location: "Rennes", summary: "", experience: [], education: [], skills: [], languages: [] },
      searchCriteria: { targetRole: "Contrôleuse de gestion", locations: ["Rennes"] },
    },
    headers: { origin },
  });
  expect(profile.status(), await profile.text()).toBe(201);
  const profileId = (await profile.json()).id as string;
  const paragraphs = Array.from({ length: 24 }, (_, index) => `Mission ${index + 1} : suivre le budget, préparer la clôture mensuelle et présenter les écarts aux équipes opérationnelles.`);
  const captured = await page.request.post("/api/job-offers", {
    data: {
      source: { url: `https://carrieres.exemple-industrie.example/offres/${Date.now()}-${Math.random().toString(36).slice(2, 8)}` },
      title: "Contrôleuse de gestion (H/F)",
      // A text of its own when detailed: the same text would be the Job Offer already stored, without these facts.
      content: [...(detailed ? ["Poste en CDI, hybride, rattaché à la direction financière."] : []), ...paragraphs, LAST_LINE].join("\n\n"),
      employer: "Exemple Industrie",
      location: "Rennes",
      // Every fact a Job Offer may have, as many do (#1381): their tiles push the action's place below a phone's screen.
      ...(detailed
        ? {
            contractType: "cdi",
            remoteWork: "hybrid",
            salary: { min: 42000, max: 50000 },
            requiredExperienceYears: 5,
            skills: ["Contrôle de gestion", "Clôture mensuelle", "Budget", "Reporting", "Excel", "SAP", "Power BI", "Analyse des écarts", "Prévisions", "Comptabilité analytique", "Trésorerie", "Consolidation", "Normes IFRS", "Tableaux de bord", "Contrôle interne", "Gestion de projet", "Anglais professionnel", "Pilotage de la performance"],
          }
        : {}),
    },
    headers: { origin },
  });
  expect(captured.status(), await captured.text()).toBe(200);
  const jobOfferId = (await captured.json()).id as string;
  // What the worker leaves behind: the Job Search, done, with its metrics (job-search-metrics.spec.ts reads every row's).
  const metrics = { funnel: { providerUrls: 1, fetched: 1, extracted: 1, alreadyStored: 0, afterDedup: 1, matched: 1 }, skipped: {}, costEur: 0, durationMs: 60_000 };
  const [search] = await query<{ id: string }>(
    "INSERT INTO job_search (candidate_id, profile_id, status, job_offer_ids, started_at, finished_at, metrics) VALUES ($1, $2, 'done', $3, now() - interval '1 minute', now(), $4) RETURNING id",
    [candidateId, profileId, [jobOfferId], JSON.stringify(metrics)],
  );
  return { address: `/recherches/${search!.id}/offres/${jobOfferId}`, jobOfferId, profileId };
}

/** The Work Pane's body, what scrolls in it, scrolled until `target`'s top reaches its top. */
async function scrollPaneTo(page: Page, target: string | "end") {
  await page.locator("aside.work-pane .work-pane-body").evaluate((body, to) => {
    if (to === "end") body.scrollTop = body.scrollHeight;
    else {
      const element = [...body.querySelectorAll("h2, p")].find((one) => one.textContent === to)!;
      body.scrollTop += element.getBoundingClientRect().top - body.getBoundingClientRect().top;
    }
  }, target);
}

test.describe("a Job Offer's action within reach while its text is read (#1377)", () => {
  test("on a phone, docked at the bottom once its place has scrolled away, one action, which saves the Application", async ({ page }) => {
    await page.setViewportSize(PHONE);
    const { address, jobOfferId, profileId } = await jobSearchWithLongOffer(page);
    await page.goto(address);
    const pane = page.locator("aside.work-pane");
    const body = pane.locator(".work-pane-body");
    await expect(pane.getByRole("heading", { level: 2, name: "Contrôleuse de gestion (H/F)" })).toBeVisible();
    const save = pane.getByRole("button", { name: SAVE });
    await expect(save).toBeInViewport();
    expect(await save.evaluate((button) => button.closest(".job-offer-action--docked") === null), "in its place at first").toBe(true);

    await scrollPaneTo(page, fr.jobOffer.contentTitle);
    await expect(pane.locator(".job-offer-action--docked")).toBeVisible();
    await expect(save).toHaveCount(1);
    await expect(save).toBeInViewport({ ratio: 1 });
    // At the bottom of the pane's body: above the iPhone's home indicator and above the Coach's box, if any.
    const bodyBox = (await body.boundingBox())!;
    const saveBox = (await save.boundingBox())!;
    expect(saveBox.y + saveBox.height).toBeLessThanOrEqual(bodyBox.y + bodyBox.height + 1);
    expect(saveBox.y, "in the lower part of the screen").toBeGreaterThan(PHONE.height / 2);
    const dockBox = (await pane.locator(".job-offer-action--docked").boundingBox())!;
    expect(Math.abs(dockBox.y + dockBox.height - (bodyBox.y + bodyBox.height)), "no line of the text under it").toBeLessThanOrEqual(1);
    const coachBox = pane.locator(".column-coach-box");
    if (await coachBox.isVisible()) expect(saveBox.y + saveBox.height).toBeLessThanOrEqual((await coachBox.boundingBox())!.y + 1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), "no page scrolling sideways").toBe(true);

    const axe = await new AxeBuilder({ page }).include("aside.work-pane").withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
    expect(axe.violations.map(({ id }) => id)).toEqual([]);

    // At the end of the text it rests under it: the last line whole, above it.
    await scrollPaneTo(page, "end");
    const lastLine = (await pane.getByText(LAST_LINE).boundingBox())!;
    const restingBox = (await pane.locator(".job-offer-action--docked").boundingBox())!;
    expect(lastLine.y + lastLine.height).toBeLessThanOrEqual(restingBox.y);
    await expect(pane.getByText(LAST_LINE)).toBeInViewport({ ratio: 1 });

    await scrollPaneTo(page, fr.jobOffer.contentTitle);
    await save.click();
    const seeApplication = pane.getByRole("link", { name: fr.jobSearch.seeApplication });
    await expect(seeApplication).toBeInViewport({ ratio: 1 });
    await expect(save).toHaveCount(0);
    await expect(seeApplication).toHaveCount(1);
    // Saved as an Application with the Profile searched.
    expect(await query("SELECT 1 FROM application WHERE job_offer_id = $1 AND profile_id = $2", [jobOfferId, profileId])).toHaveLength(1);

    // Back up to its place, it is there again, and the docked one gone.
    await body.evaluate((element) => (element.scrollTop = 0));
    await expect(pane.locator(".job-offer-action--docked")).toHaveCount(0);
    await expect(seeApplication).toBeInViewport();
  });

  test("beside the conversation on a wide screen, docked at the bottom of the Work Pane", async ({ page }) => {
    await page.setViewportSize(DESKTOP);
    const { address } = await jobSearchWithLongOffer(page);
    await page.goto(address);
    const pane = page.locator("aside.work-pane");
    const save = pane.getByRole("button", { name: SAVE });
    await expect(save).toBeVisible();

    await scrollPaneTo(page, fr.jobOffer.contentTitle);
    await expect(save).toHaveCount(1);
    await expect(save).toBeInViewport({ ratio: 1 });
    const paneBox = (await pane.boundingBox())!;
    const saveBox = (await save.boundingBox())!;
    expect(saveBox.x).toBeGreaterThanOrEqual(paneBox.x);
    expect(saveBox.y + saveBox.height).toBeLessThanOrEqual(paneBox.y + paneBox.height);
    expect(saveBox.y, "in the lower part of the pane").toBeGreaterThan(paneBox.y + paneBox.height / 2);
    // Docked at the very bottom of the pane's body: no line of the text shows under it.
    const bodyBox = (await pane.locator(".work-pane-body").boundingBox())!;
    const dockBox = (await pane.locator(".job-offer-action--docked").boundingBox())!;
    expect(Math.abs(dockBox.y + dockBox.height - (bodyBox.y + bodyBox.height))).toBeLessThanOrEqual(1);
  });
});

// Issue #1381: on a phone, the action is docked only once its place has been scrolled past, upwards. On opening, its place
// below the screen, no action shows, neither docked nor in its place; scrolling, it shows in its place, not docked; once
// its place has gone above, it is docked across the whole width, its text centred; back up past its place, below the
// screen again, nothing is docked.
test.describe("a Job Offer's action docked only once its place has been scrolled past (#1381)", () => {
  test("on a phone, nothing docked while its place is below the screen, then in its place, then docked across the width", async ({ page }) => {
    await page.setViewportSize(PHONE);
    const { address } = await jobSearchWithLongOffer(page, { detailed: true });
    await page.goto(address);
    const pane = page.locator("aside.work-pane");
    const body = pane.locator(".work-pane-body");
    const place = pane.locator(".job-offer-action:not(.job-offer-action--docked)");
    const dock = pane.locator(".job-offer-action--docked");
    const save = pane.getByRole("button", { name: SAVE });
    await expect(pane.getByRole("heading", { level: 2, name: "Contrôleuse de gestion (H/F)" })).toBeVisible();

    // On opening: its place below what the pane's body shows, and no action in sight.
    const bodyBox = (await body.boundingBox())!;
    expect((await place.boundingBox())!.y, "its place below the screen").toBeGreaterThanOrEqual(bodyBox.y + bodyBox.height);
    await expect(save).toHaveCount(1);
    await expect(dock).toHaveCount(0);
    await expect(save).not.toBeInViewport();

    // Scrolled until its place shows: there, not docked.
    await place.evaluate((element) => {
      const scroller = element.closest(".work-pane-body")!;
      scroller.scrollTop += element.getBoundingClientRect().bottom - scroller.getBoundingClientRect().bottom + 8;
    });
    await expect(save).toBeInViewport({ ratio: 1 });
    await expect(dock).toHaveCount(0);

    // Once its place is above, docked: across the whole width of the pane's body, its text centred.
    await scrollPaneTo(page, fr.jobOffer.contentTitle);
    await expect(dock).toBeVisible();
    await expect(save).toHaveCount(1);
    await expect(save).toBeInViewport({ ratio: 1 });
    const dockBox = (await dock.boundingBox())!;
    expect(Math.abs(dockBox.x - bodyBox.x), "from the pane's left edge").toBeLessThanOrEqual(1);
    expect(Math.abs(dockBox.width - bodyBox.width), "the pane's width").toBeLessThanOrEqual(1);
    const saveBox = (await save.boundingBox())!;
    const padding = await dock.evaluate((element) => {
      const style = getComputedStyle(element);
      return parseFloat(style.paddingLeft) + parseFloat(style.paddingRight);
    });
    expect(Math.abs(saveBox.width - (dockBox.width - padding)), "the button as wide as the dock").toBeLessThanOrEqual(1);
    expect(await save.evaluate((button) => getComputedStyle(button).justifyContent)).toBe("center");
    const label = await save.evaluate((button) => {
      const range = document.createRange();
      range.selectNodeContents(button);
      const text = range.getBoundingClientRect();
      const box = button.getBoundingClientRect();
      return { left: text.left - box.left, right: box.right - text.right };
    });
    expect(Math.abs(label.left - label.right), "its text centred").toBeLessThanOrEqual(2);

    // Back up past its place, which is below the screen again: nothing docked.
    await body.evaluate((element) => (element.scrollTop = 0));
    await expect(dock).toHaveCount(0);
    await expect(save).not.toBeInViewport();
  });
});
