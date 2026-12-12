import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import { expect, test, type APIRequestContext, type Browser, type Page } from "@playwright/test";
import pg from "pg";
import { platformSettingsStore } from "../apps/web/src/platform-settings";
import { inboundEmail, inboundRequest, type InboundTestEmail } from "../apps/web/src/email-intake/fixtures/inbound-emails";
import { offerBoxResponseSchema } from "@jobhub/shared/reads";
import { setUpTwoStepVerificationIfAsked, signInWithMagicLink } from "./support/candidate";
import { newAddress } from "./support/mailbox";

// Issue #1316 / #1317 (ADR-0136): the Employer lookup (« Recherche chez l'employeur »). An alert's offer the worker cannot read
// (its link on LinkedIn, a Forbidden site) is looked for at the company the email names, before it is left « À capturer ».
// Driven through the public entry points: Email intake's inbound door over HTTP, the worker's `email-intake.read` job
// (e2e/support/worker-employer-lookup.ts, the AI stubbed by fake-mistral, the Internet by the invented employers' sites of
// apps/worker/src/email-intake/fixtures/employer-sites.ts), then what the Candidate sees: the Offer box API, the Job
// Offer's page, their Data export, and Activité › Emails reçus' stored outcomes. Every company, offer and email is invented.
const origin = process.env.E2E_WEB_ORIGIN!;
const databaseUrl = process.env.E2E_DATABASE_URL!;
const SECRET = "e2e-email-intake-inbound-secret-0123456789";
const MTA_IP = "203.0.113.7";
const MASTER_KEYS = "1:ZTJlLW9ubHktbWFzdGVyLWtleS1lMmUtb25seS0wMDA=";
const tag = Date.now().toString(36);
const CAREERS_SITES = JSON.stringify({
  "Société Exemple Industrie": "https://job-boards.greenhouse.io/exemple-industrie",
  "Exemple Mécanique": "https://www.exemple-mecanique.test/carrieres",
});
const BOARD_API = "https://boards-api.greenhouse.io/v1/boards/exemple-industrie/jobs?content=true";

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
const searchCriteria = { targetRole: "Directeur financier", locations: ["Lyon"], contractTypes: ["cdi"] };

interface Posting {
  title: string;
  employer?: string;
  intermediary?: string;
  location?: string;
}
interface ReadOffer {
  disposition: string;
  jobOfferId: string | null;
  profileId: string | null;
  matchScore: number | null;
  link: string | null;
  title: string | null;
}
interface ReceivedEmail {
  id: string;
  outcome: string;
  offers: ReadOffer[];
}

const query = async <T = Record<string, unknown>>(sql: string, values: unknown[] = []): Promise<T[]> => {
  const client = new pg.Client({ connectionString: databaseUrl });
  await client.connect();
  try {
    return (await client.query(sql, values)).rows as T[];
  } finally {
    await client.end();
  }
};

let sequence = 0;
/** A LinkedIn job alert whose offers are `postings`; a link nobody used before for each (the lookup memory is by link). */
function linkedInAlert(postings: Posting[], kind: "alerte" | "recruteur" = "alerte") {
  sequence += 1;
  const marker = `Alerte employeur ${tag} ${sequence}`;
  const base = 4_000_000_000 + (Number.parseInt(tag, 36) % 1_000_000) * 1000 + sequence * 10;
  const links = postings.map((_, index) => `https://www.linkedin.com/jobs/view/${base + index}/`);
  const email = (to: string): InboundTestEmail =>
    inboundEmail({
      from: "jobalerts-noreply@linkedin.com",
      to,
      messageId: `<${tag}-${sequence}-${Math.random().toString(36).slice(2)}@mail.example.test>`,
      subject: "Nouvelles offres pour « directeur financier »",
      text: null,
      html: `<html><body><h2>${marker}</h2>${postings.map((posting, index) => `<p><a href="${links[index]}">${posting.title}</a><br>${posting.employer ?? posting.intermediary ?? ""} · ${posting.location ?? ""}</p>`).join("")}</body></html>`,
    });
  const reply = { kind, offers: postings.map((posting, index) => ({ ...posting, link: links[index]! })) as Record<string, string>[] };
  return { marker, links, email, reply };
}
type Alert = ReturnType<typeof linkedInAlert>;

const receivedEmails = async (page: Page): Promise<ReceivedEmail[]> => (await (await page.request.get("/api/account/export")).json()).emailIntake.receivedOfferEmails;

interface WorkerRun {
  status: number | null;
  output: string;
  fetched: string[];
  registerAsked: string[];
  searched: string[];
  /** The `active-ats` searches Fantastic.jobs was asked (#1318), as URLs. */
  fantastic: URL[];
}

/** Posts the alert as the MTA does. */
async function sendAlert(request: APIRequestContext, address: string, alert: Alert): Promise<void> {
  const { headers, body } = inboundRequest(alert.email(address), SECRET);
  const response = await request.post("/api/email-intake/inbound", { headers: { ...headers, "x-forwarded-for": MTA_IP }, data: body });
  expect(response.status()).toBe(200);
}

/** The worker's `email-intake.read` job, tried once on each email id, with `env` for the harness. */
function workerTry(alerts: Alert[], ids: string[], env: Record<string, string> = {}): WorkerRun {
  const run = spawnSync(path.resolve("node_modules/.bin/tsx"), ["e2e/support/worker-employer-lookup.ts", ...ids], {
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
      E2E_OFFER_EMAIL_REPLIES: JSON.stringify(alerts.map((alert) => ({ marker: alert.marker, reply: alert.reply }))),
      E2E_CAREERS_SITES: CAREERS_SITES,
      E2E_EXTRA_GREENHOUSE_JOBS: JSON.stringify([{ id: 7005, title: "Directeur Financier (H/F)", location: "Lyon" }]),
      NODE_OPTIONS: `--import=${path.resolve("e2e/support/fake-mistral.mjs")}`,
      ...env,
    },
    encoding: "utf8",
    timeout: 120_000,
  });
  const output = `${run.stdout}\n${run.stderr}`;
  const grab = (name: string) => JSON.parse(new RegExp(`^${name} (.*)$`, "m").exec(run.stdout)?.[1] ?? "[]") as string[];
  return { status: run.status, output, fetched: grab("FETCHED"), registerAsked: grab("REGISTER"), searched: grab("SEARCHED"), fantastic: grab("FANTASTIC").map((url) => new URL(url)) };
}

/** The Received offer email still awaiting its reading (one at a time in this spec). */
async function waitingEmail(page: Page): Promise<string> {
  const waiting = (await receivedEmails(page)).filter((email) => email.outcome === "awaiting_reading");
  expect(waiting).toHaveLength(1);
  return waiting[0]!.id;
}

const emailById = async (page: Page, id: string) => (await receivedEmails(page)).find((email) => email.id === id)!;
const offerBoxOf = async (page: Page) => offerBoxResponseSchema.parse(await (await page.request.get("/api/offer-box")).json()).entries;
const setSource = (on: boolean) => query(`INSERT INTO job_discovery_source (source, enabled) VALUES ('employer_lookup', $1) ON CONFLICT (source) DO UPDATE SET enabled = EXCLUDED.enabled`, [on]);
/** What Activité › Emails reçus keeps of each lookup of the email (outcomes only, never its text). */
const lookupsOf = async (id: string) =>
  (await query<{ employer_lookups: unknown }>(`SELECT a.employer_lookups FROM received_email_activity a JOIN received_offer_email e ON e.activity_id = a.id WHERE e.id = $1`, [id]))[0]?.employer_lookups ?? null;

const fr = JSON.parse(readFileSync("packages/shared/src/i18n/locales/fr.json", "utf8"));
const en = JSON.parse(readFileSync("packages/shared/src/i18n/locales/en.json", "utf8"));

/** A signed-in Support Administrator, who reads Activité › Emails reçus. */
async function supportPage(browser: Browser): Promise<Page> {
  const email = newAddress("employer-lookup-support");
  const office = await (await browser.newContext({ baseURL: origin })).newPage();
  await signInWithMagicLink(office, email);
  await query("INSERT INTO administrator_role (candidate_id, role) SELECT id, 'support' FROM candidate WHERE lower(email) = lower($1)", [email]);
  await office.goto("/admin");
  await setUpTwoStepVerificationIfAsked(office);
  return office;
}

test.describe("Email intake: the Employer lookup finds an alert's offer at its employer (#1316, ADR-0136)", () => {
  test.describe.configure({ mode: "serial", timeout: 240_000 });
  let page: Page;
  let address: string;
  let profileId: string;
  let candidateId: string;
  let first: { email: ReceivedEmail; alert: Alert };

  test.beforeAll(async ({ browser }) => {
    page = await (await browser.newContext({ baseURL: origin })).newPage();
    await signInWithMagicLink(page, newAddress("employer-lookup"));
    candidateId = (await (await page.request.get("/api/auth/get-session")).json()).user.id as string;
    const created = await page.request.post("/api/profiles", { headers: { origin }, data: { masterCv, searchCriteria } });
    expect(created.status(), await created.text()).toBe(201);
    profileId = (await created.json()).id as string;
    const on = await page.request.put("/api/account/email-intake", { headers: { origin } });
    expect(on.status()).toBe(200);
    address = (await on.json()).address as string;
    await setSource(false);
  });

  test("the source is off by default: the offer stays « À capturer » as before, nothing is looked up", async () => {
    const alert = linkedInAlert([{ title: "Directeur financier H/F", employer: "Société Exemple Industrie", location: "Lyon" }]);
    await sendAlert(page.request, address, alert);
    const id = await waitingEmail(page);

    const run = workerTry([alert], [id]);

    expect(run.status, run.output).toBe(0);
    expect(run.fetched).toEqual([]);
    expect(run.registerAsked).toEqual([]);
    const email = await emailById(page, id);
    expect(email.outcome).toBe("offers_found");
    expect(email.offers).toMatchObject([{ disposition: "to_capture", jobOfferId: null, matchScore: null, link: alert.links[0] }]);
    expect(await lookupsOf(id)).toBeNull();
  });

  test("on: found on a Greenhouse board and on a careers page in JSON-LD; several postings stay « À capturer »", async () => {
    await setSource(true);
    const alert = linkedInAlert([
      { title: "Directeur financier H/F", employer: "Société Exemple Industrie", location: "Lyon" },
      { title: "Contrôleur de gestion industriel (H/F)", employer: "Exemple Mécanique", location: "Lyon 7e" },
      { title: "Responsable consolidation", employer: "Société Exemple Industrie", location: "Paris" },
    ]);
    await sendAlert(page.request, address, alert);
    const id = await waitingEmail(page);

    const run = workerTry([alert], [id]);

    expect(run.status, run.output).toBe(0);
    const email = await emailById(page, id);
    first = { email, alert };
    expect(email.outcome).toBe("offers_found");
    expect(email.offers.map((offer) => offer.disposition)).toEqual(["new", "new", "to_capture"]);
    // What left: the companies' names to the register, then the employers' board and pages; never the email's text.
    expect(run.registerAsked).toEqual(expect.arrayContaining(["Société Exemple Industrie", "Exemple Mécanique"]));
    expect(run.fetched).toContain(BOARD_API);
    expect(run.fetched.some((url) => url.includes("linkedin"))).toBe(false);

    // A shared Job Offer at the employer's address, through the usual path: Match Score, Profile, source « Email ».
    const box = await offerBoxOf(page);
    const found = box.find((line) => line.jobOffer.id === email.offers[0]!.jobOfferId)!;
    expect(found).toMatchObject({ state: "to_handle", sources: [{ source: "email" }], jobOffer: { jobBoardAlias: { url: alert.links[0], foundBy: "employer" } } });
    expect(found.matchScore).toBeGreaterThanOrEqual(60);
    expect(found.profile).toMatchObject({ id: profileId });
    const stored = await (await page.request.get(`/api/job-offers/${email.offers[0]!.jobOfferId}`)).json();
    expect(stored).toMatchObject({ title: "Directeur Financier (H/F)", location: "Lyon", source: { url: "https://job-boards.greenhouse.io/exemple-industrie/jobs/7005" } });
    // Shared: a Guest gets it too.
    const guest = await page.context().browser()!.newContext({ baseURL: origin });
    expect((await guest.request.get(`/api/job-offers/${email.offers[0]!.jobOfferId}`)).status()).toBe(200);
    await guest.close();

    const jsonLd = box.find((line) => line.jobOffer.id === email.offers[1]!.jobOfferId)!;
    expect(jsonLd.jobOffer.jobBoardAlias).toEqual({ url: alert.links[1], foundBy: "employer" });
    expect((await (await page.request.get(`/api/job-offers/${email.offers[1]!.jobOfferId}`)).json()).source.url).toBe("https://www.exemple-mecanique.test/carrieres/offres/101-controleur-de-gestion-industriel");

    // Two postings « Responsable consolidation » in Paris: none is chosen, the offer stays « À capturer ».
    expect(email.offers[2]).toMatchObject({ disposition: "to_capture", jobOfferId: null, link: alert.links[2] });
    expect(box.some((line) => line.jobOffer.jobBoardAlias?.url === alert.links[2])).toBe(false);
    expect(await lookupsOf(id)).toEqual([
      { found: { site: "job-boards.greenhouse.io", foundBy: "employer" } },
      { found: { site: "exemple-mecanique.test", foundBy: "employer" } },
      { notFound: "several_postings" },
    ]);

    // Its Provenance: the register, the ATS read, the matching rule; the job board's and the employer's domains; no Candidate.
    const [row] = await query<{ provenance: { steps: Record<string, string>[]; sites: { domain?: string }[] } }>(`SELECT provenance FROM job_offer WHERE id = $1`, [email.offers[0]!.jobOfferId]);
    const names = row!.provenance.steps.map((step) => step.tool ?? step.rule ?? step.task);
    expect(names).toEqual(expect.arrayContaining(["recherche-entreprises", "greenhouse", "employer_match", "match_score", "offer_dedup"]));
    expect(row!.provenance.sites.map((site) => site.domain)).toEqual(expect.arrayContaining(["linkedin.com", "job-boards.greenhouse.io"]));
    expect(JSON.stringify(row!.provenance)).not.toMatch(new RegExp(`${candidateId}|${profileId}|Castafiore`));
  });

  test("the found offer's page says « Trouvée sur le site de l'employeur » and links « Voir l'annonce reçue » to the job board's link", async () => {
    const offerId = first.email.offers[0]!.jobOfferId!;
    await page.goto(`/offres/${offerId}`);
    const mention = page.locator(".job-offer-found-at");
    await expect(mention).toContainText("Trouvée sur le site de l'employeur");
    const link = mention.getByRole("link", { name: "Voir l'annonce reçue" });
    await expect(link).toBeVisible();
    // Through the Exit Page, to the link the alert gave.
    expect(decodeURIComponent((await link.getAttribute("href")) ?? "")).toContain(first.alert.links[0]);
  });

  test("a Capture of the job board's page gives the Job Offer found at the employer's: « déjà dans votre Boîte », one entry, followed (#1319)", async () => {
    const found = first.email.offers[0]!.jobOfferId!;
    const jobOffers = async () => (await query<{ count: string }>(`SELECT count(*) FROM job_offer`))[0]!.count;
    const before = await jobOffers();

    // What the extension sends from the LinkedIn page of the posting: its address (tracked) and the text around it.
    const captured = await page.request.post("/api/job-offers", {
      headers: { origin },
      data: { source: { url: `${first.alert.links[0]}?trk=public_jobs_topcard` }, title: "Directeur financier H/F", content: "Le texte de la page du job board, autour de l'annonce." },
    });

    expect(captured.status(), await captured.text()).toBe(200);
    const body = await captured.json();
    expect(body).toMatchObject({ id: found, inOfferBox: true, source: { url: "https://job-boards.greenhouse.io/exemple-industrie/jobs/7005" } });
    expect(body.content).not.toContain("autour de l'annonce");
    expect(await jobOffers()).toBe(before);

    // « Suivre »: still one entry, now « Suivie ».
    const followed = await page.request.post("/api/applications", { headers: { origin }, data: { jobOfferId: found, profileId } });
    expect(followed.status(), await followed.text()).toBeLessThan(300);
    const entries = (await offerBoxOf(page)).filter((line) => line.jobOffer.id === found || line.jobOffer.jobBoardAlias?.url === first.alert.links[0]);
    expect(entries).toEqual([expect.objectContaining({ state: "followed", jobOffer: expect.objectContaining({ id: found }) })]);
  });

  test("memory: a second email with the same links reads nothing; the found offers are « déjà vues » by their alias, the missed one stays « À capturer »", async () => {
    const alert = linkedInAlert([
      { title: "Directeur financier H/F", employer: "Société Exemple Industrie", location: "Lyon" },
      { title: "Contrôleur de gestion industriel (H/F)", employer: "Exemple Mécanique", location: "Lyon 7e" },
      { title: "Responsable consolidation", employer: "Société Exemple Industrie", location: "Paris" },
    ]);
    // The links of the first alert: the lookup memory is by link.
    alert.links.splice(0, 3, ...first.alert.links);
    alert.reply.offers.forEach((offer, index) => (offer.link = alert.links[index]!));
    await sendAlert(page.request, address, alert);
    const id = await waitingEmail(page);

    const run = workerTry([alert], [id]);

    expect(run.status, run.output).toBe(0);
    expect(run.fetched).toEqual([]);
    expect(run.registerAsked).toEqual([]);
    const email = await emailById(page, id);
    expect(email.offers.map((offer) => offer.disposition)).toEqual(["seen", "seen", "to_capture"]);
    expect(email.offers.slice(0, 2).map((offer) => offer.jobOfferId)).toEqual(first.email.offers.slice(0, 2).map((offer) => offer.jobOfferId));
    // The found ones are « déjà vues » by their Job board alias (#1319), nothing looked up; the missed one, from memory.
    expect(await lookupsOf(id)).toEqual([{ notFound: "several_postings", remembered: true }]);
  });

  test("the same link received by another Candidate, found on a Careers site already known: « Trouvée sur … (déjà cherchée) », never « par recherche web », in FR and EN (#1348)", async ({ browser }) => {
    const other = await (await browser.newContext({ baseURL: origin })).newPage();
    await signInWithMagicLink(other, newAddress("employer-lookup-other"));
    const on = await other.request.put("/api/account/email-intake", { headers: { origin } });
    expect(on.status()).toBe(200);
    // The second link of the first alert, found on a careers page in JSON-LD: the lookup memory is by link.
    const alert = linkedInAlert([{ title: "Contrôleur de gestion industriel (H/F)", employer: "Exemple Mécanique", location: "Lyon 7e" }]);
    alert.links[0] = first.alert.links[1]!;
    alert.reply.offers[0]!.link = alert.links[0];
    await sendAlert(other.request, (await on.json()).address as string, alert);
    const id = await waitingEmail(other);

    const run = workerTry([alert], [id]);

    expect(run.status, run.output).toBe(0);
    expect(run.fetched).toEqual([]);
    expect(run.registerAsked).toEqual([]);
    expect((await emailById(other, id)).offers).toMatchObject([{ disposition: "new", jobOfferId: first.email.offers[1]!.jobOfferId }]);
    expect(await lookupsOf(id)).toEqual([{ found: { site: "exemple-mecanique.test", foundBy: "employer" }, remembered: true }]);
    const row = (await query<{ activity_id: string }>(`SELECT activity_id FROM received_offer_email WHERE id = $1`, [id]))[0]!.activity_id;
    const office = await supportPage(browser);
    for (const [language, messages] of [
      ["fr", fr],
      ["en", en],
    ] as const) {
      const switched = await office.request.post("/api/auth/update-user", { data: { interfaceLanguage: language }, headers: { origin } });
      expect(switched.status(), await switched.text()).toBe(200);
      const { employerLookups } = messages.admin.receivedEmails;
      const shown = employerLookups.remembered.replace("{{outcome}}", employerLookups.found_employer.replace("{{site}}", "exemple-mecanique.test"));
      await office.goto("/admin/activite/emails-recus?periode=all");
      const rowOnPage = office.locator(`[data-testid="received-emails"] tr[data-received-email="${row}"]`);
      await expect(rowOnPage).toContainText(shown);
      await expect(rowOnPage).not.toContainText(employerLookups.found_employer_web_search.replace("{{site}}", "").trim());
    }
    await office.context().close();
    await other.context().close();
  });

  test("a transient failure (the register does not answer): tried again, then « À capturer » on the 3rd try, and not remembered", async () => {
    const alert = linkedInAlert([
      { title: "Directeur financier H/F", employer: "Société Exemple Industrie", location: "Lyon" },
      { title: "Technicien de maintenance", employer: "Exemple Mécanique", location: "Vénissieux" },
    ]);
    await sendAlert(page.request, address, alert);
    const id = await waitingEmail(page);

    for (const attempt of [1, 2]) {
      const failed = workerTry([alert], [id], { E2E_REGISTER_DOWN: "1" });
      expect(failed.status, `try ${attempt}: ${failed.output}`).toBe(1);
      expect(failed.output).toMatch(/READ_FAILED .*Employer lookup unavailable/);
      expect((await emailById(page, id)).outcome).toBe("awaiting_reading");
    }
    const last = workerTry([alert], [id], { E2E_REGISTER_DOWN: "1" });

    expect(last.status, last.output).toBe(0);
    const email = await emailById(page, id);
    expect(email.outcome).toBe("offers_found");
    expect(email.offers.map((offer) => [offer.disposition, offer.link])).toEqual(alert.links.map((link) => ["to_capture", link]));
    expect(await lookupsOf(id)).toEqual([{ notFound: "unreachable" }, { notFound: "unreachable" }]);

    // Not remembered: with the register back, a later email with the same link is looked up again and found.
    const retry = linkedInAlert([{ title: "Directeur financier H/F", employer: "Société Exemple Industrie", location: "Lyon" }]);
    retry.links[0] = alert.links[0]!;
    retry.reply.offers[0]!.link = alert.links[0]!;
    await sendAlert(page.request, address, retry);
    const retryId = await waitingEmail(page);
    const again = workerTry([retry], [retryId]);
    expect(again.status, again.output).toBe(0);
    expect(again.fetched).toContain(BOARD_API);
    // Found at the employer again: the posting is the Job Offer the first alert already made, so « déjà vue ».
    expect((await emailById(page, retryId)).offers[0]).toMatchObject({ disposition: "seen", jobOfferId: first.email.offers[0]!.jobOfferId });
  });

  test("a recruiter's message is never looked up", async () => {
    const alert = linkedInAlert([{ title: "Directeur financier H/F", employer: "Société Exemple Industrie", location: "Lyon" }], "recruteur");
    await sendAlert(page.request, address, alert);
    const id = await waitingEmail(page);

    const run = workerTry([alert], [id]);

    expect(run.status, run.output).toBe(0);
    expect(run.fetched).toEqual([]);
    expect(run.registerAsked).toEqual([]);
    expect(await lookupsOf(id)).toBeNull();
    expect((await offerBoxOf(page)).some((line) => line.jobOffer.jobBoardAlias?.url === alert.links[0])).toBe(false);
  });

  test("the daily cap reached: « À capturer » at once and nothing read; the Data export counts today's lookups", async () => {
    const alert = linkedInAlert([{ title: "Technicien de maintenance", employer: "Exemple Mécanique", location: "Vénissieux" }]);
    await sendAlert(page.request, address, alert);
    const id = await waitingEmail(page);
    const before = (await (await page.request.get("/api/account/export")).json()).emailIntake.employerLookups;

    const run = workerTry([alert], [id], { E2E_LOOKUP_CAPS: JSON.stringify({ perMailbox: 0, platform: 1000 }) });

    expect(run.status, run.output).toBe(0);
    expect(run.fetched).toEqual([]);
    expect(run.registerAsked).toEqual([]);
    expect((await emailById(page, id)).offers).toMatchObject([{ disposition: "to_capture", link: alert.links[0] }]);
    expect(await lookupsOf(id)).toEqual([{ notFound: "cap_reached" }]);
    // The refused lookup is not counted.
    const after = (await (await page.request.get("/api/account/export")).json()).emailIntake.employerLookups;
    expect(JSON.stringify(before)).not.toBe("[]");
    expect(after).toEqual(before);
  });
});

// #1317: the second step of the chain. With no Careers site known for the company, one web search « title + company » (the
// Search provider, Perplexity here, answers the invented results of WEB_SEARCH_RESULTS and never leaves the machine), only
// under a name the company register accepts (ADR-0007). A Careers site it shows is kept for the company and read.
test.describe("Email intake: the Employer lookup's web search « title + company » when no Careers site is known (#1317, ADR-0136)", () => {
  test.describe.configure({ mode: "serial", timeout: 240_000 });
  let page: Page;
  let address: string;
  /** The alert whose offer the web search found, and its Job Offer: the link the lookup memory keeps (#1348). */
  let foundBySearch: { alert: Alert; jobOfferId: string };

  test.beforeAll(async ({ browser }) => {
    page = await (await browser.newContext({ baseURL: origin })).newPage();
    await signInWithMagicLink(page, newAddress("employer-web-search"));
    const created = await page.request.post("/api/profiles", { headers: { origin }, data: { masterCv, searchCriteria: { targetRole: "Ingénieur automaticien", locations: ["Lyon"], contractTypes: ["cdi"] } } });
    expect(created.status(), await created.text()).toBe(201);
    const on = await page.request.put("/api/account/email-intake", { headers: { origin } });
    expect(on.status()).toBe(200);
    address = (await on.json()).address as string;
    await setSource(true);
  });

  const robotique = { title: "Ingénieur automaticien (H/F)", employer: "Exemple Robotique", location: "Lyon" };

  test("only a name the register lists as a company leaves for the web search: never a sole trader's, a SIREN, nor a name it does not list", async () => {
    const alert = linkedInAlert([
      { title: "Consultant automatisme", employer: "Camille Fictif", location: "Lyon" },
      { title: "Ingénieur automaticien", employer: "812 345 678", location: "Lyon" },
      { title: "Technicien automatisme", employer: "Exemple Inconnue", location: "Lyon" },
    ]);
    await sendAlert(page.request, address, alert);
    const id = await waitingEmail(page);

    const run = workerTry([alert], [id], { E2E_SOLE_TRADERS: JSON.stringify(["Camille Fictif"]) });

    expect(run.status, run.output).toBe(0);
    expect(run.searched).toEqual([]);
    expect(run.fetched).toEqual([]);
    const email = await emailById(page, id);
    expect(email.outcome).toBe("offers_found");
    expect(email.offers.map((offer) => [offer.disposition, offer.link])).toEqual(alert.links.map((link) => ["to_capture", link]));
    expect(await lookupsOf(id)).toEqual([{ notFound: "not_a_company" }, { notFound: "no_careers_site" }, { notFound: "no_careers_site" }]);
  });

  test("a Careers site the search shows is kept and read; the company's next email reuses it without a new search", async () => {
    const alert = linkedInAlert([robotique]);
    await sendAlert(page.request, address, alert);
    const id = await waitingEmail(page);
    expect(await query(`SELECT 1 FROM company_careers_site WHERE url LIKE '%exemple-robotique.test%'`)).toEqual([]);

    const run = workerTry([alert], [id]);

    expect(run.status, run.output).toBe(0);
    // What left for the Search provider: the offer's title and the company's name, nothing of the Candidate.
    expect(run.searched).toHaveLength(1);
    expect(run.searched[0]).toContain("Exemple Robotique");
    expect(run.searched[0]).toContain("Ingénieur automaticien");
    expect(run.searched[0]).not.toMatch(/castafiore|b[ée]r[ée]nice|lyon/i);
    // The company's own pages are read; another site's result never is.
    expect(run.fetched.some((url) => url.includes("exemple-robotique.test"))).toBe(true);
    expect(run.fetched.some((url) => url.includes("annonces-fictives"))).toBe(false);
    const email = await emailById(page, id);
    expect(email.offers).toMatchObject([{ disposition: "new", jobOfferId: expect.any(String) }]);
    const stored = await (await page.request.get(`/api/job-offers/${email.offers[0]!.jobOfferId}`)).json();
    expect(stored).toMatchObject({ title: "Ingénieur automaticien (H/F)", source: { url: "https://www.exemple-robotique.test/carrieres/offres/201-ingenieur-automaticien" }, jobBoardAlias: { url: alert.links[0], foundBy: "employer" } });
    expect(await lookupsOf(id)).toEqual([{ found: { site: "exemple-robotique.test", foundBy: "employer", via: "web_search" } }]);
    foundBySearch = { alert, jobOfferId: email.offers[0]!.jobOfferId! };
    // Kept for the company, and offered as its Official domain.
    expect(await query<{ url: string }>(`SELECT url FROM company_careers_site WHERE url LIKE '%exemple-robotique.test%'`)).toEqual([{ url: "https://www.exemple-robotique.test/carrieres" }]);

    // The next email of the same company, another posting: read at its Careers site, with no new web search.
    const next = linkedInAlert([{ title: "Technicien robotique", employer: "Exemple Robotique", location: "Villeurbanne" }]);
    await sendAlert(page.request, address, next);
    const nextId = await waitingEmail(page);

    const again = workerTry([next], [nextId]);

    expect(again.status, again.output).toBe(0);
    expect(again.searched).toEqual([]);
    expect(again.fetched.some((url) => url.includes("exemple-robotique.test/carrieres"))).toBe(true);
    expect((await emailById(page, nextId)).offers).toMatchObject([{ disposition: "new", jobOfferId: expect.any(String) }]);
    expect(await lookupsOf(nextId)).toEqual([{ found: { site: "exemple-robotique.test", foundBy: "employer" } }]);
  });

  test("the same link received by another Candidate: answered from memory, « Trouvée par recherche web, sur … (déjà cherchée) » in Activité › Emails reçus, in FR and EN (#1348)", async ({ browser }) => {
    const other = await (await browser.newContext({ baseURL: origin })).newPage();
    await signInWithMagicLink(other, newAddress("employer-web-search-other"));
    const on = await other.request.put("/api/account/email-intake", { headers: { origin } });
    expect(on.status()).toBe(200);
    // The link of the alert the web search found: the lookup memory is by link.
    const alert = linkedInAlert([robotique]);
    alert.links[0] = foundBySearch.alert.links[0]!;
    alert.reply.offers[0]!.link = alert.links[0];
    await sendAlert(other.request, (await on.json()).address as string, alert);
    const id = await waitingEmail(other);

    const run = workerTry([alert], [id]);

    expect(run.status, run.output).toBe(0);
    expect(run.searched).toEqual([]);
    expect(run.fetched).toEqual([]);
    expect((await emailById(other, id)).offers).toMatchObject([{ disposition: "new", jobOfferId: foundBySearch.jobOfferId }]);
    expect(await lookupsOf(id)).toEqual([{ found: { site: "exemple-robotique.test", foundBy: "employer", via: "web_search" }, remembered: true }]);
    // Its row of Activité › Emails reçus, as Support reads it in each language.
    const row = (await query<{ activity_id: string }>(`SELECT activity_id FROM received_offer_email WHERE id = $1`, [id]))[0]!.activity_id;
    const office = await supportPage(browser);
    for (const [language, messages] of [
      ["fr", fr],
      ["en", en],
    ] as const) {
      const switched = await office.request.post("/api/auth/update-user", { data: { interfaceLanguage: language }, headers: { origin } });
      expect(switched.status(), await switched.text()).toBe(200);
      const { employerLookups } = messages.admin.receivedEmails;
      const shown = employerLookups.remembered.replace("{{outcome}}", employerLookups.found_employer_web_search.replace("{{site}}", "exemple-robotique.test"));
      await office.goto("/admin/activite/emails-recus?periode=all");
      await expect(office.locator(`[data-testid="received-emails"] tr[data-received-email="${row}"]`)).toContainText(shown);
    }
    await office.context().close();
    await other.context().close();
  });

  test("no site of the company among the results: « pas de site trouvé », « À capturer », nothing read", async () => {
    const alert = linkedInAlert([{ title: "Ingénieur automaticien", employer: "Exemple Introuvable", location: "Lyon" }]);
    await sendAlert(page.request, address, alert);
    const id = await waitingEmail(page);

    const run = workerTry([alert], [id]);

    expect(run.status, run.output).toBe(0);
    expect(run.searched).toHaveLength(1);
    expect(run.fetched).toEqual([]);
    expect((await emailById(page, id)).offers).toMatchObject([{ disposition: "to_capture", link: alert.links[0] }]);
    expect(await lookupsOf(id)).toEqual([{ notFound: "no_site_found" }]);
  });

  test("web search unavailable (no Search provider key) or switched off: « À capturer » at once, no try again", async () => {
    for (const env of [{ E2E_WEB_SEARCH: "no_key" }, { E2E_WEB_SOURCE: "0" }]) {
      const alert = linkedInAlert([{ title: "Ingénieur automaticien", employer: "Exemple Introuvable", location: "Lyon" }]);
      await sendAlert(page.request, address, alert);
      const id = await waitingEmail(page);

      const run = workerTry([alert], [id], env);

      // Exit 0: the runner is not asked to try the email again.
      expect(run.status, run.output).toBe(0);
      expect(run.output).not.toMatch(/READ_FAILED/);
      expect(run.searched).toEqual([]);
      expect(run.fetched).toEqual([]);
      const email = await emailById(page, id);
      expect(email.outcome).toBe("offers_found");
      expect(email.offers).toMatchObject([{ disposition: "to_capture", jobOfferId: null, link: alert.links[0] }]);
      expect(await lookupsOf(id)).toEqual([{ notFound: "no_careers_site" }]);
    }
  });

  test("a transient failure of the web search tries the email again, nothing remembered; « À capturer » on the 3rd try", async () => {
    const alert = linkedInAlert([{ title: "Ingénieur automaticien", employer: "Exemple Introuvable", location: "Lyon" }]);
    await sendAlert(page.request, address, alert);
    const id = await waitingEmail(page);

    for (const attempt of [1, 2]) {
      const failed = workerTry([alert], [id], { E2E_WEB_SEARCH: "down" });
      expect(failed.status, `try ${attempt}: ${failed.output}`).toBe(1);
      expect(failed.output).toMatch(/READ_FAILED .*Employer lookup unavailable: the web search did not answer/);
      expect((await emailById(page, id)).outcome).toBe("awaiting_reading");
    }
    const last = workerTry([alert], [id], { E2E_WEB_SEARCH: "down" });

    expect(last.status, last.output).toBe(0);
    const email = await emailById(page, id);
    expect(email.outcome).toBe("offers_found");
    expect(email.offers).toMatchObject([{ disposition: "to_capture", link: alert.links[0] }]);
    expect(await lookupsOf(id)).toEqual([{ notFound: "unreachable" }]);

    // Not remembered: the search is back, and a later email with the same link is searched again.
    const retry = linkedInAlert([{ title: "Ingénieur automaticien", employer: "Exemple Introuvable", location: "Lyon" }]);
    retry.links[0] = alert.links[0]!;
    retry.reply.offers[0]!.link = alert.links[0]!;
    await sendAlert(page.request, address, retry);
    const retryId = await waitingEmail(page);
    const again = workerTry([retry], [retryId]);
    expect(again.status, again.output).toBe(0);
    expect(again.searched).toHaveLength(1);
    expect(await lookupsOf(retryId)).toEqual([{ notFound: "no_site_found" }]);
  });
});

// Issue #1318 (ADR-0136): Fantastic.jobs, the Employer lookup's last resort. When nothing of the offer was found at the company's
// own site (here: its web search shows no site of « Exemple Introuvable »), one `active-ats` search for the email's title and
// place, its jobs kept by their organisation then matched by rules. The Internet is a stand-in (e2e/support/worker-employer-lookup.ts:
// invented `active-ats` answers, E2E_FANTASTIC; no key = unset); the calls and credits land in External API usage.
test.describe("Email intake: Fantastic.jobs, the Employer lookup's last resort (#1318, ADR-0136)", () => {
  test.describe.configure({ mode: "serial", timeout: 240_000 });
  let page: Page;
  let address: string;
  const FANTASTIC_MAX = "EMAIL_INTAKE_EMPLOYER_LOOKUP_FANTASTIC_MAX";
  const ADMIN = `settings-office@e2e.jobbbox.test`; // only recorded as the setting's author: no sign-in (e2e/support/back-office-accounts.test.ts)
  const introuvable = { title: "Ingénieur automaticien H/F", employer: "Exemple Introuvable", location: "Lyon" };
  const place = "Lyon, Auvergne-Rhône-Alpes, France";
  const theJob = (id: number, extra: Record<string, unknown> = {}) => ({
    id,
    title: "Ingénieur Automaticien (H/F)",
    organization: "Exemple Introuvable",
    place,
    daysAgo: 3,
    organizationUrl: "https://www.exemple-introuvable.test/",
    ...extra,
  });
  const fantastic = (jobs: Record<string, unknown>[], extra: Record<string, unknown> = {}) => ({ E2E_FANTASTIC: JSON.stringify({ jobs, ...extra }) });
  const setFantasticSource = (on: boolean) => query(`INSERT INTO job_discovery_source (source, enabled) VALUES ('fantastic_jobs', $1) ON CONFLICT (source) DO UPDATE SET enabled = EXCLUDED.enabled`, [on]);
  const usage = (since: Date) =>
    query<{ ok: boolean; reason: string | null; cost_eur: number | null }>(`SELECT ok, reason, cost_eur FROM external_api_usage WHERE provider = 'fantastic_jobs' AND at >= $1 ORDER BY id`, [since]);

  async function readAlert(postings: Posting[], env: Record<string, string>) {
    const alert = linkedInAlert(postings);
    await sendAlert(page.request, address, alert);
    const id = await waitingEmail(page);
    const run = workerTry([alert], [id], env);
    expect(run.status, run.output).toBe(0);
    return { alert, id, run, email: await emailById(page, id) };
  }

  test.beforeAll(async ({ browser }) => {
    page = await (await browser.newContext({ baseURL: origin })).newPage();
    await signInWithMagicLink(page, newAddress("employer-fantastic"));
    const created = await page.request.post("/api/profiles", { headers: { origin }, data: { masterCv, searchCriteria: { targetRole: "Ingénieur automaticien", locations: ["Lyon"], contractTypes: ["cdi"] } } });
    expect(created.status(), await created.text()).toBe(201);
    const on = await page.request.put("/api/account/email-intake", { headers: { origin } });
    expect(on.status()).toBe(200);
    address = (await on.json()).address as string;
    await setSource(true);
    await setFantasticSource(true);
  });

  test("one posting of the organisation: found at its ATS address, « trouvée par Fantastic.jobs », its organisation's URL the Official domain, credits in External API usage", async () => {
    const since = new Date();
    // A second job of another organisation, same title and place: never the alert's offer.
    const { id, run, email } = await readAlert([introuvable], fantastic([theJob(301), theJob(302, { organization: "Autre Exemple Ingénierie", organizationUrl: undefined })]));

    expect(email.outcome).toBe("offers_found");
    expect(email.offers).toMatchObject([{ disposition: "new", jobOfferId: expect.any(String) }]);
    const stored = await (await page.request.get(`/api/job-offers/${email.offers[0]!.jobOfferId}`)).json();
    expect(stored).toMatchObject({ title: "Ingénieur Automaticien (H/F)", source: { url: "https://jobs.ats-fictif.test/exemple-introuvable/301" } });
    expect(await lookupsOf(id)).toEqual([{ found: { site: "jobs.ats-fictif.test", foundBy: "employer", via: "fantastic_jobs" } }]);
    // One search: the email's title and place only, posted in the last 30 days; never anything of the Candidate.
    expect(run.fantastic).toHaveLength(1);
    expect(run.fantastic[0]!.pathname).toBe("/v1/active-ats");
    expect(run.fantastic[0]!.searchParams.get("title")).toBe("Ingénieur automaticien H/F");
    expect(run.fantastic[0]!.searchParams.get("location")).toBe(place);
    expect(run.fantastic[0]!.searchParams.get("date_posted_gte")).toBeTruthy();
    expect(run.fantastic[0]!.toString()).not.toMatch(/castafiore|berenice/i);
    // The organisation's URL, proposed as its Official domain « feed » (#1263).
    expect(await query(`SELECT domain, domain_source FROM company WHERE domain = 'exemple-introuvable.test'`)).toEqual([{ domain: "exemple-introuvable.test", domain_source: "feed" }]);
    // The call and the credits charged, under fantastic_jobs.
    const calls = await usage(since);
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({ ok: true });
    expect(calls[0]!.cost_eur).toBeGreaterThan(0);
  });

  test("« trouvée par Fantastic.jobs » is what Activité › Emails reçus shows for the email", async () => {
    const { id } = await readAlert([introuvable], fantastic([theJob(311)]));
    const [row] = await query<{ employer_lookups: { found?: { via?: string } }[] }>(
      `SELECT a.employer_lookups FROM received_email_activity a JOIN received_offer_email e ON e.activity_id = a.id WHERE e.id = $1`,
      [id],
    );
    expect(row!.employer_lookups[0]!.found!.via).toBe("fantastic_jobs");
  });

  test("two postings of the organisation matching: « À capturer », remembered, no Job Offer", async () => {
    const { alert, id, email } = await readAlert([introuvable], fantastic([theJob(321), theJob(322)]));

    expect(email.outcome).toBe("offers_found");
    expect(email.offers).toMatchObject([{ disposition: "to_capture", jobOfferId: null, link: alert.links[0] }]);
    expect(await lookupsOf(id)).toEqual([{ notFound: "several_postings" }]);
    expect((await offerBoxOf(page)).some((line) => line.jobOffer.jobBoardAlias?.url === alert.links[0])).toBe(false);
  });

  test("its quota spent: the next offer makes no call, « À capturer » at once with no try again", async () => {
    const since = new Date();
    // The first search states no Jobs credit left: the second offer of the same email asks nothing.
    const { alert, id, run, email } = await readAlert(
      [{ ...introuvable, title: "Ingénieur méthodes H/F" }, { title: "Technicien de maintenance H/F", employer: "Exemple Introuvable", location: "Lyon" }],
      fantastic([theJob(331, { title: "Ingénieur Méthodes (H/F)" })], { remaining: 0 }),
    );

    expect(run.fantastic).toHaveLength(1);
    expect(email.outcome).toBe("offers_found");
    expect(email.offers.map((offer) => [offer.disposition, offer.link])).toEqual([["new", null], ["to_capture", alert.links[1]]]);
    expect(await lookupsOf(id)).toEqual([{ found: { site: "jobs.ats-fictif.test", foundBy: "employer", via: "fantastic_jobs" } }, { notFound: "no_site_found" }]);
    // The held search is recorded as a failed call never made, with its reason.
    expect(await usage(since)).toMatchObject([{ ok: true }, { ok: false, reason: "quota_exhausted", cost_eur: 0 }]);
  });

  test("a quota refused by Fantastic.jobs itself (402): « À capturer » without a try again", async () => {
    const { email, id, run } = await readAlert([introuvable], fantastic([], { status: 402 }));

    expect(run.fantastic).toHaveLength(1);
    expect(email.outcome).toBe("offers_found");
    expect(email.offers).toMatchObject([{ disposition: "to_capture" }]);
    expect(await lookupsOf(id)).toEqual([{ notFound: "no_site_found" }]);
  });

  test("its key missing, or its source switched off: the step is skipped, no call, « À capturer » with what the steps before found", async () => {
    // No key: the harness has no Fantastic.jobs client.
    const noKey = await readAlert([introuvable], {});
    expect(noKey.run.fantastic).toEqual([]);
    expect(noKey.email.offers).toMatchObject([{ disposition: "to_capture", jobOfferId: null }]);
    expect(await lookupsOf(noKey.id)).toEqual([{ notFound: "no_site_found" }]);

    await setFantasticSource(false);
    try {
      const off = await readAlert([introuvable], fantastic([theJob(341)]));
      expect(off.run.fantastic).toEqual([]);
      expect(off.email.offers).toMatchObject([{ disposition: "to_capture", jobOfferId: null }]);
      expect(await lookupsOf(off.id)).toEqual([{ notFound: "no_site_found" }]);
    } finally {
      await setFantasticSource(true);
    }
  });

  test("the jobs asked never exceed the setting: 5 by default, then what the Back Office sets (never more than 50)", async () => {
    const database = new pg.Pool({ connectionString: databaseUrl });
    const settings = platformSettingsStore(database, {});
    try {
      const byDefault = await readAlert([introuvable], fantastic([theJob(351)]));
      expect(byDefault.run.fantastic.map((url) => Number(url.searchParams.get("limit")))).toEqual([5]);

      expect(await settings.set(FANTASTIC_MAX, "2", ADMIN)).toMatchObject({ ok: true });
      const lowered = await readAlert([introuvable], fantastic([theJob(352)]));
      expect(lowered.run.fantastic.map((url) => Number(url.searchParams.get("limit")))).toEqual([2]);

      expect(await settings.set(FANTASTIC_MAX, "51", ADMIN)).toMatchObject({ ok: false });
    } finally {
      await settings.restore(FANTASTIC_MAX);
      await database.end();
    }
  });
});
