import { createAiLayer, createProvenanceRecorder, type ToolOutcome } from "@jobhub/ai";
import { createFakeProvider, createMemoryUsageLog } from "@jobhub/ai/testing";
import { scoreMatch, type JobOffer } from "@jobhub/shared";
import { describe, expect, it } from "vitest";
import type { AgendaItem } from "../agenda";
import type { Application } from "../applications";
import type { JobDigest } from "../job-digests";
import type { JobSearch } from "../job-searches";
import type { Profile } from "../profiles";
import type { ApplicationDrafts } from "../tailored-documents";
import type { ApplicationTailoredCv } from "../tailored-cv";
import type { CompanyDossierState } from "../company-dossiers";
import type { EnrichedContactsState } from "../enriched-contacts";
import type { CoachReview } from "../human-coaches";
import { estimateTokens } from "../coach/context";
import { COACH_ACTION_READS_MAX_TOKENS, COACH_ACTION_RESULT_MAX_TOKENS, createCoachActions } from "./index";
import { candidateObjects, type CandidateObjectSources } from "./candidate-objects";
import * as z from "zod";
import { NO_OBJECTS, shippedCoachActions } from "./catalog";
import { readCoachActions } from "./reads";

// The read Coach Actions (#714, ADR-0077), through the seam the AI Coach calls them by: `forReply(...).runTool`, on the
// catalogue shipped, over in-memory domain modules scoped to their Candidate (Marie's; anyone else's id is not found).

const IDENTITY = { fullName: "Marie Dupont", email: "marie.dupont@example.fr", phone: "06 12 34 56 78", location: "12 rue de la République, 69002 Lyon" };

const consultant: Profile = {
  id: "p-consultant",
  name: "Consultante finance",
  archived: false,
  searchCriteria: { targetRole: "Consultante finance de transition", locations: ["Lyon"], contractTypes: ["freelance"], remoteWorkOptions: [], sectors: [], subsectors: [], domains: [] },
  masterCv: {
    version: 3,
    content: {
      ...IDENTITY,
      headline: "Consultante finance de transition",
      summary: "Vingt ans de clôtures, de consolidations IFRS et de pilotage de trésorerie. Joignable au 06 12 34 56 78.",
      experience: [
        { title: "Directrice financière", employer: "Groupe Exemple", location: "Lyon", period: "2005 – 2024", description: "Consolidation IFRS de 12 filiales, clôture mensuelle en J+5, refonte du reporting." },
        { title: "Contrôleuse de gestion", employer: "Fictif Industries", location: "Villeurbanne", period: "1998 – 2005", description: "Budget, prévisions et tableaux de bord." },
      ],
      education: [{ degree: "DESCF", institution: "Université Lyon 3", year: "1997" }],
      skills: ["IFRS", "consolidation", "trésorerie"],
      languages: [{ name: "Anglais", level: "courant" }],
    },
  },
};

const archived: Profile = { ...consultant, id: "p-archived", name: "Ancien profil DAF", archived: true };

const offer = (id: string, title: string, employer: string, content = "Rattaché au DG, vous pilotez la clôture mensuelle et le reporting du groupe."): JobOffer => ({
  id,
  title,
  employer,
  location: "Lyon",
  contractType: "freelance",
  skills: ["IFRS", "Power BI"],
  content,
  source: { url: `https://carrieres.example.fr/${id}` },
});
const scored = (jobOffer: JobOffer) => scoreMatch({ cv: consultant.masterCv.content, searchCriteria: consultant.searchCriteria, jobOffer, today: new Date("2026-11-04") });

const airbusOffer = offer("o-airbus", "Responsable consolidation", "Airbus");
const airbus: Application = {
  id: "a-airbus",
  status: "applied",
  statusChangedAt: new Date("2026-10-28T09:00:00Z"),
  createdAt: new Date("2026-10-20T09:00:00Z"),
  jobOffer: airbusOffer,
  profile: { id: consultant.id, name: consultant.name },
  interviews: [{ id: "i1", scheduledAt: new Date("2026-11-10T13:00:00Z"), note: "avec la DAF", durationMinutes: 60, format: null, place: "", cancelledAt: null, reschedules: [] }],
  matchScore: scored(airbusOffer),
};
const oldOffer = offer("o-old", "DAF", "Ancienne Société");
/** An Application of the Archived Profile: an Archived Application, out of the Coach's reach. */
const archivedApplication: Application = { ...airbus, id: "a-archived", jobOffer: oldOffer, profile: { id: archived.id, name: archived.name }, interviews: [], matchScore: scored(oldOffer) };

const foundOffer = offer("o-found", "Directrice financière de transition", "Société Fictive");
const jobSearch: JobSearch = {
  id: "s1",
  profile: { id: consultant.id, name: consultant.name, searchCriteria: consultant.searchCriteria },
  status: "done",
  failure: null,
  startedAt: new Date("2026-11-01T08:00:00Z"),
  results: [{ jobOffer: foundOffer, matchScore: scored(foundOffer), applicationId: null }],
  metrics: null,
  provenance: null,
};
const archivedSearch: JobSearch = { ...jobSearch, id: "s-archived", profile: { ...jobSearch.profile, id: archived.id, name: archived.name } };

const digestOffer = offer("o-digest", "Manager de transition finance", "Exemple Conseil");
const jobDigest: JobDigest = { id: "d1", profile: { id: consultant.id, name: consultant.name }, sentAt: new Date("2026-11-03T05:00:00Z"), results: [{ jobOffer: digestOffer, matchScore: scored(digestOffer), applicationId: null }], provenance: null };

const interviewItem: AgendaItem = {
  kind: "interview",
  id: "i1",
  scheduledAt: new Date("2026-11-10T13:00:00Z"),
  applicationId: airbus.id,
  jobTitle: airbusOffer.title,
  employer: "Airbus",
  durationMinutes: 60,
  format: null,
  place: "",
  reschedules: [],
};

const COVER_LETTER = "Madame, Monsieur, forte de vingt ans de consolidation IFRS, je souhaite rejoindre votre direction financière pour y piloter la clôture.";
const drafts: ApplicationDrafts = {
  documentLanguage: "fr",
  coverLetter: { language: "fr", text: COVER_LETTER, draftedAt: new Date("2026-10-29T10:00:00Z"), updatedAt: new Date("2026-10-30T10:00:00Z"), provenance: null },
  outreachMessage: null,
};
const tailoredCv: ApplicationTailoredCv = {
  documentLanguage: "fr",
  proposal: null,
  saved: { language: "fr", masterCvVersion: 3, content: consultant.masterCv.content, matchScore: { master: 61, tailored: 78 }, savedAt: new Date("2026-10-29T11:00:00Z"), provenance: null },
};

/** Airbus's Company Dossier, from the French register. */
const airbusDossier: CompanyDossierState = {
  status: "built",
  dossier: {
    source: "french_register",
    reliability: "official",
    employer: "Airbus",
    builtAt: new Date("2026-10-30T10:00:00Z"),
    siren: "383474814",
    name: "AIRBUS",
    legalForm: "SAS",
    activity: "Construction aéronautique et spatiale",
    address: "2 rond-point Émile Dewoitine, 31700 Blagnac",
    headcount: { min: 10_000 },
    financials: [{ year: 2025, revenue: 52_000_000_000, netIncome: 3_800_000_000 }],
    executiveRoles: ["Président"],
    suggestedContactRoles: ["hr_director", "talent_acquisition"],
    news: [{ title: "Airbus accélère sa stratégie de décarbonation", outlet: "Les Échos", publishedAt: "2026-09-12", url: "https://www.lesechos.fr/airbus-strategie" }],
    newsSearched: true,
  },
};

/** Two people at Airbus: one revealed, with details the AI model never gets; one only found. */
const airbusContacts: EnrichedContactsState = {
  enabled: true,
  searchable: true,
  shared: false,
  searching: false,
  found: [{ id: "c-found", name: "Paul Martin", jobTitle: "Talent Acquisition", showable: false, source: { provider: "lusha", providerPersonId: "p2", foundAt: new Date("2026-10-31T10:00:00Z") } }],
  contacts: [
    {
      id: "c-revealed",
      name: "Sophie Bernard",
      jobTitle: "DRH",
      emails: ["sophie.bernard@airbus.example"],
      phones: ["+33 6 98 76 54 32"],
      reachedAt: new Date("2026-10-31T10:05:00Z"),
      outdated: false,
      // The Candidate's private note (#1219): never read by the AI Coach.
      note: "Rencontrée au salon, rappeler en janvier",
      source: { provider: "lusha", providerPersonId: "p1", foundAt: new Date("2026-10-31T10:00:00Z"), retrievedAt: new Date("2026-10-31T10:05:00Z") },
    },
  ],
};

/** A Human Coach's review of the Cover Letter. */
const marieReview: CoachReview = {
  id: "r1",
  coach: { id: "h1", name: "Marie Lefèvre" },
  document: "cover_letter",
  text: "Mettez votre clôture en J+5 dès le premier paragraphe.",
  createdAt: new Date("2026-11-02T15:00:00Z"),
};

interface Workspace {
  profiles: Profile[];
  applications: Application[];
  jobSearches: JobSearch[];
  jobDigests: JobDigest[];
  agenda: AgendaItem[];
  /** By Application id. */
  dossiers: Record<string, CompanyDossierState>;
  contacts: Record<string, EnrichedContactsState>;
  reviews: Record<string, CoachReview[]>;
}

const workspace = (more: Partial<Workspace> = {}): Workspace => ({
  profiles: [consultant, archived],
  applications: [airbus, archivedApplication],
  jobSearches: [jobSearch, archivedSearch],
  jobDigests: [jobDigest],
  agenda: [interviewItem],
  dossiers: { [airbus.id]: airbusDossier, [archivedApplication.id]: airbusDossier },
  contacts: { [airbus.id]: airbusContacts, [archivedApplication.id]: airbusContacts },
  reviews: { [airbus.id]: [marieReview], [archivedApplication.id]: [marieReview] },
  ...more,
});

/** Domain modules as the pages' routes use them, scoped to Marie: anyone else gets nothing. */
function sourcesOf(data: Workspace): CandidateObjectSources {
  const mine = <T>(candidateId: string, items: T[]) => (candidateId === "marie" ? items : []);
  const archivedProfiles = new Set(data.profiles.filter((profile) => profile.archived).map((profile) => profile.id));
  return {
    profiles: {
      get: async (candidateId, id) => mine(candidateId, data.profiles).find((each) => each.id === id) ?? null,
      list: async (candidateId) => mine(candidateId, data.profiles).map(({ id, name, archived }) => ({ id, name, archived })),
    },
    applications: {
      get: async (candidateId, id) => mine(candidateId, data.applications).find((each) => each.id === id) ?? null,
      list: async (candidateId) =>
        mine(candidateId, data.applications).map(({ id, status, statusChangedAt, createdAt, jobOffer, profile, interviews }) => ({
          id,
          status,
          statusChangedAt,
          createdAt,
          jobOffer,
          profile: { ...profile, archived: archivedProfiles.has(profile.id) },
          interviews,
        })),
    },
    jobSearches: {
      get: async (candidateId, id) => mine(candidateId, data.jobSearches).find((each) => each.id === id) ?? null,
      list: async (candidateId) =>
        mine(candidateId, data.jobSearches).map(({ id, profile, status, startedAt, results }) => ({ id, profile: { id: profile.id, name: profile.name }, status, startedAt, found: results.length, unseen: false })),
    },
    jobDigests: {
      get: async (candidateId, id) => mine(candidateId, data.jobDigests).find((each) => each.id === id) ?? null,
      list: async (candidateId) => mine(candidateId, data.jobDigests).map(({ id, profile, sentAt, results }) => ({ id, profile, sentAt, count: results.length })),
      // The Consultant Profile's Job Digest: chosen daily, the Plan capping it to weekly.
      settings: async (candidateId, profileId) =>
        candidateId === "marie" && profileId === consultant.id ? { subscribed: true, chosenFrequency: "daily", frequency: "weekly", planFrequency: "weekly", upgradeTo: null, digests: [] } : null,
    },
    agenda: { upcoming: async (candidateId) => mine(candidateId, data.agenda) },
    tailoredDocuments: { get: async (candidateId, applicationId) => (candidateId === "marie" && applicationId === airbus.id ? drafts : null) },
    tailoredCvs: { get: async (candidateId, applicationId) => (candidateId === "marie" && applicationId === airbus.id ? tailoredCv : null) },
    companyDossiers: {
      get: async (candidateId, applicationId) => (candidateId === "marie" ? (data.dossiers[applicationId] ?? null) : null),
      ofCompany: async () => ({ status: "not_built" }),
    },
    enrichedContacts: { get: async (candidateId, applicationId) => (candidateId === "marie" ? (data.contacts[applicationId as string] ?? null) : null) },
    coachReviews: { reviews: async (candidateId, applicationId) => (candidateId === "marie" ? (data.reviews[applicationId] ?? []) : []) },
    now: () => new Date("2026-11-04T10:00:00Z"),
  };
}

async function setUp(data = workspace(), candidateId = "marie") {
  const actions = createCoachActions({ catalog: readCoachActions(candidateObjects(sourcesOf(data))), settings: async () => ({ enabled: true, maxRounds: 2 }), externalApis: { record: () => {} } });
  const ai = createAiLayer({ providers: [createFakeProvider()], routes: { coaching: "anthropic" }, usage: createMemoryUsageLog() });
  const recorder = createProvenanceRecorder(ai);
  const reply = (await actions.forReply(candidateId, { recorder, untrustedInView: false }))!;
  let call = 0;
  const read = (name: string, args: Record<string, unknown>): Promise<ToolOutcome> => reply.runTool({ id: `call_${(call += 1)}`, name, arguments: args, round: 1 }, {});
  return { reply, read, recorder };
}

const NOT_FOUND = { content: JSON.stringify({ error: "not_found" }), error: true };

describe("read_profile (#714)", () => {
  it("reads an active Profile of the Candidate: its Search Criteria and Master CV, framed as data, without the Identity block", async () => {
    const { read, recorder } = await setUp();

    const { content, error } = await read("read_profile", { id: consultant.id });

    expect(error).toBeUndefined();
    expect(content).toMatch(/^<donnees>[\s\S]*<\/donnees>$/);
    expect(content).toContain("Consultante finance de transition");
    expect(content).toContain("lieu Lyon");
    expect(content).toContain("Consolidation IFRS de 12 filiales");
    for (const value of [IDENTITY.fullName, IDENTITY.email, IDENTITY.phone, IDENTITY.location]) expect(content).not.toContain(value);
    expect(recorder.provenance().sites).toEqual([{ kind: "candidate", links: ["/profils/p-consultant"] }]);
  });

  it("says how often its Job Digest is sent (ADR-0114): the frequency the Plan allows, what was chosen", async () => {
    const { read } = await setUp();

    const { content } = await read("read_profile", { id: consultant.id });

    expect(content).toContain("Job Digest : chaque semaine (choisi : chaque jour, limité par son offre).");
  });

  it("is not_found for an Archived Profile, another Candidate's or an unknown id, saying nothing of why", async () => {
    const { read } = await setUp();
    const paul = await setUp(workspace(), "paul");

    expect(await read("read_profile", { id: archived.id })).toEqual(NOT_FOUND);
    expect(await read("read_profile", { id: "p-unknown" })).toEqual(NOT_FOUND);
    expect(await paul.read("read_profile", { id: consultant.id })).toEqual(NOT_FOUND);
  });

  it("tells a Master CV too long for its room without its job descriptions first, then cuts it, never past the cap", async () => {
    const long = "Pilotage de la clôture et du reporting. ".repeat(400);
    const wordy: Profile = { ...consultant, masterCv: { ...consultant.masterCv, content: { ...consultant.masterCv.content, experience: consultant.masterCv.content.experience.map((job) => ({ ...job, description: long })) } } };
    const { read } = await setUp(workspace({ profiles: [wordy] }));

    const { content } = await read("read_profile", { id: wordy.id });

    expect(estimateTokens(content)).toBeLessThanOrEqual(COACH_ACTION_RESULT_MAX_TOKENS + 10);
    expect(content).not.toContain("Pilotage de la clôture");
    expect(content).toContain("- Directrice financière, Groupe Exemple (Lyon), 2005 – 2024");
    expect(content).toContain("Compétences : IFRS");

    const huge: Profile = { ...wordy, masterCv: { ...wordy.masterCv, content: { ...wordy.masterCv.content, summary: long } } };
    const cut = await (await setUp(workspace({ profiles: [huge] }))).read("read_profile", { id: huge.id });
    expect(estimateTokens(cut.content)).toBeLessThanOrEqual(COACH_ACTION_RESULT_MAX_TOKENS + 10);
    expect(cut.content).toContain("(la suite est coupée : ce résultat dépassait la taille d'une lecture ; ne suppose rien de ce qui manque");
  });
});

describe("read_application (#714)", () => {
  it("reads an Application in full: status, Interviews, Match Score with its reasons and Job Offer, marked untrusted", async () => {
    const { read, reply, recorder } = await setUp();

    const { content, error } = await read("read_application", { id: airbus.id });

    expect(error).toBeUndefined();
    expect(content).toContain("Responsable consolidation chez Airbus (Lyon)");
    expect(content).toContain("Statut : Postulée depuis le 2026-10-28");
    expect(content).toContain("avec la DAF");
    expect(content).toMatch(/Score de correspondance : \d+\/100 ; compétences présentes : IFRS/);
    expect(content).toContain("Rattaché au DG");
    expect(content).toContain("Consultante finance");
    // Text the Candidate did not write came back: the Coach Actions that copy text are no longer offered.
    expect(reply.narrowed).toBe(true);
    expect(recorder.provenance().sites).toEqual([{ kind: "candidate", links: ["/candidatures/a-airbus"] }]);
  });

  it("gives each Interview in full, past ones included: its id, date and time in French time, duration, format, place or link, note and cancellation (ADR-0114)", async () => {
    const interviews: Application["interviews"] = [
      // Past: a week before the day of the reply.
      { id: "i-past", scheduledAt: new Date("2026-10-28T09:30:00Z"), note: "Questions sur la consolidation", durationMinutes: 45, format: "on_site", place: "Siège, Toulouse", cancelledAt: null, reschedules: [] },
      { id: "i-next", scheduledAt: new Date("2026-11-10T13:00:00Z"), note: "", durationMinutes: null, format: "video", place: "https://meet.example.com/abc", cancelledAt: new Date("2026-11-03T08:00:00Z"), reschedules: [] },
    ];
    const { read } = await setUp(workspace({ applications: [{ ...airbus, status: "interview", interviews }] }));

    const { content } = await read("read_application", { id: airbus.id });

    expect(content).toContain("Entretiens (heure de Paris), passés compris :");
    expect(content).toContain("- entretien (id i-past) le mercredi 28 octobre 2026 à 10:30, 45 min, sur place, lieu : Siège, Toulouse ; note : Questions sur la consolidation");
    expect(content).toContain("- entretien (id i-next) le mardi 10 novembre 2026 à 14:00, visio, lien : https://meet.example.com/abc [annulé le 2026-11-03]");
  });

  it("is not_found for an Application of an Archived Profile, another Candidate's or an unknown id", async () => {
    const { read, reply } = await setUp();

    expect(await read("read_application", { id: archivedApplication.id })).toEqual(NOT_FOUND);
    expect(await read("read_application", { id: "a-unknown" })).toEqual(NOT_FOUND);
    expect(await (await setUp(workspace(), "paul")).read("read_application", { id: airbus.id })).toEqual(NOT_FOUND);
    expect(reply.narrowed).toBe(false);
  });

  it("cuts a posting too long for its room, keeping the status and Match Score before it", async () => {
    const posting = offer("o-airbus", "Responsable consolidation", "Airbus", "Vous pilotez la consolidation. ".repeat(1_000));
    const { read } = await setUp(workspace({ applications: [{ ...airbus, jobOffer: posting }] }));

    const { content } = await read("read_application", { id: airbus.id });

    expect(estimateTokens(content)).toBeLessThanOrEqual(COACH_ACTION_RESULT_MAX_TOKENS + 10);
    expect(content).toContain("Statut : Postulée");
    expect(content).toContain("Score de correspondance");
    expect(content).toContain("(la suite est coupée : ce résultat dépassait la taille d'une lecture ; ne suppose rien de ce qui manque");
  });
});

describe("read_job_search and read_job_digest (#714)", () => {
  it("reads a Job Search: its Job Offers best first, each with its id, Match Score and reasons, marked untrusted", async () => {
    const { read, reply, recorder } = await setUp();

    const { content, error } = await read("read_job_search", { id: jobSearch.id });

    expect(error).toBeUndefined();
    expect(content).toContain("Recherche d'offres (id s1) lancée le 2026-11-01 pour le profil « Consultante finance » (terminée)");
    expect(content).toMatch(/- \[offre o-found\] Directrice financière de transition chez Société Fictive \(Lyon\) : score \d+\/100 — compétences présentes : IFRS/);
    expect(reply.narrowed).toBe(true);
    expect(recorder.provenance().sites).toEqual([{ kind: "candidate", links: ["/recherches/s1"] }]);
  });

  it("reads a Job Digest the same way", async () => {
    const { read } = await setUp();

    const { content } = await read("read_job_digest", { id: jobDigest.id });

    expect(content).toContain("Job Digest (id d1) envoyé le 2026-11-03 pour le profil « Consultante finance »");
    expect(content).toMatch(/- \[offre o-digest\] Manager de transition finance chez Exemple Conseil/);
  });

  it("is not_found for an Archived Profile's Job Search, another Candidate's or an unknown id", async () => {
    const { read } = await setUp();

    expect(await read("read_job_search", { id: archivedSearch.id })).toEqual(NOT_FOUND);
    expect(await read("read_job_digest", { id: "d-unknown" })).toEqual(NOT_FOUND);
    expect(await (await setUp(workspace(), "paul")).read("read_job_search", { id: jobSearch.id })).toEqual(NOT_FOUND);
  });

  it("leaves out the worst Job Offers that do not fit its room, saying how many", async () => {
    const many = Array.from({ length: 60 }, (_, index) => offer(`o-${index}`, `Poste numéro ${index} de directrice financière de transition`, `Employeur ${index}`));
    const big: JobSearch = { ...jobSearch, results: many.map((jobOffer) => ({ jobOffer, matchScore: scored(jobOffer), applicationId: null })) };
    const { read } = await setUp(workspace({ jobSearches: [big] }));

    const { content } = await read("read_job_search", { id: big.id });

    expect(estimateTokens(content)).toBeLessThanOrEqual(COACH_ACTION_RESULT_MAX_TOKENS + 10);
    expect(content).toContain("[offre o-0]");
    expect(content).toMatch(/\(\d+ autres offres, moins bien notées, ne sont pas montrées\.\)/);
  });
});

describe("read_job_offer (#714)", () => {
  it("reads a Job Offer of one of the Candidate's Job Searches in full, with its Match Score and reasons, marked untrusted", async () => {
    const { read, reply, recorder } = await setUp();

    const { content, error } = await read("read_job_offer", { id: foundOffer.id });

    expect(error).toBeUndefined();
    expect(content).toContain("trouvée par la recherche d'offres (id s1) du 2026-11-01, profil « Consultante finance »");
    expect(content).toMatch(/Score de correspondance : \d+\/100 ; compétences présentes : IFRS/);
    expect(content).toContain("Offre : Directrice financière de transition chez Société Fictive (Lyon)");
    expect(content).toContain("Rattaché au DG");
    expect(reply.narrowed).toBe(true);
    expect(recorder.provenance().sites).toEqual([{ kind: "candidate", links: ["/recherches/s1/offres/o-found"] }]);
  });

  it("finds it in an Application or a Job Digest too", async () => {
    const { read } = await setUp();

    expect((await read("read_job_offer", { id: airbusOffer.id })).content).toContain("enregistrée comme candidature (id a-airbus), profil « Consultante finance »");
    expect((await read("read_job_offer", { id: digestOffer.id })).content).toContain("envoyée par le Job Digest (id d1) du 2026-11-03, profil « Consultante finance »");
  });

  it("is not_found for a Job Offer only an Archived Profile's objects show, one none of the Candidate's show, or another Candidate's", async () => {
    const { read } = await setUp(workspace({ jobSearches: [archivedSearch] }));

    expect(await read("read_job_offer", { id: foundOffer.id })).toEqual(NOT_FOUND);
    expect(await read("read_job_offer", { id: oldOffer.id })).toEqual(NOT_FOUND);
    expect(await read("read_job_offer", { id: "o-elsewhere" })).toEqual(NOT_FOUND);
    expect(await (await setUp(workspace(), "paul")).read("read_job_offer", { id: airbusOffer.id })).toEqual(NOT_FOUND);
  });
});

describe("read_tailored_documents (#714)", () => {
  it("summarises an Application's Tailored Documents, never their text", async () => {
    const { read, reply, recorder } = await setUp();

    const { content, error } = await read("read_tailored_documents", { id: airbus.id });

    expect(error).toBeUndefined();
    expect(content).toContain("Documents adaptés de la candidature (id a-airbus), profil « Consultante finance ».");
    expect(content).toContain("CV adapté : enregistré le 2026-10-29, en français, score de correspondance 61 avec le CV de référence, 78 avec le CV adapté.");
    expect(content).toContain("Lettre de motivation : rédigée le 2026-10-29, modifiée le 2026-10-30, en français, 20 mots.");
    expect(content).toContain("Message d'approche : aucun.");
    expect(content).not.toContain("Madame, Monsieur");
    expect(content).not.toContain("Airbus");
    expect(content).not.toContain("consolidation IFRS, je souhaite");
    expect(reply.narrowed).toBe(false);
    expect(recorder.provenance().sites).toEqual([{ kind: "candidate", links: ["/candidatures/a-airbus/documents"] }]);
  });

  it("is not_found for an Application of an Archived Profile, another Candidate's or an unknown id", async () => {
    const { read } = await setUp();

    expect(await read("read_tailored_documents", { id: archivedApplication.id })).toEqual(NOT_FOUND);
    expect(await read("read_tailored_documents", { id: "a-unknown" })).toEqual(NOT_FOUND);
    expect(await (await setUp(workspace(), "paul")).read("read_tailored_documents", { id: airbus.id })).toEqual(NOT_FOUND);
  });
});

describe("read_company_dossier (ADR-0114)", () => {
  it("reads the Company Dossier in full, with its source, marked untrusted: identity, address, headcount, financials, roles to contact, Company News", async () => {
    const { read, reply, recorder } = await setUp();

    const { content, error } = await read("read_company_dossier", { id: airbus.id });

    expect(error).toBeUndefined();
    expect(content).toMatch(/^<donnees>[\s\S]*<\/donnees>$/);
    expect(content).toContain("Dossier entreprise de la candidature (id a-airbus), constitué le 2026-10-30 pour « Airbus », commun à tous les candidats qui regardent cette entreprise.");
    expect(content).toContain("Source : registre français des entreprises (données officielles)");
    expect(content).toContain("Raison sociale : AIRBUS (SIREN 383474814), SAS");
    expect(content).toContain("Activité : Construction aéronautique et spatiale");
    expect(content).toContain("Adresse : 2 rond-point Émile Dewoitine, 31700 Blagnac");
    expect(content).toContain("Effectif : 10000 salariés ou plus");
    expect(content).toContain("- 2025 : chiffre d'affaires 52000000000 €, résultat net 3800000000 €");
    expect(content).toContain("Fonctions des dirigeants : Président");
    expect(content).toContain("Fonctions à contacter : Directeur ou directrice des ressources humaines (DRH) ; Responsable du recrutement (Talent Acquisition)");
    expect(content).toContain("- 2026-09-12, Les Échos : « Airbus accélère sa stratégie de décarbonation » (https://www.lesechos.fr/airbus-strategie)");
    expect(reply.narrowed).toBe(true);
    expect(recorder.provenance().sites).toEqual([{ kind: "candidate", links: ["/candidatures/a-airbus/dossier"] }]);
  });

  it("says a web dossier is less reliable, and gives its sources", async () => {
    const web: CompanyDossierState = {
      status: "built",
      dossier: {
        source: "web",
        reliability: "less_reliable",
        employer: "Benchling",
        builtAt: new Date("2026-10-30T10:00:00Z"),
        country: "États-Unis",
        industry: "Logiciels pour la biologie",
        headcount: "800",
        revenue: "100 M$",
        website: "https://www.benchling.com",
        sources: ["https://www.benchling.com/about"],
        suggestedContactRoles: [],
        news: [],
        newsSearched: true,
      },
    };
    const { read } = await setUp(workspace({ dossiers: { [airbus.id]: web } }));

    const { content } = await read("read_company_dossier", { id: airbus.id });

    expect(content).toContain("Source : pages web, moins fiables : à vérifier");
    expect(content).toContain("Pays : États-Unis");
    expect(content).toContain("Site : https://www.benchling.com");
    expect(content).toContain("Pages lues : https://www.benchling.com/about");
  });

  it("says what is missing when the dossier is not built, or its employer must be named or confirmed, and what to propose", async () => {
    const notBuilt = await setUp(workspace({ dossiers: { [airbus.id]: { status: "not_built" } } }));
    expect((await notBuilt.read("read_company_dossier", { id: airbus.id })).content).toContain("propose_company_dossier_rebuild");
    expect(notBuilt.reply.narrowed).toBe(false);

    const presumed = await setUp(workspace({ dossiers: { [airbus.id]: { status: "awaiting_confirmation", presumedEmployer: "Airbus Helicopters", agency: "Cabinet Exemple" } } }));
    const { content } = await presumed.read("read_company_dossier", { id: airbus.id });
    expect(content).toContain("Employeur présumé : Airbus Helicopters");
    expect(content).toContain("propose_dossier_employer");
  });

  it("is not_found for an Application of an Archived Profile, another Candidate's or an unknown id", async () => {
    const { read } = await setUp();

    expect(await read("read_company_dossier", { id: archivedApplication.id })).toEqual(NOT_FOUND);
    expect(await read("read_company_dossier", { id: "a-unknown" })).toEqual(NOT_FOUND);
    expect(await (await setUp(workspace(), "paul")).read("read_company_dossier", { id: airbus.id })).toEqual(NOT_FOUND);
  });
});

describe("read_enriched_contacts (ADR-0114)", () => {
  it("gives each person's id, name, role and whether they are revealed; never their email, their phone nor a private note", async () => {
    const { read, reply, recorder } = await setUp();

    const { content, error } = await read("read_enriched_contacts", { id: airbus.id });

    expect(error).toBeUndefined();
    expect(content).toContain("- contact (id c-revealed) Sophie Bernard, DRH : révélé");
    expect(content).toContain("- contact (id c-found) Paul Martin, Talent Acquisition : trouvé, pas encore révélé");
    for (const detail of ["sophie.bernard@airbus.example", "+33 6 98 76 54 32", "98 76", "@", "salon", "janvier"]) expect(content).not.toContain(detail);
    expect(reply.narrowed).toBe(true);
    expect(recorder.provenance().sites).toEqual([{ kind: "candidate", links: ["/candidatures/a-airbus/contacts"] }]);
  });

  it("says when there is nobody yet, or when Enriched Contacts are off", async () => {
    const none = await setUp(workspace({ contacts: { [airbus.id]: { ...airbusContacts, found: [], contacts: [] } } }));
    expect((await none.read("read_enriched_contacts", { id: airbus.id })).content).toContain("propose_contact_search");

    const off = await setUp(workspace({ contacts: { [airbus.id]: { enabled: false, searchable: false, shared: false, searching: false, found: [], contacts: [] } } }));
    expect((await off.read("read_enriched_contacts", { id: airbus.id })).content).toContain("ne sont pas disponibles");
  });

  it("is not_found for an Application of an Archived Profile, another Candidate's or an unknown id", async () => {
    const { read } = await setUp();

    expect(await read("read_enriched_contacts", { id: archivedApplication.id })).toEqual(NOT_FOUND);
    expect(await read("read_enriched_contacts", { id: "a-unknown" })).toEqual(NOT_FOUND);
    expect(await (await setUp(workspace(), "paul")).read("read_enriched_contacts", { id: airbus.id })).toEqual(NOT_FOUND);
  });
});

describe("read_coach_reviews (ADR-0114)", () => {
  it("gives each Coach Review's author as « Prénom N. », its date, the Tailored Document it is about and its text, marked untrusted", async () => {
    const { read, reply, recorder } = await setUp();

    const { content, error } = await read("read_coach_reviews", { id: airbus.id });

    expect(error).toBeUndefined();
    expect(content).toContain("- avis de Marie L., le 2026-11-02, sur la lettre de motivation : Mettez votre clôture en J+5 dès le premier paragraphe.");
    expect(content).not.toContain("Lefèvre");
    expect(reply.narrowed).toBe(true);
    expect(recorder.provenance().sites).toEqual([{ kind: "candidate", links: ["/candidatures/a-airbus/avis"] }]);
  });

  it("is the only Coach Action about Coach Reviews in the catalogue shipped: none proposes to change or delete one", () => {
    const aboutReviews = shippedCoachActions(NO_OBJECTS).filter((action) => /review|avis/i.test(`${action.name} ${JSON.stringify(z.toJSONSchema(action.schema))}`));

    expect(aboutReviews.map((action) => [action.name, action.kind])).toEqual([["read_coach_reviews", "read"]]);
  });

  it("says when the Application has none", async () => {
    const { read, reply } = await setUp(workspace({ reviews: {} }));

    expect((await read("read_coach_reviews", { id: airbus.id })).content).toContain("Aucun avis");
    expect(reply.narrowed).toBe(false);
  });

  it("is not_found for an Application of an Archived Profile, another Candidate's or an unknown id", async () => {
    const { read } = await setUp();

    expect(await read("read_coach_reviews", { id: archivedApplication.id })).toEqual(NOT_FOUND);
    expect(await read("read_coach_reviews", { id: "a-unknown" })).toEqual(NOT_FOUND);
    expect(await (await setUp(workspace(), "paul")).read("read_coach_reviews", { id: airbus.id })).toEqual(NOT_FOUND);
  });
});

describe("list_objects (#714)", () => {
  it("indexes the active Profiles, Applications, Job Searches, Job Digests and Agenda Items, without their content", async () => {
    const { read, reply } = await setUp();

    const { content, error } = await read("list_objects", {});

    expect(error).toBeUndefined();
    const lines = content.split("\n").filter((line) => line.startsWith("- "));
    expect(lines).toEqual([
      "- profile p-consultant · Consultante finance · actif",
      "- application a-airbus · Responsable consolidation chez Airbus (Lyon), profil « Consultante finance » · Postulée · 2026-10-28",
      "- job_search s1 · Recherche d'offres du profil « Consultante finance », 1 offre · terminée · 2026-11-01",
      "- job_digest d1 · Job Digest du profil « Consultante finance », 1 offre · envoyé · 2026-11-03",
      "- agenda_item i1 · Entretien pour Responsable consolidation chez Airbus (candidature a-airbus) · prévu · 2026-11-10",
    ]);
    expect(content).not.toContain("Rattaché au DG");
    expect(content).not.toMatch(/Ancien profil DAF|Ancienne Société|s-archived/);
    // Job Offers' titles and employers are text the Candidate did not write.
    expect(reply.narrowed).toBe(true);
  });

  it("filters by type and by text, accents and case aside", async () => {
    const { read } = await setUp();

    const byType = (await read("list_objects", { type: "application" })).content;
    expect(byType).toContain("- application a-airbus");
    expect(byType).not.toContain("- profile");
    const byText = (await read("list_objects", { text: "airbus" })).content;
    expect(byText.split("\n").filter((line) => line.startsWith("- ")).map((line) => line.split(" · ")[0])).toEqual(["- application a-airbus", "- agenda_item i1"]);
    expect((await read("list_objects", { text: "CONSULTANTE" })).content).toContain("- profile p-consultant");
    expect((await read("list_objects", { text: "nulle part" })).content).toContain("Aucun objet ne correspond.");
  });

  it("lists only the Candidate's own, and only Profiles when they have nothing else: no text of anyone else's, nothing untrusted", async () => {
    const paul = await setUp(workspace(), "paul");
    expect((await paul.read("list_objects", {})).content).toContain("Aucun objet ne correspond.");

    const { read, reply } = await setUp(workspace({ applications: [], agenda: [], jobSearches: [], jobDigests: [] }));
    expect((await read("list_objects", {})).content).toContain("- profile p-consultant");
    expect(reply.narrowed).toBe(false);
  });

  it("keeps the first lines that fit its room, saying how many are left out and how to narrow it", async () => {
    const many = Array.from({ length: 200 }, (_, index): Application => ({ ...airbus, id: `a-${index}`, jobOffer: offer(`o-${index}`, `Poste de directrice financière numéro ${index}`, `Employeur ${index}`) }));
    const { read } = await setUp(workspace({ applications: many }));

    const { content } = await read("list_objects", { type: "application" });

    expect(estimateTokens(content)).toBeLessThanOrEqual(COACH_ACTION_RESULT_MAX_TOKENS + 10);
    expect(content).toContain("- application a-0 ");
    expect(content).toMatch(/\(\d+ autres objets ne sont pas montrés : filtre par type ou par texte\.\)/);
  });
});

describe("the room of a reply's reads (#714)", () => {
  it("keeps all the reads of one reply within COACH_ACTION_READS_MAX_TOKENS: past it, a read is not run and the AI Coach is told to answer with what it has", async () => {
    const posting = "Vous pilotez la consolidation. ".repeat(1_000);
    const { read } = await setUp(workspace({ applications: [{ ...airbus, jobOffer: offer("o-airbus", "Responsable consolidation", "Airbus", posting) }] }));

    const results: ToolOutcome[] = [];
    for (let index = 0; index < 5; index += 1) results.push(await read("read_application", { id: airbus.id }));

    const given = results.filter((result) => !result.error);
    expect(given.length).toBeGreaterThanOrEqual(2);
    expect(given.reduce((sum, result) => sum + estimateTokens(result.content), 0)).toBeLessThanOrEqual(COACH_ACTION_READS_MAX_TOKENS + 30);
    expect(results.at(-1)).toEqual({ content: expect.stringContaining("réponds avec ce que tu as déjà lu"), error: true });
  });
});
