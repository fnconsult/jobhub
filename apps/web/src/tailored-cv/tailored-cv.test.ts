import { createAiLayer } from "@jobhub/ai";
import { createFakeProvider, createMemoryUsageLog, type FakeProvider } from "@jobhub/ai/testing";
import type { MasterCvContent, ProvenanceEvent } from "@jobhub/shared";
import type { Pool } from "pg";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createApplications, migrateApplications } from "../applications";
import { connectionString, signInWithMagicLink, startTestAuth, type TestAuth } from "../auth/test-support";
import { consumptionOf } from "../consumption";
import { createJobOffers, migrateJobOffers, type JobOffers } from "../job-offers";
import { createProfiles, migrateProfiles, type Profiles } from "../profiles";
import { servedTasks, taskAgent } from "../task-playbooks/test-support";
import { migrateTailoredDocuments } from "../tailored-documents";
import { createTailoredCvs, migrateTailoredCvs, type TailoredCvs } from "./index";
import { textsNotIn } from "./language";

const masterCv: MasterCvContent = {
  fullName: "Marie Dupont",
  headline: "Directrice financière",
  email: "marie.dupont@example.fr",
  phone: "06 12 34 56 78",
  location: "Lyon",
  summary: "Directrice financière depuis 2005, 12 filiales consolidées.",
  experience: [
    { title: "Directrice financière", employer: "Groupe Seb", location: "Lyon", period: "2005 – 2024", description: "Consolidation IFRS de 12 filiales." },
    { title: "Contrôleuse de gestion", employer: "Danone", location: "Paris", period: "1995 – 2005", description: "Budget et reporting mensuel." },
  ],
  education: [{ degree: "Master Finance", institution: "ESSEC", year: "1994" }],
  skills: ["Reporting", "IFRS", "SAP"],
  languages: [{ name: "Anglais", level: "courant" }],
};

const FRENCH_OFFER = {
  source: { url: "https://www.apec.fr/offre/daf" },
  title: "DAF H/F",
  content: "Nous recherchons un DAF pour un groupe industriel. Vous pilotez la consolidation IFRS et le reporting sous SAP et Power BI.",
  employer: "Acme Industrie",
  location: "Lyon",
  skills: ["IFRS", "SAP", "Power BI"],
};
const ENGLISH_OFFER = {
  source: { url: "https://jobs.example.com/cfo" },
  title: "Chief Financial Officer",
  content: "We are looking for a CFO who will lead our finance team. You have 15 years of experience with IFRS and SAP.",
  employer: "Globex Ltd",
  skills: ["IFRS", "SAP"],
};

/** What the fake AI Coach proposes: Master CV facts rephrased, reordered and cut, as a JSON object. */
const PROPOSAL = {
  headline: "Directrice administrative et financière",
  summary: "Directrice financière depuis 2005 : consolidation IFRS de 12 filiales sous SAP.",
  experience: [{ employer: "Groupe Seb", period: "2005 – 2024", title: "Directrice financière", description: "Pilotage de la consolidation IFRS de 12 filiales." }],
  education: [{ degree: "Master Finance", institution: "ESSEC", year: "1994" }],
  skills: ["IFRS", "SAP", "Reporting"],
  languages: [{ name: "Anglais", level: "courant" }],
  missing: [],
};

describe.skipIf(!connectionString)("Tailored CV with change review (needs Postgres: DATABASE_URL)", () => {
  let testAuth: TestAuth;
  let database: Pool;
  let profiles: Profiles;
  let jobOffers: JobOffers;
  let provider: FakeProvider;
  let reply: object | string;
  /** Replies given first, one per call, before `reply`. */
  let replies: (object | string)[];
  let usage: ReturnType<typeof createMemoryUsageLog>;
  let tailoredCvs: TailoredCvs;
  let candidateId: string;
  let applicationId: string;

  /** Every change of a proposal, accepted. */
  const allOf = (proposal: { changes: { id: string }[] }) => proposal.changes.map((change) => change.id);

  /** The last call asking the AI Coach for a Tailored CV, not for a translation of the Job Offer's words. */
  const coachCall = () => provider.calls.filter((call) => !call.system?.startsWith("Translate")).at(-1)!;

  async function signIn(email: string) {
    const cookie = await signInWithMagicLink(testAuth, email);
    return (await (await testAuth.request("/api/auth/get-session", { cookie })).json()).user.id as string;
  }

  async function saveApplication(offer: Parameters<JobOffers["capture"]>[0], owner = candidateId) {
    const profile = await profiles.create(owner, { masterCv, searchCriteria: { targetRole: "DAF", locations: ["Lyon"] } });
    const captured = await jobOffers.capture(offer);
    if (!profile.ok || !captured.ok) throw new Error("fixture refused");
    const applications = createApplications(database, { jobOffers, profiles });
    const saved = await applications.save(owner, { jobOfferId: captured.jobOffer.id, profileId: profile.profile.id });
    if (!saved.ok) throw new Error("fixture Application refused");
    return saved.application.id;
  }

  beforeEach(async () => {
    testAuth = await startTestAuth();
    database = testAuth.auth.options.database as Pool;
    await migrateProfiles(database);
    await migrateJobOffers(database);
    await migrateApplications(database);
    await migrateTailoredDocuments(database);
    await migrateTailoredCvs(database);
    profiles = createProfiles(database);
    jobOffers = createJobOffers(database);
    reply = PROPOSAL;
    replies = [];
    provider = createFakeProvider({
      id: "mistral",
      reply: () => {
        const next = replies.shift() ?? reply;
        return typeof next === "string" ? next : "```json\n" + JSON.stringify(next) + "\n```";
      },
    });
    usage = createMemoryUsageLog();
    const ai = createAiLayer({ providers: [provider], routes: { writing: "mistral" }, usage });
    tailoredCvs = createTailoredCvs(database, { applications: createApplications(database, { jobOffers, profiles }), profiles, ai });
    candidateId = await signIn("marie.dupont@example.fr");
    applicationId = await saveApplication(FRENCH_OFFER);
  }, 60_000); // A throwaway database each time: slow when the machine is busy.
  afterEach(async () => {
    await testAuth.stop();
  }, 60_000);

  it("is asked for with the tailored-cv task Playbook's version 1 word for word as before, then the Document Language and the reply's shape (ADR-0026)", async () => {
    await tailoredCvs.propose(candidateId, applicationId, {});

    expect(coachCall().system).toBe(`Tu es le coach Jobbbox. Tu adaptes le CV de référence d'un cadre expérimenté à l'offre ci-dessous, en français.
Règles :
- Tu peux seulement reformuler, réordonner, couper et mettre en avant ce que dit son CV de référence. N'ajoute jamais de compétence, d'expérience, de diplôme ou de chiffre.
- Garde l'employeur et la période de chaque poste tels quels, et l'"id" de chaque diplôme, langue et compétence que tu gardes.
- Dans "missing", liste les exigences de l'offre que son CV ne montre pas : le candidat dira s'il les a.
- Écris tout le CV en français : traduis chaque texte de son CV de référence écrit dans une autre langue (titre, résumé, intitulé, période, lieu et description de chaque poste, diplômes, compétences, langues et niveaux). Traduire n'est pas ajouter : ne change aucun fait ni aucun chiffre. Garde tels quels les noms propres (employeurs, écoles, produits) et l'"id" de chaque poste, diplôme, langue et compétence que tu gardes.
Réponds uniquement avec un objet JSON : {"headline": "", "summary": "", "experience": [{"id": "", "employer": "", "period": "", "location": "", "title": "", "description": ""}], "education": [{"id": "", "degree": "", "institution": "", "year": ""}], "skills": [{"id": "", "text": ""}], "languages": [{"id": "", "name": "", "level": ""}], "missing": [""]}.`);
  });

  it("is asked for with the served task Playbook's section for the Document Language, on its Playbook Agent (ADR-0026)", async () => {
    const claude = createFakeProvider({ id: "anthropic", reply: JSON.stringify(PROPOSAL) });
    const ai = createAiLayer({ providers: [provider, claude], routes: { writing: "mistral" }, usage });
    const taskPlaybooks = servedTasks({ "tailored-cv": { content: "## fr\n\nAdapte avec soin.\n\n## en\n\nAdapt with care.", agent: taskAgent("anthropic", null, "high") } });
    const served = createTailoredCvs(database, { applications: createApplications(database, { jobOffers, profiles }), profiles, ai, taskPlaybooks });

    expect(await served.propose(candidateId, applicationId, {})).toMatchObject({ ok: true });

    expect(provider.calls).toHaveLength(0);
    expect(claude.calls[0]!.system).toMatch(/^Adapte avec soin\.\n- Écris tout le CV en français : .+\nRéponds uniquement avec un objet JSON : \{"headline"/);
    expect(claude.calls[0]).toMatchObject({ effort: "high" });
    expect(usage.entries.at(-1)).toMatchObject({ task: "writing", provider: "anthropic" });
  });

  it("an Application has no Tailored CV until the AI Coach proposes one", async () => {
    expect(await tailoredCvs.get(candidateId, applicationId)).toMatchObject({ documentLanguage: "fr", proposal: null, saved: null });
  });

  it("the AI Coach proposes a Tailored CV from the Profile's Master CV and the Job Offer, not saved until the Candidate approves it", async () => {
    const result = await tailoredCvs.propose(candidateId, applicationId, {});

    expect(result).toMatchObject({
      ok: true,
      tailoredCv: {
        saved: null,
        proposal: {
          language: "fr",
          content: {
            ...masterCv,
            headline: PROPOSAL.headline,
            summary: PROPOSAL.summary,
            experience: [{ ...masterCv.experience[0], description: "Pilotage de la consolidation IFRS de 12 filiales." }],
            skills: ["IFRS", "SAP", "Reporting"],
          },
        },
      },
    });
    const prompt = coachCall().messages.map((message) => message.content).join("\n");
    expect(prompt).toContain("Consolidation IFRS de 12 filiales.");
    expect(prompt).toContain("DAF H/F");
    expect((await tailoredCvs.get(candidateId, applicationId))?.proposal?.content.headline).toBe(PROPOSAL.headline);
  });

  it("the AI Coach adapts the career without the Master CV's identity block, which the proposal keeps as it is (ADR-0007)", async () => {
    const result = await tailoredCvs.propose(candidateId, applicationId, {});

    const sent = [coachCall().system ?? "", ...coachCall().messages.map((message) => message.content)].join("\n");
    for (const identity of [masterCv.fullName, masterCv.email, masterCv.phone]) expect(sent).not.toContain(identity);
    expect(sent).toContain("Consolidation IFRS de 12 filiales.");
    expect(result).toMatchObject({
      ok: true,
      tailoredCv: { proposal: { content: { fullName: masterCv.fullName, email: masterCv.email, phone: masterCv.phone, location: masterCv.location } } },
    });
  });

  it("whatever the AI Coach invents is left out: jobs, diplomas, skills, figures and the Job Offer's keywords the Master CV does not have", async () => {
    reply = {
      ...PROPOSAL,
      fullName: "Marie Durand",
      headline: "DAF experte Power BI",
      summary: "Directrice financière depuis 2005, 20 filiales consolidées.",
      experience: [
        { employer: "Groupe Seb", period: "2005 – 2024", title: "DAF Groupe", description: "Consolidation IFRS de 12 filiales et tableaux de bord Power BI." },
        { employer: "Acme Industrie", period: "2024 – aujourd'hui", title: "DAF", description: "Direction financière." },
        { employer: "Danone", period: "1995 – 2005", title: "Contrôleuse de gestion", description: "Budget et reporting mensuel de 40 sites." },
      ],
      education: [{ degree: "MBA", institution: "INSEAD", year: "2010" }, ...PROPOSAL.education],
      skills: ["Power BI", "IFRS", "SAP", "Reporting"],
    };

    const result = await tailoredCvs.propose(candidateId, applicationId, {});

    expect(result).toMatchObject({
      ok: true,
      tailoredCv: {
        proposal: {
          content: {
            fullName: "Marie Dupont",
            headline: masterCv.headline,
            summary: masterCv.summary,
            experience: [
              { ...masterCv.experience[0], title: "DAF Groupe" },
              masterCv.experience[1],
            ],
            education: masterCv.education,
            skills: ["IFRS", "SAP", "Reporting"],
          },
        },
      },
    });
  });

  it("wording taken from the Job Offer's text that the Master CV lacks is kept, but flagged as an addition in the review (#68)", async () => {
    const offer = await saveApplication({
      ...FRENCH_OFFER,
      source: { url: "https://www.apec.fr/offre/daf-omnicanal" },
      content: `${FRENCH_OFFER.content} Vous accompagnez les clients dans l'adoption de solutions omnicanales et animez des revues stratégiques avec des interlocuteurs C-level.`,
    });
    const summary = "Directrice financière depuis 2005, solutions omnicanales et revues stratégiques avec des interlocuteurs C-level.";
    reply = { ...PROPOSAL, summary };

    const result = await tailoredCvs.propose(candidateId, offer, {});

    const proposal = result.ok ? result.tailoredCv.proposal! : null;
    expect(proposal?.content.summary).toBe(summary);
    const flagged = proposal?.changes.find((change) => change.section === "summary");
    expect(flagged).toMatchObject({ kind: "rephrased", tailored: summary });
    expect(flagged?.fromOffer).toEqual(expect.arrayContaining(["omnicanales", "revues", "stratégiques", "interlocuteurs", "level"]));
    expect(proposal?.offerWordingTranslated).toBe(false);
  });

  it("in another Document Language, the Job Offer's words are checked against the Master CV through a translation, and the Candidate is told so (#68)", async () => {
    const english = await saveApplication({
      ...ENGLISH_OFFER,
      source: { url: "https://jobs.example.com/cfo-omnichannel" },
      content: `${ENGLISH_OFFER.content} You drive omnichannel solutions and strategic reviews with C-level executives.`,
    });
    const summary = "Chief Financial Officer since 2005, omnichannel solutions with C-level executives.";
    replies = [{ ...PROPOSAL, headline: "Chief Financial Officer", summary }];
    // The AI Coach's translation of the Job Offer's words into the Master CV's language (French).
    reply = { chief: "directrice", financial: "financière", officer: "directrice", omnichannel: "omnicanal", solutions: "solutions", level: "niveau", executives: "dirigeants" };

    const result = await tailoredCvs.propose(candidateId, english, { language: "en" });

    const proposal = result.ok ? result.tailoredCv.proposal! : null;
    expect(proposal?.content.summary).toBe(summary);
    expect(proposal?.offerWordingTranslated).toBe(true);
    const fromOffer = proposal?.changes.find((change) => change.section === "summary")?.fromOffer ?? [];
    expect(fromOffer).toEqual(expect.arrayContaining(["omnichannel", "executives"]));
    expect(fromOffer).not.toContain("financial");
    expect(fromOffer).not.toContain("chief");
  });

  it("rephrasings that only reuse the Master CV's words are not flagged (#68)", async () => {
    const result = await tailoredCvs.propose(candidateId, applicationId, {});

    const changes = result.ok ? result.tailoredCv.proposal!.changes : [];
    expect(changes.filter((change) => change.kind === "rephrased").length).toBeGreaterThan(0);
    expect(changes.filter((change) => change.fromOffer)).toEqual([]);
  });

  it("the Job Offer's requirements the Master CV lacks become questions to the Candidate, added only if confirmed", async () => {
    reply = { ...PROPOSAL, missing: ["Management d'équipe", "consolidation IFRS"] };
    const proposed = await tailoredCvs.propose(candidateId, applicationId, {});
    expect(proposed).toMatchObject({
      ok: true,
      tailoredCv: {
        proposal: {
          questions: [
            { requirement: "Power BI", answer: null },
            { requirement: "Management d'équipe", answer: null },
          ],
          content: { skills: ["IFRS", "SAP", "Reporting"] },
        },
      },
    });

    await tailoredCvs.answer(candidateId, applicationId, { requirement: "Power BI", confirmed: true });
    const answered = await tailoredCvs.answer(candidateId, applicationId, { requirement: "Management d'équipe", confirmed: false });

    expect(answered).toMatchObject({
      ok: true,
      tailoredCv: {
        proposal: {
          questions: [
            { requirement: "Power BI", answer: "confirmed" },
            { requirement: "Management d'équipe", answer: "declined" },
          ],
          content: { skills: ["IFRS", "SAP", "Reporting", "Power BI"] },
        },
      },
    });
    const changedMind = await tailoredCvs.answer(candidateId, applicationId, { requirement: "Power BI", confirmed: false });
    expect(changedMind).toMatchObject({ ok: true, tailoredCv: { proposal: { content: { skills: ["IFRS", "SAP", "Reporting"] } } } });
    expect(await tailoredCvs.answer(candidateId, applicationId, { requirement: "Excel", confirmed: true })).toEqual({ ok: false, error: "not_found" });
  });

  it("the Candidate reviews each change against the Master CV: rephrased, reordered, cut or added once confirmed", async () => {
    await tailoredCvs.propose(candidateId, applicationId, {});
    const result = await tailoredCvs.answer(candidateId, applicationId, { requirement: "Power BI", confirmed: true });

    expect(result.ok && result.tailoredCv.proposal?.changes).toEqual([
      { id: "headline.rephrased", section: "headline", kind: "rephrased", master: "Directrice financière", tailored: "Directrice administrative et financière" },
      { id: "summary.rephrased", section: "summary", kind: "rephrased", master: masterCv.summary, tailored: PROPOSAL.summary },
      {
        id: "experience.rephrased.0",
        section: "experience",
        kind: "rephrased",
        item: "Directrice financière · Groupe Seb · 2005 – 2024",
        master: "Directrice financière\nConsolidation IFRS de 12 filiales.",
        tailored: "Directrice financière\nPilotage de la consolidation IFRS de 12 filiales.",
      },
      { id: "experience.cut.1", section: "experience", kind: "cut", item: "Contrôleuse de gestion · Danone · 1995 – 2005" },
      { id: "skills.reordered", section: "skills", kind: "reordered", master: "Reporting\nIFRS\nSAP", tailored: "IFRS\nSAP\nReporting" },
      { id: "skills.added.Power BI", section: "skills", kind: "added", item: "Power BI" },
    ]);
  });

  it("shows the Match Score of the Master CV against the Tailored CV's", async () => {
    const application = await createApplications(database, { jobOffers, profiles }).get(candidateId, applicationId);
    await tailoredCvs.propose(candidateId, applicationId, {});
    const unchanged = await tailoredCvs.get(candidateId, applicationId);
    expect(unchanged?.proposal?.matchScore).toEqual({ master: application!.matchScore.score, tailored: application!.matchScore.score });

    const result = await tailoredCvs.answer(candidateId, applicationId, { requirement: "Power BI", confirmed: true });

    if (!result.ok || !result.tailoredCv.proposal) throw new Error("no proposal");
    const { master, tailored } = result.tailoredCv.proposal.matchScore;
    expect(master).toBe(application!.matchScore.score);
    expect(tailored).toBeGreaterThan(master!);
  });

  it("is written in the Job Offer's language by default", async () => {
    const english = await saveApplication(ENGLISH_OFFER);

    const result = await tailoredCvs.propose(candidateId, english, {});

    expect(result).toMatchObject({ ok: true, tailoredCv: { documentLanguage: "en", proposal: { language: "en" } } });
    expect(coachCall().system).toContain("in English");
  });

  it("the Candidate can choose another Document Language, which the Application keeps for its next Tailored Documents", async () => {
    await tailoredCvs.propose(candidateId, applicationId, { language: "en" });
    expect(coachCall().system).toContain("in English");

    const result = await tailoredCvs.propose(candidateId, applicationId, {});

    expect(result).toMatchObject({ ok: true, tailoredCv: { documentLanguage: "en", proposal: { language: "en" } } });
    expect(coachCall().system).toContain("in English");
    expect(await tailoredCvs.propose(candidateId, applicationId, { language: "de" })).toMatchObject({ ok: false, errors: [{ field: "language" }] });
  });

  it("once reviewed, the Candidate saves the Tailored CV on the Application; proposing again leaves it until the next save", async () => {
    await tailoredCvs.propose(candidateId, applicationId, {});
    await tailoredCvs.answer(candidateId, applicationId, { requirement: "Power BI", confirmed: true });
    const reviewed = await tailoredCvs.get(candidateId, applicationId);

    const result = await tailoredCvs.save(candidateId, applicationId, { revision: reviewed!.proposal!.revision, accepted: allOf(reviewed!.proposal!) });

    expect(result).toMatchObject({
      ok: true,
      tailoredCv: {
        proposal: null,
        saved: { language: "fr", masterCvVersion: 1, content: reviewed!.proposal!.content, matchScore: reviewed!.proposal!.matchScore },
      },
    });
    reply = { ...PROPOSAL, headline: "Directrice financière groupe" };
    await tailoredCvs.propose(candidateId, applicationId, {});
    const state = await tailoredCvs.get(candidateId, applicationId);
    expect(state?.saved?.content).toEqual(reviewed!.proposal!.content);
    expect(state?.proposal?.content.headline).toBe("Directrice financière groupe");
  });

  it("only the changes the Candidate accepted are saved: a rejected one, or one taken from the Job Offer left unaccepted, keeps the Master CV's (ADR-0006)", async () => {
    const offer = await saveApplication({
      ...FRENCH_OFFER,
      source: { url: "https://www.apec.fr/offre/daf-managers" },
      content: `${FRENCH_OFFER.content} Expérience confirmée en management de managers.`,
    });
    reply = { ...PROPOSAL, summary: "Directrice financière depuis 2005, management de managers." };
    await tailoredCvs.propose(candidateId, offer, {});
    const answered = await tailoredCvs.answer(candidateId, offer, { requirement: "Power BI", confirmed: true });
    if (!answered.ok || !answered.tailoredCv.proposal) throw new Error("no proposal");
    const { revision, changes } = answered.tailoredCv.proposal;
    const flagged = changes.find((change) => change.section === "summary")!;
    expect(flagged.fromOffer).toEqual(["management", "managers"]);
    const accepted = changes.filter((change) => change.section === "headline" || change.kind === "added").map((change) => change.id);

    const result = await tailoredCvs.save(candidateId, offer, { revision, accepted });

    expect(result.ok && result.tailoredCv.saved?.content).toEqual({
      ...masterCv,
      headline: PROPOSAL.headline,
      skills: [...masterCv.skills, "Power BI"],
    });
  });

  it("there is nothing to save without a proposal, nor once the Master CV changed since it was proposed", async () => {
    expect(await tailoredCvs.save(candidateId, applicationId, { revision: "none", accepted: [] })).toEqual({ ok: false, error: "not_found" });
    const proposed = await tailoredCvs.propose(candidateId, applicationId, {});
    const revision = proposed.ok ? proposed.tailoredCv.proposal!.revision : "";
    const application = await createApplications(database, { jobOffers, profiles }).get(candidateId, applicationId);
    await profiles.saveMasterCv(candidateId, application!.profile.id, { basedOnVersion: 1, content: { ...masterCv, headline: "DAF" } });

    expect(await tailoredCvs.save(candidateId, applicationId, { revision, accepted: [] })).toEqual({ ok: false, error: "master_cv_changed" });
    expect((await tailoredCvs.get(candidateId, applicationId))?.saved).toBeNull();
  });

  it("each proposal saved with its Provenance counts one Tailored CV in Consumption (#799); the review's save, a refusal or someone else's count nothing", async () => {
    const counted = async () => (await consumptionOf(database, candidateId)).filter((row) => row.tool === "tailoredCv").reduce((sum, row) => sum + row.count, 0);
    await tailoredCvs.propose(candidateId, applicationId, {});
    expect(await counted()).toBe(1);
    const reviewed = await tailoredCvs.get(candidateId, applicationId);
    await tailoredCvs.save(candidateId, applicationId, { revision: reviewed!.proposal!.revision, accepted: allOf(reviewed!.proposal!) });
    await tailoredCvs.propose(await signIn("paul.martin@example.fr"), applicationId, {});
    reply = "Désolé, je ne peux pas.";
    await tailoredCvs.propose(candidateId, applicationId, {});

    expect(await counted()).toBe(1);
    expect(await consumptionOf(database, candidateId)).toEqual([{ day: expect.any(String), tool: "tailoredCv", count: 1 }]);
  });

  it("someone else's Application has no Tailored CV, and nothing changes when the AI Coach cannot write one", async () => {
    const otherCandidateId = await signIn("paul.martin@example.fr");
    expect(await tailoredCvs.get(otherCandidateId, applicationId)).toBeNull();
    expect(await tailoredCvs.propose(otherCandidateId, applicationId, {})).toEqual({ ok: false, error: "not_found" });
    expect(await tailoredCvs.save(otherCandidateId, applicationId, { revision: "none", accepted: [] })).toEqual({ ok: false, error: "not_found" });

    await tailoredCvs.propose(candidateId, applicationId, {});
    reply = "Désolé, je ne peux pas.";
    expect(await tailoredCvs.propose(candidateId, applicationId, { language: "en" })).toEqual({ ok: false, error: "unavailable", reason: "tailored_cv_refused" });
    expect(await tailoredCvs.get(candidateId, applicationId)).toMatchObject({ documentLanguage: "fr", proposal: { content: { headline: PROPOSAL.headline } } });
  });
  it("only the proposal the Candidate reviewed is saved: not one proposed or answered since, in another tab", async () => {
    const reviewed = await tailoredCvs.propose(candidateId, applicationId, {});
    if (!reviewed.ok || !reviewed.tailoredCv.proposal) throw new Error("no proposal");
    const { revision } = reviewed.tailoredCv.proposal;
    expect(await tailoredCvs.save(candidateId, applicationId, { accepted: [] })).toMatchObject({ ok: false, errors: [{ field: "revision" }] });
    expect(await tailoredCvs.save(candidateId, applicationId, { revision })).toMatchObject({ ok: false, errors: [{ field: "accepted" }] });

    reply = { ...PROPOSAL, headline: "Directrice financière groupe" };
    await tailoredCvs.propose(candidateId, applicationId, { language: "en" });
    expect(await tailoredCvs.save(candidateId, applicationId, { revision, accepted: [] })).toEqual({ ok: false, error: "proposal_changed" });

    const proposedAgain = (await tailoredCvs.get(candidateId, applicationId))!.proposal!;
    const answered = await tailoredCvs.answer(candidateId, applicationId, { requirement: "Power BI", confirmed: true });
    expect(await tailoredCvs.save(candidateId, applicationId, { revision: proposedAgain.revision, accepted: allOf(proposedAgain) })).toEqual({ ok: false, error: "proposal_changed" });
    expect((await tailoredCvs.get(candidateId, applicationId))?.saved).toBeNull();

    if (!answered.ok || !answered.tailoredCv.proposal) throw new Error("no proposal");
    const saved = await tailoredCvs.save(candidateId, applicationId, { revision: answered.tailoredCv.proposal.revision, accepted: allOf(answered.tailoredCv.proposal) });
    expect(saved).toMatchObject({ ok: true, tailoredCv: { proposal: null, saved: { language: "en", content: { headline: "Directrice financière groupe", skills: ["IFRS", "SAP", "Reporting", "Power BI"] } } } });
  });

  it("in another Document Language, diplomas, languages and skills are written in it, each shown against the Master CV's", async () => {
    const english = await saveApplication({ ...ENGLISH_OFFER, skills: ["IFRS", "SAP", "Financial reporting"] });
    replies = [{
      headline: "Chief Financial Officer",
      summary: "Chief Financial Officer since 2005, 12 subsidiaries consolidated.",
      experience: [{ employer: "Groupe Seb", period: "2005 – 2024", title: "Chief Financial Officer", description: "IFRS consolidation of 12 subsidiaries and financial reporting." }],
      education: [{ id: "e0", degree: "Master's in Finance", institution: "ESSEC", year: "1994" }],
      skills: [{ id: "s1", text: "IFRS" }, { id: "s0", text: "Financial reporting" }, { id: "s2", text: "SAP" }],
      languages: [{ id: "l0", name: "English", level: "fluent" }],
      missing: [],
    }];
    // Then the Job Offer's words, translated into the Master CV's language.
    reply = { chief: "directrice", financial: "financière", finance: "finance", officer: "directrice", subsidiaries: "filiales", consolidated: "consolidées", consolidation: "consolidation", reporting: "reporting" };

    const result = await tailoredCvs.propose(candidateId, english, {});

    expect(coachCall().messages.map((message) => message.content).join("\n")).toContain('"id":"e0"');
    expect(result).toMatchObject({
      ok: true,
      tailoredCv: {
        proposal: {
          language: "en",
          content: {
            headline: "Chief Financial Officer",
            summary: "Chief Financial Officer since 2005, 12 subsidiaries consolidated.",
            experience: [{ ...masterCv.experience[0], title: "Chief Financial Officer", description: "IFRS consolidation of 12 subsidiaries and financial reporting." }],
            education: [{ degree: "Master's in Finance", institution: "ESSEC", year: "1994" }],
            skills: ["IFRS", "Financial reporting", "SAP"],
            languages: [{ name: "English", level: "fluent" }],
          },
        },
      },
    });
    const changes = result.ok ? result.tailoredCv.proposal!.changes : [];
    expect(changes).toEqual(
      expect.arrayContaining([
        { id: "education.rephrased.0", section: "education", kind: "rephrased", item: "Master Finance · ESSEC · 1994", master: "Master Finance · ESSEC · 1994", tailored: "Master's in Finance · ESSEC · 1994" },
        { id: "skills.rephrased.0", section: "skills", kind: "rephrased", item: "Reporting", master: "Reporting", tailored: "Financial reporting" },
        { id: "languages.rephrased.0", section: "languages", kind: "rephrased", item: "Anglais · courant", master: "Anglais · courant", tailored: "English · fluent" },
      ]),
    );
    expect(changes.filter((change) => change.kind === "cut")).toEqual([{ id: "experience.cut.1", section: "experience", kind: "cut", item: "Contrôleuse de gestion · Danone · 1995 – 2005" }]);
  });

  describe("a French Master CV asked in English comes back wholly in English, nothing invented", () => {
    /** A Master CV in French, as Candidates write theirs: periods with month names, levels in words. */
    const frenchCv: MasterCvContent = {
      ...masterCv,
      experience: [
        { title: "Directrice financière", employer: "Groupe Seb", location: "Lyon", period: "janv. 2005 – aujourd'hui", description: "Consolidation IFRS de 12 filiales et pilotage de la trésorerie." },
        { title: "Contrôleuse de gestion", employer: "Danone", location: "Paris", period: "sept. 1995 – déc. 2004", description: "Budget et reporting mensuel pour la direction." },
      ],
      skills: ["Reporting", "IFRS", "Gestion de trésorerie"],
      languages: [
        { name: "Anglais", level: "courant" },
        { name: "Français", level: "langue maternelle" },
      ],
    };
    /** The AI Coach's faithful translation: every text in English, the jobs' periods included, no fact added. */
    const translated = {
      headline: "Chief Financial Officer",
      summary: "Chief Financial Officer since 2005, consolidating 12 subsidiaries.",
      experience: [
        { id: "j0", employer: "Groupe Seb", period: "Jan 2005 – present", title: "Chief Financial Officer", description: "IFRS consolidation of 12 subsidiaries and cash management." },
        { id: "j1", employer: "Danone", period: "Sep 1995 – Dec 2004", title: "Management Controller", description: "Monthly budgeting and reporting for the management team." },
      ],
      education: [{ id: "e0", degree: "Master's in Finance", institution: "ESSEC", year: "1994" }],
      skills: [{ id: "s0", text: "Reporting" }, { id: "s1", text: "IFRS" }, { id: "s2", text: "Cash management" }],
      languages: [{ id: "l0", name: "English", level: "fluent" }, { id: "l1", name: "French", level: "native" }],
      missing: [],
    };

    /** The Application, its Master CV now the French one. */
    async function frenchCvApplication() {
      const application = await createApplications(database, { jobOffers, profiles }).get(candidateId, applicationId);
      const saved = await profiles.saveMasterCv(candidateId, application!.profile.id, { basedOnVersion: 1, content: frenchCv });
      if (!saved?.ok) throw new Error("fixture Master CV refused");
      return applicationId;
    }

    it("the AI Coach is told to write every text in the Document Language, the jobs named by their id", async () => {
      const french = await frenchCvApplication();
      await tailoredCvs.propose(candidateId, french, { language: "en" });

      expect(coachCall().system).toContain("Write every text of the CV in English");
      expect(coachCall().messages.map((message) => message.content).join("\n")).toContain('"id":"j0"');
    });

    it("each job kept is translated, its period too, and none is cut for it (#57 matched a job by its period as written)", async () => {
      const french = await frenchCvApplication();
      replies = [translated];
      reply = {};

      const result = await tailoredCvs.propose(candidateId, french, { language: "en" });

      if (!result.ok || !result.tailoredCv.proposal) throw new Error("no proposal");
      const { content, changes } = result.tailoredCv.proposal;
      expect(content).toMatchObject({
        headline: "Chief Financial Officer",
        experience: [
          { employer: "Groupe Seb", location: "Lyon", period: "Jan 2005 – present", title: "Chief Financial Officer", description: "IFRS consolidation of 12 subsidiaries and cash management." },
          { employer: "Danone", location: "Paris", period: "Sep 1995 – Dec 2004", title: "Management Controller", description: "Monthly budgeting and reporting for the management team." },
        ],
        skills: ["Reporting", "IFRS", "Cash management"],
        languages: [{ name: "English", level: "fluent" }, { name: "French", level: "native" }],
      });
      expect(textsNotIn(content, "en")).toEqual([]);
      // Translated, not cut and added back: the Candidate reviews each job against the Master CV's.
      expect(changes.filter((change) => change.section === "experience").map((change) => change.kind)).toEqual(["rephrased", "rephrased"]);
      expect(changes).toContainEqual(expect.objectContaining({ id: "experience.rephrased.0", master: expect.stringContaining("janv. 2005 – aujourd'hui"), tailored: expect.stringContaining("Jan 2005 – present") }));

      const saved = await tailoredCvs.save(candidateId, french, { revision: result.tailoredCv.proposal.revision, accepted: allOf(result.tailoredCv.proposal) });
      if (!saved.ok || !saved.tailoredCv.saved) throw new Error("not saved");
      expect(textsNotIn(saved.tailoredCv.saved.content, "en")).toEqual([]);
      expect(saved.tailoredCv.saved.content.experience.map((job) => job.period)).toEqual(["Jan 2005 – present", "Sep 1995 – Dec 2004"]);
    });

    it("a job the AI Coach names without its id is found by its employer and the years of its period, translated", async () => {
      const french = await frenchCvApplication();
      replies = [{ ...translated, experience: translated.experience.map((job) => ({ employer: job.employer, period: job.period, title: job.title, description: job.description })) }];
      reply = {};

      const result = await tailoredCvs.propose(candidateId, french, { language: "en" });

      if (!result.ok || !result.tailoredCv.proposal) throw new Error("no proposal");
      expect(result.tailoredCv.proposal.content.experience.map((job) => [job.employer, job.period])).toEqual([["Groupe Seb", "Jan 2005 – present"], ["Danone", "Sep 1995 – Dec 2004"]]);
      expect(result.tailoredCv.proposal.changes.filter((change) => change.kind === "cut")).toEqual([]);
    });

    it("a description of a paragraph and bullets is translated, its figures written as the Master CV writes them (« +25 % », « B2B2X », « 1er », « 500k€ »)", async () => {
      const application = await createApplications(database, { jobOffers, profiles }).get(candidateId, applicationId);
      const withBullets: MasterCvContent = {
        ...frenchCv,
        experience: [
          {
            title: "Responsable Supply Chain et Production",
            employer: "OSP Holding",
            location: "Lyon",
            period: "2020–2022",
            description:
              "Sécurisation et optimisation des opérations industrielles et logistiques.\n• Réorganisation des flux et espaces : +25 % de capacité.\n• Sourcing alternatif sur le 1er fournisseur : 500k€ économisés.",
          },
          { title: "Fondateur & Architecte produit", employer: "DEVARQ", location: "", period: "2025–présent", description: "• Conception d'une plateforme SaaS B2B2X multi-tenant.\n• Orchestration LLM." },
        ],
      };
      const saved = await profiles.saveMasterCv(candidateId, application!.profile.id, { basedOnVersion: 1, content: withBullets });
      if (!saved?.ok) throw new Error("fixture Master CV refused");
      const description = [
        "Securing and optimising industrial and logistics operations.\n• Reorganised flows and spaces: +25% capacity.\n• Alternative sourcing for the 1st supplier: €500k saved.",
        "• Designed a multi-tenant B2B2X SaaS platform.\n• LLM orchestration.",
      ];
      replies = [
        {
          ...translated,
          experience: [
            { id: "j0", employer: "OSP Holding", period: "2020–2022", title: "Supply Chain & Production Manager", description: description[0] },
            { id: "j1", employer: "DEVARQ", period: "2025–present", title: "Founder & Product Architect", description: description[1] },
          ],
        },
      ];
      reply = {};

      const result = await tailoredCvs.propose(candidateId, applicationId, { language: "en" });

      if (!result.ok || !result.tailoredCv.proposal) throw new Error("no proposal");
      const { content } = result.tailoredCv.proposal;
      expect(content.experience.map((job) => job.description)).toEqual(description);
      expect(textsNotIn(content, "en")).toEqual([]);
    });

    it("a word that translates the Master CV's own is not flagged as taken from the Job Offer: « Manager » for « Responsable » (#1077)", async () => {
      const english = await saveApplication({
        source: { url: "https://jobs.example.com/supply-chain" },
        title: "Supply Chain Manager",
        content: "We are looking for a Supply Chain Manager who will lead our logistics operations and our omnichannel distribution.",
        employer: "Globex Ltd",
        skills: [],
      });
      const application = await createApplications(database, { jobOffers, profiles }).get(candidateId, english);
      const responsable = { ...frenchCv, experience: [{ ...frenchCv.experience[0]!, title: "Responsable logistique" }, frenchCv.experience[1]!] };
      const saved = await profiles.saveMasterCv(candidateId, application!.profile.id, { basedOnVersion: 1, content: responsable });
      if (!saved?.ok) throw new Error("fixture Master CV refused");
      replies = [{ ...translated, experience: [{ ...translated.experience[0], title: "Logistics Manager, omnichannel distribution" }, translated.experience[1]] }];
      // Each Job Offer word with its usual translations into the Master CV's language: « manager » is also « responsable ».
      reply = { manager: ["gestionnaire", "responsable", "manager"], logistics: ["logistique"], omnichannel: ["omnicanal"], distribution: ["distribution"] };

      const result = await tailoredCvs.propose(candidateId, english, { language: "en" });

      if (!result.ok || !result.tailoredCv.proposal) throw new Error("no proposal");
      expect(provider.calls.at(-1)!.system).toMatch(/up to 3/);
      const fromOffer = result.tailoredCv.proposal.changes.find((change) => change.id === "experience.rephrased.0")?.fromOffer ?? [];
      // Only what the Master CV does not say, in no translation: « omnichannel distribution ».
      expect(fromOffer).toEqual(["omnichannel", "distribution"]);
    });

    it("a description or bullet the AI Coach leaves in French is asked for once more, those passages named, and the English one kept", async () => {
      const french = await frenchCvApplication();
      const kept = { ...translated, experience: [{ ...translated.experience[0], description: frenchCv.experience[0]!.description }, translated.experience[1]] };
      replies = [kept, translated];
      reply = {};

      const result = await tailoredCvs.propose(candidateId, french, { language: "en" });

      const asked = provider.calls.filter((call) => !call.system?.startsWith("Translate"));
      expect(asked).toHaveLength(2);
      expect(asked[1]!.messages.map((message) => message.content).join("\n")).toContain(frenchCv.experience[0]!.description);
      if (!result.ok || !result.tailoredCv.proposal) throw new Error("no proposal");
      expect(textsNotIn(result.tailoredCv.proposal.content, "en")).toEqual([]);
    });

    it("a proposal wholly in the Document Language is not asked for again", async () => {
      const french = await frenchCvApplication();
      replies = [translated];
      reply = {};

      await tailoredCvs.propose(candidateId, french, { language: "en" });

      expect(provider.calls.filter((call) => !call.system?.startsWith("Translate"))).toHaveLength(1);
    });

    it("a figure the Master CV does not state still keeps its text, in any language (ADR-0006)", async () => {
      const french = await frenchCvApplication();
      replies = [{ ...translated, experience: [{ ...translated.experience[0], description: "IFRS consolidation of 15 subsidiaries and cash management." }, translated.experience[1]] }];
      reply = {};

      const result = await tailoredCvs.propose(candidateId, french, { language: "en" });

      if (!result.ok || !result.tailoredCv.proposal) throw new Error("no proposal");
      expect(result.tailoredCv.proposal.content.experience[0]!.description).toBe(frenchCv.experience[0]!.description);
    });

    it("a period the AI Coach leaves in French, or gives other years, is the Master CV's translated: nothing invented", async () => {
      const french = await frenchCvApplication();
      replies = [{ ...translated, experience: [{ ...translated.experience[0], period: "janv. 2005 – aujourd'hui" }, { ...translated.experience[1], period: "Sep 1996 – Dec 2004" }] }];
      reply = {};

      const result = await tailoredCvs.propose(candidateId, french, { language: "en" });

      if (!result.ok || !result.tailoredCv.proposal) throw new Error("no proposal");
      expect(result.tailoredCv.proposal.content.experience.map((job) => job.period)).toEqual(["Jan. 2005 – present", "Sept. 1995 – Dec. 2004"]);
    });

    describe("every skill comes back in English, whatever the AI Coach's reply and the Candidate's review (#1133)", () => {
      /** The Master CV of the product owner's capture: its skills too short to tell their language. */
      const skillsCv: MasterCvContent = {
        ...frenchCv,
        skills: ["Ingénierie logicielle", "Gestion d'équipe", "Recrutement", "Conseil technique", "Clients grands comptes", "Communication"],
        languages: [
          { name: "Anglais", level: "langue de travail" },
          { name: "Français", level: "bilingue" },
          { name: "Arabe", level: "langue maternelle" },
        ],
      };
      const ENGLISH_SKILLS = ["Software engineering", "Team management", "Recruitment", "Technical consulting", "Key accounts", "Communication"];
      const englishSkills = ENGLISH_SKILLS.map((text, index) => ({ id: `s${index}`, text }));
      const englishLanguages = [
        { id: "l0", name: "English", level: "working language" },
        { id: "l1", name: "French", level: "bilingual" },
        { id: "l2", name: "Arabic", level: "native language" },
      ];
      const skillsTranslated = { ...translated, skills: englishSkills, languages: englishLanguages };
      /** Each French skill as the Master CV writes it, but « Communication », which English writes the same. */
      const frenchOnly = skillsCv.skills.filter((skill) => !ENGLISH_SKILLS.includes(skill));

      /** The Application, its Master CV the capture's, and an English Job Offer asking for those skills. */
      async function capturedApplication() {
        const english = await saveApplication({ ...ENGLISH_OFFER, source: { url: "https://jobs.example.com/head-of-engineering" }, skills: ENGLISH_SKILLS });
        const application = await createApplications(database, { jobOffers, profiles }).get(candidateId, english);
        const saved = await profiles.saveMasterCv(candidateId, application!.profile.id, { basedOnVersion: 1, content: skillsCv });
        if (!saved?.ok) throw new Error("fixture Master CV refused");
        return english;
      }
      const noFrenchSkill = (skills: string[]) => expect(skills.filter((skill) => skillsCv.skills.includes(skill) && !ENGLISH_SKILLS.includes(skill))).toEqual([]);

      it.each([
        ["left out", { ...skillsTranslated, skills: undefined }],
        ["written in another shape (one text)", { ...skillsTranslated, skills: "Software engineering, Team management" }],
        ["translated without their ids", { ...skillsTranslated, skills: ENGLISH_SKILLS }],
      ])("skills the AI Coach's reply has %s are asked for once more, named, and the English ones kept", async (_, first) => {
        const english = await capturedApplication();
        replies = [first, skillsTranslated];
        reply = {};

        const result = await tailoredCvs.propose(candidateId, english, { language: "en" });

        const asked = provider.calls.filter((call) => !call.system?.startsWith("Translate"));
        expect(asked).toHaveLength(2);
        const again = asked[1]!.messages.map((message) => message.content).join("\n");
        for (const skill of frenchOnly) expect(again).toContain(`"${skill}"`);
        if (!result.ok || !result.tailoredCv.proposal) throw new Error("no proposal");
        expect(result.tailoredCv.proposal.content.skills).toEqual(ENGLISH_SKILLS);
      });

      it("skills named as languages are ({ id, name }) are read as skills, in English at once", async () => {
        const english = await capturedApplication();
        replies = [{ ...skillsTranslated, skills: ENGLISH_SKILLS.map((name, index) => ({ id: `s${index}`, name })) }];
        reply = {};

        const result = await tailoredCvs.propose(candidateId, english, { language: "en" });

        expect(provider.calls.filter((call) => !call.system?.startsWith("Translate"))).toHaveLength(1);
        expect(result.ok && result.tailoredCv.proposal?.content.skills).toEqual(ENGLISH_SKILLS);
      });

      it("reordered by the AI Coach, the skills stay in English, the reordering accepted or rejected, and another change rejected", async () => {
        const english = await capturedApplication();
        const order = [4, 0, 2, 1, 3, 5];
        replies = [{ ...skillsTranslated, skills: order.map((index) => englishSkills[index]!) }];
        reply = {};

        const result = await tailoredCvs.propose(candidateId, english, { language: "en" });

        if (!result.ok || !result.tailoredCv.proposal) throw new Error("no proposal");
        const { revision, changes, content } = result.tailoredCv.proposal;
        expect(content.skills).toEqual(order.map((index) => ENGLISH_SKILLS[index]!));
        expect(changes).toContainEqual(expect.objectContaining({ id: "skills.reordered", kind: "reordered" }));
        const all = allOf(result.tailoredCv.proposal);

        // Each review saved on the same proposal: the save drops it, so it is put back before the next.
        const proposalRow = (await database.query(`SELECT proposal FROM tailored_cv WHERE application_id = $1`, [english])).rows[0].proposal;
        const putBack = () => database.query(`UPDATE tailored_cv SET proposal = $2 WHERE application_id = $1`, [english, proposalRow]);
        const saveWith = async (accepted: string[]) => {
          const saved = await tailoredCvs.save(candidateId, english, { revision, accepted });
          if (!saved.ok || !saved.tailoredCv.saved) throw new Error("not saved");
          return saved.tailoredCv.saved.content;
        };

        // Every change accepted: the AI Coach's order, in English.
        expect((await saveWith(all)).skills).toEqual(order.map((index) => ENGLISH_SKILLS[index]!));
        // The reordering rejected: the Master CV's order, still in English.
        await putBack();
        const unordered = await saveWith(all.filter((id) => id !== "skills.reordered"));
        expect(unordered.skills).toEqual(ENGLISH_SKILLS);
        // Another change rejected (the headline's): the skills are not touched.
        await putBack();
        const headlineKept = await saveWith(all.filter((id) => id !== "headline.rephrased"));
        expect(headlineKept.headline).toBe(skillsCv.headline);
        expect(headlineKept.skills).toEqual(order.map((index) => ENGLISH_SKILLS[index]!));
        noFrenchSkill(headlineKept.skills);
        expect(headlineKept.languages.map((item) => `${item.name}: ${item.level}`)).toEqual(["English: working language", "French: bilingual", "Arabic: native language"]);
      });
    });
  });

  it("in the Master CV's language, a diploma, language or skill rewritten to state what it lacks keeps the Master CV's wording", async () => {
    reply = {
      ...PROPOSAL,
      education: [{ id: "e0", degree: "Master Finance 2", institution: "ESSEC", year: "1994" }],
      skills: [{ id: "s1", text: "IFRS" }, { id: "s2", text: "Power BI" }, { id: "s0", text: "Reporting financier" }],
    };

    const result = await tailoredCvs.propose(candidateId, applicationId, {});

    expect(result).toMatchObject({ ok: true, tailoredCv: { proposal: { content: { education: masterCv.education, skills: ["IFRS", "SAP", "Reporting financier"] } } } });
  });

  it("a section the AI Coach leaves out or gets wrong is the Master CV's, and a reply with no CV in it changes nothing", async () => {
    reply = { headline: PROPOSAL.headline, summary: 12, experience: "Groupe Seb", skills: PROPOSAL.skills, languages: [{ nom: "Anglais" }], missing: [] };

    const result = await tailoredCvs.propose(candidateId, applicationId, {});

    expect(result).toMatchObject({
      ok: true,
      tailoredCv: {
        proposal: {
          content: { headline: PROPOSAL.headline, summary: masterCv.summary, experience: masterCv.experience, education: masterCv.education, skills: PROPOSAL.skills, languages: masterCv.languages },
        },
      },
    });

    for (const empty of [{}, { missing: ["Power BI"] }, { cv: PROPOSAL }]) {
      reply = empty;
      expect(await tailoredCvs.propose(candidateId, applicationId, { language: "en" })).toEqual({ ok: false, error: "unavailable", reason: "tailored_cv_refused" });
    }
    expect(await tailoredCvs.get(candidateId, applicationId)).toMatchObject({ documentLanguage: "fr", proposal: { content: { headline: PROPOSAL.headline, experience: masterCv.experience } } });
  });

  it("a refused reply is asked for once more: the second reply is the proposal, and each attempt counts in usage", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      replies = ["Voici le CV adapté de Marie Dupont, directrice financière chez Groupe Seb."];

      const result = await tailoredCvs.propose(candidateId, applicationId, {});

      expect(result).toMatchObject({ ok: true, tailoredCv: { proposal: { content: { headline: PROPOSAL.headline } } } });
      expect(usage.entries).toHaveLength(2);
      expect(warn).toHaveBeenCalledTimes(1);
      expect(warn.mock.calls.flat().join(" ")).not.toMatch(/Marie|Groupe Seb|IFRS/);
    } finally {
      warn.mockRestore();
    }
  });

  it("a proposal keeps its Provenance (#334): the model that wrote it, its tokens and time, the Job Offer's page and the Master CV; the save copies it", async () => {
    const proposed = await tailoredCvs.propose(candidateId, applicationId, {});

    const provenance = proposed.ok ? proposed.tailoredCv.proposal?.provenance : undefined;
    expect(provenance).toMatchObject({
      v: 1,
      steps: [{ kind: "ai", activity: "write", task: "writing", provider: "mistral", model: "fake-mistral", tokens: { input: 10, output: 5 }, outcome: "ok", count: 1 }],
      sites: [
        { kind: "web", domain: "apec.fr", links: ["https://www.apec.fr/offre/daf"] },
        { kind: "candidate", links: [expect.stringMatching(/^\/profils\/[^/]+\/cv$/)] },
      ],
    });
    const reviewed = (await tailoredCvs.get(candidateId, applicationId))!.proposal!;
    expect(reviewed.provenance).toEqual(provenance);

    const saved = await tailoredCvs.save(candidateId, applicationId, { revision: reviewed.revision, accepted: allOf(reviewed) });

    expect(saved.ok && saved.tailoredCv.saved?.provenance).toEqual(provenance);
    expect((await tailoredCvs.get(candidateId, applicationId))?.saved?.provenance).toEqual(provenance);
  });

  it("in another Document Language, translating the Job Offer's words is a step of its own, a think (#334)", async () => {
    const english = await saveApplication(ENGLISH_OFFER);
    // Wholly in English: one proposal, asked for once (#1077).
    replies = [
      {
        ...PROPOSAL,
        headline: "Chief Financial Officer",
        summary: "Chief Financial Officer since 2005, 12 subsidiaries consolidated.",
        experience: [{ employer: "Groupe Seb", period: "2005 – 2024", title: "Chief Financial Officer", description: "IFRS consolidation of 12 subsidiaries." }],
        // Named by its id: translated, « English » is found nowhere else (#1133).
        languages: [{ id: "l0", name: "English", level: "fluent" }],
      },
    ];
    reply = { chief: "directrice" };
    const events: ProvenanceEvent[] = [];

    const result = await tailoredCvs.propose(candidateId, english, { language: "en" }, { onEvent: (event) => events.push(event) });

    expect(result.ok && result.tailoredCv.proposal?.provenance?.steps.map((step) => step.activity)).toEqual(["write", "think"]);
    expect(events.map((event) => [event.type, event.step.activity])).toEqual([
      ["step_started", "write"],
      ["step_ended", "write"],
      ["step_started", "think"],
      ["step_ended", "think"],
    ]);
  });

  it("stopped mid-writing (#334): the AI call is aborted and recorded stopped, no proposal is kept", async () => {
    const pending = createFakeProvider({ id: "mistral", pending: true });
    const stoppedUsage = createMemoryUsageLog();
    const ai = createAiLayer({ providers: [pending], routes: { writing: "mistral" }, usage: stoppedUsage });
    const stoppable = createTailoredCvs(database, { applications: createApplications(database, { jobOffers, profiles }), profiles, ai });
    const stop = new AbortController();
    const events: ProvenanceEvent[] = [];

    const proposing = stoppable.propose(candidateId, applicationId, {}, { signal: stop.signal, onEvent: (event) => events.push(event) });
    await vi.waitFor(() => expect(pending.calls).toHaveLength(1));
    stop.abort();

    expect(await proposing).toEqual({ ok: false, error: "stopped" });
    expect(pending.calls).toHaveLength(1);
    await vi.waitFor(() => expect(stoppedUsage.entries).toEqual([expect.objectContaining({ task: "writing", outcome: "failed", reason: "stopped" })]));
    expect(events.at(-1)).toMatchObject({ type: "step_ended", step: { task: "writing", outcome: "stopped" } });
    const { rows } = await database.query(`SELECT 1 FROM tailored_cv WHERE application_id = $1`, [applicationId]);
    expect(rows).toEqual([]);
    expect(await consumptionOf(database, candidateId)).toEqual([]);
  });

  it("stopped once the proposal is written but before its words are checked (#334): nothing is kept", async () => {
    const english = await saveApplication(ENGLISH_OFFER);
    const stop = new AbortController();

    const result = await tailoredCvs.propose(candidateId, english, { language: "en" }, { signal: stop.signal, onEvent: (event) => void (event.type === "step_ended" && stop.abort()) });

    expect(result).toEqual({ ok: false, error: "stopped" });
    expect((await tailoredCvs.get(candidateId, english))?.proposal).toBeNull();
  });

  describe("reworked from the Coach Conversation, change by change (ADR-0113, #1097)", () => {
    const origin = { origin: "coach_proposal" as const, cardId: "card-1", appliedAt: new Date("2026-11-23T10:00:00Z") };

    it("gives what a Coach change applies to: the saved Tailored CV and its version, the proposal under review and its adaptation", async () => {
      expect(await tailoredCvs.revisable(candidateId, applicationId)).toEqual({ saved: null, proposal: null });
      const proposed = await tailoredCvs.propose(candidateId, applicationId, {});
      if (!proposed.ok || !proposed.tailoredCv.proposal) throw new Error("not proposed");
      const revisable = await tailoredCvs.revisable(candidateId, applicationId);
      expect(revisable?.proposal).toMatchObject({ revision: proposed.tailoredCv.proposal.revision, adapted: { skills: ["IFRS", "SAP", "Reporting"] }, origins: { skills: [1, 2, 0] } });
      await tailoredCvs.save(candidateId, applicationId, { revision: proposed.tailoredCv.proposal.revision, accepted: allOf(proposed.tailoredCv.proposal) });
      expect((await tailoredCvs.revisable(candidateId, applicationId))?.saved).toMatchObject({ version: 1, content: { skills: ["IFRS", "SAP", "Reporting"] }, master: { skills: masterCv.skills } });
      expect(await tailoredCvs.revisable("someone-else", applicationId)).toBeNull();
    });

    it("saves a reworked Tailored CV as its next version, the card kept as its Origin, from the version seen; a new proposal saved drops it", async () => {
      const proposed = await tailoredCvs.propose(candidateId, applicationId, {});
      if (!proposed.ok || !proposed.tailoredCv.proposal) throw new Error("not proposed");
      await tailoredCvs.save(candidateId, applicationId, { revision: proposed.tailoredCv.proposal.revision, accepted: allOf(proposed.tailoredCv.proposal) });
      const saved = (await tailoredCvs.revisable(candidateId, applicationId))!.saved!;

      const revised = await tailoredCvs.reviseSaved(candidateId, applicationId, { version: 1, content: { ...saved.content, skills: ["IFRS", "SAP"] } }, { origin });
      expect(revised).toEqual({ ok: true, version: 2, before: 1 });
      const state = await tailoredCvs.get(candidateId, applicationId);
      expect(state?.saved).toMatchObject({ content: { skills: ["IFRS", "SAP"] }, origin });
      // Changed since: not the Tailored CV the card was made from.
      expect(await tailoredCvs.reviseSaved(candidateId, applicationId, { version: 1, content: saved.content }, { origin })).toEqual({ ok: false, error: "conflict" });
      expect(await tailoredCvs.reviseSaved(candidateId, applicationId, { version: 7, content: saved.content }, { origin })).toEqual({ ok: false, error: "conflict" });

      // Proposed again and saved: the Candidate's own Tailored CV, no Origin.
      const again = await tailoredCvs.propose(candidateId, applicationId, {});
      if (!again.ok || !again.tailoredCv.proposal) throw new Error("not proposed");
      await tailoredCvs.save(candidateId, applicationId, { revision: again.tailoredCv.proposal.revision, accepted: [] });
      expect((await tailoredCvs.get(candidateId, applicationId))?.saved?.origin).toBeNull();
    });

    it("reworks the proposal under review: its answers kept, never proposed again, from the revision seen", async () => {
      reply = { ...PROPOSAL, missing: ["Power BI"] };
      const proposed = await tailoredCvs.propose(candidateId, applicationId, {});
      if (!proposed.ok || !proposed.tailoredCv.proposal) throw new Error("not proposed");
      const answered = await tailoredCvs.answer(candidateId, applicationId, { requirement: "Power BI", confirmed: true });
      if (!answered.ok) throw new Error("not answered");
      const calls = provider.calls.length;
      const before = (await tailoredCvs.revisable(candidateId, applicationId))!.proposal!;

      const revised = await tailoredCvs.reviseProposal(candidateId, applicationId, {
        revision: before.revision,
        adapted: { ...before.adapted, skills: ["IFRS", "SAP", "Reporting", "Excel"] },
        origins: { ...before.origins!, skills: [1, 2, 0, -1] },
        declared: ["Excel"],
      });
      if (!revised.ok) throw new Error(`not revised: ${JSON.stringify(revised)}`);
      expect(revised.before).toEqual({ adapted: before.adapted, origins: before.origins, declared: [] });
      expect(provider.calls.length).toBe(calls);
      const state = (await tailoredCvs.get(candidateId, applicationId))!.proposal!;
      expect(state.revision).toBe(revised.revision);
      expect(state.questions).toEqual([{ requirement: "Power BI", answer: "confirmed" }]);
      expect(state.content.skills).toEqual(["IFRS", "SAP", "Reporting", "Excel", "Power BI"]);
      // The Declared Fact, marked in the Tailored CV Review.
      expect(state.changes.find((change) => change.item === "Excel")).toMatchObject({ kind: "added", declared: true });
      expect(await tailoredCvs.reviseProposal(candidateId, applicationId, { revision: before.revision, adapted: before.adapted, origins: before.origins, declared: [] })).toEqual({ ok: false, error: "conflict" });
    });

    it("fills the Review's answers at once, from the revision seen, and puts them back", async () => {
      reply = { ...PROPOSAL, missing: ["Power BI", "Kyriba"] };
      const proposed = await tailoredCvs.propose(candidateId, applicationId, {});
      if (!proposed.ok || !proposed.tailoredCv.proposal) throw new Error("not proposed");
      const { revision } = proposed.tailoredCv.proposal;

      const answered = await tailoredCvs.answerAll(candidateId, applicationId, { revision, answers: [{ requirement: "Power BI", answer: "confirmed" }, { requirement: "Kyriba", answer: "declined" }] });
      if (!answered.ok) throw new Error(`not answered: ${JSON.stringify(answered)}`);
      expect(answered.before).toEqual([{ requirement: "Power BI", answer: null }, { requirement: "Kyriba", answer: null }]);
      expect((await tailoredCvs.get(candidateId, applicationId))?.proposal?.questions).toEqual([{ requirement: "Power BI", answer: "confirmed" }, { requirement: "Kyriba", answer: "declined" }]);
      expect(await tailoredCvs.answerAll(candidateId, applicationId, { revision, answers: [] })).toEqual({ ok: false, error: "conflict" });
      expect(await tailoredCvs.answerAll(candidateId, applicationId, { revision: answered.revision, answers: [{ requirement: "SQL", answer: "confirmed" }] })).toEqual({ ok: false, error: "not_found" });

      const undone = await tailoredCvs.answerAll(candidateId, applicationId, { revision: answered.revision, answers: answered.before });
      expect(undone.ok).toBe(true);
      expect((await tailoredCvs.get(candidateId, applicationId))?.proposal?.questions).toEqual([{ requirement: "Power BI", answer: null }, { requirement: "Kyriba", answer: null }]);
    });
  });
});
