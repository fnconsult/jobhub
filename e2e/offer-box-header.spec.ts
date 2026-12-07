import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import pg from "pg";
import { ARRIVAL_SOURCES } from "@jobhub/shared/reads";
import { signInWithMagicLink } from "./support/candidate";
import { newAddress } from "./support/mailbox";

// Issue #1310: on a computer and an iPad (40rem and wider), the Boîte de réception's header took too much room: « Offres à
// traiter » as a heading under the page's own title, the counts at a heading's size on a line of their own, and the seven
// source chips on two lines, « Partage » alone on the second, half hidden under the day's and the tier's pinned headings.
// Now, with every source present: the chips on one line (a row that scrolls within itself, never the page), each still a
// 44px target (ADR-0009), the header about 7rem high at most, and the pinned day and tier headings stacked under it,
// never over it nor over each other, whatever height it has. A phone's header (#898) is offer-box-phone*.spec.ts's.
// Invented fixtures only: employers and sites on reserved domains (RFC 2606).
const fr = JSON.parse(readFileSync("packages/shared/src/i18n/locales/fr.json", "utf8"));
const origin = process.env.E2E_WEB_ORIGIN!;
const databaseUrl = process.env.E2E_DATABASE_URL!;
const tag = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const SIZES = [
  { name: "iPad portrait", width: 768, height: 1024 },
  { name: "iPad paysage", width: 1024, height: 768 },
  { name: "ordinateur", width: 1440, height: 900 },
];
/** « environ 7rem » (#1310): at the standard Text Size, 7rem and a pixel of rounding. */
const MAX_HEAD_HEIGHT = 7 * 16 + 1;

test.use({ baseURL: origin, locale: "fr-FR" });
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

/** A Candidate whose Offer box holds, from each of the six Arrival sources, two entries arrived today and three earlier. */
async function candidateWithEverySource(page: Page) {
  await signInWithMagicLink(page, newAddress("offer-box-header"));
  const candidateId = (await (await page.request.get("/api/auth/get-session")).json()).user.id as string;
  const created = await page.request.post("/api/profiles", { headers: { origin }, data: { masterCv, searchCriteria: { targetRole: "Acheteuse", locations: ["Nantes"] } } });
  expect(created.status(), await created.text()).toBe(201);
  const profileId = (await created.json()).id as string;
  const db = new pg.Client({ connectionString: databaseUrl });
  await db.connect();
  try {
    for (const source of ARRIVAL_SOURCES) {
      for (const [n, daysAgo] of [0, 0, 3, 3, 3].entries()) {
        const key = `${source}-${n}`;
        const offer = await db.query(
          `INSERT INTO job_offer (url_key, content_fingerprint, source_url, title, employer, location, content, posted_at)
           VALUES ($1, $1, $2, $3, 'Atlantique Agro', 'Nantes (44)', 'Un poste.', now() - make_interval(days => $4)) RETURNING id`,
          [`head-${tag}-${key}`, `https://emploi-e2e.example/${tag}/${key}`, `Acheteuse ${key}`, daysAgo + 1],
        );
        await db.query(
          `INSERT INTO offer_box_entry (candidate_id, job_offer_id, profile_id, first_arrival_at, arrival_sources)
           VALUES ($1, $2, $3, now() - make_interval(days => $4), jsonb_build_object($5::text, to_char((now() - make_interval(days => $4)) AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')))`,
          [candidateId, offer.rows[0].id, profileId, daysAgo, source],
        );
      }
    }
  } finally {
    await db.end();
  }
}

const boxOf = (page: Page) => page.getByRole("region", { name: /^Offres à traiter/ });

/** The page's scrolling column, scrolled so that `selector`'s first element is `more` px past its top. */
async function scrollPast(page: Page, selector: string, more: number) {
  await page.locator("main").evaluate(
    (main, [css, extra]) => {
      const element = main.querySelector(css as string)!;
      main.scrollTop += element.getBoundingClientRect().top - main.getBoundingClientRect().top + (extra as number);
    },
    [selector, more] as const,
  );
}

type Box = { top: number; bottom: number };

/**
 * The header, and the headings pinned under it: those of the day and of the tier whose entries are in view, just under the
 * header (a heading scrolled out with its section may still lie behind the header: it is not one of them).
 */
function pinnedOf(page: Page): Promise<{ scrollport: number; head: Box; day: Box; tier: Box }> {
  return page.evaluate(async () => {
    for (let i = 0; i < 3; i += 1) await new Promise((resolve) => requestAnimationFrame(resolve));
    const box = (element: Element): Box => {
      const { top, bottom } = element.getBoundingClientRect();
      return { top, bottom };
    };
    const scrollport = document.querySelector("main")!.getBoundingClientRect().top;
    const head = box(document.querySelector(".offer-box-head")!);
    const inView = head.bottom + 160;
    const holding = (selector: string) => [...document.querySelectorAll(selector)].find((section) => box(section).top <= inView && box(section).bottom > inView)!;
    return {
      scrollport,
      head,
      day: box(holding("section.offer-box-day").querySelector(".offer-box-day-heading")!),
      tier: box(holding(".offer-box-tier").querySelector(".offer-box-tier-heading")!),
    };
  });
}

test.describe("the Boîte de réception's header on a computer and an iPad (#1310)", () => {
  test("with every source present: the chips on one line, the header at most about 7rem high, the pinned day and tier under it", async ({ page }, testInfo) => {
    await candidateWithEverySource(page);

    for (const size of SIZES) {
      const at = `${size.name} (${size.width}×${size.height})`;
      await page.setViewportSize(size);
      await page.goto("/recherches");
      const box = boxOf(page);
      await expect(box.getByRole("region", { name: fr.offerBox.earlier, exact: true })).toBeVisible();
      const chips = box.getByRole("group", { name: fr.offerBox.chips }).getByRole("button");
      await expect(chips).toHaveCount(1 + ARRIVAL_SOURCES.length);
      await expect(chips.first()).toHaveAccessibleName(fr.offerBox.chipCount.replace("{{source}}", fr.offerBox.sources.all).replace("{{count}}", String(5 * ARRIVAL_SOURCES.length)));
      await page.screenshot({ path: testInfo.outputPath(`${size.width}x${size.height}.png`) });

      // The chips on one line, each a 44px target; their row scrolls within itself, never the page.
      const rows = await chips.evaluateAll((buttons) => buttons.map((button) => Math.round(button.getBoundingClientRect().top)));
      expect(new Set(rows).size, `${at}: the chips on one line (${rows.join(", ")})`).toBe(1);
      for (const height of await chips.evaluateAll((buttons) => buttons.map((button) => button.getBoundingClientRect().height))) {
        expect(height, `${at}: a 44px target`).toBeGreaterThanOrEqual(44);
      }
      const sideways = await page.evaluate(() =>
        [document.documentElement, document.body, ...document.querySelectorAll(".app-shell, .workspace, .workspace > .page, .offer-box")]
          .filter((element) => element.scrollWidth > element.clientWidth + 0.5)
          .map((element) => `${element.tagName.toLowerCase()}.${element.className}: ${element.scrollWidth} > ${element.clientWidth}`),
      );
      expect(sideways, `${at}: no column scrolls sideways`).toEqual([]);
      // The last chip, « Partage », within reach: brought into view by its row alone, whole.
      const last = chips.last();
      await last.scrollIntoViewIfNeeded();
      const row = (await box.getByRole("group", { name: fr.offerBox.chips }).boundingBox())!;
      const share = (await last.boundingBox())!;
      expect(share.x + share.width, `${at}: « Partage » whole in its row`).toBeLessThanOrEqual(row.x + row.width + 0.5);
      expect(share.y, `${at}: « Partage » on the row's line`).toBeGreaterThanOrEqual(row.y - 0.5);
      expect(share.y + share.height, `${at}: « Partage » on the row's line`).toBeLessThanOrEqual(row.y + row.height + 0.5);

      // The header: about 7rem at most.
      const head = (await box.locator(".offer-box-head").boundingBox())!;
      expect(head.height, `${at}: the header's height`).toBeLessThanOrEqual(MAX_HEAD_HEIGHT);

      // Scrolled into « Aujourd'hui », then « Précédemment »: the header at the column's top, the day's heading right under
      // it, the tier's right under that, none over another.
      for (const [selector, more] of [
        [".offer-box-day .offer-box-entries", 60],
        ["section.offer-box-day ~ section.offer-box-day .offer-box-entries", 60],
        ["section.offer-box-day ~ section.offer-box-day .offer-box-entries", 400],
      ] as const) {
        await scrollPast(page, selector, more);
        const { scrollport, head: header, day, tier } = await pinnedOf(page);
        const where = `${at}, ${selector} + ${more}px`;
        expect(Math.abs(header.top - scrollport), `${where}: the header at the column's top`).toBeLessThanOrEqual(0.5);
        expect(day.top, `${where}: the day's heading under the header`).toBeGreaterThanOrEqual(header.bottom - 0.5);
        expect(day.top, `${where}: the day's heading pinned right under the header`).toBeLessThanOrEqual(header.bottom + 0.5);
        expect(tier.top, `${where}: the tier's heading under the day's`).toBeGreaterThanOrEqual(day.bottom - 0.5);
        expect(tier.top, `${where}: the tier's heading pinned right under the day's`).toBeLessThanOrEqual(day.bottom + 0.5);
      }
      await page.screenshot({ path: testInfo.outputPath(`${size.width}x${size.height}-scrolled.png`) });
    }
  });
});
