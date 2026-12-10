import { expect, test, type Locator, type Page } from "@playwright/test";
import pg from "pg";
import sharp from "sharp";
import { signInWithMagicLink } from "./support/candidate";
import { newAddress } from "./support/mailbox";

// Issue #1265 (ADR-0126 point 9.2): the employer's Entity Logo beside its name on the Candidate's web pages, as seen from
// the browser. Fixtures: an invented employer on a reserved domain (RFC 2606) whose logo is kept in `entity_logo`, as
// the worker's fetch leaves it, its domain given by its feed (`job_offer.employer_domain`, #1263); another employer with
// no domain, shown with its Monogram. Every request the browser makes goes to Jobbbox's own origin, never to a third
// party (ADR-0126 point 2). The Boîte de réception loads only the logos in view (`loading="lazy"`).
const origin = process.env.E2E_WEB_ORIGIN!;
const tag = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const KNOWN = { employer: `Atelier Exemple ${tag}`, domain: `atelier-${tag}.test` };
const UNKNOWN = { employer: `Sans Domaine ${tag}` };

const masterCv = {
  fullName: "Marie Dupont",
  headline: "Directrice financière",
  email: "marie.dupont@example.fr",
  phone: "",
  location: "Lyon",
  summary: "",
  experience: [],
  education: [],
  skills: ["IFRS"],
  languages: [],
};

const database = new pg.Pool({ connectionString: process.env.E2E_DATABASE_URL, max: 2 });
test.afterAll(async () => {
  await database.end();
});
test.describe.configure({ timeout: 120_000 });

/** A logo kept for `domain` in the logo store, as the worker's fetch leaves it. */
async function keepLogo(domain: string) {
  const png = (side: number) => sharp({ create: { width: side, height: side, channels: 4, background: { r: 40, g: 90, b: 200, alpha: 1 } } }).png().toBuffer();
  const [png64, png128] = await Promise.all([png(64), png(128)]);
  await database.query(
    `INSERT INTO entity_logo (domain, status, png_64, png_128, source_url, fetched_at) VALUES ($1, 'ok', $2, $3, $4, now())
     ON CONFLICT (domain) DO UPDATE SET status = 'ok', png_64 = EXCLUDED.png_64, png_128 = EXCLUDED.png_128`,
    [domain, png64, png128, `https://${domain}/apple-touch-icon.png`],
  );
}

async function signedIn(page: Page, label: string) {
  await signInWithMagicLink(page, newAddress(label));
  const candidateId = (await (await page.request.get("/api/auth/get-session")).json()).user.id as string;
  const profile = await page.request.post("/api/profiles", { headers: { origin }, data: { masterCv, searchCriteria: { targetRole: "DAF", locations: ["Lyon"], contractTypes: ["cdi"] } } });
  expect(profile.status(), await profile.text()).toBe(201);
  return { candidateId, profileId: (await profile.json()).id as string };
}

/** A Job Offer at `employer`, its feed's domain `domain` when given. */
async function jobOfferAt(page: Page, employer: string, domain?: string, title = "Directrice administrative et financière H/F") {
  const offer = await page.request.post("/api/job-offers", { headers: { origin }, data: { title, content: `(réf. ${tag}-${Math.random()}) ${title} chez ${employer}.`, employer, location: "Lyon" } });
  expect(offer.status(), await offer.text()).toBe(200);
  const id = (await offer.json()).id as string;
  if (domain) await database.query("UPDATE job_offer SET employer_domain = $2 WHERE id = $1", [id, domain]);
  return id;
}

/** The Job Offer in the Candidate's Offer box, by an Arrival written as the Coach Panel's is. */
async function inOfferBox(candidateId: string, profileId: string, jobOfferId: string) {
  await database.query(
    `INSERT INTO offer_box_entry (candidate_id, job_offer_id, profile_id, first_arrival_at, arrival_sources)
     VALUES ($1, $2, $3, now(), '{"job_offer_link":"2026-01-01T00:00:00.000Z"}'::jsonb) ON CONFLICT DO NOTHING`,
    [candidateId, jobOfferId, profileId],
  );
}

/** Every address the page's browser asks for, from now on. */
function requestsOf(page: Page): string[] {
  const urls: string[] = [];
  page.on("request", (request) => urls.push(request.url()));
  return urls;
}

/** The addresses that leave Jobbbox's origin: none. */
const offOrigin = (urls: readonly string[]) => urls.filter((url) => !/^(data|blob|about):/.test(url) && new URL(url).origin !== origin);

/** `logo` shows the employer's logo: Jobbbox's address for its domain, loaded. */
async function expectLogo(logo: Locator, domain: string, size: string) {
  await logo.scrollIntoViewIfNeeded();
  await expect(logo).toHaveAttribute("data-size", size);
  await expect(logo).toHaveAttribute("aria-hidden", "true");
  const img = logo.locator("img");
  await expect(img).toHaveAttribute("src", `/logos/d/${domain}.png?s=64`);
  await expect(img).toHaveAttribute("alt", "");
  await expect.poll(() => img.evaluate((element: HTMLImageElement) => (element.complete ? element.naturalWidth : 0))).toBeGreaterThan(0);
}

/** `logo` shows the employer's Monogram: no image. */
async function expectMonogram(logo: Locator, size: string) {
  await expect(logo).toHaveAttribute("data-size", size);
  await expect(logo).toHaveAttribute("data-monogram", /^monogram[1-8]$/);
  await expect(logo.locator("img")).toHaveCount(0);
}

test.describe("The employer's logo beside its name (#1265, ADR-0126)", () => {
  test.beforeAll(async () => {
    await keepLogo(KNOWN.domain);
  });

  test("shows the logo Jobbbox serves for its domain, else its Monogram, in the Boîte de réception, Mes candidatures, the Application, the Agenda and the Job Offer, never asking another site", async ({ page }) => {
    const { candidateId, profileId } = await signedIn(page, "employer-logos");
    const known = await jobOfferAt(page, KNOWN.employer, KNOWN.domain);
    const unknown = await jobOfferAt(page, UNKNOWN.employer, undefined, "Contrôleuse de gestion H/F");
    for (const id of [known, unknown]) await inOfferBox(candidateId, profileId, id);
    const urls = requestsOf(page);

    // The Boîte de réception: each entry's employer, small.
    await page.goto("/recherches");
    const entry = (employer: string) => page.locator("li.offer-box-entry", { hasText: employer });
    await expectLogo(entry(KNOWN.employer).locator(".offer-box-facts .ds-entity-logo"), KNOWN.domain, "sm");
    await expectMonogram(entry(UNKNOWN.employer).locator(".offer-box-facts .ds-entity-logo"), "sm");

    // Followed, each is an Application with an Interview tomorrow.
    const applications: Record<string, string> = {};
    for (const id of [known, unknown]) {
      const saved = await page.request.post("/api/applications", { headers: { origin }, data: { jobOfferId: id, profileId } });
      expect(saved.ok(), await saved.text()).toBe(true);
      applications[id] = (await saved.json()).id;
    }
    const tomorrow = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
    for (const [id, time] of [[known, "10:00"], [unknown, "15:00"]] as const) {
      const added = await page.request.post(`/api/applications/${applications[id]}/interviews`, { headers: { origin }, data: { scheduledAt: `${tomorrow}T${time}`, moveToInterview: true } });
      expect(added.ok(), await added.text()).toBe(true);
    }

    // Mes candidatures: each card, small, as in the Boîte de réception (#1325).
    await page.goto("/candidatures");
    const card = (employer: string) => page.locator("#main li.offer-box-entry", { hasText: employer });
    await expectLogo(card(KNOWN.employer).locator(".offer-box-facts .ds-entity-logo"), KNOWN.domain, "sm");
    await expectMonogram(card(UNKNOWN.employer).locator(".offer-box-facts .ds-entity-logo"), "sm");

    // The Application's card, large: its domain's logo now (#1261 showed the Monogram only).
    await page.goto(`/candidatures/${applications[known]}`);
    await expectLogo(page.locator(".fiche-object-head .ds-entity-logo"), KNOWN.domain, "lg");
    await page.goto(`/candidatures/${applications[unknown]}`);
    await expectMonogram(page.locator(".fiche-object-head .ds-entity-logo"), "lg");

    // The Agenda: each Interview's employer, small.
    await page.goto("/agenda");
    const interview = (employer: string) => page.locator("li.agenda-item", { hasText: employer }).first();
    await expectLogo(interview(KNOWN.employer).locator(".agenda-item-employer .ds-entity-logo"), KNOWN.domain, "sm");
    await expectMonogram(interview(UNKNOWN.employer).locator(".agenda-item-employer .ds-entity-logo"), "sm");

    // The Job Offer: « Employeur », with its logo.
    await page.goto(`/offres/${known}`);
    await expectLogo(page.locator(".job-offer-details .ds-entity-logo"), KNOWN.domain, "sm");

    // Every logo came from Jobbbox, and nothing else left its origin.
    expect(urls.some((url) => url.startsWith(`${origin}/logos/d/${KNOWN.domain}.png`))).toBe(true);
    expect(offOrigin(urls)).toEqual([]);
  });

  test("the Boîte de réception loads only the logos in view, the others as they come into view", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 720 });
    const { candidateId, profileId } = await signedIn(page, "employer-logos-lazy");
    const count = 40;
    for (let n = 0; n < count; n++) {
      const domain = `lazy-${n}-${tag}.test`;
      await keepLogo(domain);
      await inOfferBox(candidateId, profileId, await jobOfferAt(page, `Employeur ${n} ${tag}`, domain, `Poste ${n} H/F`));
    }
    const urls = requestsOf(page);
    const asked = () => new Set(urls.filter((url) => url.includes("/logos/d/")).map((url) => new URL(url).pathname));

    await page.goto("/recherches");
    const logos = page.locator("li.offer-box-entry .offer-box-facts img.ds-entity-logo__image");
    await expect(logos).toHaveCount(count);
    for (const img of await logos.all()) await expect(img).toHaveAttribute("loading", "lazy");
    await expect.poll(() => asked().size).toBeGreaterThan(0);
    await page.waitForTimeout(500);
    const last = logos.last();
    const lastPath = new URL((await last.getAttribute("src"))!, origin).pathname;
    // Not all at once: the last entry's logo, far below, is not asked for yet.
    expect(asked().size).toBeLessThan(count);
    expect(asked().has(lastPath)).toBe(false);

    // Brought into view, it is.
    await last.scrollIntoViewIfNeeded();
    await expect.poll(() => asked().has(lastPath)).toBe(true);
    await expect.poll(() => last.evaluate((element: HTMLImageElement) => (element.complete ? element.naturalWidth : 0))).toBeGreaterThan(0);
    expect(offOrigin(urls)).toEqual([]);
  });
});
