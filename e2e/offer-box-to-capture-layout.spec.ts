import { readFileSync } from "node:fs";
import { expect, test, type Locator, type Page } from "@playwright/test";
import pg from "pg";
import { TEXT_SIZE_STORAGE_KEY, type TextSizeSetting } from "@jobhub/shared/design";
import { signInWithMagicLink } from "./support/candidate";
import { newAddress } from "./support/mailbox";

// Issue #1255: an « À capturer » entry's hint (« Sa source n'a pas pu être lue… », ADR-0124) sat in the entry's first
// column, the Match Score's 3.25 rem, one word a line. It belongs in the text's column, under the tags, as wide as the
// title, at every width and Text Size; a Job Offer's entry beside it keeps its layout.
const fr = JSON.parse(readFileSync("packages/shared/src/i18n/locales/fr.json", "utf8"));
const origin = process.env.E2E_WEB_ORIGIN!;
const databaseUrl = process.env.E2E_DATABASE_URL!;
const tag = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const WIDTHS = [
  { name: "téléphone", width: 390, height: 844 },
  { name: "tablette", width: 768, height: 1024 },
  { name: "ordinateur", width: 1280, height: 800 },
];
const TEXT_SIZES: TextSizeSetting[] = ["small", "standard", "xlarge"];
const TO_CAPTURE = `Responsable de la paie ${tag}`;
const JOB_OFFER = `Gestionnaire de paie ${tag}`;

test.use({ baseURL: origin });

const masterCv = {
  fullName: "Odile Ferrand",
  headline: "Gestionnaire de paie",
  email: "odile.ferrand@example.fr",
  phone: "",
  location: "Rennes",
  summary: "",
  experience: [{ title: "Gestionnaire de paie", employer: "Armor Services", location: "Rennes", period: "2015 – 2026", description: "Paie de 400 salariés." }],
  education: [],
  skills: ["Paie", "DSN"],
  languages: [],
};

/** A Candidate whose Offer box holds, arrived today, one « À capturer » link's entry and one Job Offer's. */
async function candidateWithToCapture(page: Page) {
  await signInWithMagicLink(page, newAddress("to-capture-layout"));
  const candidateId = (await (await page.request.get("/api/auth/get-session")).json()).user.id as string;
  const created = await page.request.post("/api/profiles", { headers: { origin }, data: { masterCv, searchCriteria: { targetRole: "Gestionnaire de paie", locations: ["Rennes"] } } });
  expect(created.status(), await created.text()).toBe(201);
  const profileId = (await created.json()).id as string;
  const db = new pg.Client({ connectionString: databaseUrl });
  await db.connect();
  try {
    const link = `https://www.linkedin.com/jobs/view/${tag}/`;
    await db.query(
      `INSERT INTO offer_box_entry (candidate_id, first_arrival_at, arrival_sources, capture_key, capture_link, capture_title, capture_sender_domain)
       VALUES ($1, now(), jsonb_build_object('email', to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')), $2, $3, $4, 'linkedin.com')`,
      [candidateId, `to-capture-layout-${tag}`, link, TO_CAPTURE],
    );
    const offer = await db.query(
      `INSERT INTO job_offer (url_key, content_fingerprint, source_url, title, employer, location, content, posted_at) VALUES ($1, $1, $2, $3, 'Armor Services', 'Rennes (35)', 'Un poste.', now()) RETURNING id`,
      [`to-capture-layout-offer-${tag}`, `https://emploi-e2e.example/${tag}/paie`, JOB_OFFER],
    );
    await db.query(
      `INSERT INTO offer_box_entry (candidate_id, job_offer_id, profile_id, first_arrival_at, arrival_sources)
       VALUES ($1, $2, $3, now(), jsonb_build_object('job_search', to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')))`,
      [candidateId, offer.rows[0].id, profileId],
    );
  } finally {
    await db.end();
  }
}

type Rect = { x: number; y: number; width: number; height: number };
type Parts = Record<"entry" | "score" | "title" | "facts" | "tags" | "actions", Rect> & { hint: Rect | null; hintLines: number };

/**
 * Where an entry's parts lie (its score, title, facts, tags, actions and the paragraph saying `hintText`), read in one
 * go once the page's layout holds still: the shell's columns settle in the first frames after a load.
 */
function partsOf(entry: Locator, hintText = ""): Promise<Parts> {
  return entry.evaluate(async (element, hintText) => {
    const frame = () => new Promise((resolve) => requestAnimationFrame(resolve));
    const rectOf = (node: Element | null) => {
      if (!node) return null;
      const { x, y, width, height } = node.getBoundingClientRect();
      return { x, y, width, height };
    };
    const read = () => {
      const hint = [...element.querySelectorAll("p")].find((paragraph) => hintText && paragraph.textContent === hintText) ?? null;
      return {
        entry: rectOf(element)!,
        score: rectOf(element.querySelector(".offer-box-score"))!,
        title: rectOf(element.querySelector(".offer-box-title"))!,
        facts: rectOf(element.querySelector(".offer-box-facts"))!,
        tags: rectOf(element.querySelector(".offer-box-tags"))!,
        actions: rectOf(element.querySelector(".offer-box-actions"))!,
        hint: rectOf(hint),
        hintLines: hint ? hint.getBoundingClientRect().height / parseFloat(getComputedStyle(hint).lineHeight) : 0,
      };
    };
    let last = JSON.stringify(read());
    for (let still = 0; still < 10; ) {
      await frame();
      const now = JSON.stringify(read());
      still = now === last ? still + 1 : 0;
      last = now;
    }
    return JSON.parse(last);
  }, hintText);
}

test.describe("« À capturer » entry's hint in the text's column (#1255)", () => {
  test("at every width and Text Size, the hint sits under the tags, as wide as the title, never in the score's column; a Job Offer's entry keeps its layout", async ({ page }) => {
    test.setTimeout(120_000);
    await candidateWithToCapture(page);

    for (const textSize of TEXT_SIZES) {
      for (const { name, width, height } of WIDTHS) {
        const at = `${name} (${width} px), ${textSize}`;
        await page.setViewportSize({ width, height });
        await page.evaluate(([key, value]) => localStorage.setItem(key, value), [TEXT_SIZE_STORAGE_KEY, textSize] as const);
        await page.goto("/recherches");
        await expect(page.locator("html")).toHaveAttribute("data-text-size", textSize);

        const toCapture = page.getByRole("listitem", { name: TO_CAPTURE });
        await expect(toCapture.getByText(fr.offerBox.toCaptureHint, { exact: true })).toBeVisible();
        const capture = await partsOf(toCapture, fr.offerBox.toCaptureHint);
        const text = capture.hint!;

        expect(text.x, `${at}: the hint starts in the text's column, past the score`).toBeGreaterThanOrEqual(capture.score.x + capture.score.width);
        expect(Math.abs(text.x - capture.title.x), `${at}: the hint starts where the title does`).toBeLessThanOrEqual(0.5);
        expect(text.width, `${at}: the hint is at least as wide as the title`).toBeGreaterThanOrEqual(capture.title.width - 0.5);
        expect(text.y, `${at}: the hint is under the tags`).toBeGreaterThanOrEqual(capture.tags.y + capture.tags.height);
        expect(capture.actions.y, `${at}: the actions are under the hint`).toBeGreaterThanOrEqual(text.y + text.height);
        expect(capture.hintLines, `${at}: the hint is a few lines, not a word a line`).toBeLessThanOrEqual(width < 640 ? 6 : 3);

        // A Job Offer's entry: its parts where the « À capturer » entry has them, its actions across the whole entry.
        const offer = await partsOf(page.getByRole("listitem", { name: JOB_OFFER }));
        for (const part of ["score", "title", "facts", "tags"] as const) {
          expect(Math.abs(offer[part].x - offer.entry.x - (capture[part].x - capture.entry.x)), `${at}: the Job Offer's ${part} in its column`).toBeLessThanOrEqual(0.5);
          expect(Math.abs(offer[part].width - capture[part].width), `${at}: the Job Offer's ${part} as wide`).toBeLessThanOrEqual(0.5);
        }
        expect(offer.actions.width, `${at}: the Job Offer's actions across the entry`).toBeGreaterThan(offer.title.width);
        expect(offer.facts.y, `${at}: the Job Offer's facts under its title`).toBeGreaterThanOrEqual(offer.title.y + offer.title.height - 0.5);
      }
    }
  });
});
