import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { API_VERSION, API_VERSION_HEADER, POSTING_CONTENT_MAX_CHARS } from "@jobhub/shared";
import { chromium, expect, test, type BrowserContext, type Page } from "@playwright/test";
import pg from "pg";
import {
  FEED_ONLY,
  MODAL_OVER_FEED,
  PANE_BESIDE_FEED,
  POSTING,
  POSTING_WITH_SIMILAR_OFFERS,
  SURROUNDINGS,
} from "../apps/extension/src/talent-space.fixtures";
import { buildE2eExtension, e2eExtensionDir, unpackedExtensionId } from "./support/extension";

// Issue #1303: a Job Offer captured held the whole page's text (menu, cookie banner, similar offers, footer) instead of
// its posting's. The acceptance criteria, through the public entry points (the extension's Side Panel, the Job Offers HTTP
// API, the repair CLI):
//  1. the path a Job Offer was captured by is established (Extension Event `capture`, the CLI's read-only trail);
//  2. an invented page (posting between a header, a menu, similar offers and a footer): only the posting is kept;
//  3. no posting isolable with confidence: the Candidate is told, nothing is captured;
//  4. a text too long, or holding several postings, is refused (never cut), whatever the path;
//  5. a Job Offer captured with a whole page is repaired: a dry run changes nothing, `--apply` marks it « à recapturer »,
//     and a new Capture replaces its text;
//  6. the fixtures are invented (apps/extension/src/talent-space.fixtures.ts, « Talents Fictifs », « .example »).
const fr = JSON.parse(readFileSync("packages/shared/src/i18n/locales/fr.json", "utf8")).extension;
const origin = process.env.E2E_WEB_ORIGIN!;
const databaseUrl = process.env.E2E_DATABASE_URL!;

// A host the e2e build may read (Teamtailor's), at addresses that name no known posting page: Capture is by hand.
const HOST = "https://espace-fictif.teamtailor.com";
const pages = new Map<string, string>();
const served = (pathAndQuery: string, html: string) => {
  const url = `${HOST}${pathAndQuery}`;
  pages.set(url, `<!doctype html><html lang="fr"><meta charset="utf-8">${html}</html>`);
  return url;
};
const stamp = Date.now();
const modalUrl = served(`/talent/recommandations?jobId=J-2048&recommendationId=R-77&run=${stamp}`, MODAL_OVER_FEED);
const paneUrl = served(`/talent/recommandations?jobId=J-2049&recommendationId=R-78&run=${stamp}`, PANE_BESIDE_FEED);
const careersUrl = served(`/carrieres/offres/chargee-de-mission-${stamp}`, POSTING_WITH_SIMILAR_OFFERS);
const feedUrl = served(`/talent/mes-recommandations-${stamp}`, FEED_ONLY);
// Its own text: a Capture of a text another Job Offer holds finds that one (its fingerprint), whatever the address.
const repairPosting = { ...POSTING, title: "Chef de projet sobriété numérique (F/H)", description: "Vous pilotez la réduction de l'empreinte des services numériques de la Société Imaginaire." };
const repairUrl = served(`/carrieres/offres/a-reparer-${stamp}`, POSTING_WITH_SIMILAR_OFFERS.replaceAll(POSTING.title, repairPosting.title).replaceAll(POSTING.description, repairPosting.description));

async function query<T extends pg.QueryResultRow>(sql: string, values: unknown[] = []): Promise<T[]> {
  const client = new pg.Client({ connectionString: databaseUrl });
  await client.connect();
  try {
    return (await client.query<T>(sql, values)).rows;
  } finally {
    await client.end();
  }
}
const offerAt = async (url: string) =>
  (await query<{ id: string; content: string; recapture_needed_at: Date | null }>(`SELECT id, content, recapture_needed_at FROM job_offer WHERE source_url = $1`, [url]))[0];

const repair = (...args: string[]) =>
  execFileSync("npm", ["run", "--silent", "db:repair-job-offer-capture", "--", ...args], { env: { ...process.env, DATABASE_URL: databaseUrl }, encoding: "utf8" });

test.describe("a capture keeps the posting's block only (#1303)", () => {
  let context: BrowserContext;
  let extensionId: string;

  test.beforeAll(async () => {
    test.setTimeout(180_000);
    buildE2eExtension();
    extensionId = unpackedExtensionId(e2eExtensionDir);
    context = await chromium.launchPersistentContext("", {
      channel: "chromium",
      locale: "fr-FR",
      baseURL: origin,
      args: [`--disable-extensions-except=${e2eExtensionDir}`, `--load-extension=${e2eExtensionDir}`],
    });
    await context.route(`${HOST}/**`, (route) => {
      const html = pages.get(route.request().url());
      return html ? route.fulfill({ contentType: "text/html", body: html }) : route.fulfill({ status: 404, body: "" });
    });
  });

  test.afterAll(async () => {
    await context?.close();
  });

  /** « Capturer cette page » from the Side Panel (driven in a tab), `url` in view. */
  async function capture(url: string): Promise<Page> {
    const panel = await context.newPage();
    await panel.goto(`chrome-extension://${extensionId}/sidepanel.html`);
    await expect(panel.getByRole("heading", { level: 1 })).toHaveText(fr.analysis.title);
    const jobPage = await context.newPage();
    await jobPage.goto(url);
    await jobPage.bringToFront();
    await panel.getByRole("button", { name: fr.capturePage }).click();
    return panel;
  }

  /** What the browser's own Side Panel sends to the Job Offers API, as the extension does (its origin, the API Version). */
  const post = (panel: Page, body: object) =>
    panel.evaluate(
      async ([webOrigin, json, header, version]) => {
        const response = await fetch(`${webOrigin}/api/job-offers`, { method: "POST", headers: { "content-type": "application/json", [header]: version }, body: json });
        return { status: response.status, body: await response.text() };
      },
      [origin, JSON.stringify(body), API_VERSION_HEADER, String(API_VERSION)] as const,
    );

  for (const [name, url] of [
    ["a talent space's posting open in a modal over its feed", () => modalUrl],
    ["a talent space's posting open in a pane beside its feed", () => paneUrl],
    ["a careers site's posting with similar offers below it", () => careersUrl],
  ] as const) {
    test(`${name}: only the posting is kept, and the capture is traced to the extension`, async () => {
      const address = url();
      const panel = await capture(address);
      await expect(panel.getByRole("heading", { level: 2, name: POSTING.title })).toBeVisible();
      await expect.poll(async () => (await offerAt(address))?.content ?? "").not.toBe("");

      const offer = (await offerAt(address))!;
      for (const kept of [POSTING.description, POSTING.profile, POSTING.perks, POSTING.employer]) expect(offer.content).toContain(kept);
      for (const around of [...SURROUNDINGS, "Offres similaires", "Poste similaire fictif"]) expect(offer.content, around).not.toContain(around);
      expect(offer.content.length).toBeLessThan(POSTING_CONTENT_MAX_CHARS);

      // The path is established: an Extension Event `capture` names the Job Offer, and the read-only trail says so.
      await expect
        .poll(async () => (await query(`SELECT 1 FROM extension_event WHERE kind = 'capture' AND object_type = 'job_offer' AND object_id = $1`, [offer.id])).length)
        .toBeGreaterThan(0);
      const trail = repair(offer.id);
      expect(trail).toContain('"path":"extension"');
      expect(trail).toContain('"problem":null');
      for (const text of [POSTING.description, POSTING.title]) expect(trail).not.toContain(text);
      await panel.close();
    });
  }

  test("a feed with no posting open is not captured: the Candidate is told, nothing is stored", async () => {
    const panel = await capture(feedUrl);
    await expect(panel.getByText(fr.noPostingIsolated)).toBeVisible();
    // (The Side Panel shows again the last Job Offer it captured on reopening; this page adds none.)
    expect(await offerAt(feedUrl)).toBeUndefined();
    await panel.close();
  });

  test("the Job Offers API refuses a text too long or holding several postings, never cut, and keeps a single posting's", async () => {
    const panel = await context.newPage();
    await panel.goto(`chrome-extension://${extensionId}/sidepanel.html`);
    await expect(panel.getByRole("heading", { level: 1 })).toHaveText(fr.analysis.title);
    const base = { title: POSTING.title, employer: POSTING.employer };

    const tooLongUrl = `${HOST}/api/too-long-${stamp}`;
    const tooLong = await post(panel, { ...base, source: { url: tooLongUrl }, content: `${POSTING.description} `.repeat(Math.ceil((POSTING_CONTENT_MAX_CHARS + 1) / POSTING.description.length)) });
    expect(tooLong.status).toBe(400);
    expect(JSON.parse(tooLong.body).errors).toContainEqual({ field: "content", code: "too_long" });

    const severalUrl = `${HOST}/api/several-${stamp}`;
    const several = await post(panel, { ...base, source: { url: severalUrl }, content: `${POSTING.description}\nOffres similaires\nPoste similaire fictif 1\nPoste similaire fictif 2` });
    expect(several.status).toBe(400);
    expect(JSON.parse(several.body).errors).toContainEqual({ field: "content", code: "invalid" });

    const buttonsUrl = `${HOST}/api/buttons-${stamp}`;
    const buttons = await post(panel, { ...base, source: { url: buttonsUrl }, content: `${POSTING.description}\nVoir l'offre\nPoste fictif\nVoir l'offre` });
    expect(buttons.status).toBe(400);

    expect(await offerAt(tooLongUrl)).toBeUndefined();
    expect(await offerAt(severalUrl)).toBeUndefined();
    expect(await offerAt(buttonsUrl)).toBeUndefined();

    const singleUrl = `${HOST}/api/single-${stamp}`;
    const single = await post(panel, { ...base, source: { url: singleUrl }, content: `${POSTING.description}\n${POSTING.profile}\n${POSTING.perks}\nPostuler` });
    expect(single.status).toBe(200);
    expect((await offerAt(singleUrl))?.content).toContain(POSTING.profile);
    await panel.close();
  });

  test("a Job Offer captured with a whole page: the dry run changes nothing, --apply marks it « à recapturer », a new Capture replaces its text", async () => {
    const first = await capture(repairUrl);
    await expect(first.getByRole("heading", { level: 2, name: repairPosting.title })).toBeVisible();
    await first.close();
    await expect.poll(async () => (await offerAt(repairUrl))?.content ?? "").not.toBe("");
    const clean = (await offerAt(repairUrl))!;

    // As the Beta's was stored before the fix: the page's whole text.
    const polluted = `${SURROUNDINGS.join("\n")}\nOffres similaires\nPoste similaire fictif 1\n${clean.content}`;
    await query(`UPDATE job_offer SET content = $2 WHERE id = $1`, [clean.id, polluted]);

    const dryRun = repair(clean.id);
    expect(dryRun).toContain('"path":"extension"');
    expect(dryRun).toContain('"problem":"several_postings"');
    expect(dryRun).toContain("Essai à blanc");
    for (const text of [repairPosting.description, "Talents Fictifs"]) expect(dryRun).not.toContain(text);
    expect((await offerAt(repairUrl))!.recapture_needed_at).toBeNull();
    expect((await offerAt(repairUrl))!.content).toBe(polluted);

    const applied = repair(clean.id, "--apply");
    expect(applied).toContain("Appliqué");
    expect((await offerAt(repairUrl))!.recapture_needed_at).not.toBeNull();
    // Idempotent, and nothing deleted until the new Capture.
    expect(repair(clean.id, "--apply")).toContain("1 déjà marquées");
    expect((await offerAt(repairUrl))!.content).toBe(polluted);

    // The panel already shows the Job Offer its Guest session keeps: it stays open until the new Capture is stored, or
    // closing it would cut that Capture short.
    const again = await capture(repairUrl);
    await expect.poll(async () => (await offerAt(repairUrl))!.recapture_needed_at, { timeout: 15_000 }).toBeNull();
    await expect(again.getByRole("heading", { level: 2, name: repairPosting.title })).toBeVisible();
    await again.close();
    const repaired = (await offerAt(repairUrl))!;
    expect(repaired.content).toBe(clean.content);
    for (const around of [...SURROUNDINGS, "Offres similaires"]) expect(repaired.content, around).not.toContain(around);
  });

  test("the fixtures are invented: fictional names and reserved domains only", () => {
    const fixtures = readFileSync("apps/extension/src/talent-space.fixtures.ts", "utf8");
    expect(fixtures).toContain("Talents Fictifs");
    expect(fixtures).toContain("talents-fictifs.example");
    expect(fixtures).toContain("Société Imaginaire");
  });
});
