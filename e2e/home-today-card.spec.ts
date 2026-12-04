import { existsSync, readFileSync, readdirSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import pg from "pg";
import { signInWithMagicLink } from "./support/candidate";
import { newAddress } from "./support/mailbox";

// Issue #983 (follow-up to #979): the web's home page takes the app's card, « Votre point du jour » (« Pour commencer »
// without a Profile), in the Introduction, and the note « L'application est en cours de construction. » (`home.comingSoon`)
// is gone from the connected home page, every Free conversation and the Visitor's `/`. Driven through the built web app's
// pages, as a Candidate and as a Visitor see them.
const fr = JSON.parse(readFileSync("packages/shared/src/i18n/locales/fr.json", "utf8"));
const en = JSON.parse(readFileSync("packages/shared/src/i18n/locales/en.json", "utf8"));
const origin = process.env.E2E_WEB_ORIGIN!;
const NOTE_FR = "L'application est en cours de construction.";
const tag = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const tr = (template: string, values: Record<string, string>) => template.replace(/\{\{(\w+)\}\}/g, (_, key: string) => values[key] ?? "");

async function query<T = Record<string, unknown>>(sql: string, values: unknown[] = []): Promise<T[]> {
  const db = new pg.Client({ connectionString: process.env.E2E_DATABASE_URL });
  await db.connect();
  try {
    return (await db.query(sql, values)).rows as T[];
  } finally {
    await db.end();
  }
}

const conversation = (page: Page) => page.getByRole("region", { name: fr.conversationFirst.label });
const introduction = (page: Page) => conversation(page).getByRole("list", { name: fr.coachPanel.messagesLabel }).getByRole("listitem").first();

const masterCv = {
  fullName: "Catherine Morel",
  headline: "Directrice administrative et financière",
  email: "",
  phone: "",
  location: "Lyon",
  summary: "Directrice financière, quinze ans en groupes industriels.",
  experience: [],
  education: [],
  skills: ["IFRS", "Consolidation"],
  languages: [],
};

/** A Candidate with a Profile, two offers waiting in its Offer box, and an Interview in ten days. */
async function seedProfile(page: Page, email: string): Promise<void> {
  const [candidate] = await query<{ id: string }>(`SELECT id FROM candidate WHERE email = $1`, [email]);
  const created = await page.request.post("/api/profiles", {
    headers: { origin },
    data: { masterCv, searchCriteria: { targetRole: "Directrice administrative et financière", locations: ["Lyon"], minSalary: 90_000, contractTypes: ["cdi"] } },
  });
  expect(created.status(), await created.text()).toBe(201);
  const profileId: string = (await created.json()).id;
  const offerIds: string[] = [];
  for (let index = 0; index < 3; index++) {
    const [row] = await query<{ id: string }>(
      `INSERT INTO job_offer (url_key, content_fingerprint, source_url, source_name, title, content, employer, location, contract_type, remote_work,
         salary_min, salary_max, skills, required_experience_years, posted_at, summary, summary_read_at, sector, sector_read_at, text_read_at)
       VALUES ($1, $2, $3, 'apec.fr', $4, 'Missions : piloter la clôture.', 'Groupe Ferlac', 'Lyon', 'cdi', 'hybrid', 95000, 120000, $5, 12, now(), 'Une offre.', now(), 'Industrie', now(), now()) RETURNING id`,
      [`apec.fr/offres/home-card-${tag}-${index}`, `home-card-${tag}-${index}`, `https://www.apec.fr/offres/home-card-${tag}-${index}`, `Directrice financière ${index} (H/F)`, ["IFRS"]],
    );
    offerIds.push(row!.id);
  }
  // The first two wait in the Offer box (« offres à traiter »); the third is saved as an Application with an Interview.
  await query(
    `INSERT INTO offer_box_entry (candidate_id, job_offer_id, profile_id, first_arrival_at, arrival_sources)
     SELECT $1, id, $2, now(), jsonb_build_object('job_search', to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')) FROM job_offer WHERE id = ANY ($3::uuid[])
     ON CONFLICT DO NOTHING`,
    [candidate!.id, profileId, offerIds.slice(0, 2)],
  );
  const saved = await page.request.post("/api/applications", { headers: { origin }, data: { jobOfferId: offerIds[2], profileId } });
  expect(saved.ok(), await saved.text()).toBe(true);
  const applicationId: string = (await saved.json()).id;
  expect((await page.request.patch(`/api/applications/${applicationId}`, { headers: { origin }, data: { status: "interview" } })).ok()).toBe(true);
  const at = new Date(Date.now() + 10 * 24 * 3600 * 1000);
  const local = `${at.getFullYear()}-${String(at.getMonth() + 1).padStart(2, "0")}-${String(at.getDate()).padStart(2, "0")}T14:30`;
  const interview = await page.request.post(`/api/applications/${applicationId}/interviews`, {
    headers: { origin },
    data: { scheduledAt: local, durationMinutes: 60, format: "", place: "", note: "" },
  });
  expect(interview.ok(), await interview.text()).toBe(true);
}

test.describe("the home page takes the app's card, and the « en cours de construction » note is gone (#983)", () => {
  test("a Candidate with a Profile: « Votre point du jour », its lines in the app's order, no note; the same on a saved Free conversation", async ({ browser }) => {
    const context = await browser.newContext({ baseURL: origin, locale: "fr-FR", colorScheme: "light" });
    const page = await context.newPage();
    const email = newAddress("home-today");
    await signInWithMagicLink(page, email);
    await seedProfile(page, email);
    await page.goto("/");
    const intro = introduction(page);
    await expect(intro).toContainText(fr.coachPanel.aiDisclosure);
    await expect(intro).toContainText(fr.home.ask);
    await expect(intro).not.toContainText(NOTE_FR);
    await expect(intro).not.toContainText(fr.home.start.title);
    const card = intro.getByRole("region", { name: fr.home.today });
    await expect(card).toBeVisible();
    // The lines, in the app's order (offers to handle, next Interview), each a link to its page.
    const links = card.getByRole("link");
    await expect(links.nth(0)).toContainText(tr(fr.conversationFirst.offersToHandle_other, { count: "2" }));
    await expect(links.nth(0)).toHaveAttribute("href", /\/recherches/);
    await expect(links.nth(1)).toContainText(/^Entretien le /);
    await expect(links.nth(1)).toHaveAttribute("href", /\/candidatures\/.+\/entretiens/);
    // The card's lines are not messages of the thread.
    await expect(card.getByRole("listitem")).toHaveCount(0);
    await expect(page.getByText(NOTE_FR)).toHaveCount(0);

    // A Free conversation: sent from the home page, then opened by its own address, shows no note either, and « Reprendre » leads back to it.
    await conversation(page).getByRole("textbox", { name: fr.coachPanel.messageLabel }).fill("Préparer mon pitch");
    await conversation(page).getByRole("button", { name: fr.coachPanel.send, exact: true }).click();
    await expect(page.getByText(NOTE_FR)).toHaveCount(0);
    await page.goto("/");
    const resume = introduction(page).getByRole("region", { name: fr.home.today }).getByRole("link", { name: tr(fr.home.resume, { title: "Préparer mon pitch" }) });
    await expect(resume).toBeVisible();
    await resume.click();
    await expect(page).toHaveURL(/\/conversations\/.+/);
    await expect(conversation(page)).toBeVisible();
    await expect(page.getByText(NOTE_FR)).toHaveCount(0);
    await context.close();
  });

  test("a Candidate without a Profile, « Plus tard » chosen: « Pour commencer », both lines on the Profile's creation, no « point du jour », no note", async ({ browser }) => {
    const context = await browser.newContext({ baseURL: origin, locale: "fr-FR", colorScheme: "light" });
    const page = await context.newPage();
    await signInWithMagicLink(page, newAddress("home-start"));
    await page.goto("/");
    const intro = introduction(page);
    await expect(intro).toContainText(fr.home.start.intro);
    await expect(intro).not.toContainText(NOTE_FR);
    const start = intro.getByRole("region", { name: fr.home.start.title });
    await expect(start.getByRole("link")).toHaveCount(2);
    await expect(start.getByRole("link").nth(0)).toContainText(fr.home.start.sendCv);
    await expect(start.getByRole("link").nth(1)).toContainText(fr.home.start.noCv);
    for (const link of await start.getByRole("link").all()) await expect(link).toHaveAttribute("href", "/profils/nouveau");
    await expect(intro.getByRole("region", { name: fr.home.today })).toHaveCount(0);
    await expect(page.getByText(NOTE_FR)).toHaveCount(0);
    await context.close();
  });

  test("a Visitor on `/` no longer sees the note, in French and in English", async ({ browser }) => {
    for (const [locale, texts] of [["fr-FR", fr], ["en-US", en]] as const) {
      const context = await browser.newContext({ baseURL: origin, locale });
      const page = await context.newPage();
      const response = await page.goto("/");
      expect(response?.status()).toBe(200);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      await expect(page.getByText(NOTE_FR)).toHaveCount(0);
      await expect(page.getByText("The application is under construction")).toHaveCount(0);
      await expect(page.locator("body")).not.toContainText(/en cours de construction|under construction/i);
      expect(texts.home.comingSoon).toBeUndefined();
      await context.close();
    }
  });

  test("the `home.comingSoon` key is gone from both languages and from the sources", () => {
    expect(fr.home).not.toHaveProperty("comingSoon");
    expect(en.home).not.toHaveProperty("comingSoon");
    expect(fr.home.start.title).toBe("Pour commencer");
    expect(en.home.today).toBeTruthy();
    for (const file of ["apps/web/src/components/FreeConversationPage.tsx", "apps/web/src/app/page.tsx"])
      expect(readFileSync(file, "utf8"), file).not.toContain("comingSoon");
  });

  test("the Help article « Accueil » and the Release Note fragment speak of « Votre point du jour » on the web", () => {
    for (const lang of ["fr", "en"]) {
      const article = readFileSync(`packages/help/articles/${lang}/page-home.md`, "utf8");
      expect(article, lang).toContain(lang === "fr" ? "Votre point du jour" : "Your day at a glance");
      expect(article, lang).not.toMatch(/en cours de construction|under construction/i);
    }
    const fragments = readdirSync("packages/help/releases/unreleased").filter((name) => name.endsWith(".md"));
    expect(fragments.length).toBeGreaterThan(0);
    const mentions = fragments.map((name) => readFileSync(`packages/help/releases/unreleased/${name}`, "utf8")).filter((text) => text.includes("point du jour"));
    expect(mentions.length).toBeGreaterThan(0);
    expect(existsSync("e2e/__screenshots__/candidate-pages-screenshots.spec.ts")).toBe(true);
  });
});
