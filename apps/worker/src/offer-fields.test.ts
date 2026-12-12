import { createAiLayer } from "@jobhub/ai";
import { createFakeProvider, createMemoryUsageLog } from "@jobhub/ai/testing";
import type { JobOfferDetails } from "@jobhub/shared";
import { describe, expect, it } from "vitest";
import { completeOfferFields } from "./offer-fields";

/** An AI layer on a fake provider answering `reply` to every call, its AI Usage kept. */
function setUp(reply: string) {
  const provider = createFakeProvider({ reply });
  const usage = createMemoryUsageLog();
  const ai = createAiLayer({ providers: [provider], routes: { offer_analysis: "anthropic" }, usage, warn: () => {} });
  return { ai, provider, usage };
}

/** What the AI reads in the invented posting below. */
const READ = JSON.stringify({ contractType: "cdi", salaryMin: 45000, salaryMax: 55000, requiredExperienceYears: 5, skills: ["SAP", "Contrôle de gestion"], remoteWork: "hybrid", location: "Ailleurs" });

describe("completing a stated posting's fields by the AI (#1357)", () => {
  const stated: JobOfferDetails = {
    title: "Contrôleur de gestion (H/F)",
    content: "CDI basé à Villefranche-Exemple. Rémunération 45–55 k€. 5 ans d'expérience en contrôle de gestion. Maîtrise de SAP.",
    location: "Villefranche-Exemple",
  };

  it("reads the fields it does not state from its text alone, as the offer_analysis task of no Candidate, in AI Usage", async () => {
    const { ai, provider, usage } = setUp(READ);

    const details = await completeOfferFields(ai, stated);

    expect(details).toMatchObject({ contractType: "cdi", salary: { min: 45000, max: 55000 }, requiredExperienceYears: 5, skills: ["SAP", "Contrôle de gestion"], remoteWork: "hybrid" });
    expect(provider.calls).toHaveLength(1);
    expect(provider.calls[0]!.messages).toEqual([{ role: "user", content: `${stated.title}\n\n${stated.content}` }]);
    expect(usage.entries).toMatchObject([{ task: "offer_analysis", candidateId: null }]);
  });

  it("keeps what the posting states over what the AI reads", async () => {
    const { ai } = setUp(READ);

    const details = await completeOfferFields(ai, { ...stated, contractType: "cdd", salary: { min: 40000 } });

    expect(details).toMatchObject({ location: "Villefranche-Exemple", contractType: "cdd", salary: { min: 40000 }, requiredExperienceYears: 5 });
  });

  it("makes no AI call for a posting stating every field", async () => {
    const { ai, provider } = setUp(READ);
    const complete: JobOfferDetails = { ...stated, contractType: "cdi", salary: { min: 45000, max: 55000 }, requiredExperienceYears: 5, skills: ["SAP"], remoteWork: "on_site" };

    expect(await completeOfferFields(ai, complete)).toEqual(complete);
    expect(provider.calls).toEqual([]);
  });

  it("remote work alone unstated makes no AI call: a JSON-LD can only state full remote", async () => {
    const { ai, provider } = setUp(READ);
    const onSite: JobOfferDetails = { ...stated, contractType: "cdi", salary: { min: 45000, max: 55000 }, requiredExperienceYears: 5, skills: ["SAP"] };

    expect(await completeOfferFields(ai, onSite)).toEqual(onSite);
    expect(provider.calls).toEqual([]);
  });

  it("keeps the remote work the AI reads when another field calls it", async () => {
    const { ai, provider } = setUp(READ);
    const details = await completeOfferFields(ai, { ...stated, contractType: "cdi", requiredExperienceYears: 5, skills: ["SAP"] });

    expect(provider.calls).toHaveLength(1);
    expect(details).toMatchObject({ remoteWork: "hybrid", salary: { min: 45000, max: 55000 } });
  });

  it("an empty skills list or salary range is not stated", async () => {
    const { ai, provider } = setUp(READ);
    const details = await completeOfferFields(ai, { ...stated, contractType: "cdi", salary: {}, requiredExperienceYears: 5, skills: [], remoteWork: "on_site" });

    expect(provider.calls).toHaveLength(1);
    expect(details).toMatchObject({ salary: { min: 45000, max: 55000 }, skills: ["SAP", "Contrôle de gestion"] });
  });

  it("the AI failing leaves the posting as it states it, its fields unknown", async () => {
    const { ai } = setUp("pas du JSON");

    expect(await completeOfferFields(ai, stated)).toEqual(stated);
  });

  it("never changes the posting it is given", async () => {
    const { ai } = setUp(READ);
    const given = { ...stated };

    await completeOfferFields(ai, given);

    expect(given).toEqual(stated);
  });
});

describe("completing a posting a Job Search reads (#1357)", () => {
  it("is in AI Usage under the Candidate whose action it is, their data never sent", async () => {
    const { ai, provider, usage } = setUp(READ);

    await completeOfferFields(ai, { title: "Acheteur (H/F)", content: "Achats industriels en CDI." }, { candidateId: "cand-1" });

    expect(usage.entries).toMatchObject([{ task: "offer_analysis", candidateId: "cand-1" }]);
    expect(provider.calls[0]!.messages).toEqual([{ role: "user", content: "Acheteur (H/F)\n\nAchats industriels en CDI." }]);
  });
});
