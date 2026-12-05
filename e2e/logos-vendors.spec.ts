import { readFileSync } from "node:fs";
import { expect, test, type Locator, type Page } from "@playwright/test";
import pg from "pg";
import { signInWithMagicLink } from "./support/candidate";
import { openActivity, openPanelView, toConversation } from "./support/conversation";
import { entityLogosSettled, serveFixtureLogos } from "./support/entity-logos";
import { newAddress } from "./support/mailbox";

// Issue #1271 (ADR-0126 point 5, the product owner's decision Q1): the vendors' logos everywhere on the Candidate's
// surfaces but on the sign-in buttons. A Job Search's AI Activity names France Travail and the model that read its
// offers with their logos; an AI Coach reply's Provenance line names its model with its provider's; the sign-in buttons
// keep their name alone; a Job Digest's page names the vendor each Job Offer came from, as the Job Offer's page does.
// Jobbbox serves every logo from its own origin: the logo store never holds a real brand's in the
// tests, so a fixture's file stands in for the vendors' domains (serveFixtureLogos), and the browser asks no third party.
const fr = JSON.parse(readFileSync("packages/shared/src/i18n/locales/fr.json", "utf8"));
const origin = process.env.E2E_WEB_ORIGIN!;
/** The tests' own logo, lent to the vendors these pages name. */
const FIXTURE = "atelier-exemple.test.png";
const STAND = { "francetravail.fr": FIXTURE, "mistral.ai": FIXTURE };
const tr = (template: string, values: Record<string, string>) => template.replace(/\{\{(\w+)\}\}/g, (_, key: string) => values[key] ?? "");

const masterCv = {
  fullName: "Marie Dupont",
  headline: "Directrice financière",
  email: "marie.dupont@example.fr",
  phone: "",
  location: "Lyon",
  summary: "J'ai piloté la trésorerie d'un groupe coté.",
  experience: [{ title: "Directrice financière", employer: "Groupe Seb", location: "Lyon", period: "2015 – 2024", description: "Budget et consolidation." }],
  education: [],
  skills: ["IFRS", "Consolidation"],
  languages: [],
};

/** A Job Search run: France Travail's offers, read by Mistral Medium, then Jobbbox's Match Scores. */
function run(startedAt: Date) {
  const at = (seconds: number) => new Date(startedAt.getTime() + seconds * 1000).toISOString();
  return {
    v: 1,
    steps: [
      { kind: "tool", activity: "search", tool: "france-travail", ms: 400, at: at(0), outcome: "ok", count: 1 },
      { kind: "ai", activity: "read", task: "offer_analysis", provider: "mistral", endpoint: "api.mistral.ai", model: "mistral-medium-3-5", tokens: { input: 3000, output: 600 }, ms: 3000, at: at(1), outcome: "ok", count: 3 },
      { kind: "rules", activity: "compute", rule: "match_score", ms: 60, at: at(5), outcome: "ok", count: 1 },
    ],
    sites: [],
    startedAt: at(0),
    wallMs: 6000,
  };
}

async function query<T = Record<string, unknown>>(sql: string, values: unknown[] = []): Promise<T[]> {
  const db = new pg.Client({ connectionString: process.env.E2E_DATABASE_URL });
  await db.connect();
  try {
    return (await db.query(sql, values)).rows as T[];
  } finally {
    await db.end();
  }
}

/** Every request the page makes to a host other than Jobbbox's own: none is allowed (ADR-0126 point 2). */
function thirdPartyRequests(page: Page): string[] {
  const seen: string[] = [];
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (!["http:", "https:"].includes(url.protocol)) return;
    if (url.origin !== origin) seen.push(request.url());
  });
  return seen;
}

/** The Entity Logo images inside `scope` with the address `/logos/d/<domain>.png`, each loaded (the fixture's, not a Monogram). */
async function expectLogoOf(scope: Locator, domain: string) {
  const image = scope.locator(`img.ds-entity-logo__image[src^="/logos/d/${domain}.png"]`).first();
  await expect(image).toBeVisible();
  await expect.poll(() => image.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0)).toBe(true);
  // Decorative: its name beside it says what it is.
  await expect(image).toHaveAttribute("alt", "");
}

test.describe("the vendors' logos on the Candidate's surfaces (#1271)", () => {
  test("a Job Search's AI Activity shows France Travail and the model's provider with their logo, from Jobbbox alone", async ({ page }) => {
    const others = thirdPartyRequests(page);
    await serveFixtureLogos(page, STAND);
    const email = newAddress("logos-vendors-search");
    await signInWithMagicLink(page, email);
    const [candidate] = await query<{ id: string }>(`SELECT id FROM candidate WHERE email = $1`, [email]);
    const created = await page.request.post("/api/profiles", { headers: { origin }, data: { masterCv, searchCriteria: { targetRole: "Directrice financière", locations: ["Lyon"] } } });
    expect(created.status()).toBe(201);
    const profileId: string = (await created.json()).id;
    const startedAt = new Date(Date.now() - 5 * 60 * 1000);
    const [search] = await query<{ id: string }>(
      `INSERT INTO job_search (candidate_id, profile_id, status, job_offer_ids, started_at, finished_at, provenance)
       VALUES ($1, $2, 'done', '{}', $3, $4, $5) RETURNING id`,
      [candidate!.id, profileId, startedAt, new Date(startedAt.getTime() + 6000), JSON.stringify(run(startedAt))],
    );

    await page.goto(`/recherches/${search!.id}`);
    const pane = await openActivity(page);
    const entry = pane.locator(".activity-entry").filter({ hasText: fr.aiActivity.kinds.job_search });
    await entry.locator(".activity-entry-row").click();
    const detail = entry.locator(".activity-entry-detail");
    const steps = detail.getByRole("list", { name: fr.aiActivity.history.steps });
    await expect(steps).toContainText("France Travail");
    await expectLogoOf(steps, "francetravail.fr");
    await expectLogoOf(steps, "mistral.ai");
    // Jobbbox's own rules keep their words, with no logo.
    await expect(steps.getByRole("listitem").filter({ hasText: fr.aiActivity.rules }).locator(".ds-entity-logo")).toHaveCount(0);
    await entityLogosSettled(page);
    expect(others).toEqual([]);
  });

  test("a Job Digest's page names the vendor each Job Offer came from with its logo, as its page does, from Jobbbox alone", async ({ page }) => {
    const others = thirdPartyRequests(page);
    await serveFixtureLogos(page, STAND);
    const email = newAddress("logos-vendors-digest");
    await signInWithMagicLink(page, email);
    const [candidate] = await query<{ id: string }>(`SELECT id FROM candidate WHERE email = $1`, [email]);
    const created = await page.request.post("/api/profiles", { headers: { origin }, data: { masterCv, searchCriteria: { targetRole: "Directrice financière", locations: ["Lyon"] } } });
    expect(created.status()).toBe(201);
    const profileId: string = (await created.json()).id;
    const tag = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const captured = await page.request.post("/api/job-offers", {
      headers: { origin },
      data: { source: { url: `https://candidat.francetravail.fr/offres/recherche/detail/${tag}` }, title: "Directrice financière groupe", content: "Directrice financière d'un groupe industriel.", employer: "Groupe Seb", location: "Lyon" },
    });
    expect(captured.status(), await captured.text()).toBe(200);
    const jobOfferId: string = (await captured.json()).id;
    // What the worker leaves behind, which no public endpoint stores: the Job Digest, and its arrival in the Offer box.
    const [digest] = await query<{ id: string }>(`INSERT INTO job_digest (candidate_id, profile_id, job_offer_ids, sent_at) VALUES ($1, $2, $3, now()) RETURNING id`, [
      candidate!.id,
      profileId,
      [jobOfferId],
    ]);
    await query(
      `INSERT INTO offer_box_entry (candidate_id, job_offer_id, profile_id, first_arrival_at, arrival_sources)
       VALUES ($1, $2, $3, now(), jsonb_build_object('job_digest', to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')))`,
      [candidate!.id, jobOfferId, profileId],
    );

    await page.goto(`/job-digests/${digest!.id}`);
    const panel = await openPanelView(page, fr.fiche.views.offers);
    const line = panel.getByRole("listitem", { name: "Directrice financière groupe" });
    const vendor = line.locator(".offer-box-vendor");
    await expect(vendor).toContainText(tr(fr.jobSearch.source, { site: "France Travail" }));
    await expectLogoOf(vendor, "francetravail.fr");

    await entityLogosSettled(page);

    // The Job Offer's own page says its source in its details, with the same logo.
    await page.goto(`/offres/${jobOfferId}`);
    const source = page.locator(".job-offer-details dt", { hasText: fr.jobOffer.source }).locator("xpath=following-sibling::dd[1]");
    await expectLogoOf(source, "francetravail.fr");
    await entityLogosSettled(page);
    expect(others).toEqual([]);
  });

  test("an AI Coach reply's Provenance line shows its model with its provider's logo, from Jobbbox alone", async ({ page }) => {
    const others = thirdPartyRequests(page);
    await serveFixtureLogos(page, STAND);
    await signInWithMagicLink(page, newAddress("logos-vendors-coach"));
    await toConversation(page);
    const panel = page.getByRole("region", { name: fr.conversationFirst.label });
    await panel.getByLabel(fr.coachPanel.messageLabel).fill("Comment préparer mon entretien ?");
    await panel.getByRole("button", { name: fr.coachPanel.send, exact: true }).click();
    const reply = panel.getByRole("list", { name: fr.coachPanel.messagesLabel }).locator("> li").last();
    const line = reply.locator(".provenance-line");
    await expect(line).toContainText("Mistral Large");
    await expectLogoOf(line, "mistral.ai");
    await entityLogosSettled(page);
    expect(others).toEqual([]);
  });

  test("the sign-in buttons keep their name alone: no logo, no image (the product owner's decision Q1)", async ({ page }) => {
    const others = thirdPartyRequests(page);
    await page.goto("/connexion");
    const google = page.getByRole("button", { name: tr(fr.signIn.continueWith, { provider: "Google" }) });
    await expect(google).toBeVisible();
    for (const button of await page.getByRole("button", { name: new RegExp(`^${tr(fr.signIn.continueWith, { provider: "" })}`) }).all()) {
      await expect(button.locator("img, svg, .ds-entity-logo")).toHaveCount(0);
    }
    expect(others).toEqual([]);
  });
});
