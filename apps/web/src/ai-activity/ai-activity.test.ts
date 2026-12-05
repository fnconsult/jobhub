import { rulesProvenance, type Provenance, type ReplyCost } from "@jobhub/shared";
import { describe, expect, it } from "vitest";
import { servedEntries } from "./entries";
import { agendaPage, applicationPage, tailoredDocumentsMade, jobDigestPage, jobOfferPage, jobSearchPage, paneElements, profilePage, type PageSources } from "./index";
import { byRulesOnly } from "./pane";

/** The Job Offer: found by a web search, its page read, then read by Claude Haiku. */
const read: Provenance = {
  v: 1,
  steps: [
    { kind: "ai", activity: "web_search", task: "web_search", provider: "perplexity", endpoint: "api.perplexity.ai", model: "sonar", tokens: { input: 300, output: 800 }, ms: 4100, at: "2026-10-23T10:00:00.000Z", outcome: "ok", count: 1 },
    { kind: "tool", activity: "read", tool: "job-site", ms: 900, at: "2026-10-23T10:00:05.000Z", outcome: "ok", count: 1 },
    { kind: "ai", activity: "read", task: "offer_analysis", provider: "anthropic", endpoint: "bedrock eu-north-1", model: "anthropic.claude-haiku-4-5", tokens: { input: 6000, output: 700 }, ms: 3900, at: "2026-10-23T10:00:06.000Z", outcome: "ok", count: 1 },
  ],
  sites: [{ kind: "web", domain: "welcometothejungle.com", links: ["https://www.welcometothejungle.com/fr/companies/seb/jobs/daf-lyon"] }],
  startedAt: "2026-10-23T10:00:00.000Z",
  wallMs: 9100,
};
/** A Coach reply about it: a Guardrail check that failed, Claude Opus 5's reply, and the offer's page read again. */
const replied: Provenance = {
  v: 1,
  steps: [
    { kind: "ai", activity: "think", task: "guardrail", provider: "anthropic", endpoint: "bedrock eu-north-1", ms: 300, at: "2026-10-23T10:40:00.000Z", outcome: "failed", count: 1 },
    { kind: "ai", activity: "think_write", task: "coaching", provider: "anthropic", endpoint: "bedrock eu-north-1", model: "anthropic.claude-opus-5", tokens: { input: 1500, output: 600 }, ms: 4200, at: "2026-10-23T10:40:01.000Z", outcome: "ok", count: 1 },
    { kind: "tool", activity: "read", tool: "job-site", ms: 700, at: "2026-10-23T10:40:05.000Z", outcome: "ok", count: 1 },
  ],
  sites: [{ kind: "web", domain: "welcometothejungle.com", links: ["https://www.welcometothejungle.com/fr/companies/seb/jobs/daf-lyon"] }],
  startedAt: "2026-10-23T10:40:00.000Z",
  wallMs: 6400,
};
const OFFER = "7c1d2e3f-4a5b-4c6d-8e7f-9a0b1c2d3e4f";
const OTHER_OFFER = "8d2e3f4a-5b6c-4d7e-8f9a-0b1c2d3e4f5a";
const APPLICATION = "9e3f4a5b-6c7d-4e8f-9a0b-1c2d3e4f5a6b";
const PROFILE = "0f4a5b6c-7d8e-4f9a-8b1c-2d3e4f5a6b7c";
const JOB_SEARCH = "1a5b6c7d-8e9f-4a0b-9c2d-3e4f5a6b7c8d";
const JOB_DIGEST = "2b6c7d8e-9f0a-4b1c-8d3e-4f5a6b7c8d9e";
const CANDIDATE = "cand_7Hq2LmX";

/** The app's Job Offers and Coach Conversations, faked: the offer read above, the Candidate's one reply about each object. */
/** What that reply sent in all its AI calls (#805): its Turns and Guardrail checks summed. */
const SENT: ReplyCost = { calls: 4, turns: 2, rounds: 1, inputTokens: 21_400, cachedInputTokens: 9_000, outputTokens: 800 };

function sources({ offers = { [OFFER]: read } as Record<string, Provenance | null>, replies = [{ at: replied.startedAt, question: "Que pensez-vous de cette offre ?" as string | null, provenance: replied as Provenance | null, sent: SENT as ReplyCost | null }] } = {}): PageSources {
  return {
    jobOffers: { provenances: async (ids) => new Map(ids.map((id) => [id, offers[id] ?? null])) },
    coachReplies: {
      repliesAbout: async (candidateId, focus) => (candidateId === CANDIDATE && ([OFFER, APPLICATION, PROFILE, JOB_SEARCH, JOB_DIGEST].includes(focus.id) || focus.kind === "agenda") ? replies : []),
    },
  };
}

describe("AI Activity's page loaders (#332)", () => {
  it("shows `/offres/[id]`'s Job Offer and the Coach reply about it, each with its models, Tools, tokens and wall-clock time", async () => {
    const elements = paneElements(await jobOfferPage(sources(), CANDIDATE, { id: OFFER, title: "DAF Lyon" }));

    expect(elements.map(({ kind, name, at }) => ({ kind, name, at }))).toEqual([
      { kind: "job_offer", name: "DAF Lyon", at: "2026-10-23T10:00:00.000Z" },
      { kind: "coach_reply", name: undefined, at: "2026-10-23T10:40:00.000Z" },
    ]);
    expect(elements.map((element) => element.served?.models.map(({ name, tokens, ms }) => ({ name, tokens, ms })))).toEqual([
      [
        { name: "Perplexity", tokens: 1100, ms: 4100 },
        { name: "Claude Haiku 4.5", tokens: 6700, ms: 3900 },
      ],
      [{ name: "Claude Opus 5", tokens: 2100, ms: 4200 }],
    ]);
    expect(elements.map((element) => element.served?.tools)).toEqual([[{ name: "Sites d'emploi", entity: { name: "Sites d'emploi", domain: null }, ms: 900 }], [{ name: "Sites d'emploi", entity: { name: "Sites d'emploi", domain: null }, ms: 700 }]]);
    expect(elements.map((element) => ({ tokens: element.served?.tokens, ms: element.served?.ms }))).toEqual([
      { tokens: 7800, ms: 9100 },
      { tokens: 2100, ms: 6400 },
    ]);
  });

  it("gives each Coach reply what it sent in all its AI calls (#805), null for one saved before #791, and no other element any", async () => {
    const before = { at: "2026-10-01T09:00:00.000Z", question: null, provenance: null, sent: null };
    const elements = paneElements(await jobOfferPage(sources({ replies: [before, { at: replied.startedAt, question: null, provenance: replied, sent: SENT }] }), CANDIDATE, { id: OFFER, title: "DAF Lyon" }));

    expect(elements.map((element) => [element.kind, element.sent])).toEqual([
      ["job_offer", undefined],
      ["coach_reply", null],
      ["coach_reply", SENT],
    ]);
    expect(elements[0]).not.toHaveProperty("sent");
  });

  it("shows an offer from before Provenance was kept as « modèle non enregistré », nothing served", async () => {
    const elements = paneElements(await jobOfferPage(sources({ offers: {} }), CANDIDATE, { id: OFFER, title: "DAF Lyon" }));

    expect(elements[0]).toEqual({ kind: "job_offer", name: "DAF Lyon", at: null, end: { state: "done" }, served: null });
    expect(elements[1]?.served).toMatchObject({ tokens: 2100, ms: 6400 });
  });

  it("serves the browser its entries (#808): never a Provenance, a cost in euros, prompt, AI task, Playbook Agent, Outcome or technical error; ids only in the pages' addresses", async () => {
    const served = [
      servedEntries(await jobOfferPage(sources(), CANDIDATE, { id: OFFER, title: "DAF Lyon" })),
      servedEntries(await applicationPage(sources(), CANDIDATE, { id: APPLICATION, jobOffer: { id: OFFER, title: "DAF Lyon" } }, [{ kind: "tailored_cv", at: new Date("2026-10-22T09:00:00Z") }])),
      servedEntries(await profilePage(sources(), CANDIDATE, { id: PROFILE }, [{ kind: "action_card" }])),
      servedEntries(await jobSearchPage(sources(), [{ id: JOB_SEARCH, startedAt: new Date("2026-10-20T08:00:00Z"), results: [{ jobOffer: { id: OFFER, title: "DAF Lyon" } }] }])),
    ];
    const props = JSON.stringify(served, (key, value) => (key === "href" ? "<page>" : value));

    expect(props).not.toMatch(/€|\beur\b|prompt|playbook|agent|setting|coaching|guardrail|offer_analysis|"(task|outcome|provider|endpoint|steps":\[\{"kind|startedAt|wallMs)"?:|error/i);
    for (const id of [OFFER, APPLICATION, PROFILE, CANDIDATE, JOB_SEARCH]) expect(props).not.toContain(id);
    expect(props).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-/i);
    // Each entry links to its object's page.
    expect(served[3]!.map(({ kind, object }) => [kind, object.href])).toEqual([
      ["job_offer", `/recherches/${JOB_SEARCH}/offres/${OFFER}`],
      ["job_search", `/recherches/${JOB_SEARCH}`],
    ]);
  });

  it("links a Job Search's page's Job Offers to the run that found it, and counts the offers it kept (#808)", async () => {
    const entries = servedEntries(
      await jobSearchPage(sources(), [{ id: JOB_SEARCH, startedAt: new Date("2026-10-20T08:00:00Z"), results: [{ jobOffer: { id: OFFER, title: "DAF Lyon" } }] }], { candidateId: CANDIDATE, jobSearchId: JOB_SEARCH }),
    );
    const search = entries.find((entry) => entry.kind === "job_search")!;
    expect(entries.map(({ kind, after, question }) => ({ kind, after, question }))).toEqual([
      { kind: "coach_reply", after: undefined, question: "Que pensez-vous de cette offre ?" },
      { kind: "job_offer", after: search.key, question: undefined },
      { kind: "job_search", after: undefined, question: undefined },
    ]);
    expect(search.result).toMatchObject({ offers: 1 });
    expect(search.cost.quota).toBe("jobSearches");
  });

  it("gives a Profile's page its Master CV Versions, the ATS Score « suite de » the version it scored (#808), Version 1 its creation (#810)", async () => {
    const at = new Date("2026-10-24T09:00:00Z");
    const entries = servedEntries(
      await profilePage(sources({ replies: [] }), CANDIDATE, { id: PROFILE }, [{ kind: "ats_score", at, provenance: rulesProvenance("ats_score", { at }), scored: 2, result: { score: 71 } }], [
        { version: 2, savedAt: new Date("2026-10-24T08:59:00Z"), restoredFrom: null, origin: { cardId: "card-1" }, href: `/profils/${PROFILE}/versions/2` },
        { version: 1, savedAt: new Date("2026-10-20T08:00:00Z"), restoredFrom: null, href: `/profils/${PROFILE}/versions/1` },
      ]),
    );
    expect(entries.map(({ key, after, card }) => ({ key, after, card }))).toEqual([
      { key: "ats_score:2026-10-24T09:00:00.000Z", after: "master_cv_version:2", card: undefined },
      { key: "master_cv_version:2", after: undefined, card: "card-1" },
      { key: "profile_creation", after: undefined, card: undefined },
    ]);
    expect(entries[2]).toMatchObject({ object: { href: `/profils/${PROFILE}` }, result: { version: 1 } });
  });

  it("shows each Job Search shown on `/recherches[/id]`, « non enregistré » until its slice lands, and the Job Offers it found", async () => {
    const elements = paneElements(await jobSearchPage(sources(), [
      { startedAt: new Date("2026-10-20T08:00:00Z"), results: [{ jobOffer: { id: OFFER, title: "DAF Lyon" } }, { jobOffer: { id: OTHER_OFFER, title: "DAF Paris" } }] },
    ]));

    expect(elements.map(({ kind, name, at, served }) => ({ kind, name, at, recorded: served !== null }))).toEqual([
      { kind: "job_search", name: undefined, at: "2026-10-20T08:00:00.000Z", recorded: false },
      { kind: "job_offer", name: "DAF Lyon", at: "2026-10-23T10:00:00.000Z", recorded: true },
      { kind: "job_offer", name: "DAF Paris", at: null, recorded: false },
    ]);
  });

  it("shows a Job Search's run Provenance once kept (#354), « non enregistré » before", async () => {
    const run: Provenance = { ...read, steps: [{ kind: "rules", activity: "compute", rule: "match_score", ms: 2, at: "2026-10-23T10:00:10.000Z", outcome: "ok", count: 1 }] };
    const elements = paneElements(await jobSearchPage(sources(), [
      { startedAt: new Date("2026-10-20T08:00:00Z"), provenance: run, results: [{ jobOffer: { id: OFFER, title: "DAF Lyon" } }] },
      { startedAt: new Date("2026-10-19T08:00:00Z"), provenance: null, results: [] },
    ]));

    expect(elements.map(({ kind, served }) => ({ kind, recorded: served !== null }))).toEqual([
      { kind: "job_search", recorded: true },
      { kind: "job_offer", recorded: true },
      { kind: "job_search", recorded: false },
    ]);
  });

  it("says a failed Job Search failed, with why, and a stopped one stopped, though each kept its Job Offers (#368)", async () => {
    const run: Provenance = { ...read, steps: [{ kind: "tool", activity: "read", tool: "job-site", ms: 900, at: "2026-10-23T10:00:05.000Z", outcome: "ok", count: 1 }] };
    const elements = paneElements(await jobSearchPage(sources(), [
      { startedAt: new Date("2026-10-23T10:00:00Z"), status: "failed", failure: "discovery_failed", provenance: run, results: [{ jobOffer: { id: OFFER, title: "DAF Lyon" } }] },
      { startedAt: new Date("2026-10-22T08:00:00Z"), status: "failed", failure: null, provenance: null, results: [] },
      { startedAt: new Date("2026-10-21T08:00:00Z"), status: "stopped", failure: null, provenance: run, results: [] },
      { startedAt: new Date("2026-10-20T08:00:00Z"), status: "done", failure: null, provenance: run, results: [] },
    ]));

    expect(elements.map(({ kind, end }) => ({ kind, end }))).toEqual([
      { kind: "job_search", end: { state: "failed", at: "2026-10-23T10:00:09.100Z", reason: "jobSearch.failureReasons.discovery_failed" } },
      { kind: "job_offer", end: { state: "done" } },
      { kind: "job_search", end: { state: "failed", at: null, reason: "jobSearch.failureReasons.other" } },
      // Stopped between two steps: none of its steps says so, its status does.
      { kind: "job_search", end: { state: "stopped", at: "2026-10-23T10:00:09.100Z", reason: null } },
      { kind: "job_search", end: { state: "done" } },
    ]);
  });

  it("shows `/job-digests/[id]`'s Job Digest, « non enregistré », and the Job Offers it brought", async () => {
    const elements = paneElements(await jobDigestPage(sources(), CANDIDATE, { id: JOB_DIGEST, sentAt: new Date("2026-10-21T06:00:00Z"), results: [{ jobOffer: { id: OFFER, title: "DAF Lyon" } }] }));

    expect(elements.map(({ kind, served }) => ({ kind, recorded: served !== null }))).toEqual([
      { kind: "job_digest", recorded: false },
      { kind: "job_offer", recorded: true },
      { kind: "coach_reply", recorded: true },
    ]);
  });

  it("counts with `/recherches/[id]` the Coach replies about its Job Search, never on the list of Job Searches (#600)", async () => {
    const search = { startedAt: new Date("2026-10-20T08:00:00Z"), results: [] };

    expect((paneElements(await jobSearchPage(sources(), [search], { candidateId: CANDIDATE, jobSearchId: JOB_SEARCH }))).map(({ kind }) => kind)).toEqual(["job_search", "coach_reply"]);
    expect((paneElements(await jobSearchPage(sources(), [search]))).map(({ kind }) => kind)).toEqual(["job_search"]);
  });

  it("counts with `/agenda` the Coach replies given with the Agenda In view (#600)", async () => {
    expect(paneElements(await agendaPage(sources(), CANDIDATE))).toMatchObject([{ kind: "coach_reply", at: "2026-10-23T10:40:00.000Z" }]);
    expect(paneElements(await agendaPage(sources(), "someone-else"))).toEqual([]);
  });

  it("shows a new Job Digest from its Provenance (#336): its Match Scores, « Calcul » with no model, then its top-up run", async () => {
    const scoring = rulesProvenance("match_score", { at: new Date("2026-10-21T06:00:00Z"), ms: 8 });
    const [alone] = paneElements(await jobDigestPage(sources(), CANDIDATE, { id: JOB_DIGEST, sentAt: new Date("2026-10-21T06:00:00Z"), provenance: scoring, results: [] }));
    const [toppedUp] = paneElements(await jobDigestPage(sources(), CANDIDATE, { id: JOB_DIGEST, sentAt: new Date("2026-10-21T06:00:00Z"), provenance: { ...read, steps: [...scoring.steps, ...read.steps] }, results: [] }));

    expect(alone).toMatchObject({ kind: "job_digest", at: "2026-10-21T06:00:00.000Z", served: { models: [], tools: [{ name: null, ms: 8 }] } });
    expect(byRulesOnly(alone!.served!)).toBe(true);
    expect(toppedUp!.served!.models.map((model) => model.name)).toEqual(["Perplexity", "Claude Haiku 4.5"]);
    expect(byRulesOnly(toppedUp!.served!)).toBe(false);
  });

  it("shows `/candidatures/[id]/*`'s Job Offer, what was made for it (« non enregistré » until their slices land) and the Coach replies about the Application", async () => {
    const elements = paneElements(await applicationPage(sources(), CANDIDATE, { id: APPLICATION, jobOffer: { id: OFFER, title: "DAF Lyon" } }, [
      { kind: "tailored_cv", at: new Date("2026-10-22T09:00:00Z") },
      { kind: "company_dossier" },
    ]));

    expect(elements.map(({ kind, at, served }) => ({ kind, at, recorded: served !== null }))).toEqual([
      { kind: "job_offer", at: "2026-10-23T10:00:00.000Z", recorded: true },
      { kind: "tailored_cv", at: "2026-10-22T09:00:00.000Z", recorded: false },
      { kind: "company_dossier", at: null, recorded: false },
      { kind: "coach_reply", at: "2026-10-23T10:40:00.000Z", recorded: true },
    ]);
  });

  it("shows `/profils/[id]/*`'s ATS Score and ATS Fix cards as « Calcul » with no model, and an Action Card proposed before as « non enregistré » (#336)", async () => {
    const at = new Date("2026-10-24T09:00:00Z");
    const elements = paneElements(await profilePage(sources({ replies: [] }), CANDIDATE, { id: PROFILE }, [
      { kind: "ats_score", provenance: rulesProvenance("ats_score", { at }) },
      { kind: "action_card", name: "Ajoutez « IFRS » à vos compétences", provenance: rulesProvenance("ats_fixes", { at, ms: 2 }) },
      { kind: "action_card", name: "Ajoutez « SAP » à vos compétences", at, provenance: null },
    ]));

    expect(elements.map(({ kind, name, served }) => ({ kind, name, byRules: served ? byRulesOnly(served) : null }))).toEqual([
      { kind: "ats_score", name: undefined, byRules: true },
      { kind: "action_card", name: "Ajoutez « IFRS » à vos compétences", byRules: true },
      { kind: "action_card", name: "Ajoutez « SAP » à vos compétences", byRules: null },
    ]);
    expect(elements.flatMap((element) => element.served?.models ?? [])).toEqual([]);
    expect(elements.map((element) => element.served?.tools ?? null)).toEqual([[{ name: null, ms: null }], [{ name: null, ms: 2 }], null]);
  });

  it("shows `/candidatures/[id]/*`'s Follow-up card with the model that wrote it (#336)", async () => {
    const wrote: Provenance = {
      v: 1,
      steps: [{ kind: "ai", activity: "write", task: "writing", provider: "anthropic", endpoint: "bedrock eu-north-1", model: "anthropic.claude-sonnet-5", tokens: { input: 900, output: 120 }, ms: 2100, at: "2026-11-12T06:00:00.000Z", outcome: "ok", count: 1 }],
      sites: [],
      startedAt: "2026-11-12T06:00:00.000Z",
      wallMs: 2100,
    };
    const elements = paneElements(await applicationPage(sources({ replies: [] }), CANDIDATE, { id: APPLICATION, jobOffer: { id: OFFER, title: "DAF Lyon" } }, [
      { kind: "action_card", name: "Relancer : DAF Lyon", provenance: wrote },
    ]));

    expect(elements[1]).toMatchObject({ kind: "action_card", name: "Relancer : DAF Lyon", at: "2026-11-12T06:00:00.000Z", served: { models: [{ name: "Claude Sonnet 5", tokens: 1020 }] } });
  });

  it("shows `/profils/[id]/*`'s Action Cards, « non enregistré », and the Coach replies about the Profile", async () => {
    const elements = paneElements(await profilePage(sources(), CANDIDATE, { id: PROFILE }, [{ kind: "action_card", at: new Date("2026-10-19T09:00:00Z") }]));

    expect(elements.map(({ kind, served }) => ({ kind, recorded: served !== null }))).toEqual([
      { kind: "action_card", recorded: false },
      { kind: "coach_reply", recorded: true },
    ]);
  });

  describe("Company Dossier and a Master CV read from a file (#335)", () => {
    const REGISTER = { kind: "web" as const, domain: "annuaire-entreprises.data.gouv.fr", links: ["https://annuaire-entreprises.data.gouv.fr/entreprise/552100554"] };
    const at = "2026-10-24T08:00:00.000Z";

    it("shows `/candidatures/[id]/dossier`'s Company Dossier with what built it and its sites, and one built before as « non enregistré » with the sites its source names", async () => {
      const built: Provenance = {
        v: 1,
        steps: [{ kind: "tool", activity: "search", tool: "recherche-entreprises", ms: 300, at, outcome: "ok", count: 1 }],
        sites: [REGISTER],
        startedAt: at,
        wallMs: 400,
      };
      const [, fresh] = paneElements(await applicationPage(sources({ replies: [] }), CANDIDATE, { id: APPLICATION, jobOffer: { id: OFFER, title: "DAF Lyon" } }, [{ kind: "company_dossier", provenance: built }]));
      const old = paneElements(await applicationPage(sources({ offers: {}, replies: [] }), CANDIDATE, { id: APPLICATION, jobOffer: { id: OFFER, title: "DAF Lyon" } }, [
        { kind: "company_dossier", at: new Date("2026-01-01T09:00:00Z"), provenance: null, sites: [REGISTER] },
      ]));

      expect(fresh).toMatchObject({ kind: "company_dossier", at, served: { sites: [REGISTER], tools: [{ name: "recherche-entreprises.api.gouv.fr" }] } });
      expect(old[1]).toEqual({ kind: "company_dossier", at: "2026-01-01T09:00:00.000Z", end: { state: "done" }, served: null, sites: [REGISTER] });
    });

    it("shows `/profils/[id]/*`'s Master CV, read from the Candidate's file, with the model that read it", async () => {
      const read: Provenance = {
        v: 1,
        steps: [{ kind: "ai", activity: "read", task: "cv_parsing", provider: "mistral", endpoint: "api.eu.mistral.ai", model: "mistral-medium-2508", tokens: { input: 1200, output: 600 }, ms: 4200, at, outcome: "ok", count: 1 }],
        sites: [{ kind: "candidate", links: [] }],
        startedAt: at,
        wallMs: 4300,
      };
      const [masterCv] = paneElements(await profilePage(sources({ replies: [] }), CANDIDATE, { id: PROFILE }, [{ kind: "master_cv", provenance: read }]));

      expect(masterCv).toMatchObject({ kind: "master_cv", at, served: { models: [{ ids: ["mistral-medium-2508"], tokens: 1800 }], sites: [{ kind: "candidate", links: [] }], ms: 4300 } });
    });
  });

  it("lists a Coach reply saved with nothing kept as « modèle non enregistré »", async () => {
    const elements = paneElements(await jobOfferPage(sources({ replies: [{ at: "2026-09-01T08:00:00.000Z", question: null, provenance: null, sent: null }] }), CANDIDATE, { id: OFFER, title: "DAF Lyon" }));

    expect(elements[1]).toEqual({ kind: "coach_reply", at: "2026-09-01T08:00:00.000Z", end: { state: "done" }, sent: null, served: null });
  });
});

describe("the Application's Tailored Documents, as AI Activity reads them on its pages (#334)", () => {
  const written = (model: string): Provenance => ({
    v: 1,
    steps: [{ kind: "ai", activity: "write", task: "writing", provider: "mistral", endpoint: "api.eu.mistral.ai", model, tokens: { input: 4000, output: 900 }, ms: 8200, at: "2026-10-23T10:40:00.000Z", outcome: "ok", count: 1 }],
    sites: [],
    startedAt: "2026-10-23T10:40:00.000Z",
    wallMs: 8200,
  });
  const day = (hour: number) => new Date(Date.UTC(2026, 9, 23, hour));

  it("is the saved Tailored CV, the proposal under review, the Cover Letter and the Outreach Message, each with its Provenance and when it was written", async () => {
    const made = tailoredDocumentsMade(
      { saved: { savedAt: day(9), provenance: written("mistral-large-latest") }, proposal: { proposedAt: day(10), provenance: written("mistral-medium-latest") } },
      { coverLetter: { draftedAt: day(11), provenance: written("mistral-large-latest") }, outreachMessage: { draftedAt: day(12), provenance: null } },
    );
    expect(made.map(({ kind, at, provenance }) => ({ kind, at, model: provenance?.steps[0]?.kind === "ai" ? provenance.steps[0].model : null }))).toEqual([
      { kind: "tailored_cv", at: day(9), model: "mistral-large-latest" },
      { kind: "tailored_cv", at: day(10), model: "mistral-medium-latest" },
      { kind: "tailored_documents", at: day(11), model: "mistral-large-latest" },
      { kind: "tailored_documents", at: day(12), model: null },
    ]);

    // As Activity shows them: the models that wrote them, their tokens and time; one written before #334, « modèle non enregistré ».
    const elements = paneElements(await applicationPage(sources({ offers: {}, replies: [] }), "candidate-1", { id: "application-1", jobOffer: { id: "offer-1", title: "DAF" } }, made));
    expect(elements.slice(1).map((element) => element.served?.models.map((model) => model.name) ?? null)).toEqual([["Mistral Large"], ["Mistral Medium"], ["Mistral Large"], null]);
    expect(elements.slice(1).map((element) => element.served && { tokens: element.served.tokens, ms: element.served.ms })).toEqual([
      { tokens: 4900, ms: 8200 },
      { tokens: 4900, ms: 8200 },
      { tokens: 4900, ms: 8200 },
      null,
    ]);
  });

  it("is nothing when none was written yet", () => {
    expect(tailoredDocumentsMade(null, null)).toEqual([]);
    expect(tailoredDocumentsMade({ saved: null, proposal: null }, { coverLetter: null, outreachMessage: null })).toEqual([]);
  });
});
