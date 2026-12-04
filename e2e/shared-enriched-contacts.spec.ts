import { spawn, type ChildProcess } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import AxeBuilder from "@axe-core/playwright";
import { expect as baseExpect, test, type Page } from "@playwright/test";
import pg from "pg";
import { signInWithMagicLink } from "./support/candidate";
import { workPaneOf } from "./support/conversation";
import { newAddress } from "./support/mailbox";
import { subscribe } from "./support/plan";
import { derivedPort } from "./support/ports";

// Issue #1219 (ADR-0122): Enriched Contacts are kept by company, never by Application. A Target Company's « Contacts
// enrichis » opens in the Profile's Work Pane with no Application created. With the flag SHARED_ENRICHED_CONTACTS off
// (the suite's server, by default), each Candidate sees only what their own search found and their own reveal gave; a
// private note stays theirs. With it on (a server of this spec's own), a contact another Candidate revealed recently is
// shown with « Afficher »: no provider call, no quota, Premium only. The provider is Apollo, faked by
// e2e/support/fake-contact-provider.mjs (Claire Ma***n revealed as Claire Martin, nothing for Hugo); each company is
// one of this run's, its dossier built from the faked web search (e2e/support/fake-company-sources.mjs).
const expect = baseExpect.configure({ timeout: 15_000 });

const fr = JSON.parse(readFileSync("packages/shared/src/i18n/locales/fr.json", "utf8"));
const t = fr.enrichedContacts;
const tc = fr.targetCompanies;
const origin = process.env.E2E_WEB_ORIGIN!;
const databaseUrl = process.env.E2E_DATABASE_URL!;
const tr = (template: string, values: Record<string, string | number>) => template.replace(/\{\{(\w+)\}\}/g, (_, key: string) => String(values[key] ?? ""));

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

async function query<T extends pg.QueryResultRow>(sql: string, values: unknown[] = []): Promise<T[]> {
  const db = new pg.Client({ connectionString: databaseUrl });
  await db.connect();
  try {
    return (await db.query<T>(sql, values)).rows;
  } finally {
    await db.end();
  }
}

/** A new Candidate on `plan`, with one Profile and `company` among its Target Companies: their ids. */
async function candidateAt(page: Page, label: string, plan: "free" | "premium", company: string) {
  const email = newAddress(label);
  await signInWithMagicLink(page, email);
  if (plan === "premium") await subscribe(page, email, "premium");
  const created = await page.request.post("/api/profiles", { headers: { origin }, data: { masterCv, searchCriteria: { targetRole: "Directeur financier", locations: ["Lyon"] } } });
  expect(created.status(), await created.text()).toBe(201);
  const profileId: string = (await created.json()).id;
  const added = await page.request.post(`/api/profiles/${profileId}/target-companies`, { headers: { origin }, data: { name: company } });
  expect(added.ok(), await added.text()).toBe(true);
  const [row] = await query<{ id: string; candidate_id: string }>("SELECT id, candidate_id FROM target_company WHERE profile_id = $1", [profileId]);
  return { profileId, companyId: row!.id, candidateId: row!.candidate_id };
}

const contactsUrl = (at: { profileId: string; companyId: string }) => `/api/profiles/${at.profileId}/target-companies/${at.companyId}/enriched-contacts`;
const applicationsOf = async (candidateId: string) => Number((await query<{ n: string }>("SELECT count(*) AS n FROM application WHERE candidate_id = $1", [candidateId]))[0]!.n);
const usedThisWeek = async (candidateId: string) => Number((await query<{ n: string | null }>("SELECT sum(used) AS n FROM quota_usage WHERE candidate_id = $1 AND quota = 'enrichedContacts'", [candidateId]))[0]!.n ?? 0);

async function expectNoAxeViolations(page: Page) {
  const axe = await new AxeBuilder({ page }).include("main").withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  expect(axe.violations.map(({ id, nodes }) => ({ id, nodes: nodes.map((node) => node.target.join(" ")) }))).toEqual([]);
}

/** Opens the Target Company's « Contacts enrichis » from its Section, at `base`: the Profile's Work Pane, no Application. */
async function openContacts(page: Page, at: { profileId: string; companyId: string }, company: string, base = "") {
  await page.goto(`${base}/profils/${at.profileId}/entreprises-cibles`);
  const item = page.getByRole("region", { name: tc.title }).getByRole("list", { name: tc.listLabel }).getByRole("listitem").filter({ has: page.getByRole("heading", { name: company, exact: true }) });
  await item.getByRole("link", { name: tc.findContacts }).click();
  await expect(page).toHaveURL(new RegExp(`/profils/${at.profileId}/entreprises-cibles/${at.companyId}/contacts$`));
  const pane = workPaneOf(page, tr(tc.contactsTitle, { name: company }));
  await expect(pane).toBeVisible();
  await page.waitForLoadState("networkidle");
  return pane.getByRole("region", { name: t.title });
}

test("flag off: a Target Company's « Contacts enrichis » open with no Application, and no Candidate sees another's contacts nor note", async ({ page, browser }) => {
  const company = `Contacts Robotics ${Date.now().toString(36)}`;
  const first = await candidateAt(page, "shared-contacts-off-first", "premium", company);
  // Its dossier first: the roles to look for.
  const built = await page.request.post(`/api/profiles/${first.profileId}/target-companies/${first.companyId}/company-dossier`, { headers: { origin } });
  expect(built.ok(), await built.text()).toBe(true);

  const section = await openContacts(page, first, company);
  await section.getByRole("button", { name: t.find }).click();
  const found = section.getByRole("group", { name: t.foundTitle });
  await expect(found.getByText("Claire Ma***n")).toBeVisible();
  await found.getByRole("button", { name: tr(t.revealFor, { name: "Claire Ma***n" }) }).click();
  const contacts = section.getByRole("group", { name: t.contactsTitle });
  await expect(contacts.getByRole("link", { name: "claire.martin@acme-industrie.example" })).toBeVisible();
  // A private note, on her link only.
  await contacts.getByLabel(tr(t.noteLabel, { name: "Claire Martin" })).fill("Rencontrée au salon");
  await contacts.getByRole("button", { name: t.saveNote }).click();
  await expect(contacts.getByRole("status")).toHaveText(t.noteSaved);
  expect(await applicationsOf(first.candidateId)).toBe(0);
  expect(await usedThisWeek(first.candidateId)).toBe(1);
  await expectNoAxeViolations(page);

  // The second Candidate, the same company among their Target Companies: none of the first's people, details or note.
  const context = await browser.newContext({ baseURL: origin });
  const other = await context.newPage();
  const second = await candidateAt(other, "shared-contacts-off-second", "premium", company);
  const theirs = await openContacts(other, second, company);
  await expect(theirs.getByText(t.foundNone)).toBeVisible();
  await expect(theirs.getByText(/Claire/)).toHaveCount(0);
  await expect(theirs.getByRole("button", { name: t.show })).toHaveCount(0);
  const read = await (await other.request.get(contactsUrl(second))).json();
  expect(read).toMatchObject({ shared: false, found: [], contacts: [] });
  expect(JSON.stringify(read)).not.toMatch(/salon|claire\.martin/);
  // The first's contact, by its id: nothing.
  const [claire] = await query<{ id: string }>("SELECT c.id FROM company_contact c JOIN candidate_contact l ON l.company_contact_id = c.id WHERE l.candidate_id = $1 AND c.found_name = 'Claire Ma***n'", [first.candidateId]);
  expect((await other.request.post(`${contactsUrl(second)}/${claire!.id}/show`, { headers: { origin } })).status()).toBe(404);
  expect(await usedThisWeek(second.candidateId)).toBe(0);
  await expectNoAxeViolations(other);
  await context.close();
});

/** This build of the app on the suite's database, with SHARED_ENRICHED_CONTACTS on: the suite's sessions work there. */
async function startSharedServer() {
  const port = derivedPort(1219);
  const serverOrigin = `http://localhost:${port}`;
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    NEXT_TELEMETRY_DISABLED: "1",
    DATABASE_URL: databaseUrl,
    APP_URL: serverOrigin,
    AUTH_SECRET: process.env.AUTH_SECRET ?? "e2e-only-secret-e2e-only-secret-e2e-only",
    MAIL_TRANSPORT: "console",
    MISTRAL_API_KEY: "e2e-mistral-key",
    PERPLEXITY_API_KEY: "e2e-perplexity-key",
    AI_OFFER_ANALYSIS_PROVIDER: "mistral",
    STRIPE_SECRET_KEY: "sk_test_fake",
    STRIPE_WEBHOOK_SECRET: "whsec_test_fake",
    STRIPE_PRICE_STANDARD: "price_standard_monthly",
    STRIPE_PRICE_PREMIUM: "price_premium_monthly",
    STRIPE_API_URL: process.env.E2E_STRIPE_URL,
    CONTACT_ENRICHMENT_PROVIDER: "apollo",
    APOLLO_API_KEY: "e2e-apollo-key",
    CONTACT_ENRICHMENT_DPA_SIGNED: "true",
    SHARED_ENRICHED_CONTACTS: "true",
    JOBHUB_IGNORE_ROOT_ENV: "1",
    NODE_OPTIONS: ["fake-mistral.mjs", "fake-company-sources.mjs", "fake-contact-provider.mjs"].map((file) => `--import=${path.resolve("e2e/support", file)}`).join(" "),
  };
  let output = "";
  const child: ChildProcess = spawn("npx", ["next", "start", "apps/web", "-p", String(port)], { env, detached: true, stdio: ["ignore", "pipe", "pipe"] });
  child.stdout!.on("data", (chunk) => (output += chunk));
  child.stderr!.on("data", (chunk) => (output += chunk));
  const stop = () => {
    try {
      process.kill(-child.pid!, "SIGTERM");
    } catch {
      // already gone
    }
  };
  try {
    await expect
      .poll(
        async () => {
          if (child.exitCode !== null) throw new Error(`web app exited (${child.exitCode}):\n${output}`);
          return fetch(`${serverOrigin}/api/health`).then((r) => r.status, () => 0);
        },
        { timeout: 90_000, message: "web app answers /api/health" },
      )
      .toBe(200);
  } catch (error) {
    stop();
    throw error;
  }
  return { origin: serverOrigin, stop };
}

test.describe("flag on", () => {
  test.describe.configure({ timeout: 240_000 });

  test("« Afficher » shows a contact another Candidate revealed: no provider call, no quota, recorded, Premium only", async ({ page, browser }) => {
    const server = await startSharedServer();
    try {
      const company = `Partage Contacts ${Date.now().toString(36)}`;
      const first = await candidateAt(page, "shared-contacts-on-first", "premium", company);
      const at = (path: string) => `${server.origin}${path}`;
      const headers = { origin: server.origin };
      expect((await page.request.post(at(`/api/profiles/${first.profileId}/target-companies/${first.companyId}/company-dossier`), { headers })).ok()).toBe(true);
      const found = await (await page.request.post(at(contactsUrl(first)), { headers })).json();
      const claire = found.found.find((person: { name: string }) => person.name === "Claire Ma***n");
      expect((await page.request.post(at(`${contactsUrl(first)}/${claire.id}`), { headers })).ok()).toBe(true);
      expect(await usedThisWeek(first.candidateId)).toBe(1);

      // The second Candidate (Premium): Claire is there to show, with no search of theirs.
      const context = await browser.newContext({ baseURL: origin });
      const other = await context.newPage();
      const second = await candidateAt(other, "shared-contacts-on-second", "premium", company);
      const section = await openContacts(other, second, company, server.origin);
      const people = section.getByRole("group", { name: t.foundTitle });
      await expect(people.getByText(t.showHint)).toBeVisible();
      await expectNoAxeViolations(other);
      await people.getByRole("button", { name: tr(t.showFor, { name: "Claire Ma***n" }) }).click();
      await expect(section.getByRole("group", { name: t.contactsTitle }).getByRole("link", { name: "claire.martin@acme-industrie.example" })).toBeVisible();
      // Nothing counted, and the gesture recorded as shown, never as a reveal (which asks the provider).
      expect(await usedThisWeek(second.candidateId)).toBe(0);
      const [link] = await query<{ shown: boolean; revealed: boolean }>(
        "SELECT shown_at IS NOT NULL AS shown, revealed_at IS NOT NULL AS revealed FROM candidate_contact WHERE candidate_id = $1 AND company_contact_id = $2",
        [second.candidateId, claire.id],
      );
      expect(link).toEqual({ shown: true, revealed: false });
      expect(await applicationsOf(second.candidateId)).toBe(0);
      await expectNoAxeViolations(other);

      // Without Enriched Contacts in their Plan: the Upgrade Prompt, nothing shown.
      // A Candidate of their own, signed in apart.
      const freeContext = await browser.newContext({ baseURL: origin });
      const freePage = await freeContext.newPage();
      const free = await candidateAt(freePage, "shared-contacts-on-free", "free", company);
      const refused = await freePage.request.post(at(`${contactsUrl(free)}/${claire.id}/show`), { headers });
      expect(refused.status()).toBe(402);
      expect(JSON.stringify(await (await freePage.request.get(at(contactsUrl(free)))).json())).not.toContain("claire.martin");
      await freeContext.close();
      await context.close();
    } finally {
      server.stop();
    }
  });
});
