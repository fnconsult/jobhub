import { AiProviderError, createAiLayer } from "@jobhub/ai";
import { createFakeProvider, createMemoryUsageLog, type FakeProvider } from "@jobhub/ai/testing";
import type { MasterCvContent, ProvenanceEvent } from "@jobhub/shared";
import type { Pool } from "pg";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createApplications, migrateApplications } from "../applications";
import { candidateIdentityOf } from "../candidate-identity";
import { connectionString, signInWithMagicLink, startTestAuth, type TestAuth } from "../auth/test-support";
import { consumptionOf } from "../consumption";
import { createJobOffers, migrateJobOffers, type JobOffers } from "../job-offers";
import { createProfiles, migrateProfiles, type Profiles } from "../profiles";
import type { EnrichedContact } from "../enriched-contacts";
import { servedTasks, taskAgent } from "../task-playbooks/test-support";
import { createTailoredDocuments, migrateTailoredDocuments, type CompanyDossierSource, type EnrichedContactSource, type TailoredDocuments } from "./index";
import { paragraphsNotIn } from "./language";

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

const FRENCH_OFFER = {
  source: { url: "https://www.apec.fr/offre/1" },
  title: "DAF H/F",
  content: "Nous recherchons un DAF pour un groupe industriel. Vous avez 15 ans d'expérience dans la finance et vous pilotez la consolidation.",
  employer: "Acme Industrie",
  location: "Lyon",
};
const ENGLISH_OFFER = {
  source: { url: "https://jobs.example.com/cfo" },
  title: "Chief Financial Officer",
  content: "We are looking for a CFO who will lead our finance team. You have 15 years of experience and you are fluent in French.",
  employer: "Globex Ltd",
};

/** What the fake AI Coach writes: a letter for a plain prompt, a JSON outreach message when asked for one. */
function writer(input: { system?: string }): string {
  if (input.system?.includes('"subject"')) return '```json\n{"subject": "Candidature DAF", "text": "Bonjour, je me permets de vous contacter."}\n```';
  return "Madame, Monsieur,\n\nVotre offre a retenu toute mon attention.";
}

describe.skipIf(!connectionString)("Cover Letter and Outreach Message drafts (needs Postgres: DATABASE_URL)", () => {
  let testAuth: TestAuth;
  let profiles: Profiles;
  let jobOffers: JobOffers;
  let provider: FakeProvider;
  let dossiers: Map<string, Awaited<ReturnType<CompanyDossierSource["get"]>>>;
  let documents: TailoredDocuments;
  let enriched: Map<string, EnrichedContact>;
  let candidateId: string;
  let otherCandidateId: string;
  let applicationId: string;

  async function signIn(email: string) {
    const cookie = await signInWithMagicLink(testAuth, email);
    return (await (await testAuth.request("/api/auth/get-session", { cookie })).json()).user.id as string;
  }

  async function saveApplication(offer: Parameters<JobOffers["capture"]>[0], owner = candidateId) {
    const profile = await profiles.create(owner, { masterCv, searchCriteria: { targetRole: "DAF", locations: ["Lyon"] } });
    const captured = await jobOffers.capture(offer);
    if (!profile.ok || !captured.ok) throw new Error("fixture refused");
    const applications = createApplications(testAuth.auth.options.database as Pool, { jobOffers, profiles });
    const saved = await applications.save(owner, { jobOfferId: captured.jobOffer.id, profileId: profile.profile.id });
    if (!saved.ok) throw new Error("fixture Application refused");
    return saved.application.id;
  }

  /** The system prompt and the prompt of the last call made to the AI layer. */
  function lastCall() {
    const call = provider.calls.at(-1)!;
    return { system: call.system ?? "", prompt: call.messages.map((message) => message.content).join("\n") };
  }

  beforeEach(async () => {
    testAuth = await startTestAuth();
    const database = testAuth.auth.options.database as Pool;
    await migrateProfiles(database);
    await migrateJobOffers(database);
    await migrateApplications(database);
    await migrateTailoredDocuments(database);
    profiles = createProfiles(database);
    jobOffers = createJobOffers(database);
    provider = createFakeProvider({ id: "mistral", reply: writer });
    const ai = createAiLayer({ providers: [provider], routes: { writing: "mistral" }, usage: createMemoryUsageLog() });
    dossiers = new Map();
    const companyDossiers: CompanyDossierSource = { get: async (owner, id) => (owner === candidateId ? (dossiers.get(id) ?? null) : null) };
    const applications = createApplications(database, { jobOffers, profiles });
    enriched = new Map();
    const enrichedContacts: EnrichedContactSource = { contact: async (owner, id, contactId) => (owner === candidateId && id === applicationId ? (enriched.get(contactId) ?? null) : null) };
    documents = createTailoredDocuments(database, { applications, profiles, ai, companyDossiers, enrichedContacts });
    candidateId = await signIn("marie.dupont@example.fr");
    otherCandidateId = await signIn("paul.martin@example.fr");
    applicationId = await saveApplication(FRENCH_OFFER);
  }, 60_000); // A throwaway database each time: slow when the machine is busy.
  afterEach(async () => {
    await testAuth.stop();
  }, 60_000);

  it("an Application has no drafts until the AI Coach writes them", async () => {
    expect(await documents.get(candidateId, applicationId)).toEqual({ documentLanguage: "fr", coverLetter: null, outreachMessage: null });
  });

  it("the AI Coach drafts a Cover Letter from the Profile's Master CV and the Job Offer, stored on the Application", async () => {
    const result = await documents.draft(candidateId, applicationId, { document: "cover_letter" });

    expect(result).toMatchObject({
      ok: true,
      drafts: { coverLetter: { text: "Madame, Monsieur,\n\nVotre offre a retenu toute mon attention.", language: "fr" }, outreachMessage: null },
    });
    expect(provider.calls).toHaveLength(1);
    const { prompt } = lastCall();
    expect(prompt).toContain("Consolidation IFRS.");
    expect(prompt).toContain("DAF H/F");
    expect((await documents.get(candidateId, applicationId))?.coverLetter?.text).toBe("Madame, Monsieur,\n\nVotre offre a retenu toute mon attention.");
  });

  it("a Cover Letter is drafted as its body only, in plain text: no Markdown, placeholders, sender block, date or signature (#162)", async () => {
    provider = createFakeProvider({
      id: "mistral",
      reply:
        "**Marie Dupont**\n[Adresse]\n[Code postal, Ville]\n[Email] | [Téléphone]\n\nLyon, le [Date]\n\n**Objet : Candidature au poste de DAF**\n\n" +
        "Madame, Monsieur,\n\nDirectrice financière, j'ai piloté la **consolidation IFRS**.\n\nJe vous prie d'agréer mes salutations distinguées.\n\n**Marie Dupont**",
    });
    const ai = createAiLayer({ providers: [provider], routes: { writing: "mistral" }, usage: createMemoryUsageLog() });
    const database = testAuth.auth.options.database as Pool;
    documents = createTailoredDocuments(database, { applications: createApplications(database, { jobOffers, profiles }), profiles, ai });

    const result = await documents.draft(candidateId, applicationId, { document: "cover_letter" });

    const text = "Madame, Monsieur,\n\nDirectrice financière, j'ai piloté la consolidation IFRS.\n\nJe vous prie d'agréer mes salutations distinguées.";
    expect(result).toMatchObject({ ok: true, drafts: { coverLetter: { text } } });
    expect((await documents.get(candidateId, applicationId))?.coverLetter?.text).toBe(text);
    const { system } = lastCall();
    expect(system).toContain("texte brut, sans Markdown");
    expect(system).toContain("ni crochets à compléter");
    expect(system).toContain("de la formule d'appel à la formule de politesse");
  });

  it("declares the Master CV as the Candidate's identity, so drafts go to Mistral under EU AI consent (ADR-0007)", async () => {
    const database = testAuth.auth.options.database as Pool;
    const claude = createFakeProvider({ id: "anthropic", reply: writer });
    const mistral = createFakeProvider({ id: "mistral", reply: writer });
    const warn = vi.fn();
    const ai = createAiLayer({ providers: [claude, mistral], routes: { writing: "anthropic" }, euAiConsent: async (id) => id === candidateId, warn, usage: createMemoryUsageLog() });
    const consenting = createTailoredDocuments(database, { applications: createApplications(database, { jobOffers, profiles }), profiles, ai });

    await consenting.draft(candidateId, applicationId, { document: "cover_letter" });

    expect(mistral.calls).toHaveLength(1);
    expect(claude.calls).toHaveLength(0);
    // Declared, so never an undeclared identity; redacted like every call.
    expect(warn.mock.calls.map(([message]) => message)).toEqual(["Identity redacted before the AI call"]);
  });

  it("a Cover Letter still signs with the first and last name, put back after Redaction left only the Preferred Name in the call (#921)", async () => {
    const database = testAuth.auth.options.database as Pool;
    await database.query(`UPDATE candidate SET name = 'Marie Dupont', given_name = 'Marie', family_name = 'Dupont', preferred_name = 'Mimi' WHERE id = $1`, [candidateId]);
    const signing = createFakeProvider({
      id: "mistral",
      reply: "Madame, Monsieur,\n\nDirectrice financière, [NOM] met quinze ans de consolidation à votre service.\n\nJe vous prie d'agréer mes salutations distinguées.\n\n[NOM]",
    });
    const ai = createAiLayer({ providers: [signing], routes: { writing: "mistral" }, usage: createMemoryUsageLog(), identityOf: candidateIdentityOf(database), warn: () => {} });
    const redacted = createTailoredDocuments(database, { applications: createApplications(database, { jobOffers, profiles }), profiles, ai });

    const result = await redacted.draft(candidateId, applicationId, { document: "cover_letter" });

    const sent = JSON.stringify(signing.calls);
    expect(sent).not.toMatch(/Marie|Dupont/);
    expect(sent).toContain("[NOM]");
    // The name put back; the signature line is the export's, from the Master CV (#162).
    expect(result).toMatchObject({
      ok: true,
      drafts: { coverLetter: { text: "Madame, Monsieur,\n\nDirectrice financière, Marie Dupont met quinze ans de consolidation à votre service.\n\nJe vous prie d'agréer mes salutations distinguées." } },
    });
  });

  it("are asked for with the cover-letter and outreach-message task Playbooks' sections, then who may be named and the format, on their Playbook Agent (ADR-0026)", async () => {
    const database = testAuth.auth.options.database as Pool;
    const claude = createFakeProvider({ id: "anthropic", reply: writer });
    const ai = createAiLayer({ providers: [provider, claude], routes: { writing: "mistral" }, usage: createMemoryUsageLog() });
    const taskPlaybooks = servedTasks({
      "cover-letter": { content: "## fr\n\nÉcris une lettre.\n\n## en\n\nWrite a letter.", agent: taskAgent("anthropic", null, "medium") },
      "outreach-message": { content: "## fr email\n\nUn e-mail.\n\n## fr inmail\n\nUn InMail.\n\n## en email\n\nAn email.\n\n## en inmail\n\nAn InMail." },
    });
    const served = createTailoredDocuments(database, { applications: createApplications(database, { jobOffers, profiles }), profiles, ai, taskPlaybooks });

    await served.draft(candidateId, applicationId, { document: "cover_letter" });
    await served.draft(candidateId, applicationId, { document: "outreach_message", channel: "inmail" });

    expect(claude.calls).toHaveLength(1);
    expect(claude.calls[0]).toMatchObject({ effort: "medium" });
    expect(claude.calls[0]!.system).toMatch(/^Écris une lettre\.\n- Ne nomme aucune personne de l'entreprise\.\n- Écris toute la lettre en français.+\nUne page au plus\./);
    // No Playbook Agent served for the Outreach Message: the task's configured route.
    expect(provider.calls.at(-1)!.system).toMatch(/^Un InMail\.\n- Ne nomme aucune personne de l'entreprise\.\n- Écris tout le message en français.+\nRéponds uniquement avec un objet JSON/);
  });

  it("a served Playbook Agent does not change where a consenting Candidate's identity goes: Mistral (ADR-0007)", async () => {
    const database = testAuth.auth.options.database as Pool;
    const claude = createFakeProvider({ id: "anthropic", reply: writer });
    const mistral = createFakeProvider({ id: "mistral", reply: writer });
    const ai = createAiLayer({ providers: [claude, mistral], routes: { writing: "anthropic" }, euAiConsent: async (id) => id === candidateId, usage: createMemoryUsageLog() });
    const taskPlaybooks = servedTasks({ "cover-letter": { content: "## fr\n\nÉcris.\n\n## en\n\nWrite.", agent: taskAgent("anthropic") } });
    const consenting = createTailoredDocuments(database, { applications: createApplications(database, { jobOffers, profiles }), profiles, ai, taskPlaybooks });

    await consenting.draft(candidateId, applicationId, { document: "cover_letter" });

    expect(mistral.calls).toHaveLength(1);
    expect(claude.calls).toHaveLength(0);
  });

  it("drafts are written in the Job Offer's language by default", async () => {
    const english = await saveApplication(ENGLISH_OFFER);

    const result = await documents.draft(candidateId, english, { document: "cover_letter" });

    expect(result).toMatchObject({ ok: true, drafts: { documentLanguage: "en", coverLetter: { language: "en" } } });
    expect(lastCall().system).toContain("in English");
  });

  it("the Candidate can choose another Document Language, which the Application keeps for its next drafts", async () => {
    await documents.draft(candidateId, applicationId, { document: "cover_letter", language: "en" });
    expect(lastCall().system).toContain("in English");

    const result = await documents.draft(candidateId, applicationId, { document: "cover_letter" });

    expect(result).toMatchObject({ ok: true, drafts: { documentLanguage: "en", coverLetter: { language: "en" } } });
    expect(lastCall().system).toContain("in English");
  });

  describe("from a French Master CV, a document asked in English comes back wholly in English", () => {
    /** The AI Coach's drafts in turn, then `writer`'s. */
    let drafts: string[];
    beforeEach(() => {
      drafts = [];
      provider = createFakeProvider({ id: "mistral", reply: (input) => drafts.shift() ?? writer(input) });
      const database = testAuth.auth.options.database as Pool;
      const ai = createAiLayer({ providers: [provider], routes: { writing: "mistral" }, usage: createMemoryUsageLog() });
      documents = createTailoredDocuments(database, { applications: createApplications(database, { jobOffers, profiles }), profiles, ai });
    });

    it("the AI Coach is told to write all of it in English, translating what the Master CV says in French", async () => {
      await documents.draft(candidateId, applicationId, { document: "cover_letter", language: "en" });
      expect(lastCall().system).toContain("- Write the whole letter in English");
      await documents.draft(candidateId, applicationId, { document: "outreach_message", language: "en" });
      expect(lastCall().system).toContain("- Write the whole message in English");
    });

    it("a Cover Letter left partly in French is asked for once more, those passages named, and the English one kept", async () => {
      drafts = [
        "Dear Hiring Manager,\n\nI am applying for the Chief Financial Officer role at Acme Industrie.\n\nJ'ai piloté la consolidation IFRS du Groupe Seb pendant vingt ans.\n\nYours faithfully,",
        "Dear Hiring Manager,\n\nI am applying for the Chief Financial Officer role at Acme Industrie.\n\nI led the IFRS consolidation of Groupe Seb for twenty years.\n\nYours faithfully,",
      ];

      const result = await documents.draft(candidateId, applicationId, { document: "cover_letter", language: "en" });

      expect(provider.calls).toHaveLength(2);
      expect(lastCall().prompt).toContain("J'ai piloté la consolidation IFRS du Groupe Seb pendant vingt ans.");
      expect(result).toMatchObject({ ok: true, drafts: { coverLetter: { language: "en", text: expect.stringContaining("I led the IFRS consolidation of Groupe Seb") } } });
      if (!result.ok) throw new Error("no draft");
      expect(paragraphsNotIn(result.drafts.coverLetter!.text, "en")).toEqual([]);
    });

    it("an Outreach Message whose subject or text is left in French is asked for once more", async () => {
      drafts = [
        '{"subject": "Candidature au poste de DAF", "text": "Hello,\\n\\nI am writing about the Chief Financial Officer role.\\n\\nJe serais ravie d\'en discuter avec vous."}',
        '{"subject": "Chief Financial Officer role", "text": "Hello,\\n\\nI am writing about the Chief Financial Officer role.\\n\\nI would be glad to discuss it with you."}',
      ];

      const result = await documents.draft(candidateId, applicationId, { document: "outreach_message", language: "en" });

      expect(provider.calls).toHaveLength(2);
      expect(result).toMatchObject({ ok: true, drafts: { outreachMessage: { language: "en", subject: "Chief Financial Officer role", text: expect.stringContaining("I would be glad") } } });
    });

    it("a draft wholly in the Document Language is not asked for again", async () => {
      drafts = ["Dear Hiring Manager,\n\nI led the IFRS consolidation of Groupe Seb for twenty years, as Directrice financière.\n\nYours faithfully,"];

      await documents.draft(candidateId, applicationId, { document: "cover_letter", language: "en" });

      expect(provider.calls).toHaveLength(1);
    });
  });

  it("the AI Coach drafts an Outreach Message as an email by default, with its subject, stored on the Application", async () => {
    const result = await documents.draft(candidateId, applicationId, { document: "outreach_message" });

    expect(result).toMatchObject({
      ok: true,
      drafts: { outreachMessage: { channel: "email", subject: "Candidature DAF", text: "Bonjour, je me permets de vous contacter.", language: "fr" } },
    });
    expect((await documents.get(candidateId, applicationId))?.outreachMessage).toMatchObject({ channel: "email", subject: "Candidature DAF" });
  });

  it("an Outreach Message can be drafted as a LinkedIn InMail, kept short", async () => {
    const result = await documents.draft(candidateId, applicationId, { document: "outreach_message", channel: "inmail" });

    expect(result).toMatchObject({ ok: true, drafts: { outreachMessage: { channel: "inmail" } } });
    expect(lastCall().system).toContain("InMail");
  });

  it("a reply the AI Coach did not shape as asked still gives an Outreach Message, with no subject", async () => {
    provider = createFakeProvider({ id: "mistral", reply: "Bonjour, je me permets de vous écrire." });
    const ai = createAiLayer({ providers: [provider], routes: { writing: "mistral" }, usage: createMemoryUsageLog() });
    const database = testAuth.auth.options.database as Pool;
    documents = createTailoredDocuments(database, { applications: createApplications(database, { jobOffers, profiles }), profiles, ai });

    const result = await documents.draft(candidateId, applicationId, { document: "outreach_message" });

    expect(result).toMatchObject({ ok: true, drafts: { outreachMessage: { subject: "", text: "Bonjour, je me permets de vous écrire." } } });
  });

  it("drafts draw on the Company Dossier and address the Outreach Message to its Suggested Contact Roles when one is built", async () => {
    dossiers.set(applicationId, {
      status: "built",
      dossier: {
        employer: "Acme Industrie",
        source: "french_register",
        reliability: "official",
        siren: "552100554",
        name: "ACME INDUSTRIE",
        activity: "Fabrication de machines agricoles",
        headcount: { min: 250, max: 499 },
        financials: [],
        executiveRoles: ["Président"],
        builtAt: new Date("2026-10-01T10:00:00Z"),
        suggestedContactRoles: ["hr_director", "hiring_manager"],
        news: [],
        newsSearched: true,
      },
    });

    const letter = await documents.draft(candidateId, applicationId, { document: "cover_letter" });
    expect(lastCall().prompt).toContain("Fabrication de machines agricoles");

    const message = await documents.draft(candidateId, applicationId, { document: "outreach_message" });
    expect(lastCall().prompt).toContain("Fabrication de machines agricoles");
    expect(lastCall().prompt).toContain("Directeur ou directrice des ressources humaines");
    expect(letter.ok && message.ok).toBe(true);
    expect(message).toMatchObject({
      ok: true,
      drafts: { outreachMessage: { contactRoles: ["Directeur ou directrice des ressources humaines", "Responsable du poste à pourvoir"] } },
    });
  });

  it("an Outreach Message can be addressed to an Enriched Contact the Candidate picked, named in the draft", async () => {
    const claire: EnrichedContact = {
      id: "6f1c1d0e-8a51-4f7e-9d43-0d6a2c1f9b10",
      name: "Claire Martin",
      jobTitle: "DRH",
      emails: ["claire.martin@acme-industrie.fr"],
      phones: [],
      reachedAt: new Date(),
      outdated: false,
      note: null,
      source: { provider: "apollo", providerPersonId: "p-claire", foundAt: new Date(), retrievedAt: new Date() },
    };
    enriched.set(claire.id, claire);

    const result = await documents.draft(candidateId, applicationId, { document: "outreach_message", contactId: claire.id });

    expect(result).toMatchObject({
      ok: true,
      drafts: { outreachMessage: { contact: { id: claire.id, name: "Claire Martin", jobTitle: "DRH", email: "claire.martin@acme-industrie.fr" } } },
    });
    const { system, prompt } = lastCall();
    expect(prompt).toContain("Claire Martin");
    expect(prompt).toContain("DRH");
    expect(system).not.toContain("Ne nomme aucune personne de l'entreprise.");
    // The provider's data stays out of the prompt: only who the message is for.
    expect(prompt).not.toContain("claire.martin@acme-industrie.fr");
    expect(prompt).not.toContain("apollo");
    expect((await documents.get(candidateId, applicationId))?.outreachMessage?.contact).toMatchObject({ name: "Claire Martin" });
  });

  it("an Outreach Message cannot be addressed to someone who is not one of the Application's Enriched Contacts", async () => {
    expect(await documents.draft(candidateId, applicationId, { document: "outreach_message", contactId: "6f1c1d0e-8a51-4f7e-9d43-0d6a2c1f9b10" })).toEqual({ ok: false, error: "not_found" });
    expect(provider.calls).toHaveLength(0);
  });

  it("an Outreach Message drafted without a contact is addressed to no one in particular", async () => {
    const result = await documents.draft(candidateId, applicationId, { document: "outreach_message" });
    expect(result).toMatchObject({ ok: true, drafts: { outreachMessage: { contact: null } } });
  });

  it("without a built Company Dossier, drafts are written from the Master CV and the Job Offer alone", async () => {
    dossiers.set(applicationId, { status: "awaiting_confirmation", presumedEmployer: "Acme Industrie" });

    const result = await documents.draft(candidateId, applicationId, { document: "outreach_message" });

    expect(lastCall().prompt).not.toContain("Dossier");
    expect(result).toMatchObject({ ok: true, drafts: { outreachMessage: { contactRoles: [] } } });
  });

  it("the Candidate edits a draft; the edit is kept on the Application", async () => {
    await documents.draft(candidateId, applicationId, { document: "outreach_message" });

    const result = await documents.edit(candidateId, applicationId, { document: "outreach_message", subject: "Ma candidature", text: "  Bonjour Madame,\n\nJe vous écris.  " });

    expect(result).toMatchObject({ ok: true, drafts: { outreachMessage: { subject: "Ma candidature", text: "Bonjour Madame,\n\nJe vous écris.", channel: "email" } } });
    expect((await documents.get(candidateId, applicationId))?.outreachMessage?.text).toBe("Bonjour Madame,\n\nJe vous écris.");
  });

  it("a draft cannot be edited to nothing, nor before the AI Coach has written it", async () => {
    expect(await documents.edit(candidateId, applicationId, { document: "cover_letter", text: "Ma lettre" })).toEqual({ ok: false, error: "not_found" });
    await documents.draft(candidateId, applicationId, { document: "cover_letter" });

    expect(await documents.edit(candidateId, applicationId, { document: "cover_letter", text: "   " })).toEqual({
      ok: false,
      errors: [{ field: "text", code: "required" }],
    });
  });

  describe("a draft's text reworked from a Coach proposal (ADR-0109)", () => {
    const origin = { origin: "coach_proposal" as const, cardId: "11111111-1111-4111-8111-111111111111", appliedAt: new Date("2026-11-18T13:50:00Z") };
    const versionOf = async () => (await documents.get(candidateId, applicationId))!.outreachMessage!.updatedAt.toISOString();

    it("takes the new text and subject from the version seen and keeps the Origin; the Candidate's edit drops it; « Annuler » puts the text back", async () => {
      await documents.draft(candidateId, applicationId, { document: "outreach_message" });
      const before = (await documents.get(candidateId, applicationId))!.outreachMessage!;

      const reworked = await documents.rework(candidateId, applicationId, { document: "outreach_message", text: "Bonjour, plus court.", subject: "Court" }, { version: before.updatedAt.toISOString(), origin });

      expect(reworked.ok).toBe(true);
      const after = (await documents.get(candidateId, applicationId))!.outreachMessage!;
      expect(after).toMatchObject({ text: "Bonjour, plus court.", subject: "Court", origin: { origin: "coach_proposal", cardId: origin.cardId } });

      expect(await documents.unrework(candidateId, applicationId, (reworked as { undo: unknown }).undo)).toEqual({ ok: true });
      expect((await documents.get(candidateId, applicationId))!.outreachMessage).toMatchObject({ text: before.text, subject: before.subject, origin: null });

      await documents.rework(candidateId, applicationId, { document: "outreach_message", text: "Encore." }, { version: await versionOf(), origin });
      await documents.edit(candidateId, applicationId, { document: "outreach_message", text: "Ma version." });
      expect((await documents.get(candidateId, applicationId))!.outreachMessage!.origin).toBeNull();
    });

    it("refuses a version no longer the draft's, « Annuler » once edited since, no draft and someone else's", async () => {
      await documents.draft(candidateId, applicationId, { document: "cover_letter" });
      const version = (await documents.get(candidateId, applicationId))!.coverLetter!.updatedAt.toISOString();

      expect(await documents.rework(candidateId, applicationId, { document: "cover_letter", text: "Court." }, { version: "2020-01-01T00:00:00.000Z", origin })).toEqual({ ok: false, error: "conflict" });
      expect(await documents.rework(candidateId, applicationId, { document: "outreach_message", text: "Court." }, { version, origin })).toEqual({ ok: false, error: "not_found" });
      expect(await documents.rework(otherCandidateId, applicationId, { document: "cover_letter", text: "Piraté." }, { version, origin })).toEqual({ ok: false, error: "not_found" });

      const reworked = await documents.rework(candidateId, applicationId, { document: "cover_letter", text: "Court." }, { version, origin });
      await documents.edit(candidateId, applicationId, { document: "cover_letter", text: "Ma version." });
      expect(await documents.unrework(candidateId, applicationId, (reworked as { undo: unknown }).undo)).toEqual({ ok: false, error: "conflict" });
    });
  });

  it("drafting again replaces the stored draft, edits included", async () => {
    await documents.draft(candidateId, applicationId, { document: "cover_letter" });
    await documents.edit(candidateId, applicationId, { document: "cover_letter", text: "Ma version" });

    const result = await documents.draft(candidateId, applicationId, { document: "cover_letter" });

    expect(result).toMatchObject({ ok: true, drafts: { coverLetter: { text: "Madame, Monsieur,\n\nVotre offre a retenu toute mon attention." } } });
  });

  it("another Candidate's Application has no drafts to read, write or edit", async () => {
    await documents.draft(candidateId, applicationId, { document: "cover_letter" });

    expect(await documents.get(otherCandidateId, applicationId)).toBeNull();
    expect(await documents.draft(otherCandidateId, applicationId, { document: "cover_letter" })).toEqual({ ok: false, error: "not_found" });
    expect(await documents.edit(otherCandidateId, applicationId, { document: "cover_letter", text: "Piraté" })).toEqual({ ok: false, error: "not_found" });
    expect(provider.calls).toHaveLength(1);
    expect((await documents.get(candidateId, applicationId))?.coverLetter?.text).toContain("Votre offre");
  });

  it("when the AI Coach cannot write, nothing is changed and the Candidate can try again later", async () => {
    await documents.draft(candidateId, applicationId, { document: "cover_letter" });
    await documents.edit(candidateId, applicationId, { document: "cover_letter", text: "Ma version" });
    provider.generate = async () => {
      throw new AiProviderError("mistral", "upstream timed out for Marie Dupont", 504);
    };

    // Why, as its Failure Reason (#367): never the provider's words.
    expect(await documents.draft(candidateId, applicationId, { document: "cover_letter", language: "en" })).toEqual({ ok: false, error: "unavailable", reason: "provider_unavailable" });
    expect(await documents.get(candidateId, applicationId)).toMatchObject({ documentLanguage: "fr", coverLetter: { text: "Ma version" } });
  });

  it("each draft saved with its Provenance counts one document in Consumption (#799); an edit, an outage or someone else's count nothing", async () => {
    const database = testAuth.auth.options.database as Pool;
    await documents.draft(candidateId, applicationId, { document: "cover_letter" });
    await documents.draft(candidateId, applicationId, { document: "outreach_message" });
    await documents.edit(candidateId, applicationId, { document: "cover_letter", text: "Ma version" });
    await documents.draft(otherCandidateId, applicationId, { document: "cover_letter" });
    provider.generate = async () => {
      throw new AiProviderError("mistral", "upstream timed out", 504);
    };
    await documents.draft(candidateId, applicationId, { document: "cover_letter" });

    expect(await consumptionOf(database, candidateId)).toEqual([{ day: expect.any(String), tool: "tailoredDocument", count: 2 }]);
    expect(await consumptionOf(database, otherCandidateId)).toEqual([]);
  });

  it("an empty draft is no draft: unavailable, its reply unreadable (#367)", async () => {
    provider.generate = async (input) => ({ text: "   ", model: input.model ?? "fake-mistral", usage: { inputTokens: 1, outputTokens: 1 } });

    expect(await documents.draft(candidateId, applicationId, { document: "outreach_message" })).toEqual({ ok: false, error: "unavailable", reason: "invalid_reply" });
  });

  it("a Cover Letter keeps its Provenance (#334): the model that wrote it, its tokens and time, the Job Offer's page and the Master CV", async () => {
    const result = await documents.draft(candidateId, applicationId, { document: "cover_letter" });

    const provenance = result.ok ? result.drafts.coverLetter?.provenance : undefined;
    expect(provenance).toMatchObject({
      v: 1,
      steps: [{ kind: "ai", activity: "write", task: "writing", provider: "mistral", model: "fake-mistral", tokens: { input: 10, output: 5 }, outcome: "ok", count: 1 }],
      sites: [
        { kind: "web", domain: "apec.fr", links: ["https://www.apec.fr/offre/1"] },
        { kind: "candidate", links: [expect.stringMatching(/^\/profils\/[^/]+\/cv$/)] },
      ],
    });
    expect(provenance?.wallMs).toEqual(expect.any(Number));
    expect((await documents.get(candidateId, applicationId))?.coverLetter?.provenance).toEqual(provenance);
  });

  it("each step of a drafting is told as it starts and ends (#334): writing, then its model, tokens and time", async () => {
    const events: ProvenanceEvent[] = [];

    await documents.draft(candidateId, applicationId, { document: "outreach_message" }, { onEvent: (event) => events.push(event) });

    expect(events).toEqual([
      { type: "step_started", id: 1, step: expect.objectContaining({ kind: "ai", activity: "write", task: "writing" }) },
      { type: "step_ended", id: 1, step: expect.objectContaining({ activity: "write", model: "fake-mistral", tokens: { input: 10, output: 5 }, outcome: "ok" }) },
    ]);
  });

  it("stopped mid-writing (#334): the AI call is aborted and recorded stopped, the half-written draft discarded, the stored one kept", async () => {
    await documents.draft(candidateId, applicationId, { document: "cover_letter" });
    const database = testAuth.auth.options.database as Pool;
    const pending = createFakeProvider({ id: "mistral", pending: true });
    const usage = createMemoryUsageLog();
    const ai = createAiLayer({ providers: [pending], routes: { writing: "mistral" }, usage });
    const stoppable = createTailoredDocuments(database, { applications: createApplications(database, { jobOffers, profiles }), profiles, ai });
    const stop = new AbortController();
    const events: ProvenanceEvent[] = [];

    const drafting = stoppable.draft(candidateId, applicationId, { document: "cover_letter", language: "en" }, { signal: stop.signal, onEvent: (event) => events.push(event) });
    await vi.waitFor(() => expect(pending.calls).toHaveLength(1));
    stop.abort();

    expect(await drafting).toEqual({ ok: false, error: "stopped" });
    expect(pending.calls[0]!.signal?.aborted).toBe(true);
    await vi.waitFor(() => expect(usage.entries).toEqual([expect.objectContaining({ task: "writing", outcome: "failed", reason: "stopped" })]));
    expect(events.at(-1)).toMatchObject({ type: "step_ended", step: { task: "writing", outcome: "stopped" } });
    expect(await documents.get(candidateId, applicationId)).toMatchObject({ documentLanguage: "fr", coverLetter: { text: expect.stringContaining("Votre offre"), language: "fr" } });
  });

  it("stopped before any draft was kept (#334): no Tailored Document is stored", async () => {
    const database = testAuth.auth.options.database as Pool;
    const pending = createFakeProvider({ id: "mistral", pending: true });
    const ai = createAiLayer({ providers: [pending], routes: { writing: "mistral" }, usage: createMemoryUsageLog() });
    const stoppable = createTailoredDocuments(database, { applications: createApplications(database, { jobOffers, profiles }), profiles, ai });
    const stop = new AbortController();

    const drafting = stoppable.draft(candidateId, applicationId, { document: "outreach_message" }, { signal: stop.signal });
    await vi.waitFor(() => expect(pending.calls).toHaveLength(1));
    stop.abort();

    expect(await drafting).toEqual({ ok: false, error: "stopped" });
    const { rows } = await database.query(`SELECT 1 FROM tailored_document WHERE application_id = $1`, [applicationId]);
    expect(rows).toEqual([]);
    expect(await consumptionOf(database, candidateId)).toEqual([]);
  });

  it("an unknown document or channel is refused", async () => {
    expect(await documents.draft(candidateId, applicationId, { document: "cv" })).toEqual({ ok: false, errors: [{ field: "document", code: "invalid" }] });
    expect(await documents.draft(candidateId, applicationId, { document: "outreach_message", channel: "sms" })).toEqual({
      ok: false,
      errors: [{ field: "channel", code: "invalid" }],
    });
  });
});
