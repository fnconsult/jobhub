import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import pg from "pg";
import { signInWithMagicLink } from "./support/candidate";
import { newAddress } from "./support/mailbox";

// Issue #1312, the defaults and the scope of the fold: a first visit finds the header folded on an iPad held upright
// (768×1024) and unfolded on an iPad held sideways (1024×768) and a computer (1440×900); the choice belongs to the
// Candidate and the device (another Candidate on the same browser starts from the default); a phone (#898) is not
// affected: its header stays behind the icon, whatever was kept. Invented fixtures only (RFC 2606).
const fr = JSON.parse(readFileSync("packages/shared/src/i18n/locales/fr.json", "utf8"));
const origin = process.env.E2E_WEB_ORIGIN!;
const databaseUrl = process.env.E2E_DATABASE_URL!;
const tag = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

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
  skills: ["Négociation"],
  languages: [],
};

let candidates = 0;

/** Signs a new Candidate in, with a few Job Offers in the Offer box; returns their id. */
async function signedInCandidate(page: Page): Promise<string> {
  const run = `${tag}-${(candidates += 1)}`;
  await signInWithMagicLink(page, newAddress("offer-box-fold"));
  const candidateId = (await (await page.request.get("/api/auth/get-session")).json()).user.id as string;
  const created = await page.request.post("/api/profiles", { headers: { origin }, data: { masterCv, searchCriteria: { targetRole: "Acheteuse", locations: ["Nantes"] } } });
  expect(created.status(), await created.text()).toBe(201);
  const profileId = (await created.json()).id as string;
  const db = new pg.Client({ connectionString: databaseUrl });
  await db.connect();
  try {
    for (const n of [0, 1, 2]) {
      const offer = await db.query(
        `INSERT INTO job_offer (url_key, content_fingerprint, source_url, title, employer, location, content, posted_at)
         VALUES ($1, $1, $2, $3, 'Atlantique Agro', 'Nantes (44)', 'Un poste.', now() - interval '1 day') RETURNING id`,
        [`fold-${run}-${n}`, `https://emploi-e2e.example/${run}/${n}`, `Acheteuse ${n}`],
      );
      await db.query(
        `INSERT INTO offer_box_entry (candidate_id, job_offer_id, profile_id, first_arrival_at, arrival_sources)
         VALUES ($1, $2, $3, now(), jsonb_build_object('email', to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')))`,
        [candidateId, offer.rows[0].id, profileId],
      );
    }
  } finally {
    await db.end();
  }
  return candidateId;
}

const filterIconOf = (page: Page) => page.getByRole("banner").getByRole("button", { name: /^Filtrer les offres à traiter/ });
const chipsOf = (page: Page) => page.getByRole("region", { name: /^Offres à traiter/ }).getByRole("group", { name: fr.offerBox.chips });

async function visit(page: Page, size: { width: number; height: number }) {
  await page.setViewportSize(size);
  await page.goto("/recherches");
  const icon = filterIconOf(page);
  await expect(icon).not.toHaveAttribute("aria-disabled", "true");
  return icon;
}

test.describe("the Boîte de réception's header fold: defaults and scope (#1312)", () => {
  test("a first visit: folded on an iPad held upright, unfolded on an iPad held sideways and on a computer; nothing is kept until the Candidate chooses", async ({ page }) => {
    const candidateId = await signedInCandidate(page);
    for (const [size, expanded] of [
      [{ width: 768, height: 1024 }, "false"],
      [{ width: 1024, height: 768 }, "true"],
      [{ width: 1440, height: 900 }, "true"],
    ] as const) {
      const icon = await visit(page, size);
      await expect(icon, `${size.width}×${size.height}: default`).toHaveAttribute("aria-expanded", expanded);
      if (expanded === "true") await expect(chipsOf(page)).toBeVisible();
      else await expect(chipsOf(page)).toBeHidden();
    }
    expect(await page.evaluate((id) => window.localStorage.getItem(`jobbbox.offerBoxHeader.${id}`), candidateId), "nothing stored before a choice").toBeNull();
  });

  test("the choice is kept for this Candidate on this device, and another Candidate's browser state does not carry it", async ({ page }) => {
    const first = await signedInCandidate(page);
    const icon = await visit(page, { width: 1440, height: 900 });
    await icon.click();
    await expect(icon).toHaveAttribute("aria-expanded", "false");
    expect(await page.evaluate((id) => window.localStorage.getItem(`jobbbox.offerBoxHeader.${id}`), first)).toBe("folded");
    // Kept across a reload, and at another size on the same device.
    await page.reload();
    await expect(filterIconOf(page)).toHaveAttribute("aria-expanded", "false");
    await expect(await visit(page, { width: 1024, height: 768 })).toHaveAttribute("aria-expanded", "false");

    // Another Candidate on the same browser: the default, not the first one's choice.
    await page.context().clearCookies();
    const second = await signedInCandidate(page);
    expect(second).not.toBe(first);
    await expect(await visit(page, { width: 1440, height: 900 })).toHaveAttribute("aria-expanded", "true");
    await expect(chipsOf(page)).toBeVisible();
  });

  test("a phone (#898) is unchanged: the header is behind the icon, whatever a computer's choice kept", async ({ page }) => {
    await signedInCandidate(page);
    const icon = await visit(page, { width: 1440, height: 900 });
    await expect(icon).toHaveAttribute("aria-expanded", "true"); // the default on a computer
    await icon.click(); // folded
    await icon.click(); // unfolded, explicitly kept
    await expect(icon).toHaveAttribute("aria-expanded", "true");
    const phoneIcon = await visit(page, { width: 390, height: 844 });
    await expect(phoneIcon, "the phone's header closed behind the icon").toHaveAttribute("aria-expanded", "false");
    await expect(chipsOf(page)).toBeHidden();
    await phoneIcon.click();
    await expect(phoneIcon).toHaveAttribute("aria-expanded", "true");
    await expect(chipsOf(page)).toBeVisible();
  });
});
