import { readFileSync } from "node:fs";
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import pg from "pg";
import { signInWithMagicLink } from "./support/candidate";
import { newAddress } from "./support/mailbox";
import { subscribe } from "./support/plan";

// Issue #447, then #1234 (ADR-0124): the Job Offers Email intake gives a Candidate are Boîte de réception entries, with
// the « Email » chip, those no Profile matches closely enough « Non classée »; the former « Reçues par email » address,
// `/recherches?recues=1`, leads there. Mon compte › Réception par email shows the emails ignored this week with their
// reason, sender's domain and date, and « Filtre trop large » past the daily threshold, and nothing of them shows beside
// the offers (#1233). The worker's reading is #445's spec: here the Received offer emails are seeded in the database as
// the worker leaves them once read (outcome, sender's domain, dates, the offers they gave and their Offer box entries,
// never a text), then the built web app is driven in a browser, in French.
const fr = JSON.parse(readFileSync("packages/shared/src/i18n/locales/fr.json", "utf8"));
const origin = process.env.E2E_WEB_ORIGIN!;
const tag = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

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

test.use({ baseURL: origin });

async function query<T = Record<string, unknown>>(sql: string, values: unknown[] = []): Promise<T[]> {
  const db = new pg.Client({ connectionString: process.env.E2E_DATABASE_URL });
  await db.connect();
  try {
    return (await db.query(sql, values)).rows as T[];
  } finally {
    await db.end();
  }
}

async function profile(page: Page, targetRole: string): Promise<string> {
  const created = await page.request.post("/api/profiles", { headers: { origin }, data: { masterCv, searchCriteria: { targetRole, locations: ["Lyon"], contractTypes: ["cdi"] } } });
  expect(created.status(), await created.text()).toBe(201);
  return (await created.json()).id as string;
}

/** A Job Offer as Email intake stores one: shared from an alert, private to `privateTo` from a recruiter's message. */
async function jobOffer(title: string, employer: string, privateTo: string | null = null): Promise<string> {
  const url = `https://emploi-e2e.example/${tag}/${encodeURIComponent(title)}`;
  const [row] = await query<{ id: string }>(
    `INSERT INTO job_offer (url_key, content_fingerprint, source_url, source_name, title, content, employer, location, contract_type, private_to_candidate_id)
     VALUES ($1, $2, $3, 'emploi-e2e.example', $4, $5, $6, 'Lyon', 'cdi', $7) RETURNING id`,
    [url.replace(/^https:\/\//, ""), `${tag}-${title}`, url, title, `${title} chez ${employer}. Poste basé à Lyon.`, employer, privateTo],
  );
  return row!.id;
}

/**
 * A Received offer email as the worker leaves it once read: its outcome, sender's domain, dates and the offers it gave,
 * each one an Offer box entry under « Email » (`recordArrivals`, in the same transaction), unless it is private to
 * another Candidate (ADR-0049), which makes none.
 */
async function receivedEmail(candidateId: string, outcome: string, senderDomain: string, offers: { jobOfferId: string; profileId: string | null; matchScore: number }[] = []) {
  const id = `${tag}-${Math.random().toString(36).slice(2)}`;
  await query(
    `INSERT INTO received_offer_email (id, candidate_id, message_id, outcome, kind, sender_domain, received_at, read_at)
     VALUES ($1, $2, $3, $4, $5, $6, now(), now())`,
    [id, candidateId, `<${id}@mail.example.test>`, outcome, offers.length > 0 ? "alert" : null, senderDomain],
  );
  for (const [position, offer] of offers.entries()) {
    await query(
      `INSERT INTO received_offer_email_offer (received_offer_email_id, position, candidate_id, disposition, job_offer_id, profile_id, match_score)
       VALUES ($1, $2, $3, 'new', $4, $5, $6)`,
      [id, position, candidateId, offer.jobOfferId, offer.profileId, offer.matchScore],
    );
    await query(
      `INSERT INTO offer_box_entry (candidate_id, job_offer_id, profile_id, first_arrival_at, arrival_sources)
       SELECT $1, o.id, $3, now(), jsonb_build_object('email', to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'))
         FROM job_offer o WHERE o.id = $2 AND (o.private_to_candidate_id IS NULL OR o.private_to_candidate_id = $1)
       ON CONFLICT DO NOTHING`,
      [candidateId, offer.jobOfferId, offer.profileId],
    );
  }
  return id;
}

/** Another Arrival source's entry: a Job Search's result today. */
async function foundBySearch(candidateId: string, jobOfferId: string, profileId: string) {
  await query(
    `INSERT INTO offer_box_entry (candidate_id, job_offer_id, profile_id, first_arrival_at, arrival_sources)
     VALUES ($1, $2, $3, now(), jsonb_build_object('job_search', to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')))`,
    [candidateId, jobOfferId, profileId],
  );
}

const tr = (text: string, values: Record<string, string | number>) => text.replace(/\{\{(\w+)\}\}/g, (_, key: string) => String(values[key]));

async function expectNoAxeViolations(page: Page) {
  const results = await new AxeBuilder({ page }).include("main").include(".work-pane").withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  expect(results.violations.map(({ id, nodes }) => ({ id, nodes: nodes.map((node) => node.target.join(" ")) }))).toEqual([]);
}

test("a Candidate with Received offer emails finds each offer in the Boîte de réception under « Email », « Non classées » among them, the former « Reçues par email » address leading there, and on Mon compte the emails ignored this week and their reasons (#447, #1233, #1234)", async ({ page, browser }) => {
  const email = newAddress("received-by-email");
  await signInWithMagicLink(page, email);
  const candidateId = (await (await page.request.get("/api/auth/get-session")).json()).user.id as string;
  await subscribe(page, email, "premium"); // two Profiles
  const daf = await profile(page, "Directrice administrative et financière");
  const consultant = await profile(page, "Consultante en transformation financière");
  expect((await page.request.put("/api/account/email-intake", { headers: { origin } })).status()).toBe(200);

  const paul = await (await browser.newContext({ baseURL: origin })).newPage();
  await signInWithMagicLink(paul, newAddress("received-by-email-paul"));
  const paulId = (await (await paul.request.get("/api/auth/get-session")).json()).user.id as string;

  const forDaf = await jobOffer(`DAF groupe industriel ${tag}`, "Moulinsart Industries");
  const fromRecruiter = await jobOffer(`DAF filiale, client confidentiel ${tag}`, "Cabinet Tournesol", candidateId);
  const forConsultant = await jobOffer(`Consultante transformation ${tag}`, "Haddock Conseil");
  const unclassified = await jobOffer(`Assistante de direction ${tag}`, "Séraphin Lampion SA");
  const paulsPrivate = await jobOffer(`Offre privée de Paul ${tag}`, "Cabinet Rastapopoulos", paulId);
  const fromSearch = await jobOffer(`Responsable du contrôle de gestion ${tag}`, "Castafiore Opéra");

  await receivedEmail(candidateId, "offers_found", "alertes.cadremploi.fr", [
    { jobOfferId: forDaf, profileId: daf, matchScore: 82 },
    { jobOfferId: forConsultant, profileId: consultant, matchScore: 74 },
    { jobOfferId: unclassified, profileId: null, matchScore: 31 },
  ]);
  await receivedEmail(candidateId, "offers_found", "tournesol-recrutement.example", [
    { jobOfferId: fromRecruiter, profileId: daf, matchScore: 77 },
    // Never trusted to show another Candidate's private Job Offer.
    { jobOfferId: paulsPrivate, profileId: daf, matchScore: 90 },
  ]);
  await foundBySearch(candidateId, fromSearch, daf);
  await receivedEmail(candidateId, "other", "jobijoba.com");
  await receivedEmail(candidateId, "unrecognised_sender", "inconnu.example");
  await receivedEmail(candidateId, "failed", "welcometothejungle.com");
  await receivedEmail(candidateId, "guardrail", "piege.example");
  await receivedEmail(paulId, "other", "paul-only.example");

  // The former « Reçues par email » address leads to the Boîte de réception, its « Email » chip chosen (#1234).
  await page.goto("/recherches?recues=1");
  await expect(page).toHaveURL(`${origin}/recherches?source=email`);
  const box = page.getByRole("region", { name: new RegExp(`^${fr.offerBox.title}`) });
  const chips = box.getByRole("group", { name: fr.offerBox.chips });
  await expect(chips.getByRole("button", { name: tr(fr.offerBox.chipCount, { source: fr.offerBox.sources.email, count: 4 }) })).toHaveAttribute("aria-pressed", "true");
  // Every offer the emails gave, under its Profile or « Non classée »; the Job Search's is behind its own chip.
  const entries = box.getByRole("listitem");
  await expect(entries).toHaveCount(4);
  for (const title of [`DAF groupe industriel ${tag}`, `DAF filiale, client confidentiel ${tag}`, `Consultante transformation ${tag}`]) {
    await expect(box.getByRole("listitem", { name: title })).toContainText(fr.offerBox.sources.email);
  }
  await expect(box.getByRole("listitem", { name: `Consultante transformation ${tag}` })).toContainText("Consultante en transformation financière");
  const unsorted = box.getByRole("listitem", { name: `Assistante de direction ${tag}` });
  await expect(unsorted).toContainText(fr.offerBox.unsorted);
  await expect(unsorted).toContainText(fr.offerBox.sources.email);
  await expect(page.getByText(`Offre privée de Paul ${tag}`)).toHaveCount(0);
  await expect(page.getByText(`Responsable du contrôle de gestion ${tag}`)).toHaveCount(0);
  // « Reçues par email » is gone, its link and its pane (#1234).
  await expect(page.getByText(/Reçues par email/)).toHaveCount(0);

  // The emails ignored are on Mon compte › Réception par email, not beside the offers (ADR-0124).
  await expect(page.getByText(/mails? ignorés? cette semaine/)).toHaveCount(0);
  await expect(page.getByText("inconnu.example")).toHaveCount(0);
  await expectNoAxeViolations(page);

  // « Toutes » shows the Job Search's beside them.
  await chips.getByRole("button", { name: tr(fr.offerBox.chipCount, { source: fr.offerBox.sources.all, count: 5 }) }).click();
  await expect(box.getByRole("listitem", { name: `Responsable du contrôle de gestion ${tag}` })).toBeVisible();

  await page.goto("/compte/reception-email");
  const ignored = page.getByRole("region", { name: "4 mails ignorés cette semaine" });
  const reasons = ignored.getByRole("list", { name: "Mails ignorés cette semaine" }).getByRole("listitem");
  await expect(reasons).toHaveCount(4);
  // Each domain beside its sender's logo, or its Monogram (one initial) when none is kept (#1269).
  const reason = (label: string, domain: string) => reasons.filter({ hasText: new RegExp(`${label} : [A-Z]?${domain.replace(/\./g, "\\.")}`) });
  await expect(reason("Autre", "jobijoba.com")).toHaveCount(1);
  await expect(reason("Expéditeur non reconnu", "inconnu.example")).toHaveCount(1);
  await expect(reason("Échec", "welcometothejungle.com")).toHaveCount(1);
  await expect(reason("Écarté par un garde-fou", "piege.example")).toHaveCount(1);
  await expect(ignored.getByText("paul-only.example")).toHaveCount(0);
  // Never an offer, never an email's content.
  await expect(page.getByText(`DAF groupe industriel ${tag}`)).toHaveCount(0);
  await expect(page.getByText("Filtre trop large")).toHaveCount(0);

  // « C'est une alerte d'offres » from this page (#450).
  const unrecognised = reasons.filter({ hasText: "inconnu.example" });
  await unrecognised.getByRole("button", { name: "inconnu.example : c'est une alerte d'offres" }).click();
  await expect(unrecognised.getByRole("status")).toHaveText("Reconnu pour vous à partir de son prochain email.");
  await expectNoAxeViolations(page);
});

test("past the daily threshold of emails, Mon compte › Réception par email says the filter is too broad and leads to the forwarding wizard (#447, #1233)", async ({ page }) => {
  const email = newAddress("received-by-email-broad");
  await signInWithMagicLink(page, email);
  const candidateId = (await (await page.request.get("/api/auth/get-session")).json()).user.id as string;
  await profile(page, "Directrice administrative et financière");
  // EMAIL_INTAKE_BROAD_FILTER_THRESHOLD's default: 20 emails a day.
  for (let n = 0; n < 20; n++) await receivedEmail(candidateId, n % 2 ? "other" : "unrecognised_sender", "newsletter.example");

  await page.goto("/compte/reception-email");

  const notice = page.getByRole("main").getByRole("note", { name: "Filtre trop large" });
  await expect(notice).toContainText("20 emails sont arrivés à votre adresse de transfert");
  await expect(notice.getByRole("link", { name: "Revoir le transfert pas à pas" })).toHaveAttribute("href", "/compte/reception-email/assistant");
  await expect(page.getByRole("region", { name: "20 mails ignorés cette semaine" })).toBeVisible();
  await expectNoAxeViolations(page);

  // Nothing of it beside the offers (ADR-0124), under « Email » either (#1234).
  await page.goto("/recherches?recues=1");
  await expect(page).toHaveURL(`${origin}/recherches?source=email`);
  await expect(page.getByRole("region", { name: new RegExp(`^${fr.offerBox.title}`) })).toBeVisible();
  await expect(page.getByText("Filtre trop large")).toHaveCount(0);
});
