import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import pg from "pg";
import { signInWithMagicLink } from "./support/candidate";
import { newAddress } from "./support/mailbox";

// Issue #1385: one job published on two job boards (« même poste ») is one card in the Boîte de réception, on a phone as
// anywhere: the copy that arrived first gives its title, and each site its « Voir l'offre sur … », through the Exit Page.
// Invented fixtures only: an invented employer, sites on the reserved `.test` domain (RFC 2606). The card and its copy are
// stored as an Arrival of each makes them (the offer_box_copy row: apps/web/src/offer-box), the grouping itself being
// tested by the Offer box's integration tests.
const fr = JSON.parse(readFileSync("packages/shared/src/i18n/locales/fr.json", "utf8"));
const origin = process.env.E2E_WEB_ORIGIN!;
const databaseUrl = process.env.E2E_DATABASE_URL!;
const PHONE = { width: 390, height: 844 };
const tag = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const tr = (text: string, values: Record<string, string>) => text.replace(/\{\{(\w+)\}\}/g, (_, key: string) => values[key]!);

const BOARD = `emplois-${tag}.test`;
const AGGREGATOR = `agregateur-${tag}.test`;
const COPIES = [
  { title: `Head of Professional Services Procurement ${tag} H/F`, employer: "Maison Verlaine", location: "Paris (75)", url: `https://${BOARD}/offres/head-of-procurement`, site: BOARD, source: "job_search", hoursAgo: 30 },
  { title: `Head of Professional Services Procurement ${tag} (F/H)`, employer: "MAISON VERLAINE SA", location: "Paris", url: `https://${AGGREGATOR}/offres/42`, site: AGGREGATOR, source: "job_digest", hoursAgo: 2 },
] as const;

test.use({ baseURL: origin, viewport: PHONE });

const database = new pg.Pool({ connectionString: databaseUrl, max: 2 });
test.afterAll(async () => {
  await database.end();
});

const masterCv = {
  fullName: "Claire Morel",
  headline: "Directrice des achats",
  email: "claire.morel@example.fr",
  phone: "",
  location: "Paris",
  summary: "",
  experience: [{ title: "Directrice des achats", employer: "Seine Services", location: "Paris", period: "2015 – 2026", description: "Achats de prestations intellectuelles." }],
  education: [],
  skills: ["Achats", "Négociation"],
  languages: [],
};

/** A Candidate whose Offer box holds one card: the job found by a Job Search on a job board, then by a Job Digest on an aggregator. */
async function candidateWithTwoCopies(page: Page) {
  await signInWithMagicLink(page, newAddress("offer-box-same-job"));
  const candidateId = (await (await page.request.get("/api/auth/get-session")).json()).user.id as string;
  const created = await page.request.post("/api/profiles", { headers: { origin }, data: { masterCv, searchCriteria: { targetRole: "Directrice des achats", locations: ["Paris"] } } });
  expect(created.status(), await created.text()).toBe(201);
  const profileId = (await created.json()).id as string;
  const ids: string[] = [];
  for (const [index, copy] of COPIES.entries()) {
    const row = await database.query(
      `INSERT INTO job_offer (url_key, content_fingerprint, source_url, source_name, title, employer, location, contract_type, content, posted_at)
       VALUES ($1, $1, $2, $3, $4, $5, $6, 'cdi', 'Un poste.', now() - interval '3 days') RETURNING id`,
      [`same-job-${tag}-${index}`, copy.url, copy.site, copy.title, copy.employer, copy.location],
    );
    ids.push(row.rows[0].id);
  }
  const at = (hoursAgo: number) => `now() - make_interval(hours => ${hoursAgo})`;
  const entry = await database.query(
    `INSERT INTO offer_box_entry (candidate_id, job_offer_id, profile_id, first_arrival_at, arrival_sources)
     VALUES ($1, $2, $3, ${at(COPIES[0].hoursAgo)}, jsonb_build_object(
       $4::text, to_char((${at(COPIES[0].hoursAgo)}) AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
       $5::text, to_char((${at(COPIES[1].hoursAgo)}) AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'))) RETURNING id`,
    [candidateId, ids[0], profileId, COPIES[0].source, COPIES[1].source],
  );
  await database.query(`INSERT INTO offer_box_copy (entry_id, candidate_id, job_offer_id, first_arrival_at) VALUES ($1, $2, $3, ${at(COPIES[1].hoursAgo)})`, [
    entry.rows[0].id,
    candidateId,
    ids[1],
  ]);
}

test.describe("« Même poste » on a phone (#1385)", () => {
  test("two copies of one job make one card, with a « Voir l'offre sur … » for each site, through the Exit Page", async ({ page }) => {
    await candidateWithTwoCopies(page);
    await page.goto("/recherches");

    // One card, titled by the copy that arrived first; the other copy's title is nowhere.
    const cards = page.getByRole("listitem", { name: new RegExp(`Head of Professional Services Procurement ${tag}`) });
    await expect(cards).toHaveCount(1);
    const card = page.getByRole("listitem", { name: COPIES[0].title });
    await expect(card).toBeVisible();
    await expect(page.getByText(COPIES[1].title)).toHaveCount(0);
    // Both sources, once each.
    await expect(card.getByText(fr.offerBox.sources.job_search, { exact: true })).toBeVisible();
    await expect(card.getByText(fr.offerBox.sources.job_digest, { exact: true })).toBeVisible();

    // A link per site, each to its own address through the Exit Page, described by the card's title.
    const links = card.getByRole("link", { name: new RegExp(`^${tr(fr.jobOffer.sourceLink, { site: "" })}`) });
    await expect(links).toHaveCount(2);
    for (const copy of COPIES) {
      const link = card.getByRole("link", { name: tr(fr.jobOffer.sourceLink, { site: copy.site }) });
      await expect(link).toBeVisible();
      await expect(link).toHaveAttribute("href", `/sortie?url=${encodeURIComponent(copy.url)}`);
      await expect(link).toHaveAttribute("target", "_blank");
      await expect(link).toHaveAccessibleDescription(COPIES[0].title);
      // Within the phone's width: nothing runs off the card.
      const box = (await link.boundingBox())!;
      expect(box.x + box.width).toBeLessThanOrEqual(PHONE.width);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(PHONE.width);
  });
});
