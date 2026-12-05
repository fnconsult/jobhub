import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import path from "node:path";
import { API_VERSION, API_VERSION_HEADER } from "@jobhub/shared";
import { offerBoxResponseSchema } from "@jobhub/shared/reads";
import pg from "pg";
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { inboundRequest, type InboundTestEmail } from "../apps/web/src/email-intake/fixtures/inbound-emails";
import { linkedInDigest, OFFER_EMAILS } from "../apps/web/src/email-intake/fixtures/offer-emails";
import { signInWithMagicLink } from "./support/candidate";
import { e2eExtensionDir, unpackedExtensionId } from "./support/extension";
import { newAddress } from "./support/mailbox";

// Issue #1232 (ADR-0124): the « À capturer » links of a Received offer email become Offer box entries à traiter. Driven
// through the public entry points: Email intake's inbound door over HTTP, as its MTA posts a LinkedIn digest (each offer
// behind LinkedIn's Forbidden site), the worker's `email-intake.read` job (e2e/support/worker-email-reading.ts, the AI
// stubbed by e2e/support/fake-mistral.mjs), then the Boîte de réception: `GET /api/offer-box`, the page `/recherches`,
// « Écarter », and the extension's Capture of one link followed from its Side Panel (its Origin and API Version).
const fr = JSON.parse(readFileSync("packages/shared/src/i18n/locales/fr.json", "utf8"));
const origin = process.env.E2E_WEB_ORIGIN!;
const databaseUrl = process.env.E2E_DATABASE_URL!;
const SECRET = "e2e-email-intake-inbound-secret-0123456789";
const MTA_IP = "203.0.113.7"; // inside EMAIL_INTAKE_MTA_IP_RANGES (playwright.config.ts)
const MASTER_KEYS = "1:ZTJlLW9ubHktbWFzdGVyLWtleS1lMmUtb25seS0wMDA="; // playwright.config.ts's SECRETS_MASTER_KEYS
const EXTENSION = { origin: `chrome-extension://${unpackedExtensionId(e2eExtensionDir)}`, [API_VERSION_HEADER]: String(API_VERSION) };
const tag = Date.now().toString(36);

test.use({ baseURL: origin });

const masterCv = {
  fullName: "Bérénice Castafiore",
  headline: "Directrice financière",
  email: "berenice.castafiore@example.fr",
  phone: "",
  location: "Lyon",
  summary: "Vingt ans à la tête des finances d'un groupe industriel.",
  experience: [{ title: "Directrice financière", employer: "Moulinsart Industries", location: "Lyon", period: "2004 – 2024", description: "Pilotage financier du groupe." }],
  education: [],
  skills: ["Consolidation", "IFRS"],
  languages: [],
};

/** Posts one email as the MTA does: its raw message, its envelope and the MTA's stamp. */
function deliver(request: APIRequestContext, email: InboundTestEmail) {
  const { headers, body } = inboundRequest(email, SECRET);
  return request.post("/api/email-intake/inbound", { headers: { ...headers, "x-forwarded-for": MTA_IP }, data: body });
}

/** The worker's `email-intake.read` job, once for each of the Candidate's emails still awaiting reading. */
async function workerReads(page: Page) {
  const exported = (await (await page.request.get("/api/account/export")).json()).emailIntake.receivedOfferEmails as { id: string; outcome: string }[];
  const waiting = exported.filter((email) => email.outcome === "awaiting_reading").map((email) => email.id);
  expect(waiting.length).toBeGreaterThan(0);
  const worker = spawnSync(path.resolve("node_modules/.bin/tsx"), ["e2e/support/worker-email-reading.ts", ...waiting], {
    env: {
      PATH: process.env.PATH ?? "",
      HOME: process.env.HOME ?? "",
      NODE_ENV: "development",
      DATABASE_URL: databaseUrl,
      JOBHUB_TARGET: "e2e",
      SECRETS_MASTER_KEYS: MASTER_KEYS,
      AI_SCORING_PROVIDER: "mistral",
      AI_WRITING_PROVIDER: "mistral",
      AI_COACHING_PROVIDER: "mistral",
      AI_CV_PARSING_PROVIDER: "mistral",
      AI_OFFER_ANALYSIS_PROVIDER: "mistral",
      AI_OFFER_EMAIL_READING_PROVIDER: "mistral",
      MISTRAL_API_KEY: "e2e-mistral-key",
      E2E_OFFER_EMAIL_REPLIES: JSON.stringify(OFFER_EMAILS.map((fixture) => ({ marker: fixture.marker, reply: fixture.reply }))),
      NODE_OPTIONS: `--import=${path.resolve("e2e/support/fake-mistral.mjs")}`,
    },
    encoding: "utf8",
    timeout: 90_000,
  });
  expect(worker.status, `${worker.stdout}\n${worker.stderr}`).toBe(0);
}

const offerBox = async (page: Page) => offerBoxResponseSchema.parse(await (await page.request.get("/api/offer-box")).json());

test.describe("« À capturer » links become Offer box entries (#1232, ADR-0124)", () => {
  test.describe.configure({ timeout: 180_000 });

  test("a LinkedIn digest read gives one entry à traiter per link; « Écarter » sets one aside; capturing and following another makes it « Suivie »", async ({ page }) => {
    await signInWithMagicLink(page, newAddress("to-capture"));
    const created = await page.request.post("/api/profiles", { headers: { origin }, data: { masterCv, searchCriteria: { targetRole: "Contrôleur de gestion", locations: ["Lyon"], contractTypes: ["cdi"] } } });
    expect(created.status(), await created.text()).toBe(201);
    const profileId = (await created.json()).id as string;
    const on = await page.request.put("/api/account/email-intake", { headers: { origin } });
    expect(on.status()).toBe(200);

    const delivered = await deliver(page.request, linkedInDigest.email((await on.json()).address as string, { messageId: `<${tag}-to-capture@mail.example.test>` }));
    expect(delivered.status()).toBe(200);
    await workerReads(page);

    // Six links, six entries à traiter: no Job Offer, source « Email », dated by the email's reading.
    const read = await offerBox(page);
    expect(read.entries).toEqual([]);
    expect(read.toHandle).toBe(6);
    expect(read.toCapture).toHaveLength(6);
    expect(read.toCapture.every((entry) => entry.kind === "to_capture" && entry.senderDomain === "linkedin.com" && entry.state === "to_handle")).toBe(true);
    expect(read.toCapture.map((entry) => entry.sources.map(({ source }) => source))).toEqual(Array(6).fill(["email"]));
    const daf = read.toCapture.find((entry) => entry.title === "Directeur administratif et financier")!;
    const controller = read.toCapture.find((entry) => entry.title === "Contrôleur financier")!;
    expect(daf.link).toBe("https://www.linkedin.com/jobs/view/4012345602/");
    // The company the email names for it (#1257).
    expect(daf.employer).toBe("Société Fictive");
    expect((await (await page.request.get("/api/offer-box/count")).json()).toHandle).toBe(6);

    // The Boîte de réception shows each in « Peu adaptées », « À capturer », with « Ouvrir pour capturer » through the Exit Page.
    await page.goto("/recherches");
    const box = page.getByRole("region", { name: new RegExp(`^${fr.offerBox.title}`) });
    const today = box.getByRole("region", { name: fr.offerBox.today, exact: true });
    const lessSuited = today.getByRole("region", { name: new RegExp(fr.offerBox.tiers.less_suited) });
    await expect(lessSuited.getByRole("listitem")).toHaveCount(6);
    const line = lessSuited.getByRole("listitem", { name: "Directeur administratif et financier" });
    await expect(line.getByText(fr.offerBox.toCapture, { exact: true })).toBeVisible();
    await expect(line).toContainText(/Société Fictive · L?reçue de linkedin\.com/);
    await expect(line).toContainText(fr.offerBox.unsorted);
    const open = line.getByRole("link", { name: fr.offerBox.openToCapture });
    const destination = new URL((await open.getAttribute("href"))!, origin);
    expect(destination.pathname).toBe("/sortie");
    expect(destination.searchParams.get("url")).toBe(daf.link);

    // « Écarter » with a reason: out of the count, under « Écartées ».
    await line.getByRole("button", { name: fr.offerBox.dismiss }).click();
    await line.getByRole("button", { name: fr.offerBox.dismissalReasons.not_for_me }).click();
    await expect(page.getByRole("status").filter({ hasText: "« Directeur administratif et financier » écartée." })).toBeVisible();
    await expect(lessSuited.getByRole("listitem")).toHaveCount(5);
    expect((await offerBox(page)).toCapture.find((entry) => entry.id === daf.id)).toMatchObject({ state: "dismissed", dismissalReason: "not_for_me" });

    // Another link captured from the extension and followed from its Side Panel: the same entry, « Suivie », « Extension » added.
    const captured = await page.request.post("/api/job-offers", {
      headers: EXTENSION,
      data: { source: { url: "https://www.linkedin.com/jobs/view/4012345603/" }, title: "Contrôleur financier", content: `Contrôleur financier chez Démo Logistique, à Lyon. ${tag}` },
    });
    expect(captured.ok(), await captured.text()).toBe(true);
    const saved = await page.request.post("/api/applications", { headers: EXTENSION, data: { jobOfferId: (await captured.json()).id, profileId } });
    expect(saved.status(), await saved.text()).toBe(201);

    const after = await offerBox(page);
    expect(after.toCapture.map((entry) => entry.id)).not.toContain(controller.id);
    expect(after.entries).toEqual([
      expect.objectContaining({ id: controller.id, state: "followed", applicationId: (await saved.json()).id, firstArrivalAt: controller.firstArrivalAt }),
    ]);
    expect(after.entries[0]!.sources.map(({ source }) => source)).toEqual(["email", "extension"]);
    expect(after.toHandle).toBe(4);

    await page.reload();
    await box.getByText(fr.offerBox.followedToday.replace("{{count}}", "1")).click();
    const followed = box.getByRole("listitem", { name: "Contrôleur financier" });
    await expect(followed.getByText(fr.offerBox.followed, { exact: true })).toBeVisible();
    await expect(followed.getByText(fr.offerBox.sources.extension, { exact: true })).toBeVisible();
    await expect(followed.getByText(fr.offerBox.sources.email, { exact: true })).toBeVisible();
  });

  test("« Tout écarter » on « Peu adaptées » includes the « À capturer » entries; the export lists them; deleting the account removes them", async ({ page }) => {
    const email = newAddress("to-capture-all");
    await signInWithMagicLink(page, email);
    const created = await page.request.post("/api/profiles", { headers: { origin }, data: { masterCv, searchCriteria: { targetRole: "Contrôleur de gestion", locations: ["Lyon"], contractTypes: ["cdi"] } } });
    expect(created.status(), await created.text()).toBe(201);
    const on = await page.request.put("/api/account/email-intake", { headers: { origin } });
    expect(on.status()).toBe(200);
    const delivered = await deliver(page.request, linkedInDigest.email((await on.json()).address as string, { messageId: `<${tag}-to-capture-all@mail.example.test>` }));
    expect(delivered.status()).toBe(200);
    await workerReads(page);
    expect((await offerBox(page)).toCapture).toHaveLength(6);

    // The export carries the six « À capturer » links, with their title and sender's domain.
    const exported = (await (await page.request.get("/api/account/export")).json()).offerBox as { jobOfferId: string | null; toCapture: { title: string; link: string; senderDomain: string } | null; state: string }[];
    expect(exported).toHaveLength(6);
    expect(exported.every((entry) => entry.jobOfferId === null && entry.toCapture?.senderDomain === "linkedin.com" && entry.state === "to_handle")).toBe(true);
    expect(exported.map((entry) => entry.toCapture!.link)).toContain("https://www.linkedin.com/jobs/view/4012345602/");

    // « Tout écarter (6) » is offered on the tiers of « Précédemment »: the links were read three days ago.
    const candidateId = (await (await page.request.get("/api/auth/get-session")).json()).user.id as string;
    const db = new pg.Client({ connectionString: databaseUrl });
    await db.connect();
    try {
      await db.query("UPDATE offer_box_entry SET first_arrival_at = now() - interval '3 days' WHERE candidate_id = $1", [candidateId]);
    } finally {
      await db.end();
    }
    await page.goto("/recherches");
    const box = page.getByRole("region", { name: new RegExp(`^${fr.offerBox.title}`) });
    const lessSuited = box.getByRole("region", { name: new RegExp(fr.offerBox.tiers.less_suited) });
    await lessSuited.getByRole("button", { name: /^Tout écarter dans/ }).click();
    await expect(page.getByRole("status").filter({ hasText: "6 offres écartées." })).toBeVisible();
    const read = await offerBox(page);
    expect(read.toHandle).toBe(0);
    expect(read.toCapture.map((entry) => entry.state)).toEqual(Array(6).fill("dismissed"));

    // Deleted with the account.
    const count = async () => {
      const db = new pg.Client({ connectionString: databaseUrl });
      await db.connect();
      try {
        return (await db.query("SELECT count(*)::int AS n FROM offer_box_entry WHERE capture_link IS NOT NULL AND capture_sender_domain = 'linkedin.com' AND candidate_id = $1", [candidateId])).rows[0].n as number;
      } finally {
        await db.end();
      }
    };
    expect(await count()).toBe(6);
    const deleted = await page.request.delete("/api/account", { data: { email }, headers: { origin } });
    expect(deleted.status(), await deleted.text()).toBe(204);
    expect(await count()).toBe(0);
  });
});
