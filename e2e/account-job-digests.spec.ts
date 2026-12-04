import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import pg from "pg";
import AxeBuilder from "./support/axe";
import { signInWithMagicLink } from "./support/candidate";
import { newAddress } from "./support/mailbox";
import { subscribe } from "./support/plan";

// Issue #1235 (ADR-0124): the Job Digests move under Mon compte. Its « Job Digests » Section holds each active Profile's
// frequency (within the Plan Quota) and every Job Digest sent, each leading to its page; the main menu loses « Job
// Digests » and `/job-digests` leads to the Section. The Job Digests menu's conversation is retired: none starts, and one
// saved before stays readable in the conversation history, without a message box.
const fr = JSON.parse(readFileSync("packages/shared/src/i18n/locales/fr.json", "utf8"));
const origin = process.env.E2E_WEB_ORIGIN!;

const masterCv = {
  fullName: "Marie Dupont",
  headline: "Directrice financière",
  email: "marie.dupont@example.fr",
  phone: "",
  location: "Lyon",
  summary: "",
  experience: [{ title: "Directrice financière", employer: "Groupe Seb", location: "Lyon", period: "2005 – 2024", description: "Consolidation IFRS." }],
  education: [],
  skills: ["IFRS", "SAP"],
  languages: [],
};

test.use({ locale: "fr-FR", viewport: { width: 1440, height: 1000 } });

async function query<Row extends object>(sql: string, values: unknown[]): Promise<Row[]> {
  const db = new pg.Client({ connectionString: process.env.E2E_DATABASE_URL });
  await db.connect();
  try {
    return (await db.query<Row>(sql, values)).rows;
  } finally {
    await db.end();
  }
}

const candidateOf = async (email: string) => (await query<{ id: string }>("SELECT id::text FROM candidate WHERE email = $1", [email]))[0]!.id;

/** Creates a Profile for `targetRole`: its id. */
async function createProfile(page: Page, targetRole: string): Promise<string> {
  const created = await page.request.post("/api/profiles", { headers: { origin }, data: { masterCv, searchCriteria: { targetRole, locations: ["Lyon"], contractTypes: ["cdi"] } } });
  expect(created.status(), await created.text()).toBe(201);
  return (await created.json()).id as string;
}

const sidebar = (page: Page) => page.locator(".sidebar-docked").getByRole("navigation", { name: fr.sidebar.label });
const sectionOf = (page: Page, profileId: string) => page.locator(`section[aria-labelledby="job-digests-of-${profileId}"]`);

async function noAxeViolations(page: Page, include: string) {
  const axe = await new AxeBuilder({ page }).include(include).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  expect(axe.violations.map(({ id, nodes }) => ({ id, nodes: nodes.map((node) => node.target.join(" ")) }))).toEqual([]);
}

test.describe("Job Digests under Mon compte (#1235, ADR-0124)", () => {
  test.describe.configure({ timeout: 120_000 });

  test("/job-digests leads to the Section, not in the Sidebar; the frequency changes there and a Job Digest opens from it; an Archived Profile is left out", async ({ page }) => {
    const email = newAddress("account-job-digests");
    await signInWithMagicLink(page, email);
    await subscribe(page, email, "standard");
    const daf = await createProfile(page, "Directrice administrative et financière");
    const archived = await createProfile(page, "Contrôleuse de gestion");
    const archiving = await page.request.patch(`/api/profiles/${archived}`, { headers: { origin }, data: { archived: true } });
    expect(archiving.ok(), await archiving.text()).toBe(true);
    const candidateId = await candidateOf(email);
    const [digest] = await query<{ id: string }>("INSERT INTO job_digest (profile_id, candidate_id, job_offer_ids, sent_at) VALUES ($1, $2, '{}', now() - interval '2 days') RETURNING id::text", [daf, candidateId]);
    await query("INSERT INTO job_digest (profile_id, candidate_id, job_offer_ids, sent_at) VALUES ($1, $2, '{}', now() - interval '3 days')", [archived, candidateId]);

    // The former page leads to the Section, which Mon compte's menu shows as the one open.
    await page.goto("/job-digests");
    await expect(page).toHaveURL(`${origin}/compte/job-digests`);
    await expect(page.getByRole("navigation", { name: fr.account.sections.sectionsLabel }).getByRole("link", { name: fr.account.sections.jobDigests, exact: true })).toHaveAttribute("aria-current", "page");
    await expect(sidebar(page).getByRole("link", { name: /^Job Digests/ })).toHaveCount(0);
    await expect(page.getByRole("main")).toContainText(fr.jobDigestsSection.intro);

    // Only the active Profile, with its frequency and its Job Digest sent.
    const section = sectionOf(page, daf);
    await expect(section.getByRole("heading", { name: "Directrice administrative et financière" })).toBeVisible();
    await expect(sectionOf(page, archived)).toHaveCount(0);
    await expect(page.getByRole("main")).not.toContainText("Contrôleuse de gestion");
    await expect(section).toContainText(fr.jobDigest.frequency.weekly);
    await noAxeViolations(page, "main");

    // The frequency changes there, within the Plan: opted in weekly, then out again.
    await expect(section.getByRole("radio", { name: fr.jobDigest.frequencyOptions.weekly })).toBeChecked();
    await section.getByRole("button", { name: fr.jobDigest.subscribe, exact: true }).click();
    await expect(section.getByRole("status")).toHaveText(fr.jobDigest.subscribed);
    await expect(section).toContainText(fr.jobDigest.schedule.weekly);
    expect(await query("SELECT frequency FROM job_digest_subscription WHERE profile_id = $1 AND unsubscribed_at IS NULL", [daf])).toEqual([{ frequency: "weekly" }]);
    await page.reload();
    await expect(sectionOf(page, daf).getByRole("status")).toHaveText(fr.jobDigest.subscribed);
    await noAxeViolations(page, "main");
    await sectionOf(page, daf).getByRole("button", { name: fr.jobDigest.unsubscribe }).click();
    await expect(sectionOf(page, daf).getByRole("button", { name: fr.jobDigest.subscribe, exact: true })).toBeVisible();

    // A Job Digest opens on its own page, whose address the emails link to.
    const table = sectionOf(page, daf).getByRole("table", { name: fr.jobDigestsSection.tableLabel.replace("{{profile}}", "Directrice administrative et financière") });
    await expect(table.getByRole("row")).toHaveCount(2);
    await table.getByRole("link").first().click();
    await expect(page).toHaveURL(`${origin}/job-digests/${digest!.id}`);
  });

  test("the Job Digests menu's conversation: none starts; one saved before opens to read from the conversation history, with no message box", async ({ page }) => {
    const email = newAddress("account-job-digests-conversation");
    await signInWithMagicLink(page, email);
    const candidateId = await candidateOf(email);
    const conversations = () => query<{ id: string }>("SELECT id::text FROM coach_conversation WHERE candidate_id = $1", [candidateId]);

    const refused = await page.request.post("/api/coach", { headers: { origin }, data: { subject: { kind: "menu", id: "jobDigests" }, message: "Mes Job Digests ?" } });
    expect(refused.status()).toBe(400);
    expect(await conversations()).toEqual([]);

    // One saved before the menu was retired.
    const [saved] = await query<{ id: string }>(
      `INSERT INTO coach_conversation (id, candidate_id, title, created_at, last_message_at, ai_disclosure, subject_kind, subject_menu)
       VALUES (gen_random_uuid(), $1, 'Fréquence de mes Job Digests', now(), now(), true, 'menu', 'jobDigests') RETURNING id::text`,
      [candidateId],
    );
    await query("INSERT INTO coach_message (conversation_id, author, text, created_at) VALUES ($1, 'candidate', 'À quelle fréquence ?', now()), ($1, 'coach', 'Chaque lundi à 7 h.', now())", [saved!.id]);

    await page.goto("/candidatures");
    await sidebar(page).getByRole("link", { name: "Fréquence de mes Job Digests" }).click();
    await expect(page).toHaveURL(`${origin}/conversations/${saved!.id}`);
    const thread = page.getByRole("region", { name: fr.conversationFirst.label });
    await expect(thread.getByText("Chaque lundi à 7 h.")).toBeVisible();
    await expect(thread.getByText("À quelle fréquence ?")).toBeVisible();
    await expect(thread.getByRole("textbox", { name: fr.coachPanel.messageLabel })).toHaveCount(0);
    await expect(thread.getByText(fr.conversationFirst.retiredMenu)).toBeVisible();
    await noAxeViolations(page, ".page-conversation");

    const again = await page.request.post("/api/coach", { headers: { origin }, data: { conversationId: saved!.id, message: "Et maintenant ?" } });
    expect(again.status()).toBe(400);
    expect(await query("SELECT count(*)::int AS messages FROM coach_message WHERE conversation_id = $1", [saved!.id])).toEqual([{ messages: 2 }]);
    expect(await conversations()).toHaveLength(1);

    await thread.getByRole("link", { name: fr.conversationFirst.retiredMenuLink }).click();
    await expect(page).toHaveURL(`${origin}/compte/job-digests`);
  });
});
