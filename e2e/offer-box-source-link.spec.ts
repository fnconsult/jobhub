import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import pg from "pg";
import { signInWithMagicLink } from "./support/candidate";
import { entityLogosSettled, FIXTURE_LOGOS } from "./support/entity-logos";
import { newAddress } from "./support/mailbox";

// Issue #1295: on the Boîte de réception, each offer's card links to the offer's own address, « Voir l'offre sur <site> »,
// with its site's logo, as the Job Offer's page does: through the Exit Page (« Vous quittez Jobbbox »), in a new tab,
// described by the offer's title. An offer received by email links to its own address, never to the email; an offer with
// no address of its own (a Private Job Offer from a pasted text) has no link. Viewing the box asks no site outside
// Jobbbox for anything and queues no logo (ADR-0129 point 5). Invented fixtures only: sites on the reserved `.test`
// domain (RFC 2606), their logo the tests' own fixture, kept in the suite's logo store as the worker would.
const fr = JSON.parse(readFileSync("packages/shared/src/i18n/locales/fr.json", "utf8"));
const origin = process.env.E2E_WEB_ORIGIN!;
const databaseUrl = process.env.E2E_DATABASE_URL!;
const FIXTURE_PNG = readFileSync(`${FIXTURE_LOGOS}/atelier-exemple.test.png`);
const tag = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const tr = (text: string, values: Record<string, string>) => text.replace(/\{\{(\w+)\}\}/g, (_, key: string) => values[key]!);

/** A site whose logo Jobbbox keeps, one whose it does not, and the offers of the box. */
const WITH_LOGO = `emplois-${tag}.test`;
const WITHOUT_LOGO = `annonces-${tag}.test`;
const SEARCHED = { title: `Contrôleuse de gestion ${tag}`, url: `https://www.${WITH_LOGO}/offres/controleuse-de-gestion`, site: WITH_LOGO, source: "job_search" };
const EMAILED = { title: `Comptable fournisseurs ${tag}`, url: `https://${WITHOUT_LOGO}/offres/comptable-fournisseurs`, site: WITHOUT_LOGO, source: "email" };
const PASTED = { title: `Assistante de direction ${tag}`, url: null, site: null, source: "job_search" };

test.use({ baseURL: origin });

const database = new pg.Pool({ connectionString: databaseUrl, max: 2 });
test.afterAll(async () => {
  await database.end();
});

const masterCv = {
  fullName: "Léa Martin",
  headline: "Contrôleuse de gestion",
  email: "lea.martin@example.fr",
  phone: "",
  location: "Lyon",
  summary: "",
  experience: [{ title: "Contrôleuse de gestion", employer: "Rhône Industrie", location: "Lyon", period: "2016 – 2026", description: "Budget et reporting." }],
  education: [],
  skills: ["Reporting", "Budget"],
  languages: [],
};

const logoRow = async (domain: string) => (await database.query("SELECT status FROM entity_logo WHERE domain = $1", [domain])).rows[0] as { status: string } | undefined;

/** A Candidate whose Offer box holds, arrived today, an offer a Job Search found, one an email brought and a Private Job Offer with no address. */
async function candidateWithOffers(page: Page) {
  await signInWithMagicLink(page, newAddress("offer-box-source-link"));
  const candidateId = (await (await page.request.get("/api/auth/get-session")).json()).user.id as string;
  const created = await page.request.post("/api/profiles", { headers: { origin }, data: { masterCv, searchCriteria: { targetRole: "Contrôleuse de gestion", locations: ["Lyon"] } } });
  expect(created.status(), await created.text()).toBe(201);
  const profileId = (await created.json()).id as string;
  await database.query(
    `INSERT INTO entity_logo (domain, status, png_64, png_128, source_url, fetched_at) VALUES ($1, 'ok', $2, $2, $3, now())
     ON CONFLICT (domain) DO UPDATE SET status = 'ok', png_64 = EXCLUDED.png_64, png_128 = EXCLUDED.png_128, fetched_at = now()`,
    [WITH_LOGO, FIXTURE_PNG, `https://${WITH_LOGO}/apple-touch-icon.png`],
  );
  for (const [index, offer] of [SEARCHED, EMAILED, PASTED].entries()) {
    const row = await database.query(
      `INSERT INTO job_offer (url_key, content_fingerprint, source_url, source_name, title, employer, location, content, posted_at, private_to_candidate_id)
       VALUES ($1, $1, $2, $3, $4, 'Rhône Industrie', 'Lyon (69)', 'Un poste.', now(), $5) RETURNING id`,
      [`source-link-${tag}-${index}`, offer.url, offer.site, offer.title, offer.url ? null : candidateId],
    );
    await database.query(
      `INSERT INTO offer_box_entry (candidate_id, job_offer_id, profile_id, first_arrival_at, arrival_sources)
       VALUES ($1, $2, $3, now(), jsonb_build_object($4::text, to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')))`,
      [candidateId, row.rows[0].id, profileId, offer.source],
    );
  }
}

/** Every request the page makes, by its URL: what must stay on Jobbbox's own origin. */
function requestsOf(page: Page): string[] {
  const urls: string[] = [];
  page.on("request", (request) => urls.push(request.url()));
  return urls;
}

const offOrigin = (urls: string[]) => urls.filter((url) => /^https?:/.test(url) && new URL(url).origin !== origin);

test.describe("« Voir l'offre sur <site> » on an Offer box card (#1295)", () => {
  test("links to the offer's own address through the Exit Page, in a new tab, its site's logo beside it; none without an address; nothing queued, nothing asked outside Jobbbox", async ({ page }) => {
    await candidateWithOffers(page);
    const requests = requestsOf(page);
    await page.goto("/recherches");

    // Found by a Job Search: its site's logo, kept by Jobbbox, beside the link; the link described by the offer's title.
    const searched = page.getByRole("listitem", { name: SEARCHED.title });
    const linkName = tr(fr.jobOffer.sourceLink, { site: WITH_LOGO });
    const link = searched.getByRole("link", { name: linkName });
    await expect(link).toHaveAttribute("href", `/sortie?url=${encodeURIComponent(SEARCHED.url)}`);
    await expect(link).toHaveAttribute("target", "_blank");
    await expect(link).toHaveAccessibleDescription(SEARCHED.title);
    // `has` looks inside each `.site-name`, so its locator starts there: `link` starts at the list item, which none holds.
    const site = searched.locator(".site-name", { has: page.getByRole("link", { name: linkName }) });
    await expect(site.locator("img")).toHaveAttribute("src", `/logos/d/${WITH_LOGO}.png?s=64`);

    // Received by email: the offer's address, not the email's.
    const emailed = page.getByRole("listitem", { name: EMAILED.title });
    await expect(emailed.getByText(fr.offerBox.sources.email, { exact: true })).toBeVisible();
    await expect(emailed.getByRole("link", { name: tr(fr.jobOffer.sourceLink, { site: WITHOUT_LOGO }) })).toHaveAttribute("href", `/sortie?url=${encodeURIComponent(EMAILED.url)}`);

    // A pasted offer with no address of its own: no link.
    const pasted = page.getByRole("listitem", { name: PASTED.title });
    await expect(pasted.getByRole("link", { name: fr.offerBox.read })).toBeVisible();
    await expect(pasted.getByRole("link", { name: new RegExp(`^${tr(fr.jobOffer.sourceLink, { site: "" })}`) })).toHaveCount(0);

    await entityLogosSettled(page);
    expect(await site.locator("img").evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0)).toBe(true);
    // Showing a site queues no logo: the one Jobbbox does not keep stays unknown (ADR-0129 point 5).
    expect(await logoRow(WITHOUT_LOGO)).toBeUndefined();
    expect(offOrigin(requests)).toEqual([]);

    // The link opens « Vous quittez Jobbbox » in a new tab, naming the offer's address.
    const [exit] = await Promise.all([page.waitForEvent("popup"), link.click()]);
    // The Exit Page goes on to the site by itself after its countdown: the e2e stack reaches none, so stop it there.
    await exit.route(/^https:\/\/(www\.)?emplois-/, (route) => route.abort());
    await expect(exit.getByRole("heading", { level: 1 })).toHaveText(fr.errorPage.exit.title);
    expect(new URL(exit.url()).pathname).toBe("/sortie");
    await expect(exit.getByText(SEARCHED.url, { exact: true })).toBeVisible();
    await exit.close();
  });
});
