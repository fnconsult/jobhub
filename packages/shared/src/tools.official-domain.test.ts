import { describe, expect, it } from "vitest";
import { HOSTS, recipientList, toolLogoDomains, toolOfSite, TOOLS, type Tool, aiProviderEntity, entityOfTool, externalApiEntity, jobOfferVendor, toolEntity } from "./tools";

/** A domain as the logo store keeps it (ADR-0126): lower case, no scheme, no path, no `www.`. */
const DOMAIN = /^(?!www\.)[a-z0-9-]+(\.[a-z0-9-]+)+$/;

describe("a Tool's Official domain (ADR-0126 point 4, #1271)", () => {
  it("is its vendor's own domain, for every Tool with one: its logo is fetched there", () => {
    const domains = Object.fromEntries((TOOLS as readonly Tool[]).filter((tool) => tool.officialDomain).map((tool) => [tool.id, tool.officialDomain]));
    expect(domains).toEqual({
      anthropic: "anthropic.com",
      "anthropic-bedrock": "aws.amazon.com",
      "anthropic-vertex": "cloud.google.com",
      mistral: "mistral.ai",
      openai: "openai.com",
      perplexity: "perplexity.ai",
      brave: "brave.com",
      tavily: "tavily.com",
      "france-travail": "francetravail.fr",
      "fantastic-jobs": "fantastic.jobs",
      greenhouse: "greenhouse.com",
      lever: "lever.co",
      ashby: "ashbyhq.com",
      teamtailor: "teamtailor.com",
      apec: "apec.fr",
      lusha: "lusha.com",
      kaspr: "kaspr.io",
      apollo: "apollo.io",
      "cal-com": "cal.com",
      stripe: "stripe.com",
      "brevo-api": "brevo.com",
      "brevo-smtp": "brevo.com",
      google: "google.com",
      apple: "apple.com",
      microsoft: "microsoft.com",
      apns: "developer.apple.com",
      fcm: "firebase.google.com",
      "logo-dev": "logo.dev",
      github: "github.com",
    });
    for (const domain of Object.values(domains)) expect(domain).toMatch(DOMAIN);
  });

  // Each `officialDomain: null` says why in a comment: apps/web/src/tools/official-domain-comments.test.ts reads the catalogue.
  it("is none, said so, for the State's services (never the Marianne, #318 §7), Jobbbox's own code and a Tool of many sites", () => {
    const none = (TOOLS as readonly Tool[]).filter((tool) => tool.officialDomain === null).map((tool) => tool.id);
    expect(none).toEqual([
      // Jobbbox's own code: the Coach Actions (ADR-0077)
      "applications", "agenda", "profile", "job-searches", "job-digests", "documents",
      // many sites, each its own logo (#1269)
      "job-site",
      // the State's
      "recherche-entreprises",
      // Jobbbox's own
      "email-intake",
      // any OpenID Connect provider an Administrator sets up
      "oidc",
      // Jobbbox's own
      "two-step-verification",
      // the State's
      "geo-api-gouv", "insee-naf", "rome-open-data",
      // Jobbbox's own worker
      "entity-logos",
    ]);
    for (const tool of TOOLS as readonly Tool[]) expect(tool.officialDomain, tool.id).not.toBeUndefined();
  });

  it("is never a third party's logo address: a domain, which Jobbbox serves the logo of from its own origin", () => {
    for (const tool of TOOLS as readonly Tool[]) expect(tool).not.toHaveProperty("logo");
  });

  it("is fetched for each Tool and Host once, when the worker starts (`toolLogoDomains`)", () => {
    const domains = toolLogoDomains();
    expect(new Set(domains).size).toBe(domains.length);
    expect(domains).toEqual(expect.arrayContaining(["anthropic.com", "francetravail.fr", "brevo.com", "hostinger.com", "scaleway.com"]));
    expect(domains).not.toContain(null);
    expect(domains).toHaveLength(28 + HOSTS.length);
  });
});

describe("the entity a Tool shows the Entity Logo of, beside its name (ADR-0126 point 5)", () => {
  it("is a Tool's name and Official domain; its Monogram where it has none", () => {
    expect(entityOfTool(TOOLS.find((tool) => tool.id === "france-travail"))).toEqual({ name: "France Travail", domain: "francetravail.fr" });
    expect(entityOfTool(TOOLS.find((tool) => tool.id === "geo-api-gouv"))).toEqual({ name: "geo.api.gouv.fr", domain: null });
  });

  it("is none for Jobbbox's own Coach Actions, which keep their glyph, and for an unknown Tool", () => {
    expect(entityOfTool(TOOLS.find((tool) => tool.id === "applications"))).toBeNull();
    expect(entityOfTool(undefined)).toBeNull();
  });

  it("is found by a site of its Official domain: the source of a Job Offer it gave", () => {
    expect(toolOfSite("https://candidat.francetravail.fr/offres/recherche/detail/123")?.id).toBe("france-travail");
    expect(toolOfSite("https://www.apec.fr/candidat/offre.html")?.id).toBe("apec");
    expect(toolOfSite("https://jobs.lever.co/acme/1")?.id).toBe("lever");
    expect(toolOfSite("https://notfrancetravail.fr/x")).toBeUndefined();
    expect(toolOfSite("https://www.welcometothejungle.com/fr/jobs/1")).toBeUndefined();
    expect(toolOfSite("not a url")).toBeUndefined();
  });

  it("is a Job Offer's vendor, wherever its source is shown (Job Search, Job Digest, the Offer box, web and app)", () => {
    expect(jobOfferVendor("https://candidat.francetravail.fr/offres/recherche/detail/123")).toEqual({ name: "France Travail", domain: "francetravail.fr" });
    expect(jobOfferVendor("https://www.welcometothejungle.com/fr/jobs/1")).toBeNull();
    expect(jobOfferVendor(null)).toBeNull();
    expect(jobOfferVendor(undefined)).toBeNull();
  });

  it("is found by a Tool's id where a label names it: Stripe, Cal.com, a contact-data provider", () => {
    expect(toolEntity("stripe")).toEqual({ name: "Stripe", domain: "stripe.com" });
    expect(toolEntity("cal-com")).toEqual({ name: "Cal.com", domain: "cal.com" });
    expect(toolEntity("lusha")).toEqual({ name: "Lusha", domain: "lusha.com" });
    expect(toolEntity("applications")).toBeNull();
    expect(toolEntity("nobody")).toBeNull();
  });
});

describe("the entity of a provider as a call is recorded, in the Back Office (#1268)", () => {
  it("is an AI provider's, by the id AI Usage records (`anthropic`, `mistral`): its first AI Tool's name and Official domain", () => {
    expect(aiProviderEntity("anthropic")).toEqual({ name: "Claude (Anthropic API)", domain: "anthropic.com" });
    expect(aiProviderEntity("mistral")).toEqual({ name: "Mistral AI", domain: "mistral.ai" });
    expect(aiProviderEntity("tavily")).toEqual({ name: "Tavily", domain: "tavily.com" });
    expect(aiProviderEntity("nobody")).toBeNull();
  });

  it("is an external API's, by the provider its calls are recorded under, its Monogram where its Tool has no Official domain", () => {
    expect(externalApiEntity("france_travail")).toEqual({ name: "France Travail", domain: "francetravail.fr" });
    expect(externalApiEntity("lusha")).toEqual({ name: "Lusha", domain: "lusha.com" });
    expect(externalApiEntity("anthropic_bedrock")).toEqual({ name: "Claude (AWS Bedrock)", domain: "aws.amazon.com" });
    expect(externalApiEntity("recherche_entreprises")).toEqual({ name: "recherche-entreprises.api.gouv.fr", domain: null });
    expect(externalApiEntity("nobody")).toBeNull();
  });
});

describe("the Recipient list's logos (ADR-0126 amends ADR-0064)", () => {
  it("gives each recipient its Official domain: its Host's or its Tool's", () => {
    const listed = recipientList(() => true);
    expect(listed.find((recipient) => recipient.id === "hostinger")?.domain).toBe("hostinger.com");
    expect(listed.find((recipient) => recipient.id === "anthropic")?.domain).toBe("anthropic.com");
    expect(listed.find((recipient) => recipient.id === "france-travail")?.domain).toBe("francetravail.fr");
  });
});
