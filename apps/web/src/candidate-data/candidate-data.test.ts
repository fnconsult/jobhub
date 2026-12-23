import { createSecretKey, randomBytes, randomUUID } from "node:crypto";
import { AiProviderError, contentText, createAiLayer, type TextInput } from "@jobhub/ai";
import { createPostgresUsageLog } from "../ai-usage";
import { createFakeProvider, createMemoryUsageLog } from "@jobhub/ai/testing";
import { noDiscoveryMetrics, rulesProvenance, type MasterCvContent, type Provenance } from "@jobhub/shared";
import type { Pool } from "pg";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createApplications, type Applications } from "../applications";
import { BASE_URL, connectionString, signInWithMagicLink, startTestAuth, type TestAuth } from "../auth/test-support";
import { createActionCards } from "../action-cards";
import { e2eCoachActions } from "../coach-actions/e2e-catalog";
import { AGENDA_ACTIONS, agendaCoachActions } from "../coach-actions/agenda";
import { coachProposalHandlers, createCoachProposals } from "../coach-proposals";
import { createBackOffice } from "../admin/back-office";
import { createAtsScoring } from "../ats-score";
import { createBilling, STARTING_PLAN_QUOTAS } from "../billing";
import { createCoachConversations } from "../coach-conversations";
import { createHumanCoaches } from "../human-coaches";
import { createEmailIntake } from "../email-intake";
import { createEmployerLookups } from "../email-intake/employer-lookups";
import { alertEmail, inboundRequest, unknownSenderEmail } from "../email-intake/fixtures/inbound-emails";
import { createEmailIntakeInbound } from "../email-intake/inbound";
import { createAesGcmCipher, type SecretCipher } from "../provider-secrets/cipher";
import { createExchanges, sealExchangeContent, type ExchangeContent } from "../exchanges";
import { createEuAiConsents } from "../eu-ai-consent";
import { createLegalTextNotices } from "../legal-text-notices";
import { createNouveautesEmails } from "../nouveautes-email";
import { createCoachProposalsDisplays } from "../coach-proposals-display";
import { countUse } from "../consumption";
import { createAcceptances } from "../acceptances";
import { createFollowUps } from "../follow-ups";
import { createJobOffers, type JobOffers } from "../job-offers";
import { withEmployerDomains, withListedEmployerDomains } from "../company-dossiers/employer-domains";
import { createOfficialDomains } from "../company-dossiers/official-domains";
import { migrateDatabase } from "../migrations";
import { recordArrivals, recordToCapture } from "../offer-box";
import { createPushNotifications } from "../push-notifications";
import { backOfficeAccess } from "../admin/access";
import { createAssistantConversations } from "../back-office-assistant/conversations";
import { createProfiles, type Profiles } from "../profiles";
import { createTailoredCvs } from "../tailored-cv";
import { createTailoredDocuments } from "../tailored-documents";
import { createTailoredDocumentVersions } from "../tailored-documents/versions";
import { createAppointmentReminders } from "../appointment-reminders";
import { createSignalements } from "../signalements";
import { createExtensionEvents, recordExtensionAction } from "../extension-events";
import { createDiscoveryRuns } from "../discovery-runs";
import { createTargetCompanies } from "../target-companies";
import { createTwoStepVerification } from "../two-step-verification";
import { addTestPasskey } from "../two-step-verification/test-authenticator";
import { totpAt } from "../two-step-verification/totp";
import { createIdentityNames } from "../candidate-identity";
import { createCandidateData, type CandidateData } from "./index";

const masterCv: MasterCvContent = {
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

const OFFER = {
  source: { url: "https://www.apec.fr/offre/daf" },
  title: "DAF H/F",
  content: "Nous recherchons un DAF pour un groupe industriel. Vous pilotez la consolidation IFRS sous SAP.",
  employer: "Acme Industrie",
  location: "Lyon",
  skills: ["IFRS", "SAP"],
};

/** What the fake AI Coach writes: a Tailored CV when asked for one, a Cover Letter otherwise. */
function writer(input: TextInput): string {
  const asked = `${input.system ?? ""}\n${input.messages.map((message) => contentText(message.content)).join("\n")}`;
  if (/"missing"/.test(asked)) {
    return "```json\n" + JSON.stringify({ headline: "DAF groupe industriel", summary: "", experience: [], education: [], skills: ["IFRS", "SAP"], languages: [], missing: [] }) + "\n```";
  }
  return "Madame, Monsieur,\n\nVotre offre a retenu toute mon attention.";
}

describe.skipIf(!connectionString)("Candidate data export and account deletion (needs Postgres: DATABASE_URL)", () => {
  let testAuth: TestAuth;
  let database: Pool;
  let profiles: Profiles;
  let jobOffers: JobOffers;
  let applications: Applications;
  let tailoredCvs: ReturnType<typeof createTailoredCvs>;
  let tailoredDocuments: ReturnType<typeof createTailoredDocuments>;
  let candidateData: CandidateData;
  /** The keyring the Exchanges are sealed under (SECRETS_MASTER_KEYS). */
  let exchangeCipher: SecretCipher;
  let candidateId: string;

  async function signIn(email: string) {
    const cookie = await signInWithMagicLink(testAuth, email);
    return (await (await testAuth.request("/api/auth/get-session", { cookie })).json()).user.id as string;
  }

  async function createProfile(owner: string, targetRole: string) {
    const created = await profiles.create(owner, { masterCv, searchCriteria: { targetRole, locations: ["Lyon"] } });
    if (!created.ok) throw new Error("fixture Profile refused");
    return created.profile.id;
  }

  async function saveApplication(owner: string, profileId: string) {
    const captured = await jobOffers.capture(OFFER);
    if (!captured.ok) throw new Error("fixture Job Offer refused");
    const saved = await applications.save(owner, { jobOfferId: captured.jobOffer.id, profileId });
    if (!saved.ok) throw new Error("fixture Application refused");
    return saved.application;
  }

  beforeEach(async () => {
    testAuth = await startTestAuth();
    database = testAuth.database;
    // Every table: the export reaches all of the Candidate's data.
    await migrateDatabase({ database, baseURL: BASE_URL, secret: "test-secret-test-secret-test-secret-0123", mailer: { send: async () => {} } });
    profiles = createProfiles(database);
    // As the app reads them: each Job Offer with its employer's Official domain (ADR-0126, #1263).
    jobOffers = withEmployerDomains(createJobOffers(database), database, createOfficialDomains(database));
    applications = withListedEmployerDomains(createApplications(database, { jobOffers, profiles }), database);
    const ai = createAiLayer({ providers: [createFakeProvider({ id: "mistral", reply: writer })], routes: { writing: "mistral" }, usage: createMemoryUsageLog() });
    tailoredCvs = createTailoredCvs(database, { applications, profiles, ai });
    tailoredDocuments = createTailoredDocuments(database, { applications, profiles, ai });
    const tailoredDocumentVersions = createTailoredDocumentVersions(database, { applications });
    exchangeCipher = createAesGcmCipher(new Map([[1, createSecretKey(randomBytes(32))]]));
    const exchanges = createExchanges(database, { cipher: () => exchangeCipher });
    candidateData = createCandidateData(database, { profiles, applications, tailoredCvs, tailoredDocuments, tailoredDocumentVersions, exchanges });
    candidateId = await signIn("marie.dupont@example.fr");
  }, 60_000); // A throwaway database each time: slow when the machine is busy.
  afterEach(async () => {
    await testAuth.stop();
  }, 60_000);

  it("exports Private Coach Notes including a retired author's given name, then deletes them with the account", async () => {
    const { rows } = await database.query("INSERT INTO human_coach (name,email,booking_url) VALUES ('Sophie Martin','notes-export@example.test','https://cal.com/sophie') RETURNING id");
    const coachId = rows[0].id;
    await database.query("INSERT INTO private_coach_note (coach_id,candidate_id,text) VALUES ($1,$2,'Notes privées de Sophie')", [coachId,candidateId]);
    await database.query("UPDATE human_coach SET retired_at=now() WHERE id=$1", [coachId]);
    expect((await candidateData.export(candidateId)).privateCoachNotes).toEqual([{ coachName:"Sophie",sessionId:null,text:"Notes privées de Sophie",updatedAt:expect.any(Date) }]);
    await candidateData.delete(candidateId);
    expect((await database.query("SELECT * FROM private_coach_note WHERE candidate_id=$1",[candidateId])).rows).toEqual([]);
  });

  it("the export holds the Candidate's account: email address and Interface Language", async () => {
    expect((await candidateData.export(candidateId)).account).toEqual({
      email: "marie.dupont@example.fr",
      name: expect.any(String),
      givenName: null,
      familyName: null,
      preferredName: null,
      interfaceLanguage: "fr",
      coachingTimeZone: null,
      createdAt: expect.any(Date),
      signInMethods: [],
      sessions: [expect.objectContaining({ createdAt: expect.any(Date) })],
      backOfficeRoles: [],
    });
  });

  it("the export holds the Candidate's Given Name, Family Name and Preferred Name (#918)", async () => {
    await createIdentityNames(database).save(candidateId, { givenName: "Marie", familyName: "Dupont", preferredName: "Malou" });

    expect((await candidateData.export(candidateId)).account).toMatchObject({ name: "Marie Dupont", givenName: "Marie", familyName: "Dupont", preferredName: "Malou" });
  });

  it("the export holds the Back Office Roles the Candidate holds, not who granted them", async () => {
    await database.query(
      `INSERT INTO administrator_role (candidate_id, role, granted_by, granted_at) VALUES ($1, 'support', 'someone-else', '2026-10-01T08:00:00Z')`,
      [candidateId],
    );

    const exported = await candidateData.export(candidateId);

    expect(exported.account?.backOfficeRoles).toEqual([{ role: "support", grantedAt: new Date("2026-10-01T08:00:00Z") }]);
    expect(JSON.stringify(exported)).not.toContain("someone-else");
  });

  it("the export holds the Administrator's Back Office Assistant conversations with every message and each reply's Provenance (#327), not what the replies cost", async () => {
    const provenance: Provenance = {
      v: 1,
      steps: [{ kind: "ai", activity: "think_write", task: "back_office_assistant", provider: "mistral", endpoint: "api.eu.mistral.ai", model: "mistral-large-latest", tokens: { input: 1, output: 1 }, ms: 700, at: "2026-10-13T08:00:00.000Z", outcome: "ok", count: 1 }],
      sites: [],
      startedAt: "2026-10-13T08:00:00.000Z",
      wallMs: 800,
    };
    const conversations = createAssistantConversations(database, {
      assistant: {
        reply: async () => ({
          ok: true,
          reply: "Premium : 4321 Match Scores par mois.",
          outcome: "replied",
          cost: { provider: "mistral", model: "secret-assistant-model", inputTokens: 1, outputTokens: 1, cachedInputTokens: 0, eur: 0.001 },
          sections: ["planQuotas"],
          provenance,
        }),
      },
    });
    const sent = await conversations.send({ id: candidateId, access: backOfficeAccess(["support"]) }, { message: "Quotas Premium ?" });
    if (!sent.ok) throw new Error("fixture conversation refused");
    // Asked from an Explainable label (#407): the item it asked about goes with the question.
    const explained = { label: "Pays", page: "/admin/parametres", kind: "setting", id: "JOB_DISCOVERY_COUNTRY", value: "FR" } as const;
    await conversations.send({ id: candidateId, access: backOfficeAccess(["support"]) }, { conversationId: sent.conversation.id, message: "Explique-moi « Pays » ici.", explained });

    const exported = await candidateData.export(candidateId);

    expect(exported.backOfficeAssistantConversations).toEqual([
      {
        id: sent.conversation.id,
        title: "Quotas Premium ?",
        createdAt: expect.any(Date),
        lastMessageAt: expect.any(Date),
        messages: [
          { from: "administrator", text: "Quotas Premium ?", sentAt: expect.any(Date) },
          { from: "assistant", text: "Premium : 4321 Match Scores par mois.", sentAt: expect.any(Date), provenance },
          { from: "administrator", text: "Explique-moi « Pays » ici.", sentAt: expect.any(Date), explained },
          { from: "assistant", text: "Premium : 4321 Match Scores par mois.", sentAt: expect.any(Date), provenance },
        ],
      },
    ]);
    expect(JSON.stringify(exported)).not.toContain("secret-assistant-model");
  });

  it("the export holds every Profile with its Search Criteria and every version of its Master CV", async () => {
    const profileId = await createProfile(candidateId, "DAF");
    const edited = await profiles.saveMasterCv(candidateId, profileId, { basedOnVersion: 1, content: { ...masterCv, summary: "20 ans de finance." } });
    if (!edited?.ok) throw new Error("fixture edit refused");
    await profiles.archive(candidateId, await createProfile(candidateId, "Consultant transformation"));

    const exported = await candidateData.export(candidateId);

    expect(exported.profiles).toEqual([
      {
        id: profileId,
        name: "DAF",
        archived: false,
        searchCriteria: { targetRole: "DAF", locations: ["Lyon"], contractTypes: [], remoteWorkOptions: [], sectors: [], subsectors: [], domains: [] },
        masterCvVersions: [
          expect.objectContaining({ version: 2, restoredFrom: null, content: { ...masterCv, summary: "20 ans de finance." } }),
          expect.objectContaining({ version: 1, restoredFrom: null, content: masterCv }),
        ],
        atsScore: null,
        jobSearches: [],
        jobDiscoveryRuns: [],
        jobDigest: null,
        jobDigests: [],
        targetCompanies: [],
        targetCompaniesRefreshedAt: null,
      },
      expect.objectContaining({ name: "Consultant transformation", archived: true, masterCvVersions: [expect.objectContaining({ version: 1 })] }),
    ]);
  });

  it("the export holds every Application with its Job Offer, Interviews and Tailored Documents", async () => {
    const profileId = await createProfile(candidateId, "DAF");
    const application = await saveApplication(candidateId, profileId);
    await jobOffers.summarize(application.jobOffer.id, async () => ({ summary: "Acme Industrie recrute son DAF." }));
    await applications.change(candidateId, application.id, { status: "interview" });
    await applications.addInterview(candidateId, application.id, {
      scheduledAt: "2026-11-12T14:30",
      note: "avec la DRH",
      durationMinutes: 45,
      format: "on_site",
      place: "12 rue de la Paix, Paris",
    });
    const proposed = await tailoredCvs.propose(candidateId, application.id, {});
    if (!proposed.ok) throw new Error(`fixture Tailored CV refused: ${JSON.stringify(proposed)}`);
    const { revision, changes } = proposed.tailoredCv.proposal!;
    await tailoredCvs.save(candidateId, application.id, { revision, accepted: changes.map((change) => change.id) });
    await tailoredDocuments.draft(candidateId, application.id, { document: "cover_letter" });
    await tailoredDocuments.edit(candidateId, application.id, { document: "cover_letter", text: "Madame, Monsieur, je postule." });

    const exported = await candidateData.export(candidateId);

    expect(exported.applications).toEqual([
      expect.objectContaining({
        id: application.id,
        status: "interview",
        profile: { id: profileId, name: "DAF" },
        jobOffer: expect.objectContaining({ title: "DAF H/F", employer: "Acme Industrie", summary: "Acme Industrie recrute son DAF." }),
        interviews: [
          expect.objectContaining({
            note: "avec la DRH",
            scheduledAt: new Date("2026-11-12T13:30:00Z"),
            durationMinutes: 45,
            format: "on_site",
            place: "12 rue de la Paix, Paris",
          }),
        ],
        tailoredDocuments: {
          documentLanguage: "fr",
          // Each with its Provenance (#334): the save keeps the proposal's, the Candidate's edit keeps the drafting's.
          tailoredCv: expect.objectContaining({ content: expect.objectContaining({ headline: "DAF groupe industriel" }), provenance: expect.objectContaining({ v: 1, steps: [expect.objectContaining({ kind: "ai", activity: "write", task: "writing" })] }) }),
          tailoredCvProposal: null,
          coverLetter: expect.objectContaining({ text: "Madame, Monsieur, je postule.", provenance: expect.objectContaining({ v: 1, steps: [expect.objectContaining({ kind: "ai", activity: "write", task: "writing" })] }) }),
          outreachMessage: null,
          // Their earlier versions too (#1079), newest first: the Candidate's edit, then the drafting it changed.
          versions: {
            tailored_cv: [expect.objectContaining({ version: 1, source: "drafted", current: true, cv: expect.objectContaining({ headline: "DAF groupe industriel" }) })],
            cover_letter: [
              expect.objectContaining({ version: 2, source: "candidate", current: true, language: "fr", text: "Madame, Monsieur, je postule." }),
              expect.objectContaining({ version: 1, source: "drafted", current: false, text: "Madame, Monsieur,\n\nVotre offre a retenu toute mon attention." }),
            ],
            outreach_message: [],
          },
        },
      }),
    ]);
  });

  it("the export holds no Official domain: it is the company's, not the Candidate's (ADR-0126, #1263)", async () => {
    const profileId = await createProfile(candidateId, "DAF");
    const application = await saveApplication(candidateId, profileId);
    await createOfficialDomains(database).keep("name:acme industrie", "https://www.acme-industrie.example", "dossier");
    expect((await applications.get(candidateId, application.id))!.jobOffer.employerDomain).toBe("acme-industrie.example");

    const exported = await candidateData.export(candidateId);

    expect(exported.applications).toEqual([expect.objectContaining({ id: application.id, jobOffer: expect.objectContaining({ employer: "Acme Industrie" }) })]);
    expect(JSON.stringify(exported)).not.toMatch(/employerDomain|acme-industrie\.example/);
  });

  it("the export holds the Candidate's EU AI consent, dated, or null when they have not given it", async () => {
    expect((await candidateData.export(candidateId)).euAiConsent).toBeNull();
    const givenAt = await createEuAiConsents(database, { now: () => new Date("2026-09-01T08:00:00Z") }).give(candidateId);

    expect((await candidateData.export(candidateId)).euAiConsent).toEqual({ givenAt: new Date("2026-09-01T08:00:00Z") });
    expect(givenAt).toEqual(new Date("2026-09-01T08:00:00Z"));
  });

  it("the export holds the Candidate's Two-step verification and its factors with their dates, never the app's secret nor a backup code (#663)", async () => {
    expect((await candidateData.export(candidateId)).twoStepVerification).toEqual({ enabledAt: null, factors: [], backupCodesLeft: 0 });
    const at = new Date("2026-11-02T09:30:00Z");
    const twoStep = createTwoStepVerification(database, { secret: "test-secret-test-secret-test-secret-0123", now: () => at });
    const { secret } = await twoStep.startSetup(candidateId, "marie.dupont@example.fr");
    const sessionId = (await database.query(`SELECT id FROM session WHERE "userId" = $1 LIMIT 1`, [candidateId])).rows[0].id;
    const confirmed = await twoStep.confirmSetup({ candidateId, sessionId }, totpAt(secret, at));

    const exported = await candidateData.export(candidateId);
    expect(exported.twoStepVerification).toEqual({
      enabledAt: at,
      factors: [
        { kind: "authenticator_app", addedAt: at, lastUsedAt: null },
        { kind: "backup_codes", addedAt: at, lastUsedAt: null },
      ],
      backupCodesLeft: 10,
    });
    const text = JSON.stringify(exported);
    expect(text).not.toContain(secret);
    for (const code of confirmed.ok ? confirmed.backupCodes : []) expect(text).not.toContain(code);
  });

  it("the export holds each passkey with its name and dates, never its public key (#664)", async () => {
    const cookie = await signInWithMagicLink(testAuth, "marie.dupont@example.fr");
    const { id } = await addTestPasskey(testAuth, cookie, "iPhone de Marie");
    const at = new Date("2026-11-03T09:30:00Z");
    const sessionId = (await database.query(`SELECT id FROM session WHERE "userId" = $1 LIMIT 1`, [candidateId])).rows[0].id;
    await createTwoStepVerification(database, { secret: "test-secret-test-secret-test-secret-0123", now: () => at }).enableWithPasskey({ candidateId, sessionId });

    const exported = await candidateData.export(candidateId);

    expect(exported.twoStepVerification.factors).toEqual([
      { kind: "passkey", id, name: "iPhone de Marie", device: null, addedAt: expect.any(Date), lastUsedAt: null },
      { kind: "backup_codes", addedAt: at, lastUsedAt: null },
    ]);
    const { publicKey, credentialID } = (await database.query(`SELECT "publicKey", "credentialID" FROM passkey WHERE id = $1`, [id])).rows[0];
    const text = JSON.stringify(exported);
    expect(text).not.toContain(publicKey);
    expect(text).not.toContain(credentialID);
  });

  it("the export holds the Legal Text notices emailed to the Candidate and the privacy policy changes they closed (#547)", async () => {
    expect((await candidateData.export(candidateId)).legalTextNotices).toEqual({ emailed: [], privacyChangesSeen: [] });
    await database.query(`UPDATE candidate SET "createdAt" = '2026-01-15T10:00:00Z' WHERE id = $1`, [candidateId]);
    const at = new Date("2026-10-30T09:00:00Z");
    const policy = (effective: string) => ({ text: "confidentialite" as const, effective, title: "Politique", change: "substantielle" as const, approvedBy: "Camille Martin", summary: "Résumé.", inBrief: [], sections: [] });
    const notices = createLegalTextNotices(database, {
      mailer: { send: async () => {} },
      baseURL: BASE_URL,
      production: true,
      now: () => at,
      written: { fr: [{ ...policy("2026-10-01"), locale: "fr" }, { ...policy("2026-12-15"), locale: "fr" }], en: [] },
    });
    await notices.sendDue();
    await notices.dismissPrivacyChange(candidateId, "2026-10-01");

    expect((await candidateData.export(candidateId)).legalTextNotices).toEqual({
      emailed: [{ text: "confidentialite", version: "2026-12-15", sentAt: at }],
      privacyChangesSeen: [{ version: "2026-10-01", seenAt: at }],
    });
  });

  it("the export holds the Candidate's Nouveautés email choice, its date and the Versions it told them of, never its unsubscribe token (#566)", async () => {
    expect((await candidateData.export(candidateId)).nouveautesEmail).toEqual({ subscribed: false, subscribedAt: null, sent: [] });
    const at = new Date("2026-11-02T09:00:00Z");
    const note = { version: "0.2.0", date: "2026-11-02", title: "Titre", tags: [], image: null, announce: true, intro: "Intro.", changes: [] };
    const emails = createNouveautesEmails(database, { mailer: { send: async () => {} }, baseURL: BASE_URL, production: true, version: "0.2.0", now: () => at, written: { fr: [{ ...note, locale: "fr" }], en: [] } });
    await emails.subscribe(candidateId);
    await emails.sendDue();

    const exported = (await candidateData.export(candidateId)).nouveautesEmail;
    expect(exported).toEqual({ subscribed: true, subscribedAt: at, sent: [{ version: "0.2.0", sentAt: at }] });
    expect(JSON.stringify(exported)).not.toMatch(/token/i);
  });

  it("the export holds the Candidate's « Propositions du coach » setting, « Carte » until they choose, and since when (#717)", async () => {
    expect((await candidateData.export(candidateId)).coachProposalsDisplay).toEqual({ display: "card", chosenAt: null });
    const at = new Date("2026-11-04T17:20:00Z");
    await createCoachProposalsDisplays(database, { now: () => at }).choose(candidateId, "form");

    expect((await candidateData.export(candidateId)).coachProposalsDisplay).toEqual({ display: "form", chosenAt: at });
  });

  it("the export holds the Candidate's Consumption: each day's count per Tool kept, newest first; deleting the account takes it (#799)", async () => {
    expect((await candidateData.export(candidateId)).consumption).toEqual([]);
    await countUse(database, candidateId, "coach", new Date("2026-10-01T10:00:00Z"));
    await countUse(database, candidateId, "coach", new Date("2026-11-05T10:00:00Z"), 3);
    await countUse(database, candidateId, "jobSearch", new Date("2026-11-05T10:00:00Z"));

    expect((await candidateData.export(candidateId)).consumption).toEqual([
      { day: "2026-11-05", tool: "coach", count: 3 },
      { day: "2026-11-05", tool: "jobSearch", count: 1 },
      { day: "2026-10-01", tool: "coach", count: 1 },
    ]);
    await candidateData.delete(candidateId);
    const { rows } = await database.query(`SELECT 1 FROM consumption_day`);
    expect(rows).toEqual([]);
  });

  it("the export holds the CGU and CGV versions the Candidate accepted, never the pseudonym nor the Checkout session (#510); deleting the account keeps them, nameless", async () => {
    expect((await candidateData.export(candidateId)).acceptances).toEqual([]);
    const registry = () => [
      { text: "cgu" as const, version: "2026-09-01", url: "/legal/cgu/2026-09-01", sha256: "a".repeat(64), change: "substantielle" as const },
      { text: "cgv" as const, version: "2026-09-01", url: "/legal/cgv/2026-09-01", sha256: "b".repeat(64), change: "substantielle" as const },
    ];
    const acceptances = createAcceptances(database, { registry, secret: "test-secret-test-secret-test-secret-0123", now: () => new Date("2026-09-01T08:00:00Z") });
    await acceptances.accept(candidateId, "2026-09-01");
    await acceptances.acceptAtCheckout(candidateId, { channel: "paiement_plan", checkoutSessionId: "cs_test_42", immediateExecutionRequested: true });

    const exported = await candidateData.export(candidateId);
    expect(exported.acceptances).toEqual([
      { text: "cgu", version: "2026-09-01", url: "/legal/cgu/2026-09-01", sha256: "a".repeat(64), channel: "premiere_connexion", origin: "web", acceptedAt: new Date("2026-09-01T08:00:00Z") },
      { text: "cgv", version: "2026-09-01", url: "/legal/cgv/2026-09-01", sha256: "b".repeat(64), channel: "paiement_plan", origin: "web", acceptedAt: new Date("2026-09-01T08:00:00Z"), immediateExecutionRequested: true },
    ]);
    expect(JSON.stringify(exported)).not.toContain("cs_test_42");
    expect(JSON.stringify(exported)).not.toContain(acceptances.holderOf("marie.dupont@example.fr"));

    await candidateData.delete(candidateId);

    const { rows } = await database.query<{ candidate_id: string | null }>(`SELECT candidate_id FROM legal_acceptance`);
    expect(rows).toEqual([{ candidate_id: null }, { candidate_id: null }]);
  });

  it("the export holds the Follow-up Delays the Candidate set (null while they keep the defaults) and the Follow-ups sent on each Application", async () => {
    const application = await saveApplication(candidateId, await createProfile(candidateId, "DAF"));
    expect(await candidateData.export(candidateId)).toMatchObject({ followUpDelays: null, applications: [{ followUps: [] }] });
    const followUps = createFollowUps(database, { actionCards: createActionCards(database), applications, mailer: { send: async () => {} }, appUrl: BASE_URL });
    await followUps.setDelays(candidateId, { afterApplied: 5, afterFollowUp: 12 });
    // Sent when the Candidate accepts a Follow-up card or sets "Relancée".
    await database.query(`INSERT INTO follow_up_sent (application_id, sent_at, number) VALUES ($1, '2026-10-02T09:00:00Z', 2), ($1, '2026-09-20T09:00:00Z', 1)`, [application.id]);

    const exported = await candidateData.export(candidateId);

    expect(exported.followUpDelays).toEqual({ afterApplied: 5, afterFollowUp: 12 });
    expect(exported.applications[0]!.followUps).toEqual([{ sentAt: new Date("2026-09-20T09:00:00Z") }, { sentAt: new Date("2026-10-02T09:00:00Z") }]);
  });

  it("the export holds the Candidate's Appointment Reminder setting (on until switched off) and the Appointment Reminders sent, newest first", async () => {
    let now = new Date("2026-10-19T08:00:00.000Z");
    const clock = () => now;
    const reminders = createAppointmentReminders(database, { mailer: { send: async () => {} }, baseURL: BASE_URL, now: clock });
    const clockedApplications = createApplications(database, { jobOffers, profiles, now: clock });
    const application = await saveApplication(candidateId, await createProfile(candidateId, "DAF"));
    await applications.change(candidateId, application.id, { status: "interview" });
    const added = await clockedApplications.addInterview(candidateId, application.id, { scheduledAt: "2026-10-20T14:30" });
    const interviewId = added.ok ? added.application.interviews[0]!.id : "";

    expect((await candidateData.export(candidateId)).appointmentReminders).toEqual({ enabled: true, changedAt: null, sent: [] });

    now = new Date("2026-10-19T16:00:00.000Z"); // 18:00 in Paris, the day before
    await reminders.sendDue();
    now = new Date("2026-10-21T09:00:00.000Z");
    await reminders.setEnabled(candidateId, false);

    expect((await candidateData.export(candidateId)).appointmentReminders).toEqual({
      enabled: false,
      changedAt: now,
      sent: [{ agendaItem: { kind: "interview", id: interviewId }, scheduledAt: new Date("2026-10-20T12:30:00.000Z"), sentAt: new Date("2026-10-19T16:00:00.000Z") }],
    });
  });

  it("the export holds the app's devices (platform, language, dates), never their token, the Push notification switches (#698) and the notifications queued (#699)", async () => {
    const [{ id: sessionId }] = (await database.query<{ id: string }>(`SELECT id FROM session WHERE "userId" = $1`, [candidateId])).rows as [{ id: string }];
    const push = createPushNotifications(database, { senders: () => ({}), queue: { send: async () => {} } });
    const token = "a1".repeat(32);
    expect((await candidateData.export(candidateId)).pushNotifications).toEqual({ devices: [], switches: [], sent: [] });
    await push.register({ id: candidateId, sessionId }, { platform: "ios", token, language: "fr" });
    await push.setEnabled(candidateId, "follow_up_due", false);
    await push.notify(candidateId, { event: "appointment_reminder" }, { once: "appointment_reminder:2026-11-05" });
    const exported = await candidateData.export(candidateId);
    expect(exported.pushNotifications).toEqual({
      devices: [{ platform: "ios", language: "fr", registeredAt: expect.any(Date), lastSeenAt: expect.any(Date) }],
      switches: [{ event: "follow_up_due", enabled: false, changedAt: expect.any(Date) }],
      sent: [{ event: "appointment_reminder", at: expect.any(Date) }],
    });
    expect(JSON.stringify(exported)).not.toContain(token);
  });

  it("the export holds every Action Card the AI Coach proposed, pending or decided, newest first, with its Provenance when kept (#336)", async () => {
    const profileId = await createProfile(candidateId, "DAF");
    const actionCards = createActionCards(database);
    const provenance = rulesProvenance("ats_fixes", { at: new Date("2026-10-24T09:00:00Z"), ms: 2 });
    const first = await actionCards.propose(candidateId, { kind: "ats_fix", title: "Ajoutez SAP", body: "Le mot-clé manque.", focus: { kind: "profile", id: profileId }, payload: { fix: "x" }, provenance });
    await actionCards.decide(candidateId, first.id, "dismiss");
    const second = await actionCards.propose(candidateId, { kind: "follow_up", title: "Relancez Acme", body: "Une semaine déjà.", focus: { kind: "profile", id: profileId }, payload: null });

    expect((await candidateData.export(candidateId)).actionCards).toEqual([
      { id: second.id, kind: "follow_up", title: "Relancez Acme", body: "Une semaine déjà.", focus: { kind: "profile", id: profileId }, payload: null, status: "pending", createdAt: expect.any(Date), decidedAt: null },
      expect.objectContaining({ id: first.id, title: "Ajoutez SAP", payload: { fix: "x" }, status: "dismissed", decidedAt: expect.any(Date), provenance }),
    ]);
  });

  it("the export holds the Origin of an Application's Profile a Coach proposal gave it (#716)", async () => {
    const daf = await createProfile(candidateId, "DAF");
    const application = await saveApplication(candidateId, daf);
    const consultant = await createProfile(candidateId, "Consultante");
    const origin = { origin: "coach_proposal" as const, cardId: "77777777-7777-4777-8777-777777777777", appliedAt: new Date("2026-11-05T09:30:00Z") };
    await applications.change(candidateId, application.id, { profileId: consultant }, { version: daf, origin });

    expect((await candidateData.export(candidateId)).applications[0]).toMatchObject({ profile: { id: consultant }, profileOrigin: origin });
  });

  it("the export holds a Coach proposal's card in its thread (#715): its conversation, what it proposed before and after, its decision and « Annuler »; and its object's Origin", async () => {
    const application = await saveApplication(candidateId, await createProfile(candidateId, "DAF"));
    const catalog = e2eCoachActions(applications);
    const actionCards = createActionCards(database, coachProposalHandlers(catalog, () => new Date("2026-11-04T17:20:00Z")));
    const { rows } = await database.query<{ id: string }>(`INSERT INTO coach_conversation (candidate_id, title) VALUES ($1, 'Statut') RETURNING id`, [candidateId]);
    const reply = (await database.query<{ seq: string }>(`INSERT INTO coach_message (conversation_id, author, text) VALUES ($1, 'coach', 'Passez-la en entretien.') RETURNING seq`, [rows[0]!.id])).rows[0]!.seq;
    const ran = await catalog[0]!.run({ id: application.id, status: "interview" }, { candidateId, language: "fr" });
    if (!ran.ok) throw new Error("not proposed");
    const [applied, dismissed] = [
      ...(await createCoachProposals({ catalog, actionCards }).place(candidateId, { reply, earlier: [] }, [{ action: catalog[0]!.name, group: "applications", data: ran.data }])),
      ...(await createCoachProposals({ catalog, actionCards }).place(candidateId, { reply, earlier: [] }, [{ action: catalog[0]!.name, group: "applications", data: ran.data }])),
    ];
    await actionCards.decide(candidateId, dismissed!.id, "dismiss");
    await actionCards.decide(candidateId, applied!.id, "accept", { edited: { status: "interview" } });

    const exported = await candidateData.export(candidateId);

    expect(exported.actionCards).toEqual([
      expect.objectContaining({ id: dismissed!.id, status: "dismissed", conversationId: rows[0]!.id }),
      expect.objectContaining({
        id: applied!.id,
        kind: "coach_proposal",
        status: "accepted",
        decidedAt: expect.any(Date),
        conversationId: rows[0]!.id,
        edited: { status: "interview" },
        payload: expect.objectContaining({ change: expect.objectContaining({ what: "Statut de la candidature", before: "À postuler", after: "Entretien" }) }),
      }),
    ]);
    expect(exported.applications[0]).toMatchObject({ status: "interview", statusOrigin: { origin: "coach_proposal", cardId: applied!.id, appliedAt: new Date("2026-11-04T17:20:00Z") } });

    await actionCards.undo(candidateId, applied!.id);
    expect((await candidateData.export(candidateId)).actionCards[1]).toMatchObject({ status: "undone", undoneAt: expect.any(Date) });
  });

  it("the export holds the Origin an Interview keeps when a Coach proposal the Candidate applied added it (#718)", async () => {
    const application = await saveApplication(candidateId, await createProfile(candidateId, "DAF"));
    const catalog = agendaCoachActions(applications);
    const actionCards = createActionCards(database, coachProposalHandlers(catalog, () => new Date("2026-11-05T09:20:00Z")));
    const { rows } = await database.query<{ id: string }>(`INSERT INTO coach_conversation (candidate_id, title) VALUES ($1, 'Agenda') RETURNING id`, [candidateId]);
    const reply = (await database.query<{ seq: string }>(`INSERT INTO coach_message (conversation_id, author, text) VALUES ($1, 'coach', 'Je vous propose cet entretien.') RETURNING seq`, [rows[0]!.id])).rows[0]!.seq;
    const action = catalog.find((each) => each.name === AGENDA_ACTIONS.add)!;
    const ran = await action.run(action.schema.parse({ applicationId: application.id, scheduledAt: "2026-11-12T14:00" }), { candidateId, language: "fr" });
    if (!ran.ok) throw new Error("not proposed");
    const [card] = await createCoachProposals({ catalog, actionCards }).place(candidateId, { reply, earlier: [] }, [{ action: action.name, group: "agenda", data: ran.data }]);
    await actionCards.decide(candidateId, card!.id, "accept");

    const exported = await candidateData.export(candidateId);

    expect(exported.applications[0]!.interviews).toMatchObject([{ scheduledAt: new Date("2026-11-12T13:00:00Z"), origin: { origin: "coach_proposal", cardId: card!.id, appliedAt: new Date("2026-11-05T09:20:00Z") } }]);
  });

  it("the export holds the Coach Memory the Candidate confirmed, oldest first", async () => {
    await database.query(`INSERT INTO coach_memory_item (candidate_id, kind, text, created_at) VALUES ($1, 'goal', 'Devenir DAF', now() - interval '1 day'), ($1, 'constraint', 'Pas de télétravail partiel', now())`, [candidateId]);

    expect((await candidateData.export(candidateId)).coachMemory).toEqual([
      { id: expect.any(String), kind: "goal", text: "Devenir DAF", createdAt: expect.any(Date), updatedAt: expect.any(Date) },
      expect.objectContaining({ kind: "constraint", text: "Pas de télétravail partiel" }),
    ]);
  });

  it("the export holds the AI Message Log of the Candidate's own AI calls, newest first, with the Surface each was asked from (#919), without what they cost; account deletion takes it", async () => {
    const other = await signIn("jean.martin@example.fr");
    // Asked from the extension (#919): the export says so.
    const usage = createPostgresUsageLog(database, { surface: () => "extension" });
    const pending: Promise<unknown>[] = [];
    let at = new Date("2026-10-16T08:00:00Z");
    const ai = createAiLayer({
      providers: [createFakeProvider({ id: "mistral", reply: "Bonjour Marie" })],
      routes: { coaching: "mistral" },
      usage: { record: (entry) => void pending.push(Promise.resolve(usage.record(entry))) },
      now: () => at,
    });
    await ai.generate({ task: "coaching", candidateId, system: "Tu es le coach.", prompt: "Bonjour" });
    at = new Date("2026-10-17T08:00:00Z");
    await ai.generate({ task: "coaching", candidateId, prompt: "Merci" });
    await ai.generate({ task: "coaching", candidateId: other, prompt: "Pas à Marie" });
    await Promise.all(pending);

    expect((await candidateData.export(candidateId)).aiMessageLog).toEqual([
      { id: expect.any(String), at: new Date("2026-10-17T08:00:00Z"), task: "coaching", provider: "mistral", model: "fake-mistral", outcome: "ok", reason: null, warnings: [], surface: "extension", system: null, messages: [{ role: "user", content: "Merci" }], reply: "Bonjour Marie" },
      expect.objectContaining({ at: new Date("2026-10-16T08:00:00Z"), system: "Tu es le coach.", messages: [{ role: "user", content: "Bonjour" }] }),
    ]);

    await candidateData.delete(candidateId);

    const { rows } = await database.query(`SELECT candidate_id FROM ai_message_log`);
    expect(rows).toEqual([{ candidate_id: other }]);
  });

  it("the export holds a failed AI call's Outcome, Failure Reason code and wording, never its technical reason (#259)", async () => {
    const usage = createPostgresUsageLog(database);
    const pending: Promise<unknown>[] = [];
    const ai = createAiLayer({
      providers: [createFakeProvider({ id: "mistral", fail: new AiProviderError("mistral", "HTTP 503 upstream connect error, prompt « Bonjour »", 503) })],
      routes: { coaching: "mistral" },
      usage: { record: (entry) => void pending.push(Promise.resolve(usage.record(entry))) },
    });
    await expect(ai.generate({ task: "coaching", candidateId, prompt: "Bonjour" })).rejects.toThrow();
    await Promise.all(pending);

    const [log] = (await candidateData.export(candidateId)).aiMessageLog;
    expect(log).toMatchObject({ outcome: "failed", reason: { code: "provider_unavailable", wording: "Fournisseur indisponible" }, reply: null });
    expect(log).not.toHaveProperty("technicalReason");
    // Its id and time are left out: a random id or a time's milliseconds may hold "503".
    expect(JSON.stringify({ ...log, id: null, at: null })).not.toMatch(/AiProviderError|upstream connect error|503/);
  });

  it("the export holds an AI call's warnings, code and wording, never what happened (#260)", async () => {
    const usage = createPostgresUsageLog(database);
    const pending: Promise<unknown>[] = [];
    const ai = createAiLayer({
      providers: [createFakeProvider({ id: "mistral" })],
      routes: { coaching: "mistral" },
      usage: { record: (entry) => void pending.push(Promise.resolve(usage.record(entry))) },
    });
    await ai.generate({ task: "coaching", candidateId, prompt: "Bonjour", warnings: [{ reason: "playbook_agent_skipped", detail: "Playbook Agent negociation v2 left out (AiProviderError)" }] });
    await Promise.all(pending);

    const [log] = (await candidateData.export(candidateId)).aiMessageLog;
    expect(log).toMatchObject({
      outcome: "warning",
      reason: { code: "playbook_agent_skipped", wording: "Playbook Agent laissé de côté : réponse sans son avis" },
      warnings: [{ code: "playbook_agent_skipped", wording: "Playbook Agent laissé de côté : réponse sans son avis" }],
    });
    expect(JSON.stringify(log)).not.toContain("negociation v2");
  });

  it("the export holds each Profile's ATS Score, or null when its Master CV was never scored", async () => {
    const scoredId = await createProfile(candidateId, "DAF");
    await createProfile(candidateId, "DSI");
    const analysed = await createAtsScoring({ database, profiles, actionCards: createActionCards(database) }).analyse(candidateId, scoredId, "fr");
    if (!analysed.ok) throw new Error("fixture ATS Score refused");

    const exported = await candidateData.export(candidateId);

    expect(exported.profiles.map((profile) => profile.atsScore)).toEqual([
      { version: 1, score: analysed.atsScore.score, computedAt: analysed.atsScore.computedAt },
      null,
    ]);
    expect(analysed.atsScore.score).toMatchObject({ score: expect.any(Number) });
  });

  it("the export holds each Profile's Job Searches with the Job Offers they found, newest first", async () => {
    const profileId = await createProfile(candidateId, "DAF");
    const captured = await jobOffers.capture(OFFER);
    if (!captured.ok) throw new Error("fixture Job Offer refused");
    // Started from the Profile page, finished by Job discovery.
    await database.query(
      `INSERT INTO job_search (candidate_id, profile_id, status, job_offer_ids, failure, started_at, finished_at) VALUES
         ($1, $2, 'done', ARRAY[$3::uuid], NULL, '2026-10-01T08:00:00Z', '2026-10-01T08:04:00Z'),
         ($1, $2, 'failed', '{}', 'timeout', '2026-10-05T08:00:00Z', '2026-10-05T08:15:00Z')`,
      [candidateId, profileId, captured.jobOffer.id],
    );

    expect((await candidateData.export(candidateId)).profiles[0]!.jobSearches).toEqual([
      { id: expect.any(String), status: "failed", failure: "timeout", startedAt: new Date("2026-10-05T08:00:00Z"), finishedAt: new Date("2026-10-05T08:15:00Z"), jobOfferIds: [] },
      { id: expect.any(String), status: "done", failure: null, startedAt: new Date("2026-10-01T08:00:00Z"), finishedAt: new Date("2026-10-01T08:04:00Z"), jobOfferIds: [captured.jobOffer.id] },
    ]);
  });

  it("the export holds a Job Search the Candidate stopped, and when they asked to stop it (#331)", async () => {
    const profileId = await createProfile(candidateId, "DAF");
    await database.query(
      `INSERT INTO job_search (candidate_id, profile_id, status, started_at, stop_requested_at, finished_at) VALUES ($1, $2, 'stopped', '2026-10-01T08:00:00Z', '2026-10-01T08:00:40Z', '2026-10-01T08:00:41Z')`,
      [candidateId, profileId],
    );
    await database.query(`INSERT INTO job_search (candidate_id, profile_id, status, started_at, finished_at) VALUES ($1, $2, 'done', '2026-09-01T08:00:00Z', '2026-09-01T08:04:00Z')`, [candidateId, profileId]);

    const [stopped, done] = (await candidateData.export(candidateId)).profiles[0]!.jobSearches;

    expect(stopped).toMatchObject({ status: "stopped", stopRequestedAt: new Date("2026-10-01T08:00:40Z"), finishedAt: new Date("2026-10-01T08:00:41Z") });
    expect(done).not.toHaveProperty("stopRequestedAt");
  });

  it("the export says which Job Searches the onboarding offered (#1000)", async () => {
    const profileId = await createProfile(candidateId, "DAF");
    await database.query(
      `INSERT INTO job_search (candidate_id, profile_id, status, started_at, finished_at, offered) VALUES
         ($1, $2, 'done', '2026-10-02T08:00:00Z', '2026-10-02T08:04:00Z', 'restart'),
         ($1, $2, 'stopped', '2026-10-01T08:00:00Z', '2026-10-01T08:01:00Z', 'first'),
         ($1, $2, 'done', '2026-09-01T08:00:00Z', '2026-09-01T08:04:00Z', NULL)`,
      [candidateId, profileId],
    );

    const [restart, first, ordinary] = (await candidateData.export(candidateId)).profiles[0]!.jobSearches;

    expect([restart?.offered, first?.offered]).toEqual(["restart", "first"]);
    expect(ordinary).not.toHaveProperty("offered");
  });

  it("the export holds a Job Search's Provenance, when it was kept, and never its live steps (#330)", async () => {
    const profileId = await createProfile(candidateId, "DAF");
    const provenance: Provenance = {
      v: 1,
      steps: [{ kind: "tool", activity: "search", tool: "france-travail", ms: 640, at: "2026-10-01T08:00:01.000Z", outcome: "ok", count: 1 }],
      sites: [],
      startedAt: "2026-10-01T08:00:00.000Z",
      wallMs: 9100,
    };
    await database.query(
      `INSERT INTO job_search (candidate_id, profile_id, status, started_at, finished_at, provenance) VALUES ($1, $2, 'done', '2026-10-01T08:00:00Z', '2026-10-01T08:04:00Z', $3::jsonb)`,
      [candidateId, profileId, JSON.stringify(provenance)],
    );
    await database.query(`INSERT INTO job_search (candidate_id, profile_id, status, started_at, progress) VALUES ($1, $2, 'searching', '2026-10-05T08:00:00Z', '[]'::jsonb)`, [
      candidateId,
      profileId,
    ]);

    const [searching, done] = (await candidateData.export(candidateId)).profiles[0]!.jobSearches;

    expect(done).toMatchObject({ status: "done", provenance });
    expect(searching).toMatchObject({ status: "searching" });
    expect(searching).not.toHaveProperty("provenance");
    expect(searching).not.toHaveProperty("progress");
  });

  it("the export holds each Profile's Job discovery runs of the last 30 days, with the query texts each search sent (#404)", async () => {
    const profileId = await createProfile(candidateId, "DAF");
    const runs = createDiscoveryRuns(database);
    const criteria = { targetRole: "DAF", locations: ["Lyon"], contractTypes: [], remoteWorkOptions: [], sectors: [], subsectors: [], domains: [] };
    const id = await runs.record({
      trigger: "job_digest",
      startedAt: new Date("2026-10-20T05:00:00Z"),
      durationMs: 30_000,
      candidateId,
      profileId,
      jobSearchId: null,
      criteria,
      metrics: noDiscoveryMetrics(),
      stopReason: "exhausted",
      newJobOffers: 0,
      searches: [{ kind: "site", site: "apec.fr", queries: ["Offre d'emploi « DAF » à Lyon"], page: 1, provider: "perplexity", fallback: false, results: 0, newJobOffers: 0, costEur: 0.00086 }],
    });

    expect((await candidateData.export(candidateId)).profiles[0]!.jobDiscoveryRuns).toEqual([
      {
        id,
        startedAt: new Date("2026-10-20T05:00:00Z"),
        trigger: "job_digest",
        jobSearchId: null,
        criteria,
        searches: [{ kind: "site", site: "apec.fr", queries: ["Offre d'emploi « DAF » à Lyon"], page: 1, provider: "perplexity" }],
      },
    ]);
  });

  it("the export holds each Profile's Job Digest settings and the Job Digests sent, with their Provenance when kept (#336), but not the secret unsubscribe link", async () => {
    const profileId = await createProfile(candidateId, "DAF");
    const otherProfileId = await createProfile(candidateId, "DSI");
    const captured = await jobOffers.capture(OFFER);
    if (!captured.ok) throw new Error("fixture Job Offer refused");
    // Opted in to a daily Job Digest, one sent, then opted out.
    await database.query(
      `INSERT INTO job_digest_subscription (profile_id, candidate_id, unsubscribe_token, subscribed_at, last_run_at, unsubscribed_at, frequency)
       VALUES ($2, $1, 'secret-unsubscribe-token', '2026-09-01T06:00:00Z', '2026-09-02T06:00:00Z', '2026-09-10T12:00:00Z', 'daily')`,
      [candidateId, profileId],
    );
    await database.query(`INSERT INTO job_digest (profile_id, candidate_id, job_offer_ids, sent_at) VALUES ($2, $1, ARRAY[$3::uuid], '2026-09-02T06:00:00Z')`, [
      candidateId,
      profileId,
      captured.jobOffer.id,
    ]);
    const provenance = rulesProvenance("match_score", { at: new Date("2026-09-09T06:00:00Z"), ms: 5 });
    await database.query(`INSERT INTO job_digest (profile_id, candidate_id, job_offer_ids, sent_at, provenance) VALUES ($2, $1, ARRAY[$3::uuid], '2026-09-09T06:00:00Z', $4::jsonb)`, [
      candidateId,
      profileId,
      captured.jobOffer.id,
      JSON.stringify(provenance),
    ]);

    const exported = await candidateData.export(candidateId);

    expect(exported.profiles.find((profile) => profile.id === profileId)).toMatchObject({
      jobDigest: { frequency: "daily", subscribedAt: new Date("2026-09-01T06:00:00Z"), unsubscribedAt: new Date("2026-09-10T12:00:00Z"), lastRunAt: new Date("2026-09-02T06:00:00Z") },
      jobDigests: [
        { id: expect.any(String), sentAt: new Date("2026-09-09T06:00:00Z"), jobOfferIds: [captured.jobOffer.id], provenance },
        { id: expect.any(String), sentAt: new Date("2026-09-02T06:00:00Z"), jobOfferIds: [captured.jobOffer.id] },
      ],
    });
    expect(exported.profiles.find((profile) => profile.id === otherProfileId)).toMatchObject({ jobDigest: null, jobDigests: [] });
    expect(JSON.stringify(exported)).not.toContain("secret-unsubscribe-token");
  });

  it("the export holds each Profile's Target Companies, set aside ones included, their headcount (#409), and when La Bonne Boite's were last fetched (#406)", async () => {
    const profileId = await createProfile(candidateId, "DAF");
    const targets = createTargetCompanies(database, { now: () => new Date("2026-10-01T08:00:00Z") });
    await targets.refresh(candidateId, profileId, { key: "daf|lyon", companies: [{ siret: "55210055400013", name: "ACME INDUSTRIE", hiringScore: 82.5, city: "Lyon", headcount: { min: 250, max: 499 } }] }, new Date("2026-10-02T08:00:00Z"));
    const added = await targets.add(candidateId, profileId, "Tisserands du Rhône");
    if (!added.ok) throw new Error("fixture Target Company refused");
    await targets.setAside(candidateId, profileId, added.company.id);

    const exported = await candidateData.export(candidateId);

    expect(exported.profiles.find((profile) => profile.id === profileId)).toMatchObject({
      targetCompanies: [
        { name: "Tisserands du Rhône", origin: "candidate", searchSource: null, hiringScore: null, city: null, activity: null, headcount: null, addedAt: new Date("2026-10-01T08:00:00Z"), lastVisitedAt: null, notACompanyAt: null, setAsideAt: new Date("2026-10-01T08:00:00Z") },
        { name: "ACME INDUSTRIE", origin: "la_bonne_boite", searchSource: null, hiringScore: 82.5, city: "Lyon", activity: null, headcount: { min: 250, max: 499 }, addedAt: new Date("2026-10-02T08:00:00Z"), lastVisitedAt: null, notACompanyAt: null, setAsideAt: null },
      ],
      targetCompaniesRefreshedAt: new Date("2026-10-02T08:00:00Z"),
    });
    expect(JSON.stringify(exported)).not.toContain("daf|lyon");
  });

  it("the export holds the Target Companies the Candidate's search found, in the same form with their origin, and that search (#1214)", async () => {
    const profileId = await createProfile(candidateId, "DAF");
    const otherProfileId = await createProfile(candidateId, "DRH");
    const targets = createTargetCompanies(database);
    const at = new Date("2026-12-02T09:00:00Z");
    await targets.addFound(candidateId, profileId, [{ companyKey: "siren:552100554", name: "ACME INDUSTRIE", source: "register", hiringScore: null, city: "Lyon", headcount: { min: 250, max: 499 } }], at);
    await database.query("INSERT INTO target_company_search (profile_id, status, added, requested_at, finished_at) VALUES ($1, 'done', 1, $2, $2)", [profileId, at]);

    const exported = await candidateData.export(candidateId);

    const profile = exported.profiles.find((each) => each.id === profileId);
    expect(profile?.targetCompanies).toEqual([
      { name: "ACME INDUSTRIE", origin: "search", searchSource: "register", hiringScore: null, city: "Lyon", activity: null, headcount: { min: 250, max: 499 }, addedAt: at, lastVisitedAt: null, notACompanyAt: null, setAsideAt: null, companyDossier: null },
    ]);
    expect(profile?.targetCompanySearch).toEqual({ status: "done", added: 1, requestedAt: at, finishedAt: at });
    expect(exported.profiles.find((each) => each.id === otherProfileId)).not.toHaveProperty("targetCompanySearch");
  });

  it("the export holds the shared Company Dossier of the Candidate's companies, Target Companies' and Applications' employers', none other; deleting the account leaves it (ADR-0122, #1218)", async () => {
    const profileId = await createProfile(candidateId, "DAF");
    const targets = createTargetCompanies(database, { now: () => new Date("2026-10-01T08:00:00Z") });
    await targets.refresh(candidateId, profileId, { key: "daf|lyon", companies: [{ siret: "55210055400013", name: "ACME INDUSTRIE", hiringScore: 82.5 }] }, new Date("2026-10-02T08:00:00Z"));
    const application = await saveApplication(candidateId, profileId);
    const shared = (siren: string, name: string, builtAt: string) => ({
      source: "french_register",
      reliability: "official",
      employer: name,
      builtAt,
      siren,
      name,
      financials: [],
      executiveRoles: [],
      suggestedContactRoles: ["hr_director"],
      news: [],
    });
    await database.query(
      `INSERT INTO company (company_key, siren, name) VALUES ('siren:552100554', '552100554', 'ACME INDUSTRIE'), ('siren:380129866', '380129866', 'BETA LOGISTIQUE'), ('siren:999888777', '999888777', 'AUTRE SA')`,
    );
    await database.query(
      `INSERT INTO company_dossier_shared (company_key, dossier, built_at) VALUES ('siren:552100554', $1, '2026-10-03T08:00:00Z'), ('siren:380129866', $2, '2026-10-04T08:00:00Z'), ('siren:999888777', $3, '2026-10-05T08:00:00Z')`,
      [shared("552100554", "ACME INDUSTRIE", "2026-10-03T08:00:00.000Z"), shared("380129866", "BETA LOGISTIQUE", "2026-10-04T08:00:00.000Z"), shared("999888777", "AUTRE SA", "2026-10-05T08:00:00.000Z")],
    );
    await database.query(`INSERT INTO company_dossier (application_id, confirmed_employer, company_key) VALUES ($1, 'Beta Logistique', 'siren:380129866')`, [application.id]);

    const exported = await candidateData.export(candidateId);

    expect(exported.profiles.find((profile) => profile.id === profileId)!.targetCompanies).toMatchObject([
      { name: "ACME INDUSTRIE", companyDossier: { source: "french_register", siren: "552100554", employer: "ACME INDUSTRIE", builtAt: new Date("2026-10-03T08:00:00Z") } },
    ]);
    expect(exported.applications[0]!.companyDossier).toMatchObject({
      confirmedEmployer: "Beta Logistique",
      dossier: { siren: "380129866", employer: "Beta Logistique", builtAt: new Date("2026-10-04T08:00:00Z") },
    });
    expect(JSON.stringify(exported)).not.toContain("999888777");

    await candidateData.delete(candidateId);

    const left = await database.query<{ company_key: string }>(`SELECT company_key FROM company_dossier_shared ORDER BY company_key`);
    expect(left.rows.map((row) => row.company_key)).toEqual(["siren:380129866", "siren:552100554", "siren:999888777"]);
  });

  it("the export holds every Coach Conversation with its Subject (#600) and all its messages, the Candidate's and the AI Coach's, blocked ones marked (#228), each reply's Provenance and focus (#327), but not what each reply cost", async () => {
    const profileId = await createProfile(candidateId, "DAF");
    let replies = 0;
    const cost = { provider: "mistral" as const, model: "secret-model-name", inputTokens: 10, outputTokens: 5, cachedInputTokens: 0, eur: 0.01 };
    const provenance: Provenance = {
      v: 1,
      steps: [{ kind: "ai", activity: "think_write", task: "coaching", provider: "mistral", endpoint: "api.eu.mistral.ai", model: "mistral-large-latest", tokens: { input: 10, output: 5 }, ms: 900, at: "2026-10-13T08:00:00.000Z", outcome: "ok", count: 1 }],
      sites: [],
      startedAt: "2026-10-13T08:00:00.000Z",
      wallMs: 1000,
    };
    const conversations = createCoachConversations(database, {
      coach: {
        reply: async () => ({
          ok: true,
          reply: `Réponse ${++replies}`,
          outcome: replies === 4 ? "blocked_message" : "replied",
          cost,
          playbooks: [],
          consultations: [{ playbookId: "interview-psychology", version: 1, ...cost, model: "secret-agent-model" }],
          provenance,
        }),
      },
      profiles,
    });
    const menu = await conversations.send(candidateId, { subject: { kind: "menu", id: "agenda" }, message: "Mes entretiens ?" });
    if (!menu.ok) throw new Error("fixture Coach Conversation refused");
    const first = await conversations.send(candidateId, { subject: { kind: "profile", id: profileId }, message: "Comment relancer Acme ?" });
    if (!first.ok) throw new Error("fixture Coach Conversation refused");
    await conversations.send(candidateId, { conversationId: first.conversation.id, message: "Et après une semaine ?" });
    const second = await conversations.send(candidateId, { message: "Bonjour" });
    if (!second.ok) throw new Error("fixture Coach Conversation refused");

    const exported = await candidateData.export(candidateId);

    expect(exported.coachConversations).toEqual([
      {
        id: second.conversation.id,
        title: "Bonjour",
        subject: null,
        profile: null,
        createdAt: expect.any(Date),
        lastMessageAt: expect.any(Date),
        messages: [
          { from: "candidate", text: "Bonjour", blocked: true, sentAt: expect.any(Date) },
          { from: "coach", text: "Réponse 4", blocked: true, sentAt: expect.any(Date), provenance },
        ],
      },
      expect.objectContaining({
        id: first.conversation.id,
        subject: { kind: "profile", id: profileId, name: "DAF" },
        profile: { id: profileId, name: "DAF" },
        messages: [
          { from: "candidate", text: "Comment relancer Acme ?", sentAt: expect.any(Date) },
          { from: "coach", text: "Réponse 2", sentAt: expect.any(Date), provenance, focus: { kind: "profile", id: profileId } },
          { from: "candidate", text: "Et après une semaine ?", sentAt: expect.any(Date) },
          { from: "coach", text: "Réponse 3", sentAt: expect.any(Date), provenance, focus: { kind: "profile", id: profileId } },
        ],
      }),
      expect.objectContaining({
        id: menu.conversation.id,
        subject: { kind: "menu", id: "agenda", name: "Agenda" },
        profile: null,
        messages: [
          { from: "candidate", text: "Mes entretiens ?", sentAt: expect.any(Date) },
          { from: "coach", text: "Réponse 1", sentAt: expect.any(Date), provenance, focus: { kind: "agenda" } },
        ],
      }),
    ]);
    expect(JSON.stringify(exported)).not.toContain("secret-model-name");
    expect(JSON.stringify(exported)).not.toContain("secret-agent-model");
  });

  it("the export holds the Reschedule history of each Interview and Coaching Session, and their cancellations", async () => {
    let now = new Date("2026-10-19T08:00:00.000Z");
    const clock = () => now;
    const clockedApplications = createApplications(database, { jobOffers, profiles, now: clock });
    const humanCoaches = createHumanCoaches(database, { profiles, applications, tailoredDocuments, tailoredCvs, now: clock });
    const application = await saveApplication(candidateId, await createProfile(candidateId, "DAF"));
    await applications.change(candidateId, application.id, { status: "interview" });
    const added = await clockedApplications.addInterview(candidateId, application.id, { scheduledAt: "2026-11-12T14:30" });
    const interviewId = added.ok ? added.application.interviews[0]!.id : "";
    const coach = await humanCoaches.add({ name: "Sophie Martin", email: "sophie.coach@example.fr", bookingUrl: "https://cal.com/sophie/seance" });
    if (!coach.ok) throw new Error("fixture Human Coach refused");
    await humanCoaches.recordPaidSession({ checkoutSessionId: "cs_test_1", candidateId, coachId: coach.coach.id, amount: 9000, currency: "eur" });
    const [session] = await humanCoaches.sessions(candidateId);
    await humanCoaches.scheduleSession(candidateId, session!.id, { scheduledAt: "2026-10-22T14:30" });
    now = new Date("2026-10-19T12:00:00.000Z");
    await clockedApplications.editInterview(candidateId, application.id, interviewId, { scheduledAt: "2026-11-13T09:00" });
    await clockedApplications.cancelInterview(candidateId, application.id, interviewId);
    await humanCoaches.cancelCoachedSession(coach.coach.id, session!.id);

    const exported = await candidateData.export(candidateId);

    expect(exported.applications[0]!.interviews).toEqual([
      expect.objectContaining({
        id: interviewId,
        scheduledAt: new Date("2026-11-13T08:00:00.000Z"),
        cancelledAt: now,
        reschedules: [{ previousAt: new Date("2026-11-12T13:30:00.000Z"), newAt: new Date("2026-11-13T08:00:00.000Z"), by: "candidate", at: now }],
      }),
    ]);
    expect(exported.coachingSessions).toEqual([
      expect.objectContaining({ id: session!.id, scheduledAt: null, reschedules: [{ previousAt: new Date("2026-10-22T12:30:00.000Z"), newAt: null, by: "coach", at: now }] }),
    ]);
  });

  it("the export holds the Coach Access the Candidate granted, the Coaching Sessions they paid with their date, duration, video link and note, and the Coach Reviews of their Applications, naming each Human Coach but not their email or booking link", async () => {
    const application = await saveApplication(candidateId, await createProfile(candidateId, "DAF"));
    await tailoredDocuments.draft(candidateId, application.id, { document: "cover_letter" });
    const humanCoaches = createHumanCoaches(database, { profiles, applications, tailoredDocuments, tailoredCvs });
    const added = await humanCoaches.add({ name: "Sophie Martin", email: "sophie.coach@example.fr", bookingUrl: "https://cal.com/sophie/seance", bio: "" });
    if (!added.ok) throw new Error("fixture Human Coach refused");
    const coach = added.coach;
    await humanCoaches.grantAccess(candidateId, coach.id);
    await humanCoaches.recordPaidSession({ checkoutSessionId: "cs_test_1", candidateId, coachId: coach.id, amount: 9000, currency: "eur" });
    const [session] = await humanCoaches.sessions(candidateId);
    await humanCoaches.scheduleSession(candidateId, session!.id, { scheduledAt: "2026-10-22T14:30", durationMinutes: 60, videoLink: "https://meet.google.com/abc-defg-hij", note: "Préparer mon pitch." });
    const reviewed = await humanCoaches.review(coach.id, candidateId, application.id, { document: "cover_letter", text: "Ouvrez sur votre dernier poste." });
    if (!reviewed.ok) throw new Error("fixture Coach Review refused");

    const exported = await candidateData.export(candidateId);

    expect(exported.coachAccess).toEqual([{ coach: { id: coach.id, name: "Sophie Martin" }, grantedAt: expect.any(Date) }]);
    expect(exported.coachingSessions).toEqual([
      {
        id: session!.id,
        coach: { id: coach.id, name: "Sophie Martin" },
        amount: 9000,
        currency: "eur",
        paidAt: expect.any(Date),
        scheduledAt: new Date("2026-10-22T12:30:00.000Z"),
        durationMinutes: 60,
        videoLink: "https://meet.google.com/abc-defg-hij",
        note: "Préparer mon pitch.",
        meeting: null,
        changedBy: "candidate",
        reschedules: [],
      },
    ]);
    expect(exported.applications[0]!.coachReviews).toEqual([
      { id: reviewed.review.id, coach: { id: coach.id, name: "Sophie Martin" }, document: "cover_letter", text: "Ouvrez sur votre dernier poste.", createdAt: expect.any(Date) },
    ]);
    expect(JSON.stringify(exported)).not.toContain("sophie.coach@example.fr");
    expect(JSON.stringify(exported)).not.toContain("https://cal.com/sophie/seance");
  });

  it("the export holds the people the Candidate found, revealed or showed, by company, with their gestures' dates and note; deleting the account leaves the shared contact (ADR-0122)", async () => {
    const other = await signIn("paul.martin@example.fr");
    await database.query(`INSERT INTO company (company_key, siren, name) VALUES ('siren:552100554', '552100554', 'ACME INDUSTRIE')`);
    const { rows } = await database.query<{ id: string }>(
      `INSERT INTO company_contact (company_key, provider, provider_person_id, name, job_title, found_name, found_job_title, emails, phones, found_at, retrieved_at, last_reached_at) VALUES
         ('siren:552100554', 'lusha', 'provider-person-1', 'Claire Durand', 'DRH', 'Claire D.', 'DRH', ARRAY['claire.durand@acme.fr'], ARRAY['+33 6 12 34 56 78'], '2026-10-01T09:00:00Z', '2026-10-01T09:05:00Z', '2026-10-01T09:05:00Z'),
         ('siren:552100554', 'lusha', 'provider-person-2', 'Luc Bernard', NULL, 'Luc B.', NULL, '{}', '{}', '2026-10-01T09:00:01Z', NULL, NULL),
         ('siren:552100554', 'lusha', 'provider-person-3', 'Jeanne Petit', 'RRH', 'Jeanne P.', 'RRH', ARRAY['jeanne.petit@acme.fr'], '{}', '2026-10-01T09:00:02Z', '2026-10-01T09:10:00Z', '2026-10-01T09:10:00Z')
       RETURNING id`,
    );
    const [claire, luc, jeanne] = rows.map((row) => row.id);
    // Marie revealed Claire and wrote a note, found Luc; Paul revealed Jeanne, whom Marie never reached.
    await database.query(
      `INSERT INTO candidate_contact (candidate_id, company_contact_id, found_at, revealed_at, shown_at, note, found_name, found_job_title, name, job_title, emails, phones, retrieved_at) VALUES
         ($1, $3, '2026-10-01T09:00:00Z', '2026-10-01T09:05:00Z', NULL, 'Rencontrée au salon', 'Claire D.', 'DRH', 'Claire Durand', 'DRH', ARRAY['claire.durand@acme.fr'], ARRAY['+33 6 12 34 56 78'], '2026-10-01T09:05:00Z'),
         ($1, $4, '2026-10-01T09:00:01Z', NULL, NULL, NULL, 'Luc B.', NULL, NULL, NULL, '{}', '{}', NULL),
         ($1, $5, '2026-10-01T09:00:02Z', NULL, NULL, NULL, 'Jeanne P.', 'RRH', NULL, NULL, '{}', '{}', NULL),
         ($2, $5, '2026-10-01T09:00:02Z', '2026-10-01T09:10:00Z', NULL, 'Note de Paul', 'Jeanne P.', 'RRH', 'Jeanne Petit', 'RRH', ARRAY['jeanne.petit@acme.fr'], '{}', '2026-10-01T09:10:00Z')`,
      [candidateId, other, claire, luc, jeanne],
    );

    const exported = await candidateData.export(candidateId);

    expect(exported.enrichedContacts).toEqual([
      {
        id: claire,
        company: "ACME INDUSTRIE",
        name: "Claire Durand",
        jobTitle: "DRH",
        emails: ["claire.durand@acme.fr"],
        phones: ["+33 6 12 34 56 78"],
        provider: "lusha",
        foundAt: new Date("2026-10-01T09:00:00Z"),
        retrievedAt: new Date("2026-10-01T09:05:00Z"),
        revealedAt: new Date("2026-10-01T09:05:00Z"),
        shownAt: null,
        note: "Rencontrée au salon",
      },
      { id: luc, company: "ACME INDUSTRIE", name: "Luc B.", jobTitle: null, emails: [], phones: [], provider: "lusha", foundAt: new Date("2026-10-01T09:00:01Z"), retrievedAt: null, revealedAt: null, shownAt: null, note: null },
      // Found by her search, revealed by Paul only: neither his details nor his note.
      { id: jeanne, company: "ACME INDUSTRIE", name: "Jeanne P.", jobTitle: "RRH", emails: [], phones: [], provider: "lusha", foundAt: new Date("2026-10-01T09:00:02Z"), retrievedAt: null, revealedAt: null, shownAt: null, note: null },
    ]);
    expect(JSON.stringify(exported)).not.toMatch(/provider-person|Note de Paul|jeanne\.petit/);

    await candidateData.delete(candidateId);
    expect((await database.query(`SELECT candidate_id FROM candidate_contact`)).rows).toEqual([{ candidate_id: other }]);
    expect((await database.query(`SELECT count(*)::int AS n FROM company_contact`)).rows).toEqual([{ n: 3 }]);
  });

  it("the export holds each Application's Exchanges, kept on it or offered to it, and deleting the Application deletes them (#1099)", async () => {
    const application = await saveApplication(candidateId, await createProfile(candidateId, "DAF"));
    /** An Exchange as the inbound route keeps it: its sender, subject and text sealed. */
    const exchange = async (row: { applicationId: string | null; offeredTo: string[]; state: string; messageId: string; sentAt: string | null; receivedAt: string }, content: ExchangeContent) => {
      const id = randomUUID();
      const sealed = sealExchangeContent(exchangeCipher, id, content);
      await database.query(
        `INSERT INTO exchange (id, candidate_id, application_id, offered_to, state, message_id, content_ciphertext, content_iv, content_tag, content_key_version, sent_at, received_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
        [id, candidateId, row.applicationId, row.offeredTo, row.state, row.messageId, sealed.ciphertext, sealed.iv, sealed.tag, sealed.keyVersion, row.sentAt, row.receivedAt],
      );
    };
    await exchange(
      { applicationId: application.id, offeredTo: [], state: "kept", messageId: "<a@acme.fr>", sentAt: "2026-10-01T09:00:00Z", receivedAt: "2026-10-01T09:01:00Z" },
      { from: "rh@acme.fr", subject: "Votre candidature", text: "Bonjour, pouvons-nous nous appeler ?" },
    );
    await exchange(
      { applicationId: application.id, offeredTo: [], state: "awaiting_check", messageId: "<b@acme.fr>", sentAt: null, receivedAt: "2026-10-02T09:01:00Z" },
      { from: "rh@acme.fr", subject: "Relance", text: "En attente du garde-fou" },
    );
    await exchange(
      { applicationId: null, offeredTo: [application.id], state: "offered", messageId: "<c@acme-careers.fr>", sentAt: null, receivedAt: "2026-10-03T09:01:00Z" },
      { from: "jobs@acme-careers.fr", subject: "Entretien", text: "Mardi ?" },
    );

    expect((await candidateData.export(candidateId)).applications[0]!.exchanges).toEqual([
      { id: expect.any(String), state: "kept", from: "rh@acme.fr", subject: "Votre candidature", text: "Bonjour, pouvons-nous nous appeler ?", sentAt: new Date("2026-10-01T09:00:00Z"), receivedAt: new Date("2026-10-01T09:01:00Z") },
      { id: expect.any(String), state: "offered", from: "jobs@acme-careers.fr", subject: "Entretien", text: "Mardi ?", sentAt: null, receivedAt: new Date("2026-10-03T09:01:00Z") },
    ]);
    await database.query(`DELETE FROM application WHERE id = $1`, [application.id]);
    expect((await database.query(`SELECT 1 FROM exchange WHERE application_id = $1`, [application.id])).rowCount).toBe(0);
  });

  it("the export holds each Application's Match Score, whether the Candidate reported its Job Offer unavailable, and its Company Dossier", async () => {
    const application = await saveApplication(candidateId, await createProfile(candidateId, "DAF"));
    await applications.change(candidateId, application.id, { reportedUnavailable: true });
    // Built from the Application page, for the employer the Candidate confirmed.
    await database.query(
      `INSERT INTO company_dossier (application_id, awaiting_confirmation, confirmed_employer, dossier) VALUES ($1, false, 'Acme Industrie SA', $2)`,
      [
        application.id,
        {
          source: "web",
          reliability: "less_reliable",
          employer: "Acme Industrie SA",
          builtAt: "2026-10-01T09:00:00.000Z",
          suggestedContactRoles: [],
          sources: [],
          news: [{ title: "Acme Industrie ouvre une usine", outlet: "Les Echos", publishedAt: "2026-09-01", url: "https://news.example/usine" }],
        },
      ],
    );

    const [exported] = (await candidateData.export(candidateId)).applications;

    expect(exported).toMatchObject({
      matchScore: application.matchScore,
      reportedUnavailableAt: expect.any(Date),
      companyDossier: {
        presumedEmployer: null,
        presumedEmployerDescription: null,
        agency: null,
        confirmedEmployer: "Acme Industrie SA",
        // With its Company News.
        dossier: expect.objectContaining({ source: "web", employer: "Acme Industrie SA", news: [expect.objectContaining({ url: "https://news.example/usine" })] }),
        updatedAt: expect.any(Date),
      },
    });
    expect(application.matchScore).toMatchObject({ score: expect.any(Number) });
  });

  it("the export holds what built a Company Dossier and what read a Master CV from a file, when kept (#335)", async () => {
    const reading = rulesProvenance("ats_score", { at: new Date("2026-10-01T09:00:00Z") });
    const read: Provenance = { ...reading, steps: [{ kind: "ai", activity: "read", task: "cv_parsing", provider: "mistral", model: "mistral-medium-3", ms: 900, at: reading.startedAt, outcome: "ok", count: 1 }] };
    const built: Provenance = { ...read, steps: [{ kind: "tool", activity: "search", tool: "recherche-entreprises", ms: 120, at: reading.startedAt, outcome: "ok", count: 1 }], sites: [] };
    const created = await profiles.create(candidateId, { masterCv, searchCriteria: { targetRole: "DAF", locations: ["Lyon"] }, provenance: read });
    if (!created.ok) throw new Error("fixture Profile refused");
    const application = await saveApplication(candidateId, created.profile.id);
    await database.query(`INSERT INTO company_dossier (application_id, dossier, provenance) VALUES ($1, $2, $3)`, [
      application.id,
      { source: "web", reliability: "less_reliable", employer: "Acme", builtAt: "2026-10-01T09:00:00.000Z", suggestedContactRoles: [], sources: [] },
      built,
    ]);

    const exported = await candidateData.export(candidateId);

    expect(exported.profiles[0]!.masterCvVersions).toEqual([expect.objectContaining({ version: 1, provenance: read })]);
    expect(exported.applications[0]!.companyDossier).toMatchObject({ provenance: built });
  });

  it("the export lists the Coach context limits of the Candidate's Plan, empty ones as unlimited (ADR-0078, #731)", async () => {
    await database.query("INSERT INTO plan_coach_context (plan, coach_context_messages, coach_context_tokens) VALUES ('free', 20, NULL)");

    expect((await candidateData.export(candidateId)).coachContextLimits).toEqual({ plan: "free", coachContextMessages: 20, coachContextTokens: null });
  });

  it("the export holds the Candidate's Plan and how much of each Plan Quota they used, but not their Stripe identifiers", async () => {
    expect(await candidateData.export(candidateId)).toMatchObject({
      plan: null,
      quotaUsage: [],
      coachContextLimits: { plan: "free", coachContextMessages: 40, coachContextTokens: 12_000 },
    });
    // Set from Stripe's signed webhooks; counted as the Candidate uses the app.
    await database.query(
      `INSERT INTO candidate_plan (candidate_id, plan, stripe_customer_id, stripe_subscription_id, stripe_status, charged, ends_at)
       VALUES ($1, 'standard', 'cus_secret_customer', 'sub_secret_subscription', 'active', true, '2026-11-30T00:00:00Z')`,
      [candidateId],
    );
    await database.query(`INSERT INTO quota_usage (candidate_id, quota, week, used) VALUES ($1, 'matchScores', '2026-09', 4), ($1, 'atsScores', '2026-10-12', 2)`, [candidateId]);

    const exported = await candidateData.export(candidateId);

    expect(exported.plan).toEqual({ plan: "standard", subscriptionStatus: "active", endsAt: new Date("2026-11-30T00:00:00Z") });
    expect(exported.coachContextLimits).toEqual({ plan: "standard", coachContextMessages: 40, coachContextTokens: 12_000 });
    expect(exported.quotaUsage).toEqual([
      { quota: "atsScores", week: "2026-10-12", used: 2 },
      { quota: "matchScores", week: "2026-09", used: 4 },
    ]);
    expect(JSON.stringify(exported)).not.toMatch(/cus_secret_customer|sub_secret_subscription/);
  });

  it("the export holds each Quota Reduction the Candidate was told of, and whether its refund was made, waits or was made by Support, never a Stripe identifier", async () => {
    // Three applied reductions of Standard (one waits per Plan at a time): refunded, refused by Stripe, settled by Support.
    const { rows } = await database.query<{ id: string }>(
      `INSERT INTO plan_quota_reduction (plan, quotas, reason, effective_on, effective_at, scheduled_by_email, applied_at)
       SELECT 'standard', '{"jobSearches":{"before":7,"after":3}}', 'Coûts', d::date, d::timestamptz, 'claire@jobbbox.fr', now()
       FROM unnest(ARRAY['2026-11-14', '2026-12-14', '2027-01-14']) AS d
       RETURNING id::text AS id`,
    );
    const [refunded, refused, settled] = rows.map((row) => row.id);
    await database.query(
      `INSERT INTO plan_quota_reduction_notice (reduction_id, candidate_id, sent_at, resolved_at, subscription_id, refund_id, refund_amount, refund_currency, refund_failure, refund_settled_at) VALUES
         ($2, $1, now(), now(), 'sub_secret_subscription', 're_secret_refund', 666, 'eur', NULL, NULL),
         ($3, $1, now(), now(), 'sub_secret_subscription', NULL, 500, 'eur', 'charge_disputed', NULL),
         ($4, $1, now(), now(), 'sub_secret_subscription', NULL, 400, 'eur', NULL, now())`,
      [candidateId, refunded, refused, settled],
    );

    const exported = await candidateData.export(candidateId);

    // Newest effective date first.
    expect(exported.quotaReductionNotices.map(({ effectiveOn, refund }) => ({ effectiveOn, refund }))).toEqual([
      { effectiveOn: "2027-01-14", refund: { status: "settled_by_support", amount: 400, currency: "eur" } },
      { effectiveOn: "2026-12-14", refund: { status: "pending", amount: 500, currency: "eur" } },
      { effectiveOn: "2026-11-14", refund: { status: "refunded", amount: 666, currency: "eur" } },
    ]);
    expect(JSON.stringify(exported)).not.toMatch(/sub_secret_subscription|re_secret_refund|charge_disputed/);
  });

  it("the export holds how the Candidate signs in and their sign-in sessions, but no token or password", async () => {
    // Linked when the Candidate signs in with Google.
    await database.query(
      `INSERT INTO account (id, "accountId", "providerId", "userId", "accessToken", "refreshToken", "idToken", password, "createdAt", "updatedAt")
       VALUES ('acc-1', 'google-sub-1', 'google', $1, 'secret-access-token', 'secret-refresh-token', 'secret-id-token', 'secret-password-hash', '2026-09-01T08:00:00Z', now())`,
      [candidateId],
    );
    const { rows: sessions } = await database.query<{ token: string }>(`SELECT token FROM session WHERE "userId" = $1`, [candidateId]);

    const exported = await candidateData.export(candidateId);

    expect(exported.account).toMatchObject({
      signInMethods: [{ provider: "google", linkedAt: new Date("2026-09-01T08:00:00Z") }],
      sessions: [{ createdAt: expect.any(Date), expiresAt: expect.any(Date), ipAddress: "127.0.0.1", userAgent: expect.any(String) }],
    });
    expect(sessions).toHaveLength(1);
    expect(JSON.stringify(exported)).not.toMatch(/secret-|google-sub-1/);
    expect(JSON.stringify(exported)).not.toContain(sessions[0]!.token);
  });

  it("the export holds every Signalement the Candidate sent, newest first, with its context, status, the team's reply and its issue numbers, never which Administrator or Agent Key handled it (#374, #1139, #1141)", async () => {
    const administrator = await signIn("support@jobbbox.ai");
    let now = new Date("2026-10-20T08:00:00Z");
    const signalements = createSignalements(database, { version: "35e2ea1", now: () => now });
    const from = { userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36", interfaceLanguage: "fr" };
    const bug = await signalements.send(candidateId, { type: "bug", message: "Le bouton « Enregistrer » ne fait rien.", path: "/profils?x=1", textSize: "large" }, from);
    now = new Date("2026-10-21T08:00:00Z");
    const question = await signalements.send(
      candidateId,
      { type: "question", message: "Je ne trouve pas l'export PDF.", path: "/", textSize: "standard", attachedQuestion: "Comment exporter ?", attachedCoachReply: "Je ne sais pas.", aiNotice: true },
      from,
    );
    if (!bug.ok || !question.ok) throw new Error("fixture Signalements refused");
    now = new Date("2026-10-22T08:00:00Z");
    await signalements.changeStatus(question.signalement.id, "vu", database, "key:triage-beta");
    await signalements.linkIssue(bug.signalement.id, { number: 1201, kind: "opened" }, "key:triage-beta");
    await signalements.reply(bug.signalement.id, "Merci, c'est corrigé.");
    await signalements.changeStatus(bug.signalement.id, "traite");
    await signalements.send(administrator, { type: "idee", message: "Une idée de l'équipe elle-même.", path: "/", textSize: "standard" }, from);

    const exported = await candidateData.export(candidateId);

    expect(exported.signalements).toEqual([
      {
        id: question.signalement.id,
        type: "question",
        message: "Je ne trouve pas l'export PDF.",
        attachedQuestion: "Comment exporter ?",
        attachedCoachReply: "Je ne sais pas.",
        context: { path: "/", version: "35e2ea1", browser: "Chrome 141, Mac", interfaceLanguage: "fr", textSize: "standard" },
        aiNoticeShown: true,
        status: "vu",
        statusChangedAt: new Date("2026-10-22T08:00:00Z"),
        reply: null,
        repliedAt: null,
        replyUpdatedAt: null,
        createdAt: new Date("2026-10-21T08:00:00Z"),
        issueNumbers: [],
      },
      {
        id: bug.signalement.id,
        type: "bug",
        message: "Le bouton « Enregistrer » ne fait rien.",
        attachedQuestion: null,
        attachedCoachReply: null,
        context: { path: "/profils", version: "35e2ea1", browser: "Chrome 141, Mac", interfaceLanguage: "fr", textSize: "large" },
        aiNoticeShown: false,
        status: "traite",
        statusChangedAt: new Date("2026-10-22T08:00:00Z"),
        reply: "Merci, c'est corrigé.",
        repliedAt: new Date("2026-10-22T08:00:00Z"),
        replyUpdatedAt: new Date("2026-10-22T08:00:00Z"),
        createdAt: new Date("2026-10-20T08:00:00Z"),
        issueNumbers: [1201],
      },
    ]);
    expect(JSON.stringify(exported.signalements)).not.toMatch(new RegExp(`${administrator}|support@jobbbox\\.ai|triage-beta`));
  });

  it("the export holds the Candidate's Forwarding addresses, each with its activation date, and the sending addresses they added (#441)", async () => {
    expect((await candidateData.export(candidateId)).emailIntake).toEqual({ forwardingAddresses: [], sendingAddresses: [], receivedOfferEmails: [], recognisedSenders: [], switchedOffSenders: [], employerLookups: [] });
    let now = new Date("2026-10-01T08:00:00Z");
    const drawn = ["aaaaaaaaaaaaaaaa", "bbbbbbbbbbbbbbbb"];
    const emailIntake = createEmailIntake(database, { domain: () => "alertes.jobbbox.test", localPart: () => drawn.shift()!, now: () => now });
    await emailIntake.switchOn(candidateId);
    await emailIntake.addSendingAddress(candidateId, "marie@orange.fr");
    now = new Date("2026-10-15T08:00:00Z");
    await emailIntake.replace(candidateId);

    expect((await candidateData.export(candidateId)).emailIntake).toEqual({
      forwardingAddresses: [
        { address: "bbbbbbbbbbbbbbbb@alertes.jobbbox.test", state: "active", activatedAt: new Date("2026-10-15T08:00:00Z"), endedAt: null },
        { address: "aaaaaaaaaaaaaaaa@alertes.jobbbox.test", state: "replaced", activatedAt: new Date("2026-10-01T08:00:00Z"), endedAt: new Date("2026-10-15T08:00:00Z") },
      ],
      sendingAddresses: [{ address: "marie@orange.fr", addedAt: new Date("2026-10-01T08:00:00Z") }],
      receivedOfferEmails: [],
      recognisedSenders: [],
      switchedOffSenders: [],
      employerLookups: [],
    });
  });

  it("the export holds today's count of the Employer lookups of the Candidate's Linked mailbox (ADR-0136, #1316)", async () => {
    await createEmployerLookups(database, { now: () => new Date("2026-11-20T09:00:00Z") }).claim(candidateId, { perMailbox: 30, platform: 1000 });

    expect((await candidateData.export(candidateId)).emailIntake.employerLookups).toEqual([{ day: "2026-11-20", lookups: 1 }]);
  });

  it("the export holds the Recognised senders the Candidate added for themselves (#448, #450)", async () => {
    await database.query(
      `INSERT INTO candidate_recognised_sender (candidate_id, match, value, label, added_at) VALUES ($1, 'domain', 'alertes.monster.fr', 'Monster', $2)`,
      [candidateId, new Date("2026-10-20T08:00:00Z")],
    );

    expect((await candidateData.export(candidateId)).emailIntake.recognisedSenders).toEqual([
      { match: "domain", value: "alertes.monster.fr", label: "Monster", addedAt: new Date("2026-10-20T08:00:00Z") },
    ]);
  });

  it("the export holds the Candidate's Received offer emails: outcome, sender's domain and dates, never their text (#442)", async () => {
    const now = new Date("2026-10-27T09:30:00Z");
    const emailIntake = createEmailIntake(database, { domain: () => "alertes.jobbbox.test", now: () => now });
    const { address } = await emailIntake.switchOn(candidateId);
    const inbound = createEmailIntakeInbound(database, {
      switchedOn: async () => true,
      emailIntake,
      cipher: () => createAesGcmCipher(new Map([[1, createSecretKey(randomBytes(32))]])),
      queue: { send: async () => {} },
      settings: () => ({ secret: "inbound-secret", mtaIpRanges: [], dailyCap: 10 }),
      now: () => now,
    });
    for (const email of [alertEmail(address), unknownSenderEmail(address)]) {
      await inbound.handle(new Request("http://localhost:3000/api/email-intake/inbound", { method: "POST", ...inboundRequest(email, "inbound-secret") }));
    }

    const exported = (await candidateData.export(candidateId)).emailIntake.receivedOfferEmails;

    expect(exported.map(({ outcome, senderDomain, receivedAt, sentAt }) => ({ outcome, senderDomain, receivedAt, sentAt })).sort((a, b) => a.outcome.localeCompare(b.outcome))).toEqual([
      { outcome: "awaiting_reading", senderDomain: "alertes.cadremploi.fr", receivedAt: now, sentAt: new Date("2026-10-26T22:18:15Z") },
      { outcome: "unrecognised_sender", senderDomain: "cabinet-fictif.test", receivedAt: now, sentAt: new Date("2026-10-26T22:18:15Z") },
    ]);
    expect(JSON.stringify(exported)).not.toMatch(/Chef de projet|Claire Exemple/);
  });

  it("deleting the account removes the Candidate's Forwarding addresses and sending addresses, and no one else's (#441)", async () => {
    const other = await signIn("paul.martin@example.fr");
    const emailIntake = createEmailIntake(database, { domain: () => "alertes.jobbbox.test" });
    const { address } = await emailIntake.switchOn(candidateId);
    await emailIntake.addSendingAddress(candidateId, "marie@orange.fr");
    await emailIntake.switchOn(other);

    await candidateData.delete(candidateId);

    expect(await emailIntake.candidateAt(address)).toBeNull();
    expect((await database.query("SELECT 1 FROM forwarding_address WHERE candidate_id = $1 UNION ALL SELECT 1 FROM sending_address WHERE candidate_id = $1", [candidateId])).rows).toEqual([]);
    expect((await candidateData.export(other)).emailIntake.forwardingAddresses).toHaveLength(1);
  });

  it("the export holds the Candidate's Extension Events, and deleting the account deletes them, no one else's nor a Guest's (#924)", async () => {
    const other = await signIn("paul.martin@example.fr");
    const jobOfferId = "0b6c2f1e-1111-4111-8111-111111111111";
    await recordExtensionAction(database, { candidateId, extensionVersion: "0.2.0" }, "capture", { type: "job_offer", id: jobOfferId });
    await createExtensionEvents(database).report({ candidateId, extensionVersion: "0.2.0" }, { errorCode: "captureImpossible", place: "side_panel", pageDomain: "www.indeed.fr" }, { userAgent: null, requester: candidateId });
    await recordExtensionAction(database, { candidateId: other, extensionVersion: "0.2.0" }, "capture");
    await recordExtensionAction(database, { candidateId: null, extensionVersion: "0.2.0" }, "capture");

    const exported = (await candidateData.export(candidateId)).extensionEvents;

    expect(exported.map((event) => event.kind).sort()).toEqual(["capture", "error"]);
    expect(exported).toContainEqual(expect.objectContaining({ kind: "capture", extensionVersion: "0.2.0", object: { type: "job_offer", id: jobOfferId } }));
    expect(exported).toContainEqual(expect.objectContaining({ kind: "error", error: expect.objectContaining({ code: "captureImpossible", pageDomain: "www.indeed.fr" }) }));

    await candidateData.delete(candidateId);

    expect((await database.query("SELECT 1 FROM extension_event WHERE candidate_id = $1", [candidateId])).rows).toEqual([]);
    expect((await candidateData.export(other)).extensionEvents).toHaveLength(1);
    expect((await database.query("SELECT 1 FROM extension_event WHERE candidate_id IS NULL")).rows).toHaveLength(1);
  });

  it("deleting the account deletes the Candidate's Signalements, and no one else's (#374)", async () => {
    const other = await signIn("paul.martin@example.fr");
    const signalements = createSignalements(database, { version: "35e2ea1" });
    const sent = { type: "bug", message: "Le bouton « Enregistrer » ne fait rien.", path: "/", textSize: "standard" };
    await signalements.send(candidateId, sent, { userAgent: null, interfaceLanguage: "fr" });
    await signalements.send(other, sent, { userAgent: null, interfaceLanguage: "fr" });

    await candidateData.delete(candidateId);

    expect((await candidateData.export(other)).signalements).toHaveLength(1);
    expect((await database.query("SELECT 1 FROM signalement WHERE candidate_id = $1", [candidateId])).rows).toEqual([]);
  });

  it("deleting the account removes the Candidate and everything of theirs, signs them out, and keeps the Job Offers", async () => {
    const cookie = await signInWithMagicLink(testAuth, "marie.dupont@example.fr");
    const application = await saveApplication(candidateId, await createProfile(candidateId, "DAF"));
    await tailoredDocuments.draft(candidateId, application.id, { document: "cover_letter" });
    const other = await signIn("paul.martin@example.fr");
    const othersApplication = await saveApplication(other, await createProfile(other, "DSI"));

    await candidateData.delete(candidateId);

    expect(await candidateData.export(candidateId)).toMatchObject({ account: null, profiles: [], applications: [] });
    expect(await (await testAuth.request("/api/auth/get-session", { cookie })).json()).toBeNull();
    expect(await jobOffers.get(application.jobOffer.id)).toMatchObject({ title: "DAF H/F" });
    expect(await applications.get(other, othersApplication.id)).toMatchObject({ jobOffer: { id: application.jobOffer.id } });
    const { rows } = await database.query("SELECT 1 FROM candidate WHERE id = $1", [candidateId]);
    expect(rows).toEqual([]);
    // The versions of their documents go with them (#1079); another Candidate's stay.
    expect((await database.query("SELECT 1 FROM tailored_document_version WHERE application_id = $1", [application.id])).rows).toEqual([]);
  });

  it("deleting the account deletes the Candidate's private Job Offers, even one they applied to, and keeps shared ones and another Candidate's (ADR-0049)", async () => {
    const other = await signIn("paul.martin@example.fr");
    const fromRecruiter = { title: "DAF H/F, client confidentiel", content: "Mon client cherche son DAF à Lyon." };
    const mine = await jobOffers.capture(fromRecruiter, "candidate", { privateTo: candidateId });
    const theirs = await jobOffers.capture(fromRecruiter, "candidate", { privateTo: other });
    if (!mine.ok || !theirs.ok) throw new Error("fixture Job Offer refused");
    const applied = await applications.save(candidateId, { jobOfferId: mine.jobOffer.id, profileId: await createProfile(candidateId, "DAF") });
    expect(applied.ok).toBe(true);
    const shared = await saveApplication(candidateId, await createProfile(candidateId, "DSI"));

    await candidateData.delete(candidateId);

    expect((await database.query("SELECT 1 FROM job_offer WHERE id = $1", [mine.jobOffer.id])).rows).toEqual([]);
    expect(await jobOffers.get(theirs.jobOffer.id, other)).toMatchObject({ title: fromRecruiter.title });
    expect(await jobOffers.get(shared.jobOffer.id)).toMatchObject({ title: "DAF H/F" });
  });

  it("the export holds the Candidate's private Job Offers (ADR-0049), never another Candidate's nor shared ones", async () => {
    const other = await signIn("paul.martin@example.fr");
    const mine = await jobOffers.capture(
      { source: { url: "https://cabinet-recrutement.example/mission/42" }, title: "DAF H/F, client confidentiel", content: "Mon client cherche son DAF à Lyon." },
      "candidate",
      { privateTo: candidateId },
    );
    await jobOffers.capture({ title: "RAF H/F", content: "Mission confiée à Paul." }, "candidate", { privateTo: other });
    await jobOffers.capture(OFFER);
    if (!mine.ok) throw new Error("fixture Job Offer refused");

    const exported = await candidateData.export(candidateId);

    // As stored: its employer's Official domain, read with it, is the company's (#1263).
    const { employerDomain: _companys, ...stored } = mine.jobOffer;
    void _companys;
    expect(exported.privateJobOffers).toEqual([{ ...stored, createdAt: expect.any(Date) }]);
    expect((await candidateData.export(other)).privateJobOffers).toEqual([expect.objectContaining({ title: "RAF H/F" })]);
  });

  it("the export holds the Candidate's Offer box (ADR-0090): each entry's Job Offer, Profile, Arrival sources with their dates and where it stands; deleting the account takes it", async () => {
    const other = await signIn("paul.martin@example.fr");
    const profileId = await createProfile(candidateId, "DAF");
    const application = await saveApplication(candidateId, profileId);
    const at = new Date("2026-11-05T07:00:00Z");
    await recordArrivals(database, { candidateId, profileId, source: "job_digest", at, jobOfferIds: [application.jobOffer.id] });
    await recordArrivals(database, { candidateId: other, profileId: null, source: "email", at, jobOfferIds: [application.jobOffer.id] });

    expect((await candidateData.export(candidateId)).offerBox).toEqual([
      { jobOfferId: application.jobOffer.id, copies: [], profileId, toCapture: null, firstArrivalAt: at, arrivalSources: [{ source: "job_digest", at }], state: "followed", decidedAt: null, dismissalReason: null, laterUntil: null },
    ]);

    // An « À capturer » link's entry too (ADR-0124, #1232): its link, title, sender's domain and the company its email named (#1257).
    await recordToCapture(database, { candidateId, senderDomain: "linkedin.com", at, links: [{ title: "DAF H/F", link: "https://www.linkedin.com/jobs/view/4242/", employer: "Exemple Conseil" }] });
    expect((await candidateData.export(candidateId)).offerBox).toContainEqual(
      expect.objectContaining({
        jobOfferId: null,
        profileId: null,
        toCapture: { title: "DAF H/F", link: "https://www.linkedin.com/jobs/view/4242/", senderDomain: "linkedin.com", employer: "Exemple Conseil" },
        state: "to_handle",
      }),
    );

    await candidateData.delete(candidateId);

    expect((await database.query("SELECT candidate_id FROM offer_box_entry")).rows).toEqual([{ candidate_id: other }]);
  });

  it("signing up again with the same email after deletion starts an empty account", async () => {
    await createProfile(candidateId, "DAF");
    await candidateData.delete(candidateId);

    const again = await signIn("marie.dupont@example.fr");

    expect(again).not.toBe(candidateId);
    expect(await candidateData.export(again)).toMatchObject({ profiles: [], applications: [] });
  });

  it("an Administrator's export holds nothing of the Back Office Audit, and deleting their account keeps its entries, with the email they had", async () => {
    const humanCoaches = createHumanCoaches(database, { profiles, applications, tailoredDocuments, tailoredCvs });
    const backOffice = createBackOffice(database, { billing: createBilling({ database, baseURL: BASE_URL }), humanCoaches });
    const before = await candidateData.export(candidateId);
    await backOffice.setPlanQuotas({ id: candidateId, email: "marie.dupont@example.fr" }, "standard", { ...STARTING_PLAN_QUOTAS.standard, matchScores: 77 });

    const after = await candidateData.export(candidateId);
    expect({ ...after, exportedAt: before.exportedAt }).toEqual(before);

    await candidateData.delete(candidateId);

    expect(await backOffice.journal()).toMatchObject([
      { actor: { candidateId: null, email: "marie.dupont@example.fr" }, section: "plan_quotas", target: "standard", after: { matchScores: 77 } },
    ]);
  });

  it("the account is not deleted when its billing cannot be closed, so a paying Candidate is never left charged without an account", async () => {
    const refusing = createCandidateData(database, {
      profiles,
      applications,
      tailoredCvs,
      tailoredDocuments,
      exchanges: createExchanges(database, { cipher: () => exchangeCipher }),
      billing: { closeAccount: async () => Promise.reject(new Error("Stripe is down")) },
    });
    await createProfile(candidateId, "DAF");

    await expect(refusing.delete(candidateId)).rejects.toThrow("Stripe is down");

    expect((await candidateData.export(candidateId)).profiles).toHaveLength(1);
  });

  it("the export holds nothing of another Candidate", async () => {
    const other = await signIn("paul.martin@example.fr");
    await saveApplication(other, await createProfile(other, "DSI"));

    expect(await candidateData.export(candidateId)).toMatchObject({ profiles: [], applications: [] });
  });
});
