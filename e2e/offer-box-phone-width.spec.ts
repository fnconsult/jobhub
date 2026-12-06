import { readFileSync } from "node:fs";
import { devices, expect, test, type Page } from "@playwright/test";
import pg from "pg";
import sharp from "sharp";
import { TEXT_SIZE_STORAGE_KEY, THEME_STORAGE_KEY, type TextSizeSetting } from "@jobhub/shared/design";
import { signInWithMagicLink } from "./support/candidate";
import { newAddress } from "./support/mailbox";

// Issue #1290: on a phone, the Boîte de réception ran past the screen's right edge once the logos came (#1281, #1283,
// #1286), and the browser slid the whole page left: the Top Bar, the tiers' headings, the entries and the box at the
// foot cut short on the left. At a phone's width (390 px, as an iPhone draws it: a mobile viewport, which widens to
// what overflows it), in light and dark, at the standard Text Size and the largest, nothing in it is wider than the
// screen: no column scrolls sideways, and every part of the page lies within the screen. An employer's, a site's or an
// address's very long name wraps or is cut short beside its logo; it never widens its entry.
// Invented fixtures only: employers, sites and addresses on reserved domains (RFC 2606).
const fr = JSON.parse(readFileSync("packages/shared/src/i18n/locales/fr.json", "utf8"));
const origin = process.env.E2E_WEB_ORIGIN!;
const databaseUrl = process.env.E2E_DATABASE_URL!;
const tag = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
/** An iPhone's screen, drawn in Chromium: 390 px wide, a mobile viewport. */
const { viewport: PHONE, userAgent, deviceScaleFactor, isMobile, hasTouch } = devices["iPhone 13"];
const THEMES = ["light", "dark"] as const;
const TEXT_SIZES: TextSizeSetting[] = ["standard", "xlarge"];

/** Names with no place to break, as a feed or an email can give them. */
const LONG_EMPLOYER = `ÉTABLISSEMENTS_INDUSTRIELS_RÉUNIS_DE_LA_VALLÉE_DE_LA_LOIRE_ET_DU_CENTRE_OUEST_${tag}`;
const LONG_DOMAIN = `recrutement.etablissements-industriels-reunis-loire-${tag}.test`;
const LONG_ADDRESS = `https://carrieres.une-entreprise-au-nom-tres-long-${tag}.example/offres/responsable-des-achats-indirects-et-de-la-sous-traitance`;
const LONG_SENDER = `alertes-emploi.un-site-d-offres-au-nom-tres-tres-long-${tag}.example`;
/** A Job Offer's own address on a site with a very long name: « Voir l'offre sur <site> » on its card (#1295). */
const LONG_SITE = `offres-d-emploi.un-site-de-recrutement-au-nom-vraiment-tres-long-${tag}.example`;

test.use({ viewport: PHONE, userAgent, deviceScaleFactor, isMobile, hasTouch, baseURL: origin, locale: "fr-FR" });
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

/**
 * A Candidate whose Offer box holds, today and three days ago: Job Offers from France Travail and APEC (their vendor's
 * logo, « Source : … ») at an employer with a very long name and domain (its logo), one at an employer named by a long
 * address, one titled by an address on a site with a very long name (« Voir l'offre sur <site> », #1295); an « À capturer »
 * link from a sender with a very long domain, its company named.
 */
async function candidateWithLongNames(page: Page) {
  await signInWithMagicLink(page, newAddress("phone-width"));
  const candidateId = (await (await page.request.get("/api/auth/get-session")).json()).user.id as string;
  const created = await page.request.post("/api/profiles", { headers: { origin }, data: { masterCv, searchCriteria: { targetRole: "Responsable des achats", locations: ["Nantes"] } } });
  expect(created.status(), await created.text()).toBe(201);
  const profileId = (await created.json()).id as string;
  const db = new pg.Client({ connectionString: databaseUrl });
  await db.connect();
  try {
    // The long-named employer's logo, kept in the logo store as the worker's fetch leaves it.
    const png = (side: number) => sharp({ create: { width: side, height: side, channels: 4, background: { r: 40, g: 90, b: 200, alpha: 1 } } }).png().toBuffer();
    await db.query(
      `INSERT INTO entity_logo (domain, status, png_64, png_128, source_url, fetched_at) VALUES ($1, 'ok', $2, $3, $4, now()) ON CONFLICT (domain) DO NOTHING`,
      [LONG_DOMAIN, await png(64), await png(128), `https://${LONG_DOMAIN}/apple-touch-icon.png`],
    );
    const offers: Array<{ key: string; days: number; url: string; title: string; employer: string; domain: string | null; location: string }> = [
      { key: "ft", days: 0, url: `https://candidat.francetravail.fr/offres/recherche/detail/${tag}`, title: "Responsable des achats indirects et de la sous-traitance industrielle H/F", employer: LONG_EMPLOYER, domain: LONG_DOMAIN, location: "Saint-Herblain-sur-Loire-Atlantique (44)" },
      { key: "apec", days: 0, url: `https://www.apec.fr/candidat/recherche-emploi.html/emploi/detail-offre/${tag}`, title: "Acheteuse projets", employer: LONG_ADDRESS, domain: null, location: "Nantes (44)" },
      { key: "address", days: 3, url: `https://${LONG_SITE}/${tag}/address`, title: LONG_ADDRESS, employer: "Atlantique Agro", domain: null, location: "Nantes (44)" },
      { key: "ft-earlier", days: 3, url: `https://candidat.francetravail.fr/offres/recherche/detail/${tag}-2`, title: "Acheteuse", employer: LONG_EMPLOYER, domain: LONG_DOMAIN, location: "Nantes (44)" },
    ];
    for (const offer of offers) {
      const row = await db.query(
        `INSERT INTO job_offer (url_key, content_fingerprint, source_url, title, employer, employer_domain, location, content, posted_at)
         VALUES ($1, $1, $2, $3, $4, $5, $6, 'Un poste.', now() - make_interval(days => $7)) RETURNING id`,
        [`pw-${tag}-${offer.key}`, offer.url, offer.title, offer.employer, offer.domain, offer.location, offer.days],
      );
      await db.query(
        `INSERT INTO offer_box_entry (candidate_id, job_offer_id, profile_id, first_arrival_at, arrival_sources)
         VALUES ($1, $2, $3, now() - make_interval(days => $4), jsonb_build_object('job_search', to_char((now() - make_interval(days => $4)) AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')))`,
        [candidateId, row.rows[0].id, profileId, offer.days],
      );
    }
    await db.query(
      `INSERT INTO offer_box_entry (candidate_id, first_arrival_at, arrival_sources, capture_key, capture_link, capture_title, capture_sender_domain, capture_employer)
       VALUES ($1, now(), jsonb_build_object('email', to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')), $2, $3, $4, $5, $6)`,
      [candidateId, `phone-width-${tag}`, `${LONG_ADDRESS}/${tag}`, LONG_ADDRESS, LONG_SENDER, LONG_EMPLOYER],
    );
  } finally {
    await db.end();
  }
}

type Overflow = { scrollers: string[]; outside: string[] };

/**
 * What runs past the screen, once the page's layout holds still: each column that scrolls sideways (the document, the
 * shell, the workspace, the page's column; the browser can slide one even when it hides its overflow), and each visible
 * element whose box leaves the screen or whose content runs past its box (`scrollWidth > clientWidth`), unless it or an
 * ancestor clips it on purpose (a name cut short with « … »).
 */
function overflowOf(page: Page): Promise<Overflow> {
  return page.evaluate(async () => {
    const frame = () => new Promise((resolve) => requestAnimationFrame(resolve));
    for (let i = 0; i < 10; i += 1) await frame();
    const width = document.documentElement.clientWidth;
    const name = (element: Element) => `${element.tagName.toLowerCase()}${element.className && typeof element.className === "string" ? `.${element.className.trim().split(/\s+/).join(".")}` : ""} « ${(element.textContent ?? "").trim().slice(0, 40)} »`;
    const scrollers = [document.documentElement, document.body, ...document.querySelectorAll(".app-shell, .workspace, .workspace > .page, .offer-box, .page-conversation")]
      .filter((element) => element.scrollWidth > element.clientWidth + 0.5 || element.scrollLeft !== 0)
      .map((element) => `${name(element)}: ${element.scrollWidth} > ${element.clientWidth} (scrolled ${element.scrollLeft})`);
    const clipped = (element: Element) => {
      for (let parent = element.parentElement; parent && parent !== document.body; parent = parent.parentElement) {
        const style = getComputedStyle(parent);
        if (parent.matches(".workspace, .workspace > .page, .app-shell")) return false;
        if (style.overflowX !== "visible") return true;
      }
      return false;
    };
    const outside = [...document.querySelectorAll(".workspace *")]
      .filter((element) => {
        const box = element.getBoundingClientRect();
        if (box.width === 0 || box.height === 0 || getComputedStyle(element).visibility === "hidden") return false;
        if (getComputedStyle(element).clipPath !== "none" || clipped(element)) return false;
        if (box.left < -0.5 || box.right > width + 0.5) return true;
        // A box whose content runs past it (a word longer than its line), unless it cuts it short on purpose.
        const style = getComputedStyle(element);
        return style.display !== "inline" && style.overflowX === "visible" && element.scrollWidth > element.clientWidth + 1;
      })
      .map((element) => {
        const box = element.getBoundingClientRect();
        return `${name(element)}: ${Math.round(box.left)} → ${Math.round(box.right)}, its content ${element.scrollWidth} wide`;
      });
    return { scrollers, outside };
  });
}

test.describe("the Boîte de réception on a phone stays within the screen (#1290)", () => {
  test("in light and dark, at the standard and the largest Text Size, no column scrolls sideways and nothing leaves the screen; long names wrap beside their logo", async ({ page }) => {
    await candidateWithLongNames(page);

    for (const theme of THEMES) {
      for (const textSize of TEXT_SIZES) {
        const at = `${theme}, ${textSize}`;
        await page.evaluate(
          ([themeKey, themeValue, sizeKey, sizeValue]) => {
            localStorage.setItem(themeKey, themeValue);
            localStorage.setItem(sizeKey, sizeValue);
          },
          [THEME_STORAGE_KEY, theme, TEXT_SIZE_STORAGE_KEY, textSize] as const,
        );
        await page.goto("/recherches");
        await expect(page.locator("html")).toHaveAttribute("data-text-size", textSize);
        await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
        await expect(page.getByRole("region", { name: fr.offerBox.earlier, exact: true })).toBeVisible();
        // Each long name's line on the page: the « À capturer » link's, the employer's with its logo, the vendor's.
        await expect(page.getByText(fr.offerBox.toCaptureHint, { exact: true })).toBeVisible();
        await expect(page.locator(".offer-box-vendor").first()).toBeVisible();
        await expect(page.locator(".offer-box-facts .ds-entity-logo__image").first()).toBeVisible();

        expect(await page.evaluate(() => window.innerWidth), `${at}: the page is laid out at the screen's width`).toBe(PHONE.width);
        expect(await overflowOf(page), `${at}: at the top of the page`).toEqual({ scrollers: [], outside: [] });

        // Every entry, scrolled into view, the lazy logos loading as they come.
        const entries = page.locator(".offer-box-entry");
        for (let i = 0; i < (await entries.count()); i += 1) {
          await entries.nth(i).scrollIntoViewIfNeeded();
          expect(await overflowOf(page), `${at}: entry ${i + 1} in view`).toEqual({ scrollers: [], outside: [] });
        }

        // The employer's long name wraps beside its logo, inside its entry.
        const longEmployer = page.locator(".offer-box-entry").filter({ hasText: "Responsable des achats indirects" }).locator(".ds-entity-name").first();
        const logo = (await longEmployer.locator(".ds-entity-logo").boundingBox())!;
        const name = (await longEmployer.locator(".ds-entity-name__text").boundingBox())!;
        expect(name.x, `${at}: the name beside its logo`).toBeGreaterThanOrEqual(logo.x + logo.width);
        expect(name.height, `${at}: the name on several lines`).toBeGreaterThan(logo.height);

        // « Voir l'offre sur <site> » with a very long site's name wraps after its logo, inside its entry (#1295).
        // LONG_ADDRESS is also an employer's name and an « À capturer » link's: the entry is the one with that link.
        const siteLinkName = fr.jobOffer.sourceLink.replace("{{site}}", LONG_SITE);
        const siteEntry = page.locator(".offer-box-entry", { has: page.getByRole("link", { name: siteLinkName }) });
        const siteLink = siteEntry.locator(".offer-box-origin").getByRole("link", { name: siteLinkName });
        await expect(siteLink).toBeVisible();
        const entry = (await siteEntry.boundingBox())!;
        const linkBox = (await siteLink.boundingBox())!;
        const siteLogo = (await siteEntry.locator(".offer-box-origin .ds-entity-logo").boundingBox())!;
        expect(linkBox.x + linkBox.width, `${at}: the link within its entry`).toBeLessThanOrEqual(entry.x + entry.width + 0.5);
        expect(linkBox.height, `${at}: the link on several lines`).toBeGreaterThan(siteLogo.height);
      }
    }
  });
});

