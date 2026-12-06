import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import pg from "pg";
import { offerBoxResponseSchema } from "@jobhub/shared/reads";
import { signInWithMagicLink } from "./support/candidate";
import { newAddress } from "./support/mailbox";

// Issue #1257: an « À capturer » entry keeps and shows the company its email names (`employer`, else `intermediary`);
// an entry whose email named none (or received before) shows what it always did. Through /api/offer-box, the export
// and the page /recherches. Fixtures are invented.
const fr = JSON.parse(readFileSync("packages/shared/src/i18n/locales/fr.json", "utf8"));
const origin = process.env.E2E_WEB_ORIGIN!;
const databaseUrl = process.env.E2E_DATABASE_URL!;
const tag = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const NAMED = `Chargé de paie ${tag}`;
const UNNAMED = `Comptable fournisseurs ${tag}`;

test.use({ baseURL: origin });

test("an « À capturer » entry shows its company at the head of its facts; without one, nothing changes; the API and the export carry it", async ({ page }) => {
  await signInWithMagicLink(page, newAddress("to-capture-employer"));
  const candidateId = (await (await page.request.get("/api/auth/get-session")).json()).user.id as string;
  const db = new pg.Client({ connectionString: databaseUrl });
  await db.connect();
  try {
    for (const [title, employer] of [[NAMED, "Atelier Fictif"], [UNNAMED, null]] as const) {
      await db.query(
        `INSERT INTO offer_box_entry (candidate_id, first_arrival_at, arrival_sources, capture_key, capture_link, capture_title, capture_sender_domain, capture_employer)
         VALUES ($1, now(), jsonb_build_object('email', to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')), $2, $3, $4, 'linkedin.com', $5)`,
        [candidateId, `employer-${tag}-${title}`, `https://www.linkedin.com/jobs/view/${tag}${employer ? "1" : "2"}/`, title, employer],
      );
    }
  } finally {
    await db.end();
  }

  const read = offerBoxResponseSchema.parse(await (await page.request.get("/api/offer-box")).json());
  expect(read.toCapture.find((e) => e.title === NAMED)!.employer).toBe("Atelier Fictif");
  expect(read.toCapture.find((e) => e.title === UNNAMED)!.employer).toBeNull();

  const exported = (await (await page.request.get("/api/account/export")).json()).offerBox as { toCapture: { title: string; employer: string | null } | null }[];
  expect(exported.map((e) => e.toCapture)).toEqual(expect.arrayContaining([
    expect.objectContaining({ title: NAMED, employer: "Atelier Fictif" }),
    expect.objectContaining({ title: UNNAMED, employer: null }),
  ]));

  await page.goto("/recherches");
  const named = page.getByRole("listitem", { name: NAMED });
  // The sender's logo, or its Monogram's initial when none is kept, sits before « reçue de » (#1269).
  await expect(named).toContainText(/Atelier Fictif · L?reçue de linkedin\.com/);
  const unnamed = page.getByRole("listitem", { name: UNNAMED });
  await expect(unnamed.getByText(fr.offerBox.toCapture, { exact: true })).toBeVisible();
  await expect(unnamed).toContainText("reçue de linkedin.com");
  await expect(unnamed).not.toContainText("Atelier Fictif");
  await expect(unnamed).not.toContainText("· reçue de");
});
