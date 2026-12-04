import type { MasterCvContent } from "@jobhub/shared";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createApplications, migrateApplications, type Applications } from "../applications";
import { STARTING_PLAN_QUOTAS } from "../billing";
import { connectionString, startTestBilling, type TestBilling } from "../billing/test-support";
import type { CompanyDossier, CompanyDossierState, CompanyRef } from "../company-dossiers";
import { migrateCompanyDossiers } from "../company-dossiers";
import { createCompanyStore } from "../company-dossiers/companies";
import { createJobOffers, migrateJobOffers, type JobOffers } from "../job-offers";
import { createProfiles, migrateProfiles, type Profiles } from "../profiles";
import {
  CONTACT_RETENTION_DAYS,
  createEnrichedContacts,
  eraseContactPerson,
  migrateEnrichedContacts,
  purgeExpiredEnrichedContacts,
  type CompanyDossierSource,
  type EnrichedContacts,
} from "./index";
import { ContactProviderError, type ContactDetails, type ContactEnrichmentProvider, type FoundPerson, type PeopleSearch } from "./providers/types";

const masterCv: MasterCvContent = {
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

const OFFER = { source: { url: "https://www.apec.fr/offre/42" }, title: "DAF H/F", content: "Nous recherchons un DAF.", employer: "Acme Industrie", location: "Lyon" };

const DOSSIER: CompanyDossier = {
  source: "web",
  reliability: "less_reliable",
  employer: "Acme Industrie",
  builtAt: new Date("2026-10-01T10:00:00Z"),
  website: "https://www.acme-industrie.fr/",
  sources: [],
  news: [],
  newsSearched: true,
  suggestedContactRoles: ["hiring_manager", "hr_director", "talent_acquisition"],
};

const REGISTER_DOSSIER: CompanyDossier = {
  source: "french_register",
  reliability: "official",
  employer: "Acme Industrie",
  builtAt: new Date("2026-10-01T10:00:00Z"),
  siren: "552100554",
  name: "ACME INDUSTRIE",
  address: "12 avenue de Wagram 75017 Paris",
  financials: [],
  executiveRoles: [],
  suggestedContactRoles: ["hr_director"],
  news: [],
  newsSearched: true,
};

/** The company every Application of these tests is at, and a Target Company's view of it (no Application). */
const ACME: CompanyRef = { companyKey: "siren:552100554", name: "ACME INDUSTRIE" };
const AT_ACME = { company: ACME };

const CLAIRE: FoundPerson = { providerPersonId: "p-claire", name: "Claire M.", jobTitle: "DRH" };
const HUGO: FoundPerson = { providerPersonId: "p-hugo", name: "Hugo B.", jobTitle: "Responsable recrutement" };
const CLAIRE_DETAILS: ContactDetails = { providerPersonId: "p-claire", name: "Claire Martin", jobTitle: "DRH", emails: ["claire.martin@acme-industrie.fr"], phones: [] };

/** A provider answering from memory, recording what it was asked. */
function fakeProvider(overrides: Partial<ContactEnrichmentProvider> = {}) {
  const searches: PeopleSearch[] = [];
  const reveals: string[] = [];
  const details = new Map([[CLAIRE.providerPersonId, CLAIRE_DETAILS]]);
  const provider: ContactEnrichmentProvider = {
    id: "apollo",
    findPeople: async (search) => {
      searches.push(search);
      return [CLAIRE, HUGO];
    },
    getContactDetails: async ({ providerPersonId }) => {
      reveals.push(providerPersonId);
      return details.get(providerPersonId) ?? null;
    },
    ...overrides,
  };
  return { provider, searches, reveals };
}

describe.skipIf(!connectionString)("Enriched Contacts (needs Postgres: DATABASE_URL)", () => {
  let t: TestBilling;
  let profiles: Profiles;
  let jobOffers: JobOffers;
  let applications: Applications;
  let dossiers: Map<string, CompanyDossierState>;
  let companyDossiers: CompanyDossierSource;
  let clock: { now: Date };
  let shared: boolean;
  let marie: string;
  let paul: string;
  let applicationId: string;
  let paulsApplicationId: string;

  function contactsWith(provider: ContactEnrichmentProvider | null): EnrichedContacts {
    return createEnrichedContacts(t.database, {
      applications,
      companyDossiers,
      quota: {
        allows: (id) => t.billing.allows(id, "enrichedContacts"),
        use: (id) => t.billing.use(id, "enrichedContacts"),
        release: (id) => t.billing.release(id, "enrichedContacts"),
        includes: (id) => t.billing.includes(id, "enrichedContacts"),
      },
      provider,
      shared: () => shared,
      now: () => clock.now,
    });
  }

  /** Lets the Free Plan have `count` Enriched Contacts a week, as the Premium Plan does. */
  const includeEnrichedContacts = (count: number | null) => t.billing.setPlanQuotas("free", { ...STARTING_PLAN_QUOTAS.free, enrichedContacts: count });
  const used = async (candidateId: string) => (await t.billing.entitlements(candidateId)).usedThisWeek.enrichedContacts;

  async function saveApplication(owner: string) {
    const profile = await profiles.create(owner, { masterCv, searchCriteria: { targetRole: "DAF", locations: ["Lyon"] } });
    if (!profile.ok) throw new Error("fixture refused");
    return saveOffer(owner, profile.profile.id, OFFER);
  }

  async function saveOffer(owner: string, profileId: string, offer: typeof OFFER) {
    const captured = await jobOffers.capture(offer);
    if (!captured.ok) throw new Error("fixture refused");
    const saved = await applications.save(owner, { jobOfferId: captured.jobOffer.id, profileId });
    if (!saved.ok) throw new Error("fixture Application refused");
    return saved.application.id;
  }

  /** Marie's Application on a Job Offer at `location`, its employer's Company Dossier built as `dossier`. */
  async function applicationAt(location: string, dossier: CompanyDossier) {
    const application = await applications.get(marie, applicationId);
    const id = await saveOffer(marie, application!.profile.id, { ...OFFER, source: { url: `https://www.apec.fr/offre/${encodeURIComponent(location)}` }, content: `Nous recherchons un DAF à ${location}.`, location });
    dossiers.set(id, { status: "built", dossier });
    return id;
  }

  /** Marie finds Claire and Hugo at Acme, and reveals Claire: her contact's id. */
  async function marieRevealsClaire(contacts: EnrichedContacts): Promise<string> {
    const found = await contacts.find(marie, applicationId);
    const claire = found.ok ? found.state.found.find((person) => person.name === "Claire M.") : undefined;
    const revealed = await contacts.reveal(marie, applicationId, claire!.id);
    if (!revealed.ok) throw new Error(`fixture reveal refused: ${JSON.stringify(revealed)}`);
    return claire!.id;
  }

  beforeEach(async () => {
    t = await startTestBilling();
    await migrateProfiles(t.database);
    await migrateJobOffers(t.database);
    await migrateApplications(t.database);
    await migrateCompanyDossiers(t.database);
    await migrateEnrichedContacts(t.database);
    profiles = createProfiles(t.database);
    jobOffers = createJobOffers(t.database);
    applications = createApplications(t.database, { jobOffers, profiles });
    dossiers = new Map();
    shared = false;
    const owned = async (owner: string, id: string) => (await applications.get(owner, id)) !== null;
    companyDossiers = {
      get: async (owner, id) => ((await owned(owner, id)) ? (dossiers.get(id) ?? { status: "not_built" }) : null),
      ofCompany: async () => ({ status: "built", dossier: REGISTER_DOSSIER }),
      companyOf: async (owner, id) => ((await owned(owner, id)) && dossiers.get(id)?.status === "built" ? ACME : null),
      canonical: async (company) => company,
    };
    clock = { now: new Date("2026-10-08T09:30:00Z") };
    marie = (await t.signUp("marie.dupont@example.fr")).id;
    paul = (await t.signUp("paul.martin@example.fr")).id;
    applicationId = await saveApplication(marie);
    dossiers.set(applicationId, { status: "built", dossier: DOSSIER });
    paulsApplicationId = await saveApplication(paul);
    dossiers.set(paulsApplicationId, { status: "built", dossier: DOSSIER });
  }, 60_000);
  afterEach(async () => {
    await t.stop();
  }, 60_000);

  it("is off when no provider is configured (or its DPA is not signed): nothing can be found or revealed", async () => {
    const contacts = contactsWith(null);
    await includeEnrichedContacts(20);

    expect(await contacts.get(marie, applicationId)).toEqual({ enabled: false, searchable: false, shared: false, searching: false, found: [], contacts: [] });
    expect(await contacts.find(marie, applicationId)).toEqual({ ok: false, error: "disabled" });
    // Said without an Application (#1157): a Target Company's contact search is not proposed.
    expect(contacts.availability()).toEqual({ enabled: false, searchable: false });
    expect(contactsWith(fakeProvider().provider).availability()).toEqual({ enabled: true, searchable: true });
  });

  it("finds people at the employer holding the Company Dossier's Suggested Contact Roles", async () => {
    const { provider, searches, reveals } = fakeProvider();
    const contacts = contactsWith(provider);
    await includeEnrichedContacts(20);

    const result = await contacts.find(marie, applicationId);

    expect(result).toMatchObject({
      ok: true,
      state: {
        enabled: true,
        searchable: true,
        searching: false,
        found: [
          { name: "Claire M.", jobTitle: "DRH", showable: false, source: { provider: "apollo", providerPersonId: "p-claire", foundAt: clock.now } },
          { name: "Hugo B.", jobTitle: "Responsable recrutement", showable: false, source: { provider: "apollo", providerPersonId: "p-hugo", foundAt: clock.now } },
        ],
        contacts: [],
      },
    });
    expect(searches).toHaveLength(1);
    expect(searches[0]).toMatchObject({ companyName: "Acme Industrie", companyDomain: "acme-industrie.fr" });
    expect(searches[0]!.jobTitles).toEqual(expect.arrayContaining(["DRH", "Directeur des ressources humaines", "Responsable recrutement", "Talent Acquisition"]));
    expect(reveals).toEqual([]);
    // Finding people reveals nothing: no Enriched Contact is counted yet.
    expect(await used(marie)).toBe(0);
  });

  it("looks for people in the country the Job Offer's location names", async () => {
    const { provider, searches } = fakeProvider();
    await includeEnrichedContacts(20);

    await contactsWith(provider).find(marie, await applicationAt("Londres, Royaume-Uni", REGISTER_DOSSIER));

    expect(searches[0]).toMatchObject({ country: "GB" });
  });

  it("looks in France for an employer from the French company register when the Job Offer's location names no country", async () => {
    const { provider, searches } = fakeProvider();
    await includeEnrichedContacts(20);

    await contactsWith(provider).find(marie, await applicationAt("Issy-les-Moulineaux", REGISTER_DOSSIER));

    expect(searches[0]).toMatchObject({ country: "FR" });
  });

  it("looks in the country the web Company Dossier gives when the Job Offer's location names none", async () => {
    const { provider, searches } = fakeProvider();
    await includeEnrichedContacts(20);

    await contactsWith(provider).find(marie, await applicationAt("Munich", { ...DOSSIER, country: "Allemagne" }));

    expect(searches[0]).toMatchObject({ country: "DE" });
  });

  it("narrows the search to no place at all, never a city, when no country is known", async () => {
    const { provider, searches } = fakeProvider();
    await includeEnrichedContacts(20);

    await contactsWith(provider).find(marie, applicationId);

    expect(Object.keys(searches[0]!).sort()).toEqual(["companyDomain", "companyName", "jobTitles", "limit"]);
    expect(JSON.stringify(searches[0])).not.toContain("Lyon");
  });

  it("is Premium only: a Plan without Enriched Contacts gets the Upgrade Prompt and the provider is not asked", async () => {
    const { provider, searches } = fakeProvider();
    const contacts = contactsWith(provider);

    expect(await contacts.find(marie, applicationId)).toEqual({
      ok: false,
      error: "quota_exceeded",
      refusal: { allowed: false, quota: "enrichedContacts", plan: "free", planName: { fr: "Gratuit", en: "Free" }, limit: 0, upgradeTo: "premium", upgradeToName: { fr: "Premium", en: "Premium" } },
    });
    expect(searches).toEqual([]);
  });

  it("needs a built Company Dossier to know who to look for", async () => {
    const contacts = contactsWith(fakeProvider().provider);
    await includeEnrichedContacts(20);
    dossiers.set(applicationId, { status: "not_built" });

    expect(await contacts.find(marie, applicationId)).toEqual({ ok: false, error: "no_dossier" });
  });

  it("reveals a found person's contact details, counted against the weekly Plan Quota, with their source and retrieval date", async () => {
    const { provider, reveals } = fakeProvider();
    const contacts = contactsWith(provider);
    await includeEnrichedContacts(20);
    const found = await contacts.find(marie, applicationId);
    const claire = found.ok ? found.state.found[0]! : undefined;
    clock.now = new Date("2026-10-08T10:00:00Z");

    const result = await contacts.reveal(marie, applicationId, claire!.id);

    expect(result).toMatchObject({
      ok: true,
      state: {
        found: [{ name: "Hugo B." }],
        contacts: [
          {
            id: claire!.id,
            name: "Claire Martin",
            jobTitle: "DRH",
            emails: ["claire.martin@acme-industrie.fr"],
            phones: [],
            reachedAt: new Date("2026-10-08T10:00:00Z"),
            outdated: false,
            note: null,
            source: { provider: "apollo", providerPersonId: "p-claire", retrievedAt: new Date("2026-10-08T10:00:00Z") },
          },
        ],
      },
    });
    expect(reveals).toEqual(["p-claire"]);
    expect(await used(marie)).toBe(1);
    expect(await contacts.contact(marie, applicationId, claire!.id)).toMatchObject({ name: "Claire Martin", emails: ["claire.martin@acme-industrie.fr"] });

    // Revealing it again neither asks the provider nor counts twice.
    await contacts.reveal(marie, applicationId, claire!.id);
    expect(reveals).toEqual(["p-claire"]);
    expect(await used(marie)).toBe(1);
  });

  it("stops at the weekly Plan Quota, before asking the provider", async () => {
    const { provider, reveals } = fakeProvider();
    const contacts = contactsWith(provider);
    await includeEnrichedContacts(1);
    const found = await contacts.find(marie, applicationId);
    const [claire, hugo] = found.ok ? found.state.found : [];
    await contacts.reveal(marie, applicationId, claire!.id);

    expect(await contacts.reveal(marie, applicationId, hugo!.id)).toMatchObject({ ok: false, error: "quota_exceeded", refusal: { quota: "enrichedContacts", limit: 1 } });
    expect(reveals).toEqual(["p-claire"]);
  });

  it("does not count a reveal the provider could not answer", async () => {
    const failing = fakeProvider({
      getContactDetails: async () => {
        throw new ContactProviderError("apollo", "rate_limited");
      },
    });
    const contacts = contactsWith(failing.provider);
    await includeEnrichedContacts(20);
    const found = await contacts.find(marie, applicationId);
    const [claire, hugo] = found.ok ? found.state.found : [];

    expect(await contacts.reveal(marie, applicationId, claire!.id)).toEqual({ ok: false, error: "unavailable" });
    // Hugo is unknown to the fake provider: no details.
    const working = contactsWith(fakeProvider().provider);
    expect(await working.reveal(marie, applicationId, hugo!.id)).toEqual({ ok: false, error: "no_details" });
    expect(await used(marie)).toBe(0);
  });

  it("cannot search with a provider that only enriches known profiles (Kaspr)", async () => {
    const contacts = contactsWith(fakeProvider({ id: "kaspr", findPeople: null }).provider);
    await includeEnrichedContacts(20);

    expect(await contacts.get(marie, applicationId)).toMatchObject({ enabled: true, searchable: false });
    expect(contacts.availability()).toEqual({ enabled: true, searchable: false });
    expect(await contacts.find(marie, applicationId)).toEqual({ ok: false, error: "search_unsupported" });
  });

  it("keeps an Application's contacts to its Candidate", async () => {
    const contacts = contactsWith(fakeProvider().provider);
    await includeEnrichedContacts(20);
    const found = await contacts.find(marie, applicationId);
    const claire = found.ok ? found.state.found[0]! : undefined;

    expect(await contacts.get(paul, applicationId)).toBeNull();
    expect(await contacts.find(paul, applicationId)).toEqual({ ok: false, error: "not_found" });
    expect(await contacts.reveal(paul, applicationId, claire!.id)).toEqual({ ok: false, error: "not_found" });
    expect(await contacts.contact(paul, applicationId, claire!.id)).toBeNull();
    expect(await contacts.reveal(marie, applicationId, "not-a-uuid")).toEqual({ ok: false, error: "not_found" });
  });

  it("keeps contacts by company, not by Application: a Target Company's « Contacts enrichis » are the same, with no Application", async () => {
    const { provider, searches } = fakeProvider();
    const contacts = contactsWith(provider);
    await includeEnrichedContacts(20);
    const claire = await marieRevealsClaire(contacts);

    const ofCompany = await contacts.get(marie, AT_ACME);

    expect(ofCompany).toMatchObject({ found: [{ name: "Hugo B." }], contacts: [{ id: claire, name: "Claire Martin" }] });
    // A search from the Target Company uses its own dossier, no Job Offer's place.
    expect(await contacts.find(marie, AT_ACME)).toMatchObject({ ok: true });
    expect(searches[1]).toMatchObject({ companyName: "ACME INDUSTRIE", country: "FR" });
    expect(await contacts.contact(marie, AT_ACME, claire)).toMatchObject({ name: "Claire Martin" });
  });

  describe("flag SHARED_ENRICHED_CONTACTS off (ADR-0122, until #1217)", () => {
    it("shows no Candidate's contact to another: Paul at the same company sees none of Marie's, and pays his own", async () => {
      const { provider, searches, reveals } = fakeProvider();
      const contacts = contactsWith(provider);
      await includeEnrichedContacts(20);
      const claire = await marieRevealsClaire(contacts);
      await contacts.setNote(marie, applicationId, claire, "Rencontrée au salon");

      for (const at of [paulsApplicationId, AT_ACME]) {
        expect(await contacts.get(paul, at)).toMatchObject({ shared: false, found: [], contacts: [] });
        expect(await contacts.contact(paul, at, claire)).toBeNull();
        expect(await contacts.reveal(paul, at, claire)).toEqual({ ok: false, error: "not_found" });
        expect(await contacts.show(paul, at, claire)).toEqual({ ok: false, error: "not_found" });
      }

      // His own search asks the provider again; his reveal of the same person too, and counts for him.
      const found = await contacts.find(paul, paulsApplicationId);
      expect(searches).toHaveLength(2);
      // As his search found her: never what Marie's reveal gave.
      const his = found.ok ? found.state.found.find((person) => person.name === "Claire M.") : undefined;
      expect(his).toMatchObject({ showable: false });
      const revealed = await contacts.reveal(paul, paulsApplicationId, his!.id);
      expect(revealed).toMatchObject({ ok: true, state: { contacts: [{ name: "Claire Martin", note: null }] } });
      expect(reveals).toEqual(["p-claire", "p-claire"]);
      expect(await used(paul)).toBe(1);
      expect(JSON.stringify(await contacts.get(paul, paulsApplicationId))).not.toContain("Rencontrée au salon");
    });

    it("keeps the details each Candidate revealed to them: another's reveal or refresh neither changes nor refreshes them", async () => {
      let answer: ContactDetails = { ...CLAIRE_DETAILS, emails: ["claire@old.example"] };
      const reveals: string[] = [];
      const { provider } = fakeProvider({
        getContactDetails: async ({ providerPersonId }) => {
          reveals.push(providerPersonId);
          return providerPersonId === CLAIRE.providerPersonId ? answer : null;
        },
      });
      const contacts = contactsWith(provider);
      await includeEnrichedContacts(20);
      // Paul revealed Claire 200 days ago: his contact is outdated.
      const revealedAt = clock.now;
      const found = await contacts.find(paul, paulsApplicationId);
      const claire = found.ok ? found.state.found.find((person) => person.name === "Claire M.")!.id : "";
      await contacts.reveal(paul, paulsApplicationId, claire);
      clock.now = new Date(clock.now.getTime() + 200 * 86_400_000);

      // Marie's own search finds her, and her reveal asks the provider, counted for her.
      answer = { ...CLAIRE_DETAILS, emails: ["claire.marie@acme-industrie.fr"] };
      await marieRevealsClaire(contacts);
      expect(reveals).toEqual(["p-claire", "p-claire"]);
      expect(await used(marie)).toBe(1);

      // Paul still has what he revealed, still outdated: nothing of Marie's reveal reached him, no free refresh.
      for (const at of [paulsApplicationId, AT_ACME]) {
        expect(await contacts.get(paul, at)).toMatchObject({
          contacts: [{ id: claire, emails: ["claire@old.example"], outdated: true, reachedAt: revealedAt, source: { retrievedAt: revealedAt } }],
        });
      }
      expect(await contacts.contact(paul, AT_ACME, claire)).toMatchObject({ emails: ["claire@old.example"], outdated: true });
      expect(JSON.stringify(await contacts.get(paul, AT_ACME))).not.toContain("claire.marie");

      // His refresh asks the provider and is his to pay; Marie keeps what she revealed.
      answer = { ...CLAIRE_DETAILS, emails: ["claire.paul@acme-industrie.fr"] };
      // (The quota's week runs on the real clock: his first reveal is still counted in it.)
      const paidByPaul = await used(paul);
      expect(await contacts.reveal(paul, AT_ACME, claire)).toMatchObject({ ok: true, state: { contacts: [{ id: claire, emails: ["claire.paul@acme-industrie.fr"], outdated: false }] } });
      expect(reveals).toEqual(["p-claire", "p-claire", "p-claire"]);
      expect(await used(paul)).toBe(paidByPaul + 1);
      expect(await used(marie)).toBe(1);
      expect(await contacts.get(marie, AT_ACME)).toMatchObject({ contacts: [{ id: claire, emails: ["claire.marie@acme-industrie.fr"] }] });
    });
  });

  describe("flag SHARED_ENRICHED_CONTACTS on", () => {
    beforeEach(() => {
      shared = true;
    });

    it("shows a contact already revealed and fresh with « Afficher »: no provider call, no quota, recorded", async () => {
      const { provider, searches, reveals } = fakeProvider();
      const contacts = contactsWith(provider);
      await includeEnrichedContacts(20);
      const claire = await marieRevealsClaire(contacts);
      clock.now = new Date("2026-11-20T09:00:00Z");

      // Paul sees the company's people, Claire showable, without any search of his.
      expect(await contacts.get(paul, AT_ACME)).toMatchObject({
        shared: true,
        found: [
          { id: claire, name: "Claire M.", showable: true },
          { name: "Hugo B.", showable: false },
        ],
        contacts: [],
      });
      const shown = await contacts.show(paul, AT_ACME, claire);

      expect(shown).toMatchObject({ ok: true, state: { contacts: [{ id: claire, name: "Claire Martin", emails: ["claire.martin@acme-industrie.fr"], reachedAt: clock.now }] } });
      expect(searches).toHaveLength(1);
      expect(reveals).toEqual(["p-claire"]);
      expect(await used(paul)).toBe(0);
      const [link] = (await t.database.query(`SELECT shown_at, revealed_at FROM candidate_contact WHERE candidate_id = $1`, [paul])).rows;
      expect(link).toEqual({ shown_at: clock.now, revealed_at: null });
      // « Révéler » on it does the same: free.
      expect(await contacts.reveal(paul, paulsApplicationId, claire)).toMatchObject({ ok: true });
      expect(reveals).toEqual(["p-claire"]);
      expect(await used(paul)).toBe(0);

      // What he showed is his: still there once contacts stop being shared.
      shared = false;
      expect(await contacts.get(paul, AT_ACME)).toMatchObject({ contacts: [{ id: claire, name: "Claire Martin", emails: ["claire.martin@acme-industrie.fr"] }] });
    });

    it("keeps « Afficher » to Plans that include Enriched Contacts (Premium), even with none left this week", async () => {
      const contacts = contactsWith(fakeProvider().provider);
      await includeEnrichedContacts(1);
      const claire = await marieRevealsClaire(contacts);

      // Paul has used his week's one: showing is still his.
      await t.billing.use(paul, "enrichedContacts");
      expect(await contacts.show(paul, AT_ACME, claire)).toMatchObject({ ok: true });

      await includeEnrichedContacts(0);
      const third = (await t.signUp("lea.bernard@example.fr")).id;
      expect(await contacts.show(third, paulsApplicationId, claire)).toEqual({ ok: false, error: "not_found" });
      expect(await contacts.show(third, AT_ACME, claire)).toMatchObject({ ok: false, error: "quota_exceeded", refusal: { quota: "enrichedContacts", limit: 0 } });
    });

    it("asks the provider again for a contact revealed more than 180 days ago: a refresh, paid by whoever starts it", async () => {
      const { provider, reveals } = fakeProvider();
      const contacts = contactsWith(provider);
      await includeEnrichedContacts(20);
      const claire = await marieRevealsClaire(contacts);
      clock.now = new Date(clock.now.getTime() + 181 * 86_400_000);

      expect(await contacts.get(paul, AT_ACME)).toMatchObject({ found: [{ id: claire, showable: false }, { name: "Hugo B." }] });
      expect(await contacts.get(marie, AT_ACME)).toMatchObject({ contacts: [{ id: claire, outdated: true }] });
      expect(await contacts.show(paul, AT_ACME, claire)).toEqual({ ok: false, error: "not_found" });
      expect(await contacts.reveal(paul, AT_ACME, claire)).toMatchObject({ ok: true, state: { contacts: [{ id: claire, outdated: false }] } });
      expect(reveals).toEqual(["p-claire", "p-claire"]);
      expect(await used(paul)).toBe(1);
      // Refreshed for Marie as well, who paid nothing more.
      expect(await contacts.get(marie, AT_ACME)).toMatchObject({ contacts: [{ id: claire, outdated: false }] });
    });

    it("runs one search at a time per company: a second Candidate meanwhile sees « Recherche en cours », no second call, no quota", async () => {
      let release!: () => void;
      const held = new Promise<void>((resolve) => (release = resolve));
      const searches: PeopleSearch[] = [];
      const { provider } = fakeProvider({
        findPeople: async (search) => {
          searches.push(search);
          await held;
          return [CLAIRE, HUGO];
        },
      });
      const contacts = contactsWith(provider);
      await includeEnrichedContacts(20);
      const first = contacts.find(marie, applicationId);
      // The first search holds the company once it has asked the provider.
      await expect.poll(() => searches.length).toBe(1);

      const second = await contacts.find(paul, AT_ACME);
      const meanwhile = await contacts.get(paul, paulsApplicationId);
      release();
      await first;

      expect(second).toMatchObject({ ok: true, state: { searching: true, found: [] } });
      expect(meanwhile).toMatchObject({ searching: true });
      expect(searches).toHaveLength(1);
      expect(await used(paul)).toBe(0);
      expect(await contacts.get(paul, AT_ACME)).toMatchObject({ searching: false, found: [{ name: "Claire M." }, { name: "Hugo B." }] });
    });
  });

  describe("private notes, on the Candidate's link only", () => {
    it("are read by their Candidate only: never by another, even with the contact shared", async () => {
      shared = true;
      const contacts = contactsWith(fakeProvider().provider);
      await includeEnrichedContacts(20);
      const claire = await marieRevealsClaire(contacts);

      expect(await contacts.setNote(marie, applicationId, claire, "  Rencontrée au salon  ")).toMatchObject({ ok: true, state: { contacts: [{ id: claire, note: "Rencontrée au salon" }] } });
      expect(await contacts.contact(marie, AT_ACME, claire)).toMatchObject({ note: "Rencontrée au salon" });

      await contacts.show(paul, AT_ACME, claire);
      expect(await contacts.contact(paul, AT_ACME, claire)).toMatchObject({ note: null });
      expect(JSON.stringify(await contacts.get(paul, AT_ACME))).not.toContain("salon");
      // Only on a contact one reached: not on someone merely found.
      const hugo = ((await contacts.get(paul, AT_ACME)) ?? { found: [] }).found.find((person) => person.name === "Hugo B.");
      expect(await contacts.setNote(paul, AT_ACME, hugo!.id, "x")).toEqual({ ok: false, error: "not_found" });
      // Emptied, it is gone.
      expect(await contacts.setNote(marie, AT_ACME, claire, "   ")).toMatchObject({ ok: true, state: { contacts: [{ note: null }] } });
    });
  });

  describe("retention, third parties' requests and account deletion", () => {
    it(`purges a contact ${CONTACT_RETENTION_DAYS} days after its last Reveal or « Afficher », and a person only found after as long`, async () => {
      shared = true;
      const contacts = contactsWith(fakeProvider().provider);
      await includeEnrichedContacts(20);
      const claire = await marieRevealsClaire(contacts);
      clock.now = new Date(clock.now.getTime() + 100 * 86_400_000);
      await contacts.show(paul, AT_ACME, claire);

      // 181 days after Marie's reveal, but 81 after Paul's « Afficher »: Claire stays; Hugo, only found, goes.
      const at = new Date(clock.now.getTime() + 81 * 86_400_000);
      expect(await purgeExpiredEnrichedContacts(t.database, at)).toBe(1);
      expect((await t.database.query(`SELECT name FROM company_contact`)).rows).toEqual([{ name: "Claire Martin" }]);

      expect(await purgeExpiredEnrichedContacts(t.database, new Date(clock.now.getTime() + 181 * 86_400_000))).toBe(1);
      expect((await t.database.query(`SELECT count(*)::int AS n FROM candidate_contact`)).rows).toEqual([{ n: 0 }]);
    });

    it("erases a person for every Candidate on their request, and their objection keeps them from being found or revealed again", async () => {
      shared = true;
      const { provider, reveals } = fakeProvider();
      const contacts = contactsWith(provider);
      await includeEnrichedContacts(20);
      const claire = await marieRevealsClaire(contacts);
      await contacts.show(paul, AT_ACME, claire);

      expect(await eraseContactPerson(t.database, { email: "Claire.Martin@acme-industrie.fr" }, { object: true, at: clock.now })).toEqual({ erased: 1 });

      expect(await contacts.get(marie, applicationId)).toMatchObject({ found: [{ name: "Hugo B." }], contacts: [] });
      expect(await contacts.get(paul, AT_ACME)).toMatchObject({ contacts: [] });
      // Found again by a search: left out.
      const again = await contacts.find(marie, applicationId);
      expect(again).toMatchObject({ ok: true, state: { found: [{ name: "Hugo B." }] } });
      expect(reveals).toEqual(["p-claire"]);
      expect((await t.database.query(`SELECT provider, provider_person_id, email FROM contact_objection`)).rows).toEqual([
        { provider: "apollo", provider_person_id: "p-claire", email: "claire.martin@acme-industrie.fr" },
      ]);
    });

    it("erases a person by an address only one Candidate's own reveal holds, and keeps that address from coming back", async () => {
      let answer: ContactDetails = { ...CLAIRE_DETAILS, emails: ["claire@old.example"] };
      const contacts = contactsWith(fakeProvider({ getContactDetails: async () => answer }).provider);
      await includeEnrichedContacts(20);
      const found = await contacts.find(paul, paulsApplicationId);
      await contacts.reveal(paul, paulsApplicationId, found.ok ? found.state.found[0]!.id : "");
      clock.now = new Date(clock.now.getTime() + 200 * 86_400_000);
      answer = CLAIRE_DETAILS;
      await marieRevealsClaire(contacts);

      expect(await eraseContactPerson(t.database, { email: "claire@old.example" }, { object: true, at: clock.now })).toEqual({ erased: 1 });

      expect(await contacts.get(paul, AT_ACME)).toMatchObject({ contacts: [] });
      expect(await contacts.get(marie, AT_ACME)).toMatchObject({ contacts: [] });
      expect((await t.database.query(`SELECT email FROM contact_objection ORDER BY email`)).rows).toEqual([{ email: "claire.martin@acme-industrie.fr" }, { email: "claire@old.example" }]);
    });

    it("erases without an objection: the person may be found again", async () => {
      const contacts = contactsWith(fakeProvider().provider);
      await includeEnrichedContacts(20);
      await marieRevealsClaire(contacts);

      expect(await eraseContactPerson(t.database, { provider: "apollo", providerPersonId: "p-claire" }, { object: false, at: clock.now })).toEqual({ erased: 1 });
      expect(await contacts.find(marie, applicationId)).toMatchObject({ ok: true, state: { found: [{ name: "Claire M." }, { name: "Hugo B." }] } });
    });

    it("deletes only the Candidate's links and notes with their account: the contact follows its own retention", async () => {
      shared = true;
      const contacts = contactsWith(fakeProvider().provider);
      await includeEnrichedContacts(20);
      const claire = await marieRevealsClaire(contacts);
      await contacts.setNote(marie, applicationId, claire, "Rencontrée au salon");

      await t.database.query(`DELETE FROM candidate WHERE id = $1`, [marie]);

      expect((await t.database.query(`SELECT count(*)::int AS n FROM candidate_contact`)).rows).toEqual([{ n: 0 }]);
      expect((await t.database.query(`SELECT name FROM company_contact ORDER BY name`)).rows).toEqual([{ name: "Claire Martin" }, { name: "Hugo B." }]);
      expect(JSON.stringify((await t.database.query(`SELECT * FROM company_contact`)).rows)).not.toContain(marie);
      expect(await contacts.get(paul, AT_ACME)).toMatchObject({ found: [{ id: claire, showable: true }, { name: "Hugo B." }] });
    });
  });

  it("follows its company into its SIREN when a name key is merged: one person, every Candidate's link and note joining it", async () => {
    const contacts = contactsWith(fakeProvider().provider);
    await includeEnrichedContacts(20);
    const byName = { company: { companyKey: "name:acme industrie", name: "Acme Industrie" } };
    // Marie found them under the company's name; Paul under its SIREN, and revealed Claire there.
    await contacts.find(marie, byName);
    const marieClaire = ((await contacts.get(marie, byName))?.found ?? []).find((person) => person.name === "Claire M.")!;
    await contacts.reveal(marie, byName, marieClaire.id);
    await contacts.setNote(marie, byName, marieClaire.id, "Rencontrée au salon");
    await contacts.find(paul, AT_ACME);

    await createCompanyStore(t.database).merge("name:acme industrie", ACME.companyKey);

    expect((await t.database.query(`SELECT DISTINCT company_key FROM company_contact`)).rows).toEqual([{ company_key: ACME.companyKey }]);
    expect((await t.database.query(`SELECT count(*)::int AS n FROM company_contact`)).rows).toEqual([{ n: 2 }]);
    expect(await contacts.get(marie, AT_ACME)).toMatchObject({ contacts: [{ name: "Claire Martin", note: "Rencontrée au salon" }], found: [{ name: "Hugo B." }] });
  });

  it("takes over the Enriched Contacts kept by Application: by employer, one link per Candidate, the newer kept", async () => {
    // As kept before ADR-0122: Marie and Paul each revealed Claire on their Application at Acme, Paul later.
    await t.database.query(`
      CREATE TABLE enriched_contact (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        application_id uuid NOT NULL REFERENCES application (id) ON DELETE CASCADE,
        provider text NOT NULL, provider_person_id text NOT NULL, name text NOT NULL, job_title text,
        emails text[] NOT NULL DEFAULT '{}', phones text[] NOT NULL DEFAULT '{}',
        found_at timestamptz NOT NULL, retrieved_at timestamptz,
        UNIQUE (application_id, provider, provider_person_id)
      )`);
    await t.database.query(
      `INSERT INTO enriched_contact (application_id, provider, provider_person_id, name, job_title, emails, found_at, retrieved_at) VALUES
         ($1, 'apollo', 'p-claire', 'Claire Martin', 'DRH', ARRAY['claire@old.example'], '2026-09-01T10:00:00Z', '2026-09-01T11:00:00Z'),
         ($1, 'apollo', 'p-hugo', 'Hugo B.', NULL, '{}', '2026-09-01T10:00:00Z', NULL),
         ($2, 'apollo', 'p-claire', 'Claire Martin', 'DRH', ARRAY['claire.martin@acme-industrie.fr'], '2026-09-20T10:00:00Z', '2026-09-20T11:00:00Z')`,
      [applicationId, paulsApplicationId],
    );

    await migrateEnrichedContacts(t.database);
    const contacts = contactsWith(fakeProvider().provider);

    const rows = (await t.database.query(`SELECT company_key, provider_person_id, emails, retrieved_at, last_reached_at FROM company_contact ORDER BY provider_person_id`)).rows;
    expect(rows).toEqual([
      { company_key: "name:acme industrie", provider_person_id: "p-claire", emails: ["claire.martin@acme-industrie.fr"], retrieved_at: new Date("2026-09-20T11:00:00Z"), last_reached_at: new Date("2026-09-20T11:00:00Z") },
      { company_key: "name:acme industrie", provider_person_id: "p-hugo", emails: [], retrieved_at: null, last_reached_at: null },
    ]);
    const links = (await t.database.query(`SELECT l.candidate_id, c.provider_person_id, l.revealed_at FROM candidate_contact l JOIN company_contact c ON c.id = l.company_contact_id ORDER BY 2, 3`)).rows;
    expect(links).toEqual([
      { candidate_id: marie, provider_person_id: "p-claire", revealed_at: new Date("2026-09-01T11:00:00Z") },
      { candidate_id: paul, provider_person_id: "p-claire", revealed_at: new Date("2026-09-20T11:00:00Z") },
      { candidate_id: marie, provider_person_id: "p-hugo", revealed_at: null },
    ]);
    // Contacts not shared: each keeps the details they revealed, Marie her older address.
    const byName = { company: { companyKey: "name:acme industrie", name: "Acme Industrie" } };
    expect(await contacts.get(marie, byName)).toMatchObject({ contacts: [{ name: "Claire Martin", emails: ["claire@old.example"], source: { retrievedAt: new Date("2026-09-01T11:00:00Z") } }], found: [{ name: "Hugo B." }] });
    expect(await contacts.get(paul, byName)).toMatchObject({ contacts: [{ name: "Claire Martin", emails: ["claire.martin@acme-industrie.fr"] }], found: [] });
    expect((await t.database.query(`SELECT to_regclass('enriched_contact') AS legacy`)).rows).toEqual([{ legacy: null }]);
    // Safe to run again.
    await migrateEnrichedContacts(t.database);
    expect((await t.database.query(`SELECT count(*)::int AS n FROM company_contact`)).rows).toEqual([{ n: 2 }]);
  });
});
