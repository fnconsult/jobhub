import { readFileSync } from "node:fs";
import AxeBuilder from "./support/axe";
import {
  expect,
  test,
  type BrowserContext,
  type Locator,
  type Page,
} from "@playwright/test";
import pg from "pg";
import { MARIE_DUPONT_CV, pdfCv } from "../apps/web/src/cv/test-support";
import { signInWithMagicLink } from "./support/candidate";
import { chooseInTopBarMore, unfoldedEntryOf } from "./support/conversation";
import { newAddress } from "./support/mailbox";
import { subscribe } from "./support/plan";
import { entityLogosSettled, FIXTURE_LOGOS } from "./support/entity-logos";
import { comparesScreenshots, SCREENSHOT_WIDTHS } from "./support/screenshots";
import { expectTextContrast, showInTheme, themedName, THEMES } from "./support/theme";
import { readCv } from "./support/onboarding-summary";

// The Candidate's pages in the Design System (ADR-0053), their screenshot baselines, light and dark (#473), at three widths, in
// e2e/__screenshots__, failing CI on a visual difference; axe runs on each. Only the page (`#main`) is compared, or one
// component alone: the shell has its own baselines (shell-screenshots.spec.ts). How to update a baseline on purpose:
// docs/agents/screenshot-baselines.md.
// - Since #608 the pages are their conversations (ADR-0070): a menu's content is a card in its thread, an object's
//   Section is shot in the Work Pane beside its conversation.
// - Issue #467, in the Confort Density: Recherches d'offres (Job Offer cards with the Match Score ring), Candidatures
//   (the list as a Table), an Application's page (its Sections in tabs) and the quick actions on the home page.
//   Everything shown is fixed (titles, dates, scores) but the day an Application was saved, which is masked.
// - Issue #468: the Profile (its head, its Sections as tabs, its Master CV in cards, the ATS Score card, the save bar),
//   the File upload's states (empty, a file chosen, a file refused, a file being read) and « Documents adaptés » (the
//   saved Tailored CV in the Viewer, beside its aside). Dates are masked.
// - Issue #808: Activity's history in the Fiche (a Profile's, one entry unfolded) and the home page's Activité column.
//   Its times of day are set to one fixed time.
// - Issue #1295: one card of the Boîte de réception, « Voir l'offre sur <site> » under its tags with its site's logo. The
//   page's own shot above shows an empty Offer box (its Candidate's Job Search arrived before the box), so the card has
//   its own baselines.
// - Issue #1316 (ADR-0136): a Job Offer an Employer lookup found at its employer, its page (the Profile and its Match
//   Score, « Trouvée sur le site de l'employeur » and « Voir l'annonce reçue ») and its Offer box card, in French and in
//   English. The company, the offer and both links are invented.
const fr = JSON.parse(
  readFileSync("packages/shared/src/i18n/locales/fr.json", "utf8"),
);
const en = JSON.parse(
  readFileSync("packages/shared/src/i18n/locales/en.json", "utf8"),
);
const origin = process.env.E2E_WEB_ORIGIN!;
/** One run's Job Offers, kept apart from another run's in the same database. */
const tag = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
/** A date written out (« 30 octobre 2026 »), with its day of the week or not. */
const MONTHS =
  /\d{1,2} (janvier|février|mars|avril|mai|juin|juillet|août|septembre|octobre|novembre|décembre) \d{4}/;

const masterCv = {
  fullName: "Catherine Morel",
  headline: "Directrice administrative et financière",
  email: "",
  phone: "",
  location: "Lyon",
  summary: "Directrice financière, quinze ans en groupes industriels.",
  experience: [],
  education: [],
  skills: ["IFRS", "Consolidation", "SAP", "Contrôle de gestion"],
  languages: [],
};

/** The Job Offers found, each with what its card shows; posted on fixed days. */
const OFFERS = [
  {
    title: "Directrice administrative et financière (H/F)",
    employer: "Groupe Ferlac",
    location: "Lyon",
    contract: "cdi",
    remote: "hybrid",
    salary: [95_000, 120_000],
    skills: ["IFRS", "Consolidation", "SAP"],
    years: 12,
    postedAt: "2026-10-23T09:00:00Z",
    site: "apec.fr",
  },
  {
    title: "Responsable consolidation groupe",
    employer: "Seb Industrie",
    location: "Écully",
    contract: "cdi",
    remote: "on_site",
    salary: [80_000, 95_000],
    skills: ["Consolidation", "IFRS", "Power BI"],
    years: 8,
    postedAt: "2026-10-22T09:00:00Z",
    site: "welcometothejungle.com",
  },
  {
    title: "Contrôleuse de gestion senior",
    employer: "Boiron",
    location: "Messimy",
    contract: "cdd",
    remote: null,
    salary: [null, null],
    skills: ["Contrôle de gestion", "SAP", "Tableau"],
    years: 5,
    postedAt: null,
    site: "indeed.fr",
  },
  // Not found by the Job Search: saved from elsewhere, so the Job Search's third Job Offer stays unsaved.
  {
    title: "Directrice financière de transition",
    employer: "Descours & Cabaud",
    location: "Lyon",
    contract: "freelance",
    remote: "hybrid",
    salary: [null, null],
    skills: ["IFRS", "Trésorerie"],
    years: 15,
    postedAt: "2026-10-20T09:00:00Z",
    site: "michaelpage.fr",
  },
] as const;

async function query<T = Record<string, unknown>>(
  sql: string,
  values: unknown[] = [],
): Promise<T[]> {
  const db = new pg.Client({ connectionString: process.env.E2E_DATABASE_URL });
  await db.connect();
  try {
    return (await db.query(sql, values)).rows as T[];
  } finally {
    await db.end();
  }
}

/** Job Offers as a Job Search found them; `batch` keeps one set apart from another in the same run. */
async function insertJobOffers(
  offers: readonly (typeof OFFERS)[number][],
  batch = "",
): Promise<string[]> {
  const offerIds: string[] = [];
  for (const [index, offer] of offers.entries()) {
    const [row] = await query<{ id: string }>(
      `INSERT INTO job_offer (url_key, content_fingerprint, source_url, source_name, title, content, employer, location, contract_type, remote_work,
         salary_min, salary_max, skills, required_experience_years, posted_at, summary, summary_read_at, sector, sector_read_at, text_read_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, now(), 'Industrie', now(), now()) RETURNING id`,
      [
        `${offer.site}/offres/${tag}-${batch}${index}`,
        `candidate-pages-${tag}-${batch}${index}`,
        `https://www.${offer.site}/offres/${tag}-${batch}${index}`,
        offer.site,
        offer.title,
        `${offer.employer} recrute. Vos missions : piloter la clôture, encadrer l'équipe.`,
        offer.employer,
        offer.location,
        offer.contract,
        offer.remote,
        offer.salary[0],
        offer.salary[1],
        offer.skills,
        offer.years,
        offer.postedAt,
        `${offer.title} chez ${offer.employer}, à ${offer.location}.`,
      ],
    );
    offerIds.push(row!.id);
  }
  return offerIds;
}

/**
 * The metrics a done Job Search's worker records (#109): a seeded row carries them too, since every finished or failed
 * run has them (job-search-metrics.spec.ts checks the whole database, these rows included). Two minutes, `matched` offers.
 */
function doneRunMetrics(matched: number): string {
  return JSON.stringify({
    funnel: {
      providerUrls: matched,
      fetched: matched,
      extracted: matched,
      alreadyStored: 0,
      afterDedup: matched,
      matched,
    },
    skipped: {},
    costEur: 0,
    durationMs: 120_000,
  });
}

type Seeded = { profileId: string; applicationId: string };

/**
 * A Candidate with one Profile, its Job Search done on a fixed day with the first three Job Offers, and three
 * Applications: the first offer at « Entretien » with an Interview, the second « Postulée », the fourth « À postuler »
 * (the third stays unsaved, its card offering « Enregistrer en candidature »).
 */
async function seed(page: Page, email: string): Promise<Seeded> {
  const [candidate] = await query<{ id: string }>(
    `SELECT id FROM candidate WHERE email = $1`,
    [email],
  );
  const created = await page.request.post("/api/profiles", {
    headers: { origin },
    data: {
      masterCv,
      searchCriteria: {
        targetRole: "Directrice administrative et financière",
        locations: ["Lyon"],
        minSalary: 90_000,
        contractTypes: ["cdi"],
      },
    },
  });
  expect(created.status(), await created.text()).toBe(201);
  const profileId: string = (await created.json()).id;
  const offerIds = await insertJobOffers(OFFERS);
  await query(
    `INSERT INTO job_search (candidate_id, profile_id, status, job_offer_ids, started_at, finished_at, metrics) VALUES ($1, $2, 'done', $3, $4, $5, $6)`,
    [
      candidate!.id,
      profileId,
      offerIds.slice(0, 3),
      "2026-10-27T08:30:00Z",
      "2026-10-27T08:32:00Z",
      doneRunMetrics(3),
    ],
  );
  const applicationIds: string[] = [];
  for (const jobOfferId of [offerIds[0], offerIds[1], offerIds[3]]) {
    const saved = await page.request.post("/api/applications", {
      headers: { origin },
      data: { jobOfferId, profileId },
    });
    expect(saved.ok(), await saved.text()).toBe(true);
    applicationIds.push((await saved.json()).id);
  }
  const status = async (id: string, value: string) =>
    expect(
      (
        await page.request.patch(`/api/applications/${id}`, {
          headers: { origin },
          data: { status: value },
        })
      ).ok(),
    ).toBe(true);
  await status(applicationIds[0]!, "interview");
  await status(applicationIds[1]!, "applied");
  // Far ahead, as the Agenda's March 2030: Mes candidatures' card shows « Entretien le 12 mars » only while it lies
  // ahead of the server's real clock (#1325). A Friday, as 12 March 2027 was.
  const interview = await page.request.post(
    `/api/applications/${applicationIds[0]}/interviews`,
    {
      headers: { origin },
      data: {
        scheduledAt: "2032-03-12T14:30",
        durationMinutes: 60,
        format: "",
        place: "",
        note: "Avec la DRH et le directeur général.",
      },
    },
  );
  expect(interview.ok(), await interview.text()).toBe(true);
  return { profileId, applicationId: applicationIds[0]! };
}

/** The Master CV the Profile's screenshots (#468) show: every part of it filled. */
const profileMasterCv = {
  fullName: "Catherine Morel",
  headline: "Directrice administrative et financière",
  email: "catherine.morel@example.fr",
  phone: "06 11 22 33 44",
  location: "Lyon",
  summary:
    "Vingt ans de direction financière dans l'industrie : consolidation IFRS, trésorerie, refinancement.",
  experience: [
    {
      title: "Directrice administrative et financière",
      employer: "Groupe Sorelis",
      location: "Lyon",
      period: "2015 – aujourd'hui",
      description: "Refinancement de 45 M€ de dette.",
    },
    {
      title: "Responsable du contrôle de gestion",
      employer: "Valmont Distribution",
      location: "Villeurbanne",
      period: "2007 – 2015",
      description: "Clôtures mensuelles en cinq jours.",
    },
  ],
  education: [
    { degree: "Master Finance", institution: "IAE Lyon", year: "2004" },
  ],
  skills: ["Consolidation IFRS", "Trésorerie", "SAP"],
  languages: [{ name: "Anglais", level: "courant" }],
};

async function newProfile(page: Page): Promise<string> {
  const created = await page.request.post("/api/profiles", {
    headers: { origin },
    data: {
      masterCv: profileMasterCv,
      searchCriteria: {
        targetRole: "Directrice administrative et financière",
        locations: ["Lyon"],
        minSalary: 85000,
        contractTypes: ["cdi"],
      },
    },
  });
  expect(created.status(), await created.text()).toBe(201);
  return (await created.json()).id;
}

/** An Application with its Tailored CV proposed and saved through the HTTP API, every change accepted. */
async function applicationWithTailoredCv(page: Page): Promise<string> {
  const profileId = await newProfile(page);
  const captured = await page.request.post("/api/job-offers", {
    headers: { origin },
    data: {
      source: { url: "https://www.apec.fr/offres/daf-screenshots-468" },
      title: "Directeur administratif et financier",
      content:
        "Groupe Ferlac recrute son DAF. Vous pilotez la consolidation IFRS et la trésorerie du groupe, sur SAP.",
      employer: "Groupe Ferlac",
      location: "Lyon",
      skills: ["IFRS", "SAP"],
    },
  });
  expect(captured.status(), await captured.text()).toBe(200);
  const saved = await page.request.post("/api/applications", {
    headers: { origin },
    data: { jobOfferId: (await captured.json()).id, profileId },
  });
  expect(saved.ok(), await saved.text()).toBe(true);
  const id = (await saved.json()).id as string;
  const proposed = await page.request.post(
    `/api/applications/${id}/tailored-cv`,
    { headers: { origin }, data: { language: "fr" } },
  );
  expect(proposed.status(), await proposed.text()).toBe(200);
  const { revision, changes } = (await proposed.json()).proposal as {
    revision: string;
    changes: { id: string }[];
  };
  const kept = await page.request.post(
    `/api/applications/${id}/tailored-cv/save`,
    {
      headers: { origin },
      data: { revision, accepted: changes.map((change) => change.id) },
    },
  );
  expect(kept.status(), await kept.text()).toBe(200);
  return id;
}

/** The page drawn and still: Inter loaded, every finite animation over. */
async function settled(page: Page) {
  await page.evaluate(() => document.fonts.ready);
  await page.evaluate(() =>
    Promise.all(
      document
        .getAnimations()
        .filter(
          (animation) => animation.effect?.getTiming().iterations !== Infinity,
        )
        .map((animation) => animation.finished.catch(() => undefined)),
    ),
  );
}

/**
 * Today's date written out becomes one fixed date: masked, it still has the width of its text (« 31 octobre » is
 * narrower than « 30 octobre »), so the mask would move with the day. The baselines were drawn on 30 October 2026.
 */
async function fixDates(page: Page) {
  await page.evaluate((source) => {
    const pattern = new RegExp(
      `((lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche) )?${source}`,
      "g",
    );
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode())
      node.textContent = node.textContent!.replace(pattern, (_, weekday) =>
        weekday ? "vendredi 30 octobre 2026" : "30 octobre 2026",
      );
  }, MONTHS.source);
}

/**
 * Every time of day in Activity's history (« 14:32 », #808) becomes one fixed time: the entries' times change with the
 * run, and a masked one would still have its own digits' width.
 */
async function fixTimesOfDay(page: Page) {
  await page.evaluate(() => {
    for (const history of document.querySelectorAll(".activity-history")) {
      const walker = document.createTreeWalker(history, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node; node = walker.nextNode())
        node.textContent = node.textContent!.replace(/\b\d{2}:\d{2}\b/g, "09:30");
    }
  });
}

async function expectNoAxeViolations(page: Page, selector = "#main") {
  const results = await new AxeBuilder({ page })
    .include(selector)
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
    .analyze();
  expect(
    results.violations.map(({ id, nodes }) => ({
      id,
      nodes: nodes.map((node) => node.target.join(" ")),
    })),
  ).toEqual([]);
}

/**
 * In each theme (#473): axe on `target`, nothing off the side, in dark every text at AA, then, where screenshots are
 * compared, `target` against its baseline. The page is left light.
 */
async function check(
  page: Page,
  target: Locator,
  selector: string,
  name: string,
  width: number,
  whole = true,
) {
  for (const theme of THEMES) {
    await showInTheme(page, theme);
    await settled(page);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
      `${name}: the page's width`,
    ).toBeLessThanOrEqual(width);
    await expectNoAxeViolations(page, selector);
    if (theme === "dark") await expectTextContrast(page, name);
    if (!comparesScreenshots()) continue;
    // A page whole, its column drawn at once with nothing to scroll into view.
    if (whole)
      await page.setViewportSize({
        width,
        height: await page.evaluate(() => document.documentElement.scrollHeight),
      });
    await fixDates(page);
    await settled(page);
    // Only what `target` holds is masked. A mask is painted over its element wherever that is, on top of whatever
    // covers it: a date behind the save bar, which is stuck to the bottom over the Master CV, would paint its box into
    // the bar's screenshot, as wide as that day's name (« samedi », « vendredi »), and fail it on any other weekday.
    await expect(target).toHaveScreenshot(`${themedName(name, theme)}.png`, {
      mask: [
        target.getByText(MONTHS),
        target.locator(".provenance-line, .sidebar-count"),
        // An action's time so far in « En ce moment », which ticks (#1001).
        target.locator(".en-ce-moment .ai-activity-meta"),
      ],
    });
  }
  await showInTheme(page, "light");
}

test.describe("the Candidate's pages in the Design System (#467)", () => {
  let session: BrowserContext;
  let seeded: Seeded;
  test.beforeAll(async ({ browser }) => {
    session = await browser.newContext({
      baseURL: origin,
      locale: "fr-FR",
      colorScheme: "light",
    });
    const page = await session.newPage();
    const email = newAddress("candidate-pages-shots");
    await signInWithMagicLink(page, email);
    seeded = await seed(page, email);
    await page.close();
  });
  test.afterAll(async () => {
    await session.close();
  });

  /**
   * Since #608 each page is its conversation (ADR-0070): the menus' content is a card in the thread, an object's Section
   * opens in the Work Pane beside it. `target`: what is shot, the page (`#main`) or the Work Pane.
   */
  const PAGES = [
    {
      name: "recherches",
      path: () => "/recherches",
      // The Offer box is the page (ADR-0090, #815), its conversation after it.
      ready: (page: Page) => page.getByRole("region", { name: fr.conversationFirst.label }).locator(".offer-box"),
      component: "#main .offer-box .filter-chip",
      target: "#main",
      mask: () => [] as string[],
    },
    {
      name: "candidatures",
      path: () => "/candidatures",
      ready: (page: Page) => page.getByRole("region", { name: fr.conversationFirst.label }).locator(".chat-card"),
      component: "#main .chat-card .ds-card",
      target: "#main",
      mask: () => [] as string[],
    },
    {
      name: "application",
      path: () => `/candidatures/${seeded.applicationId}/entretiens`,
      ready: (page: Page) => page.locator("aside.work-pane").getByRole("region", { name: fr.application.interviewsTitle }),
      component: "aside.work-pane .ds-button",
      target: "aside.work-pane",
      mask: () => [] as string[],
    },
    {
      name: "home",
      path: () => "/",
      ready: (page: Page) => page.getByRole("navigation", { name: fr.quickActions.label }),
      component: ".quick-actions .ds-button",
      target: "#main",
      mask: () => [] as string[],
    },
  ] as const;

  for (const shot of PAGES) {
    test(`${shot.name}: in the Confort Density, matches its baseline at every width, and axe passes`, async () => {
      const page = await session.newPage();
      for (const { name, width, height } of SCREENSHOT_WIDTHS) {
        await page.setViewportSize({ width, height });
        await page.goto(shot.path());
        await expect(shot.ready(page)).toBeVisible({ timeout: 20_000 });
        await expect(page.locator(shot.component).first()).toBeAttached();
        for (const theme of THEMES) {
          await showInTheme(page, theme);
          await settled(page);
          // Nothing runs off the side: a wide table scrolls in its own frame.
          expect(
            await page.evaluate(() => document.documentElement.scrollWidth),
            `${name}: the page's width`,
          ).toBeLessThanOrEqual(width);
          await expectNoAxeViolations(page, shot.target);
          if (theme === "dark") await expectTextContrast(page, `${shot.name}-${name}`);
          if (comparesScreenshots()) {
            // The page whole, its column drawn at once with nothing to scroll into view.
            await page.setViewportSize({
              width,
              height: await page.evaluate(
                () => document.documentElement.scrollHeight,
              ),
            });
            await settled(page);
            await expect(page.locator(shot.target)).toHaveScreenshot(
              `${themedName(`${shot.name}-${name}`, theme)}.png`,
              { mask: shot.mask().map((selector) => page.locator(selector)) },
            );
          }
        }
        await showInTheme(page, "light");
      }
      await page.close();
    });
  }

  test("the home page's quick actions lead to Recherches d'offres and the Agenda, and put the focus in the box", async () => {
    const page = await session.newPage();
    await page.goto("/");
    const actions = page.getByRole("navigation", { name: fr.quickActions.label });
    await expect(actions.getByRole("link", { name: fr.quickActions.searchJobOffers })).toHaveAttribute("href", "/recherches");
    await expect(actions.getByRole("link", { name: fr.quickActions.scheduleInterview })).toHaveAttribute("href", "/agenda");
    await actions.getByRole("button", { name: fr.quickActions.askCoach }).click();
    await expect(page.getByRole("region", { name: fr.conversationFirst.label }).getByLabel(fr.coachPanel.messageLabel)).toBeFocused();
    await page.close();
  });

  // ADR-0009 on a phone (#608): Recherches d'offres, its Offer box (ADR-0090) listing every Profile's Job Offers, never
  // scrolls the page sideways. Without the worker: on the Standard Plan, for two Profiles, each Job Search seeded done.
  test("Recherches d'offres for every Profile does not scroll the page sideways at 375px", async ({ browser }) => {
    const context = await browser.newContext({ baseURL: origin, locale: "fr-FR", colorScheme: "light" });
    const page = await context.newPage();
    const email = newAddress("candidate-pages-all-profiles");
    await signInWithMagicLink(page, email);
    await subscribe(page, email, "standard");
    const [candidate] = await query<{ id: string }>(`SELECT id FROM candidate WHERE email = $1`, [email]);
    for (const [index, targetRole] of ["Directrice administrative et financière", "Responsable consolidation groupe"].entries()) {
      const created = await page.request.post("/api/profiles", {
        headers: { origin },
        data: { masterCv, searchCriteria: { targetRole, locations: ["Lyon"], minSalary: 90_000, contractTypes: ["cdi"] } },
      });
      expect(created.status(), await created.text()).toBe(201);
      const offerIds = await insertJobOffers(OFFERS.slice(0, 3), `all-${index}-`);
      await query(
        `INSERT INTO job_search (candidate_id, profile_id, status, job_offer_ids, started_at, finished_at, metrics) VALUES ($1, $2, 'done', $3, $4, $5, $6)`,
        [candidate!.id, (await created.json()).id, offerIds, "2026-10-27T08:30:00Z", "2026-10-27T08:32:00Z", doneRunMetrics(offerIds.length)],
      );
      // What the Job Search's report records (ADR-0090): its Job Offers in the Offer box, one line each.
      await query(
        `INSERT INTO offer_box_entry (candidate_id, job_offer_id, profile_id, first_arrival_at, arrival_sources)
         SELECT $1, id, $2, now(), jsonb_build_object('job_search', to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')) FROM job_offer WHERE id = ANY ($3::uuid[])
         ON CONFLICT DO NOTHING`,
        [candidate!.id, (await created.json()).id, offerIds],
      );
    }

    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto("/recherches");
    await expect(page.getByRole("region", { name: fr.conversationFirst.label }).locator(".offer-box")).toBeVisible();
    await settled(page);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), "sideways scroll at 375px").toBe(0);
    await context.close();
  });

  // Issue #1295: an Offer box card links to the offer's own address, « Voir l'offre sur <site> », its site's logo beside it.
  // Its Candidate's own: an offer arrived and posted today, on a site of the reserved `.test` domain whose logo is the
  // tests' fixture, kept in the logo store as the worker would. Nothing on it changes from run to run.
  test("an Offer box card: « Voir l'offre sur <site> » under its tags, its site's logo beside it, at every width (#1295)", async ({ browser }) => {
    const site = "emplois-captures.test";
    const context = await browser.newContext({ baseURL: origin, locale: "fr-FR", colorScheme: "light" });
    const page = await context.newPage();
    await signInWithMagicLink(page, newAddress("candidate-pages-offer-card"));
    const candidateId = (await (await page.request.get("/api/auth/get-session")).json()).user.id as string;
    const created = await page.request.post("/api/profiles", {
      headers: { origin },
      data: { masterCv, searchCriteria: { targetRole: "Contrôleuse de gestion", locations: ["Lyon"] } },
    });
    expect(created.status(), await created.text()).toBe(201);
    const logo = readFileSync(`${FIXTURE_LOGOS}/atelier-exemple.test.png`);
    await query(
      `INSERT INTO entity_logo (domain, status, png_64, png_128, source_url, fetched_at) VALUES ($1, 'ok', $2, $2, $3, now())
       ON CONFLICT (domain) DO UPDATE SET status = 'ok', png_64 = EXCLUDED.png_64, png_128 = EXCLUDED.png_128, fetched_at = now()`,
      [site, logo, `https://${site}/apple-touch-icon.png`],
    );
    const [offer] = await query<{ id: string }>(
      // A skill the CV shows, beside its place: its Match Score compares enough criteria to have a figure (#1376).
      `INSERT INTO job_offer (url_key, content_fingerprint, source_url, source_name, title, employer, location, content, posted_at, skills)
       VALUES ($1, $1, $2, $3, 'Contrôleuse de gestion senior', 'Rhône Industrie', 'Lyon (69)', 'Un poste.', now(), ARRAY['Contrôle de gestion']) RETURNING id`,
      [`offer-card-${tag}`, `https://www.${site}/offres/controleuse-de-gestion`, site],
    );
    await query(
      `INSERT INTO offer_box_entry (candidate_id, job_offer_id, profile_id, first_arrival_at, arrival_sources)
       VALUES ($1, $2, $3, now(), jsonb_build_object('job_search', to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')))`,
      [candidateId, offer!.id, (await created.json()).id],
    );

    for (const { name, width, height } of SCREENSHOT_WIDTHS) {
      await page.setViewportSize({ width, height });
      await page.goto("/recherches");
      const card = page.getByRole("region", { name: fr.conversationFirst.label }).locator(".offer-box-entry");
      await expect(card).toHaveCount(1, { timeout: 20_000 });
      const link = card.getByRole("link", { name: fr.jobOffer.sourceLink.replace("{{site}}", site) });
      await expect(link).toBeVisible();
      await card.scrollIntoViewIfNeeded();
      await entityLogosSettled(page);
      for (const theme of THEMES) {
        await showInTheme(page, theme);
        await settled(page);
        await expectNoAxeViolations(page, ".offer-box-entry");
        if (comparesScreenshots()) {
          await expect(card).toHaveScreenshot(`${themedName(`recherches-offer-card-${name}`, theme)}.png`);
        }
      }
      await showInTheme(page, "light");
    }
    await context.close();
  });

  test("an Application's Section opens in the Work Pane beside its conversation, marked in the Fiche (#603, #608)", async () => {
    const page = await session.newPage();
    await page.setViewportSize({ width: 1600, height: 900 });
    await page.goto(`/candidatures/${seeded.applicationId}/entretiens`);
    const pane = page.locator("aside.work-pane");
    await expect(pane.getByRole("heading", { level: 2, name: fr.application.sections.entretiens })).toBeVisible();
    await expect(page.getByRole("region", { name: fr.conversationFirst.label })).toBeVisible();
    const fiche = page.getByRole("complementary", { name: fr.fiche.label });
    await expect(fiche.getByRole("link", { name: fr.application.sections.entretiens })).toHaveAttribute("aria-current", "page");
    // Beside the conversation, never over it.
    const main = (await page.getByRole("main").boundingBox())!;
    expect(main.x + main.width).toBeLessThanOrEqual((await pane.boundingBox())!.x + 1);
    await page.close();
  });
});

test.use({ colorScheme: "light" });

test.describe("Candidate pages in the Design System (#468)", () => {
  test("the Profile: its head, its Sections as tabs, its Master CV in cards, the ATS Score card and the save bar", async ({
    page,
  }) => {
    await signInWithMagicLink(page, newAddress("shots-profile"));
    const id = await newProfile(page);
    for (const { name, width, height } of SCREENSHOT_WIDTHS) {
      await page.setViewportSize({ width, height });
      // The Master CV, a Section of the Profile, opens in the Work Pane beside its conversation (#605, #608).
      await page.goto(`/profils/${id}/cv-de-reference`);
      const cv = page.locator("aside.work-pane").getByRole("region", { name: fr.profile.masterCv });
      await expect(cv.getByLabel(fr.cvReview.summary)).toBeVisible();
      await check(
        page,
        page.locator("aside.work-pane"),
        "aside.work-pane",
        `profile-${name}`,
        width,
      );

      // An edit waits in the save bar, stuck to the bottom.
      await page.setViewportSize({ width, height });
      await cv
        .getByLabel(fr.cvReview.headline)
        .fill("Directrice financière groupe");
      const bar = page.getByRole("region", {
        name: fr.profilePage.savebarLabel,
      });
      await expect(bar).toBeVisible();
      await check(page, bar, "aside.work-pane", `profile-savebar-${name}`, width, false);
    }
  });

  // One test per width (PR #1021): its four states in both themes, axe on each, are 8 checks. All three widths in one test
  // took 44 s to 56 s on CI as /profils/nouveau grew into the onboarding (#1009, #1010), and a slower runner went past the
  // 60 s timeout.
  for (const { name, width, height } of SCREENSHOT_WIDTHS) {
    test(`the File upload's states: empty, a file chosen, a file refused, a file being read (${name})`, async ({
      page,
    }) => {
      await signInWithMagicLink(page, newAddress(`shots-upload-${name}`));
      const upload = page.locator(".ds-upload");
      const input = page.getByLabel(fr.cvUpload.fileLabel);
      await page.setViewportSize({ width, height });
      await page.goto("/profils/nouveau");
      await page.waitForLoadState("networkidle");
      await check(
        page,
        page.locator("#main"),
        "#main",
        `upload-empty-${name}`,
        width,
      );

      await page.setViewportSize({ width, height });
      await input.setInputFiles({
        name: "CV-Marie-Dupont.pdf",
        mimeType: "application/pdf",
        buffer: Buffer.alloc(10 * 1024 * 1024 + 1, 0x20),
      });
      await expect(upload.locator(".ds-note")).toHaveText(
        fr.cvUpload.errors.too_large,
      );
      await check(
        page,
        upload,
        "#main",
        `upload-refused-${name}`,
        width,
        false,
      );

      await input.setInputFiles({
        name: "CV-Marie-Dupont.pdf",
        mimeType: "application/pdf",
        buffer: Buffer.from(
          pdfCv([...MARIE_DUPONT_CV, "Divers", "E2E_CV_SLOW"]),
        ),
      });
      await expect(upload.locator(".ds-upload__file")).toContainText(
        "CV-Marie-Dupont.pdf",
      );
      await check(page, upload, "#main", `upload-chosen-${name}`, width, false);

      await readCv(page);
      await expect(upload.locator(".ds-upload__step")).toBeVisible();
      await check(
        page,
        upload,
        "#main",
        `upload-reading-${name}`,
        width,
        false,
      );
      await upload
        .getByRole("button", { name: fr.aiActivity.live.stop.cv_reading })
        .click();
      await expect(upload.locator(".ds-upload__step")).toHaveCount(0);
    });
  }

  // Issue #1052: once « Lire mon CV » is pressed, and before the CV leaves for the AI, the thread proposes the EU AI Consent
  // in one line of the coach, its two answers of the same weight above the box, neither pre-selected.
  for (const { name, width, height } of SCREENSHOT_WIDTHS.filter((each) => each.name !== "tablet")) {
    test(`the EU AI Consent proposed before the CV is read (#1052, ${name})`, async ({ page }) => {
      await signInWithMagicLink(page, newAddress(`shots-eu-ai-consent-${name}`));
      await page.setViewportSize({ width, height });
      await page.goto("/profils/nouveau");
      await page.waitForLoadState("networkidle");
      await page.getByLabel(fr.cvUpload.fileLabel).setInputFiles({ name: "CV-Marie-Dupont.pdf", mimeType: "application/pdf", buffer: Buffer.from(pdfCv(MARIE_DUPONT_CV)) });
      await page.getByRole("button", { name: fr.cvUpload.submit, exact: true }).click();
      await expect(page.getByRole("button", { name: fr.euAiConsent.notNow, exact: true })).toBeVisible();
      await check(page, page.locator("#main"), "#main", `eu-ai-consent-offer-${name}`, width, false);
    });
  }

  // Issue #1003 (ADR-0106): a CV read on « Créer un profil » shows in Activité, not in the thread (which says so in one
  // line of the coach). On a computer, the side panel opens by itself as the reading starts: « Lecture de votre profil »
  // under way in « En ce moment » (the fake reading takes 30 s: E2E_CV_SLOW); once read, « Création du profil »'s part
  // « Lecture du CV » with the fields read, those a CV does not give said absent in italics. The motion is reduced, so the
  // fields show at once and the glyphs stand still; the time so far and the times of day are fixed or masked.
  test("a CV read in Activité: « Lecture de votre profil » in « En ce moment », then the fields read (#1003)", async ({ page }) => {
    test.setTimeout(240_000);
    await page.emulateMedia({ reducedMotion: "reduce" });
    const desktop = SCREENSHOT_WIDTHS.find((each) => each.name === "desktop")!;
    await signInWithMagicLink(page, newAddress("shots-cv-reading"));
    await page.setViewportSize({ width: desktop.width, height: 1400 });
    await page.goto("/profils/nouveau");
    await page.waitForLoadState("networkidle");
    const icon = page.getByRole("banner").getByRole("button", { name: new RegExp(`^${fr.aiActivity.label}`) });
    // The first welcome (#1051): split in two from the first question, Activité beside the conversation.
    await expect(icon).toHaveAttribute("aria-expanded", "true");
    await page.getByLabel(fr.cvUpload.fileLabel).setInputFiles({
      name: "CV-Marie-Dupont.pdf",
      mimeType: "application/pdf",
      buffer: Buffer.from(pdfCv([...MARIE_DUPONT_CV, "Divers", "E2E_CV_SLOW"])),
    });
    await readCv(page);
    // Still open beside the conversation as the reading starts (#1001, #1051).
    await expect(icon).toHaveAttribute("aria-expanded", "true");
    const activity = page.getByRole("complementary", { name: fr.fiche.views.activity, exact: true });
    const now = activity.getByRole("region", { name: fr.aiActivity.live.now });
    await expect(now.getByRole("list", { name: fr.newProfile.fromCv.building })).toBeVisible();
    await expect(page.getByText(fr.newProfile.fromCv.reading)).toBeVisible();
    await check(page, page.locator("body"), "body", "cv-reading-activity-now", desktop.width, false);

    await expect(page.getByText(fr.newProfile.fromCv.questionsStart)).toBeVisible({ timeout: 60_000 });
    const entry = await unfoldedEntryOf(page, new RegExp(`^${fr.aiActivity.kinds.profile_creation}$`));
    const part = entry.locator('[data-kind="cv_reading"]');
    await expect(part.getByRole("term")).toHaveCount(6);
    await expect(part.getByRole("definition").filter({ hasText: fr.newProfile.fromCv.missing })).toHaveCount(2);
    await fixTimesOfDay(page);
    await check(page, page.locator("body"), "body", "cv-reading-activity-read", desktop.width, false);
  });

  // Issue #1004 (ADR-0106): at the end of creating a Profile, « Ai-je bien compris ? » and the summary Jobbbox composes, its
  // key items strong, « Voir le détail », « Modifier » and « Cela semble correct ». A Profile born and not finished is
  // resumed at it; its jobs dated to a closed year, so the years of experience do not change from one year to the next.
  test("the onboarding's summary: « Ai-je bien compris ? » and its card (#1004)", async ({
    page,
  }) => {
    await signInWithMagicLink(page, newAddress("shots-onboarding-summary"));
    const created = await page.request.post("/api/profiles", {
      headers: { origin },
      data: {
        masterCv: {
          ...profileMasterCv,
          experience: profileMasterCv.experience.map((job) => ({
            ...job,
            period: job.period.replace("aujourd'hui", "2025"),
          })),
        },
        searchCriteria: {
          targetRole: "Directrice administrative et financière",
          locations: ["Lyon", "Grenoble"],
          minSalary: 85000,
          contractTypes: ["cdi"],
          remoteWorkOptions: ["hybrid"],
        },
        onboarding: "in_progress",
      },
    });
    expect(created.status(), await created.text()).toBe(201);
    const { id } = await created.json();
    // The welcome panel closed for good (« Ne plus afficher »): the thread opens on the summary, not on the panel.
    await page.goto(`/profils/nouveau?profil=${id}`);
    // The ✕ sends its DELETE without waiting for it: wait for the answer, or the next goto can abort it.
    await Promise.all([
      page.waitForResponse((response) => response.request().method() === "DELETE" && response.url().endsWith("/api/coach/welcome")),
      page.getByRole("button", { name: fr.conversationFirst.closeWelcome }).click(),
    ]);
    for (const { name, width } of SCREENSHOT_WIDTHS) {
      // A screen tall enough for the whole card in the thread, which scrolls within the page.
      await page.setViewportSize({ width, height: 1400 });
      await page.goto(`/profils/nouveau?profil=${id}`);
      await page.waitForLoadState("networkidle");
      await expect(
        page.getByRole("region", { name: fr.onboardingSummary.title }),
      ).toBeVisible();
      await expect(page.getByRole("button", { name: fr.conversationFirst.closeWelcome })).toHaveCount(0);
      await check(page, page.locator("#main"), "#main", `onboarding-summary-${name}`, width);
    }
  });

  // Issue #808 (ADR-0086), #980: the side panel's « Activité » view holds Activity's history, by day, one row per
  // entry, an entry unfolding its detail. On a Profile's page, « Création du profil » (#810): Version 1 of its Master CV and
  // the ATS Score Jobbbox's rules gave it, its parts: no AI, so nothing changes from run to run but the time of day, set to
  // a fixed one before the shot.
  test("Activity's history in the Fiche and in the Activité column: its rows by day, one unfolded (#808)", async ({
    page,
  }) => {
    await signInWithMagicLink(page, newAddress("shots-activity"));
    const id = await newProfile(page);
    const scored = await page.request.post(`/api/profiles/${id}/ats-score`, {
      headers: { origin },
    });
    expect(scored.ok(), await scored.text()).toBe(true);
    const activity = page
      .getByRole("banner")
      .getByRole("button", { name: new RegExp(`^${fr.aiActivity.label}`) });
    const fiche = page.getByRole("complementary", {
      name: fr.fiche.views.activity,
      exact: true,
    });
    // « Aujourd'hui » is the day of the browser's clock, in its time zone: the Candidate's (CI's: UTC). A run across its
    // midnight, between the creation and the shots, would find « Création du profil » under « Le 12/11 » instead (PR
    // #1021). The browser's clock is held at the creation's own time, read in the history, so it is « today » whenever the
    // suite runs; its timers still run.
    const desktop = SCREENSHOT_WIDTHS.find((each) => each.name === "desktop")!;
    await page.setViewportSize({ width: desktop.width, height: desktop.height });
    await page.goto(`/profils/${id}`);
    await page.waitForLoadState("networkidle");
    if ((await activity.getAttribute("aria-expanded")) !== "true") await activity.click();
    const createdAt = await fiche
      .locator(".activity-entry-row")
      .filter({ hasText: fr.aiActivity.kinds.profile_creation })
      .locator("time")
      .getAttribute("datetime");
    expect(createdAt, "the creation's time").toBeTruthy();
    await page.clock.setFixedTime(new Date(createdAt!));
    for (const { name, width, height } of SCREENSHOT_WIDTHS) {
      await page.setViewportSize({ width, height });
      await page.goto(`/profils/${id}`);
      // AI Activity's icon shows the side panel on « Activité » (#980), wherever it is: beside the page, or over it. The panel
      // stays as it was left: on « Activité » already at a width where it was shown before. On a phone, « Activité » is
      // under the compact Top Bar's « … » (#897).
      await page.waitForLoadState("networkidle");
      if (name === "phone") {
        await chooseInTopBarMore(page, fr.fiche.activity);
        await expect(fiche).toBeVisible();
      } else {
        if ((await activity.getAttribute("aria-expanded")) !== "true") await activity.click();
        await expect(activity).toHaveAttribute("aria-expanded", "true");
      }
      const today = fiche
        .getByRole("region", { name: fr.aiActivity.history.title })
        .getByRole("region", { name: fr.aiActivity.history.today });
      const creation = today
        .locator(".activity-entry-row")
        .filter({ hasText: fr.aiActivity.kinds.profile_creation });
      if ((await creation.getAttribute("aria-expanded")) !== "true") await creation.click();
      await expect(creation).toHaveAttribute("aria-expanded", "true");
      await fixTimesOfDay(page);
      // Its history alone: the Fiche scrolls on its own, so the whole of it never shows at once.
      await check(page, fiche.locator(".activity-history"), "aside.fiche", `activity-fiche-${name}`, width, false);

      // The home page's column is Activité alone (#607), with the same history: here, nothing yet.
      await page.goto("/");
      await page.waitForLoadState("networkidle");
      if ((await activity.getAttribute("aria-expanded")) !== "true") await activity.click();
      await expect(activity).toHaveAttribute("aria-expanded", "true");
      const column = page.getByRole("complementary", {
        name: fr.fiche.activity,
        exact: true,
      });
      await expect(
        column.getByRole("region", { name: fr.aiActivity.history.title }),
      ).toContainText(fr.aiActivity.history.empty);
      await check(page, column, ".activity-column", `activity-column-${name}`, width, false);
    }
  });

  test("« Documents adaptés »: the saved Tailored CV in the Viewer, beside its aside", async ({
    page,
  }) => {
    await signInWithMagicLink(page, newAddress("shots-documents"));
    const id = await applicationWithTailoredCv(page);
    for (const { name, width, height } of SCREENSHOT_WIDTHS) {
      await page.setViewportSize({ width, height });
      await page.goto(`/candidatures/${id}/documents`);
      const viewer = page.getByRole("toolbar", {
        name: fr.designSystem.viewer.toolbar,
      });
      await expect(viewer).toContainText(/Page 1 sur \d/);
      await expect(
        page.getByRole("img", { name: /^Page 1 sur \d$/ }),
      ).toBeVisible();
      // In the Work Pane beside the Application's conversation (#603, #608).
      await check(
        page,
        page.locator("aside.work-pane"),
        "aside.work-pane",
        `documents-${name}`,
        width,
      );
    }
  });
});

// Issue #1001 (ADR-0106): the offered Job Search on /profils/nouveau is AI Activity's, « ici » in « En ce moment » with its
// steps, its run's measures, its sources and the criteria it is narrowed with; the thread keeps one line of the coach. The
// page shot whole with its side panel on « Activité », on a computer (beside the conversation) and on a phone (over it).
// Nothing runs the worker here: the run's measures are written on the Job Search as the worker writes them, with three Job
// Offers found, and the motion is reduced so that the live glyphs stand still; its time so far is masked.
test.describe("the onboarding's search in Activity (#1001)", () => {
  const PHONE_AND_COMPUTER = SCREENSHOT_WIDTHS.filter(({ name }) => name !== "tablet");

  test("« ici » in « En ce moment », its counters the run's own measures", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    for (const { name, width, height } of PHONE_AND_COMPUTER) {
      const email = newAddress(`shots-search-activity-${name}`);
      await signInWithMagicLink(page, email);
      await page.setViewportSize({ width, height });
      await page.goto("/profils/nouveau");
      // The scripted questions (#1002's fallback, the AI unavailable): the same answers, so the same Activity, every run.
      await page.getByLabel(fr.coachPanel.messageLabel).fill("Je n'ai pas de CV à jour E2E_AI_DOWN");
      await page.getByRole("button", { name: fr.coachPanel.send, exact: true }).click();
      await expect(page.getByText(fr.newProfile.interview.fallback)).toBeVisible();
      for (const said of ["Directrice administrative et financière", "Lyon", "Catherine Morel"]) {
        await page.getByLabel(fr.questionnaire.answerLabel).fill(said);
        await page.getByRole("button", { name: fr.coachPanel.send, exact: true }).click();
      }
      await expect(page.getByText(fr.newProfile.offeredSearchStarted)).toBeVisible();

      // The worker's measures, written as it writes them while it searches.
      const [search] = await query<{ id: string }>(
        "SELECT s.id FROM job_search s JOIN candidate c ON c.id = s.candidate_id WHERE c.email = $1 AND s.offered = 'first'",
        [email],
      );
      const jobOfferIds = await insertJobOffers(OFFERS.slice(0, 3), `activity-${name}-`);
      const live = {
        step: "search",
        sources: [
          { source: "france_travail", state: "searched" },
          { source: "fantastic_jobs", state: "searched" },
          { source: "web_search", state: "searching" },
          { source: "ats_apis", state: "waiting" },
        ],
        pagesRead: 27,
        offersAnalysed: 3,
        matched: null,
        jobOfferIds,
      };
      await query("UPDATE job_search SET live = $2::jsonb WHERE id = $1", [search!.id, JSON.stringify(live)]);

      // AI Activity's icon (on a phone, the compact Top Bar's « Activité », shown while an action runs, ADR-0101).
      const icon = page.getByRole("banner").getByRole("button", { name: new RegExp(`^${fr.aiActivity.label}`) });
      if ((await icon.getAttribute("aria-expanded")) !== "true") await icon.click();
      const activity = page.getByRole("complementary", { name: fr.fiche.views.activity, exact: true });
      const entry = activity
        .getByRole("region", { name: fr.aiActivity.live.now })
        .getByRole("article", { name: `${fr.aiActivity.kinds.job_search} · Directrice administrative et financière` });
      await expect(entry.locator(".ds-stat__value")).toHaveText(["3 sur 4", "27", "3", /^\d$/]);
      await fixTimesOfDay(page);
      // A screen tall enough for the whole entry in the panel, which scrolls on its own: its steps, figures, sources and
      // criteria, under the Context bar.
      await page.setViewportSize({ width, height: 1800 });
      await expect(entry.getByText(fr.onboardingSearch.refined)).toBeInViewport();
      await check(page, page.locator("body"), "body", `onboarding-search-activity-${name}`, width, false);
      await page.context().clearCookies();
    }
  });
});

// Issue #1316 (ADR-0136): an alert's offer on LinkedIn, found by the Employer lookup on its employer's Greenhouse board,
// is a shared Job Offer at the employer's address that keeps the alert's link as its Job board alias. Seeded as the
// worker leaves it (e2e/email-intake-employer-lookup.spec.ts drives the worker itself): the Job Offer, its alias, and the
// Candidate's Offer box entry arrived by email. Its page shows the Profile with its Match Score, and beside « Voir l'offre
// sur <site> » the line « Trouvée sur le site de l'employeur · Voir l'annonce reçue »; its card shows the same line. In
// French and in English, light and dark, at every width. Every name and link is invented.
test.describe("a Job Offer found at its employer by the Employer lookup (#1316, ADR-0136)", () => {
  for (const [language, words] of [["fr", fr], ["en", en]] as const) {
    test(`its page and its Offer box card: the Profile's Match Score, « ${words.jobOffer.foundAt.employer} » and « ${words.jobOffer.receivedPosting} » (${language})`, async ({ browser }) => {
      const context = await browser.newContext({ baseURL: origin, locale: language === "fr" ? "fr-FR" : "en-US", colorScheme: "light" });
      const page = await context.newPage();
      await signInWithMagicLink(page, newAddress(`candidate-pages-found-at-employer-${language}`));
      if (language === "en") {
        const switched = await page.request.post("/api/auth/update-user", { data: { interfaceLanguage: "en" }, headers: { origin } });
        expect(switched.status(), await switched.text()).toBe(200);
      }
      const candidateId = (await (await page.request.get("/api/auth/get-session")).json()).user.id as string;
      const created = await page.request.post("/api/profiles", {
        headers: { origin },
        data: { masterCv, searchCriteria: { targetRole: "Directrice administrative et financière", locations: ["Lyon"], contractTypes: ["cdi"] } },
      });
      expect(created.status(), await created.text()).toBe(201);
      const profile = (await created.json()) as { id: string; name: string };
      const [offer] = await query<{ id: string }>(
        `INSERT INTO job_offer (url_key, content_fingerprint, source_url, source_name, title, employer, location, contract_type, remote_work,
           salary_min, salary_max, skills, required_experience_years, content, posted_at)
         VALUES ($1, $1, 'https://job-boards.greenhouse.io/exemple-industrie/jobs/7005', NULL, 'Directrice administrative et financière (H/F)',
           'Société Exemple Industrie', 'Lyon', 'cdi', 'hybrid', 95000, 120000, $2, 12,
           'Société Exemple Industrie recrute sa directrice administrative et financière. Vos missions : piloter la clôture et la consolidation, encadrer l''équipe.', now())
         RETURNING id`,
        [`found-at-employer-${tag}-${language}`, ["IFRS", "Consolidation", "SAP"]],
      );
      await query(`INSERT INTO job_board_alias (url_key, url, job_offer_id, found_by) VALUES ($1, 'https://www.linkedin.com/jobs/view/4000000001/', $2, 'employer')`, [
        `linkedin.com/jobs/view/found-at-employer-${tag}-${language}`,
        offer!.id,
      ]);
      await query(
        `INSERT INTO offer_box_entry (candidate_id, job_offer_id, profile_id, first_arrival_at, arrival_sources)
         VALUES ($1, $2, $3, now(), jsonb_build_object('email', to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')))`,
        [candidateId, offer!.id, profile.id],
      );

      for (const { name, width, height } of SCREENSHOT_WIDTHS) {
        await page.setViewportSize({ width, height });
        // The Job Offer's page: the Profile to save it with and its Match Score, then the source and the line.
        await page.goto(`/offres/${offer!.id}`);
        const main = page.locator("#main");
        const found = main.locator(".job-offer-found-at");
        await expect(found).toContainText(words.jobOffer.foundAt.employer, { timeout: 20_000 });
        await expect(found.getByRole("link", { name: words.jobOffer.receivedPosting })).toBeVisible();
        await expect(main.getByLabel(words.jobOffer.profileLabel)).toHaveValue(profile.id);
        await expect(main.locator(".profile-match .score")).toHaveText(/\d/);
        // Its Posting date (#1358), seeded as now(): a day written out, then one fixed day, as fixDates does for a French
        // date, so the English one (« December 12, 2026 ») does not change the screen from one day to the next.
        const postedOn = main.locator(".job-offer-details dt", { hasText: words.jobOffer.postedAt }).locator("+ dd");
        await expect(postedOn).toHaveText(language === "fr" ? MONTHS : /^[A-Z][a-z]+ \d{1,2}, \d{4}$/);
        await postedOn.evaluate((element, text) => (element.textContent = text), language === "fr" ? "30 octobre 2026" : "October 30, 2026");
        await entityLogosSettled(page);
        await check(page, main, "#main", `found-at-employer-offer-${language}-${name}`, width);

        // Its card in the Boîte de réception: the Match Score, the Profile and the same line.
        await page.setViewportSize({ width, height });
        await page.goto("/recherches");
        const card = page.getByRole("region", { name: words.conversationFirst.label }).locator(".offer-box-entry");
        await expect(card).toHaveCount(1, { timeout: 20_000 });
        const line = card.locator(".offer-box-found-at");
        await expect(line).toContainText(words.jobOffer.foundAt.employer);
        await expect(line.getByRole("link", { name: words.offerBox.receivedPostingLabel.replace("{{title}}", "Directrice administrative et financière (H/F)") })).toBeVisible();
        await card.scrollIntoViewIfNeeded();
        await entityLogosSettled(page);
        await check(page, card, ".offer-box-entry", `found-at-employer-card-${language}-${name}`, width, false);
      }
      await context.close();
    });
  }
});
