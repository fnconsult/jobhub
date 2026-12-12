import { describe, expect, it } from "vitest";
import { hasQuota } from "./quota-refusals";
import { WORKDAY_SITE_TERMS } from "./search-sites";
import { BILLING_URL_SETTINGS, billingUrlSettingName, externalApiProvidersOf, HOSTS, isRecipientOutsideEu, LOCAL_ROUTE_GROUPS, localRouteTool, RECIPIENT_DATA, RECIPIENT_DATA_TEXT, type RecipientFacts, recipientList, type Tool, TOOL_CATEGORIES, toolById, toolOfUsage, TOOLS, toolsByCategory, TRANSFER_SAFEGUARD_TEXT, TRANSFER_SAFEGUARDS } from "./tools";

describe("the Tools", () => {
  it("are every external tool the app calls, grouped by category in the Back Office's order", () => {
    expect(toolsByCategory().map(({ category, tools }) => [category, tools.map((tool) => tool.id)])).toEqual([
      ["ai_model", ["anthropic", "anthropic-bedrock", "anthropic-vertex", "mistral", "openai"]],
      ["web_search", ["perplexity", "brave", "tavily"]],
      ["local_routes", ["applications", "agenda", "profile", "job-searches", "job-digests", "documents"]],
      ["job_discovery", ["france-travail", "fantastic-jobs", "greenhouse", "lever", "ashby", "teamtailor", "apec", "job-site", "email-intake"]],
      ["company_data", ["recherche-entreprises"]],
      ["contact_enrichment", ["lusha", "kaspr", "apollo"]],
      ["billing", ["stripe"]],
      ["scheduling",["cal-com"]],
      ["mail", ["brevo-api", "brevo-smtp"]],
      ["push", ["apns", "fcm"]],
      ["sign_in", ["google", "apple", "microsoft", "oidc", "two-step-verification"]],
      ["geolocation", ["geo-api-gouv"]],
      ["reference_data", ["insee-naf", "rome-open-data", "entity-logos", "logo-dev"]],
      ["delivery", ["github"]],
    ]);
  });

  it("never Workday: the « Sites d'emploi » Tool says Email intake and its Employer lookup never read it, with the terms why (ADR-0143, #1322)", () => {
    const sites = toolById("job-site")!;
    expect(sites.purpose.fr).toContain("Workday");
    expect(sites.purpose.fr).toContain(WORKDAY_SITE_TERMS.url);
    expect(sites.purpose.en).toContain("Workday");
    expect(sites.purpose.en).toContain(WORKDAY_SITE_TERMS.url);
    expect((TOOLS as readonly Tool[]).some((tool) => /workday/i.test(tool.id) || tool.officialDomain === "workday.com")).toBe(false);
  });

  it("never the SmartRecruiters API either: the « Sites d'emploi » Tool says so, with its robots.txt (#1320), and no Tool reads it", () => {
    const sites = toolById("job-site")!;
    for (const text of [sites.purpose.fr, sites.purpose.en]) {
      expect(text).toContain("SmartRecruiters");
      expect(text).toContain("https://api.smartrecruiters.com/robots.txt");
    }
    expect(toolById("smartrecruiters")).toBeUndefined();
  });

  it("leave no category empty", () => {
    expect(toolsByCategory().map(({ category }) => category)).toEqual([...TOOL_CATEGORIES]);
  });

  it("each have a unique id, a name and a purpose in French and in English", () => {
    expect(new Set(TOOLS.map((tool) => tool.id)).size).toBe(TOOLS.length);
    for (const tool of TOOLS) {
      expect(tool.name, tool.id).not.toBe("");
      expect(tool.purpose.fr, tool.id).not.toBe("");
      expect(tool.purpose.en, tool.id).not.toBe("");
      expect(tool.purpose.fr, tool.id).not.toBe(tool.purpose.en);
    }
  });

  it("say where they process data, without claiming the EU where it was not established", () => {
    expect(toolById("mistral")?.residency).toBe("eu");
    expect(toolById("anthropic")?.residency).toBe("outside_eu");
    expect(toolById("anthropic-bedrock")?.residency).toBe("eu");
    expect(toolById("perplexity")?.residency).toBe("outside_eu");
    expect(toolById("stripe")?.residency).toBe("outside_eu");
    expect(toolById("brevo-api")?.residency).toBe("unknown");
    // Email intake's reading of an email runs in the EU (ADR-0052): Brevo receives it on its EU servers.
    expect(toolById("email-intake")?.residency).toBe("eu");
    expect(toolById("oidc")?.residency).toBe("unknown");
    // A Swedish company whose careers sites' hosting was not established (#1321): not claimed in the EU.
    expect(toolById("teamtailor")).toMatchObject({ residency: "unknown", receivesPersonalData: false, residencyNote: { fr: expect.stringContaining("suédoise") } });
  });

  it("say whether they receive personal data, or queries drawn from it: a recipient (ADR-0064)", () => {
    const recipients = TOOLS.filter((tool) => tool.receivesPersonalData).map((tool) => tool.id);
    expect(recipients).toEqual([
      "anthropic",
      "anthropic-bedrock",
      "anthropic-vertex",
      "mistral",
      "openai",
      "perplexity",
      "brave",
      "tavily",
      // Job discovery's queries, drawn from the Search Criteria as web search's are (#338).
      "france-travail",
      "fantastic-jobs",
      "lusha",
      "kaspr",
      "apollo",
      "cal-com",
      "stripe",
      "brevo-api",
      "brevo-smtp",
      "email-intake",
      "google",
      "apple",
      "microsoft",
      "oidc",
      // A device's token and a notification's text (#698).
      "apns",
      "fcm",
    ]);
  });

  it("are a recipient outside the EU when they receive personal data outside it, or where it was not established (#548)", () => {
    const outside = (id: string) => isRecipientOutsideEu(toolById(id)!);
    expect(outside("anthropic")).toBe(true);
    expect(outside("perplexity")).toBe(true);
    expect(outside("stripe")).toBe(true);
    // Not established counts as outside the EU.
    expect(outside("brevo-api")).toBe(true);
    expect(outside("kaspr")).toBe(true);
    // Where Fantastic.jobs processes the queries was not found (#522).
    expect(outside("fantastic-jobs")).toBe(true);
    // In the EU.
    expect(outside("mistral")).toBe(false);
    expect(outside("anthropic-bedrock")).toBe(false);
    // Outside the EU or not established, but sent no personal data.
    expect(outside("greenhouse")).toBe(false);
    expect(outside("job-site")).toBe(false);
  });

  it("give the Recipient list's public facts for every Tool that receives personal data, but one Jobbbox runs itself (#338)", () => {
    for (const tool of TOOLS as readonly Tool[]) {
      if (!tool.receivesPersonalData) {
        expect(tool.recipient, tool.id).toBeUndefined();
        continue;
      }
      if (tool.hostedBy) {
        expect(tool.recipient, tool.id).toBeUndefined();
        expect(HOSTS.map((host) => host.id), tool.id).toContain(tool.hostedBy);
        continue;
      }
      expect(tool.recipient, tool.id).toBeDefined();
    }
    expect(toolById("email-intake")?.hostedBy).toBe("hostinger");
  });

  it("say the public facts in French and in English, in plain words, without a model version (ADR-0064); the logo is its Official domain's (ADR-0126)", () => {
    const listed = [...(TOOLS as readonly Tool[]).flatMap((tool) => (tool.recipient ? [tool.recipient] : [])), ...HOSTS.map((host) => host.recipient as RecipientFacts)];
    for (const facts of listed) {
      expect(facts.name, facts.name).not.toMatch(/\d/);
      expect(facts.data.length, facts.name).toBeGreaterThan(0);
      expect(facts.safeguards.length, facts.name).toBeGreaterThan(0);
      for (const text of [facts.purpose, facts.place, ...(typeof facts.entity === "string" ? [] : [facts.entity])]) {
        expect(text.fr, facts.name).not.toBe("");
        expect(text.en, facts.name).not.toBe("");
        expect(text.fr, facts.name).not.toBe(text.en);
      }
    }
    for (const kind of RECIPIENT_DATA) expect(RECIPIENT_DATA_TEXT[kind].en).not.toBe("");
    for (const safeguard of TRANSFER_SAFEGUARDS) expect(TRANSFER_SAFEGUARD_TEXT[safeguard].en).not.toBe("");
  });

  it("never say a recipient in the EU needs a safeguard, nor one outside it needs none", () => {
    for (const tool of TOOLS as readonly Tool[]) {
      if (!tool.recipient) continue;
      if (tool.residency === "eu") expect(tool.recipient.safeguards, tool.id).toContain("none_needed");
      else expect(tool.recipient.safeguards, tool.id).not.toContain("none_needed");
    }
  });

  it("name what Claude, Mistral and web search are sent: redacted, identity under EU AI Consent, queries only (ADR-0064)", () => {
    expect(toolById("anthropic")?.recipient?.data).toEqual(["redacted"]);
    expect(toolById("mistral")?.recipient?.data).toEqual(["identity_under_eu_ai_consent", "forwarded_emails"]);
    for (const id of ["perplexity", "brave", "tavily"]) expect(toolById(id)?.recipient?.data, id).toEqual(["queries_only"]);
    expect(toolById("anthropic")?.recipient?.entity).toBe("Anthropic Ireland, Limited");
  });

  it("name the keys they need, none for the public APIs", () => {
    expect(toolById("france-travail")?.keys).toEqual(["FRANCE_TRAVAIL_CLIENT_ID", "FRANCE_TRAVAIL_CLIENT_SECRET"]);
    expect(toolById("brave")?.keys).toEqual(["BRAVE_SEARCH_API_KEY"]);
    expect(toolById("greenhouse")?.keys).toEqual([]);
    expect(toolById("recherche-entreprises")?.keys).toEqual([]);
    expect(toolById("geo-api-gouv")?.keys).toEqual([]);
    expect(toolById("insee-naf")?.keys).toEqual([]);
    expect(toolById("rome-open-data")?.keys).toEqual([]);
    expect(toolById("entity-logos")?.keys).toEqual([]);
    // Email intake's door takes an email only with the secret its MTA sends (#442, #580).
    expect(toolById("email-intake")?.keys).toEqual(["EMAIL_INTAKE_INBOUND_SECRET"]);
  });

  it("name the Platform Settings they depend on, none for most", () => {
    const names = (id: string) => (toolById(id)?.settings ?? []).map((setting) => setting.name);
    // A Tool with a quota, its billing page too (#1123).
    expect(names("anthropic")).toEqual(["ANTHROPIC_ENDPOINT", "ANTHROPIC_BILLING_URL"]);
    expect(names("anthropic-bedrock")).toEqual(["ANTHROPIC_ENDPOINT", "BEDROCK_REGION", "ANTHROPIC_BEDROCK_BILLING_URL"]);
    expect(names("anthropic-vertex")).toEqual(["ANTHROPIC_ENDPOINT", "VERTEX_REGION", "VERTEX_PROJECT_ID", "ANTHROPIC_VERTEX_BILLING_URL"]);
    expect(names("openai")).toEqual(["OPENAI_DATA_RESIDENCY", "OPENAI_BILLING_URL"]);
    expect(names("mistral")).toEqual(["AI_IDENTITY_MODEL", "MISTRAL_BILLING_URL"]);
    const search = ["AI_WEB_SEARCH_PROVIDER", "AI_WEB_SEARCH_FALLBACK_PROVIDER"];
    // And the filters Job discovery sends every Search provider (#402).
    // And whether the AI Coach's Web lookup searches through it (#1159).
    const filters = ["JOB_DISCOVERY_COUNTRY", "JOB_DISCOVERY_MAX_POSTING_AGE_DAYS", "JOB_DISCOVERY_RESULTS_PER_QUERY", "COACH_WEB_LOOKUP_ENABLED"];
    // Each with the price of its billed unit (#403).
    expect(names("perplexity")).toEqual([...search, "PERPLEXITY_SEARCH_TYPE", "PERPLEXITY_QUERIES_PER_CALL", "AI_WEB_SEARCH_MODEL", "PERPLEXITY_FAST_SEARCH_PRICE_USD", "PERPLEXITY_SEARCH_PRICE_USD", "PERPLEXITY_BILLING_URL", ...filters]);
    expect(names("brave")).toEqual([...search, "BRAVE_MAX_PAGES", "BRAVE_SEARCH_PRICE_USD", "BRAVE_BILLING_URL", ...filters]);
    expect(names("tavily")).toEqual([...search, "TAVILY_SEARCH_DEPTH", "AI_WEB_SEARCH_MODEL", "TAVILY_CREDIT_PRICE_USD", "TAVILY_BILLING_URL", ...filters]);
    expect(names("brevo-api")).toEqual(["MAIL_FROM", "MAIL_TRANSPORT", "COACH_SEND_ENABLED", "COACH_SENDS_PER_DAY"]);
    // Jobbbox's own MTA receives the emails sent to the Forwarding addresses (#580), within Email intake's limits (#442).
    expect(names("email-intake")).toEqual(["EMAIL_INTAKE_DOMAIN", "EMAIL_INTAKE_MTA_IP_RANGES", "EMAIL_INTAKE_DAILY_CAP", "EMAIL_INTAKE_BROAD_FILTER_THRESHOLD", "EMAIL_INTAKE_EMPLOYER_LOOKUPS_PER_DAY", "EMAIL_INTAKE_EMPLOYER_LOOKUPS_PLATFORM_PER_DAY", "EMAIL_INTAKE_EMPLOYER_LOOKUP_FANTASTIC_MAX", "APPLICATION_EXCHANGES_ENABLED"]);
    expect(names("brevo-smtp")).toEqual(["MAIL_FROM", "MAIL_TRANSPORT", "COACH_SEND_ENABLED", "COACH_SENDS_PER_DAY"]);
    for (const id of ["lusha", "kaspr", "apollo"]) expect(names(id), id).toEqual(["CONTACT_ENRICHMENT_PROVIDER", "CONTACT_ENRICHMENT_DPA_SIGNED", `${id.toUpperCase()}_BILLING_URL`]);
    expect(names("stripe")).toEqual(["STRIPE_PRICE_STANDARD", "STRIPE_PRICE_PREMIUM", "STRIPE_PRICE_COACHING_SESSION", "STRIPE_PRICE_COACHING_SESSION_PREMIUM"]);
    const budget = ["JOB_DISCOVERY_BUDGET_JOB_OFFERS", "JOB_DISCOVERY_BUDGET_EUR", "JOB_DISCOVERY_BUDGET_SECONDS"];
    expect(names("job-site")).toEqual(budget);
    // La Bonne Boite's Target Companies (#406) are visited per the web search's settings (#402), on the Recherche web tab.
    expect(names("france-travail")).toEqual(budget);
    expect(names("fantastic-jobs")).toEqual(["FANTASTIC_JOBS_BILLING_URL"]);
    expect(names("greenhouse")).toEqual([]);
  });

  it("say which of their settings they cannot be called without, and which turn them off", () => {
    // Claude on Vertex is only called with ANTHROPIC_ENDPOINT=vertex, and needs its project.
    expect(toolById("anthropic-vertex")?.keys).toEqual([]);
    expect(toolById("anthropic-vertex")?.settings).toEqual([
      { name: "ANTHROPIC_ENDPOINT", enabledWhen: ["vertex"] },
      { name: "VERTEX_REGION" },
      { name: "VERTEX_PROJECT_ID", required: true },
      { name: "ANTHROPIC_VERTEX_BILLING_URL" },
    ]);
    // Only the chosen contact-enrichment provider is called, and only once its DPA is signed.
    expect(toolById("kaspr")?.settings).toEqual([
      { name: "CONTACT_ENRICHMENT_PROVIDER", enabledWhen: ["kaspr"] },
      { name: "CONTACT_ENRICHMENT_DPA_SIGNED", enabledWhen: ["true"] },
      { name: "KASPR_BILLING_URL" },
    ]);
    // MAIL_TRANSPORT=console writes emails to the server's log: Brevo is not called.
    expect(toolById("brevo-api")?.settings).toEqual([{ name: "MAIL_FROM" }, { name: "MAIL_TRANSPORT", disabledWhen: ["console"] }, { name: "COACH_SEND_ENABLED" }, { name: "COACH_SENDS_PER_DAY" }]);
  });

  it("fetch the external entities' logos from the worker, in the EU, receiving no personal data, each call under its domain (ADR-0126)", () => {
    expect(toolById("entity-logos")).toMatchObject({
      name: "Logos des sites",
      category: "reference_data",
      runsIn: "worker",
      residency: "eu",
      receivesPersonalData: false,
      usage: { table: "external_api_usage", provider: "entity-logos" },
    });
    expect(toolById("entity-logos")?.recipient).toBeUndefined();
  });

  it("ask Logo.dev, from the worker, for the logo a site did not give: off by default, its secret key, by domain only, no personal data (#1277)", () => {
    expect(toolById("logo-dev")).toMatchObject({
      name: "Logo.dev",
      officialDomain: "logo.dev",
      category: "reference_data",
      runsIn: "worker",
      keys: ["LOGO_DEV_SECRET_KEY"],
      settings: [{ name: "LOGO_DEV_ENABLED", enabledWhen: ["true"] }],
      // #1277's Research: Logodev, Inc. (Delaware, United States), hosted by Vercel in the United States.
      residency: "outside_eu",
      receivesPersonalData: false,
      usage: { table: "external_api_usage", provider: "logo_dev" },
    });
    expect(toolById("logo-dev")?.recipient).toBeUndefined();
  });

  it("are unknown by any other id", () => {
    expect(toolById("linkedin")).toBeUndefined();
    expect(toolById("toString")).toBeUndefined();
  });
});

describe("the Recipient list (ADR-0064, #338)", () => {
  it("names the Hosts, then each Tool switched on that receives personal data, in the catalog's order", () => {
    const on = new Set(["anthropic", "mistral", "perplexity", "greenhouse", "email-intake", "stripe"]);
    const list = recipientList((tool) => on.has(tool.id));
    expect(list.map((recipient) => recipient.id)).toEqual(["hostinger", "scaleway", "anthropic", "mistral", "perplexity", "stripe"]);
    expect(list[0]).toMatchObject({ kind: "host", residency: "eu" });
    expect(list[1]).toMatchObject({ kind: "host", residency: "eu", facts: { name: "Scaleway", data: ["video_viewing"] } });
    expect(list[2]).toMatchObject({ kind: "tool", residency: "outside_eu", facts: { name: "Claude (Anthropic)" } });
  });

  it("names a recipient once, though two of its Tools are on: Brevo's API and its SMTP relay", () => {
    expect(recipientList((tool) => tool.id === "brevo-api" || tool.id === "brevo-smtp").map((recipient) => recipient.id)).toEqual(["hostinger", "scaleway", "brevo-api"]);
  });

  it("names no Tool switched off, and still the Hosts", () => {
    expect(recipientList(() => false).map((recipient) => recipient.id)).toEqual(["hostinger", "scaleway"]);
  });

  it("keeps a Tool whose residency was not established, for the page to show it outside the EU", () => {
    expect(recipientList((tool) => tool.id === "kaspr").at(-1)).toMatchObject({ id: "kaspr", residency: "unknown" });
  });
});

describe("the Routes locales Tools (ADR-0077, #713)", () => {
  const local = TOOLS.filter((tool) => tool.category === "local_routes");

  it("are one per Coach Action group, named as the Sidebar names it", () => {
    expect(local.map((tool) => tool.name)).toEqual(["Candidatures", "Agenda", "Profil", "Recherches d'offres", "Job Digests", "Documents"]);
    expect(LOCAL_ROUTE_GROUPS.map((group) => localRouteTool(group).id)).toEqual(local.map((tool) => tool.id));
  });

  it("are our own code: in the EU, no key, not a recipient, each call recorded in external_api_usage under its group's id", () => {
    for (const tool of local) {
      expect(tool.residency, tool.id).toBe("eu");
      expect(tool.keys, tool.id).toEqual([]);
      expect(tool.receivesPersonalData, tool.id).toBe(false);
      expect(tool.module, tool.id).toBe("apps/web/src/coach-actions");
      expect(tool.runsIn, tool.id).toBe("web");
    }
    expect(local.map((tool) => tool.usage)).toEqual(LOCAL_ROUTE_GROUPS.map((provider) => ({ table: "external_api_usage", provider })));
    expect(toolOfUsage({ table: "external_api_usage", provider: "job_searches" })?.id).toBe("job-searches");
  });

  it("are off unless COACH_ACTIONS_ENABLED is true, and say how many rounds a reply may make", () => {
    for (const tool of local) expect(tool.settings, tool.id).toEqual([{ name: "COACH_ACTIONS_ENABLED", enabledWhen: ["true"] }, { name: "COACH_TOOL_ROUNDS_MAX" }]);
  });
});

describe("the Tool a recorded call was made to", () => {
  it("is found by its external API provider id", () => {
    expect(toolOfUsage({ table: "external_api_usage", provider: "france_travail" })?.id).toBe("france-travail");
    expect(toolOfUsage({ table: "external_api_usage", provider: "recherche_entreprises" })?.id).toBe("recherche-entreprises");
    expect(toolOfUsage({ table: "external_api_usage", provider: "lusha" })?.id).toBe("lusha");
    expect(toolOfUsage({ table: "external_api_usage", provider: "job_site" })?.id).toBe("job-site");
    expect(toolOfUsage({ table: "external_api_usage", provider: "geo-api-gouv" })?.id).toBe("geo-api-gouv");
    expect(toolOfUsage({ table: "external_api_usage", provider: "insee-naf" })?.id).toBe("insee-naf");
    expect(toolOfUsage({ table: "external_api_usage", provider: "rome-open-data" })?.id).toBe("rome-open-data");
  });

  it("is found, for an AI Tool, by the provider id its key's connection tests are recorded under", () => {
    expect(toolOfUsage({ table: "external_api_usage", provider: "mistral" })?.id).toBe("mistral");
    expect(toolOfUsage({ table: "external_api_usage", provider: "anthropic" })?.id).toBe("anthropic");
    expect(toolOfUsage({ table: "external_api_usage", provider: "anthropic_bedrock" })?.id).toBe("anthropic-bedrock");
    expect(toolOfUsage({ table: "external_api_usage", provider: "perplexity" })?.id).toBe("perplexity");
  });

  it("is found by its AI provider id and, for Claude, the endpoint that served it", () => {
    expect(toolOfUsage({ table: "ai_usage", provider: "mistral", endpoint: "api.eu.mistral.ai" })?.id).toBe("mistral");
    expect(toolOfUsage({ table: "ai_usage", provider: "anthropic", endpoint: "api.anthropic.com" })?.id).toBe("anthropic");
    expect(toolOfUsage({ table: "ai_usage", provider: "anthropic", endpoint: "bedrock eu-west-3" })?.id).toBe("anthropic-bedrock");
    expect(toolOfUsage({ table: "ai_usage", provider: "anthropic", endpoint: "vertex europe-west1" })?.id).toBe("anthropic-vertex");
  });

  it("is none for a provider not registered, or an id of the other table", () => {
    expect(toolOfUsage({ table: "external_api_usage", provider: "unknown_api" })).toBeUndefined();
    expect(toolOfUsage({ table: "external_api_usage", provider: "openai" })).toBeUndefined();
    expect(toolOfUsage({ table: "ai_usage", provider: "france_travail", endpoint: "x" })).toBeUndefined();
  });

  it("is never two Tools", () => {
    const usages = TOOLS.flatMap((tool) => (tool.usage ? [`${tool.usage.table}:${tool.usage.provider}:${"endpoint" in tool.usage ? tool.usage.endpoint : ""}`] : []));
    const external = TOOLS.flatMap((tool) => externalApiProvidersOf(tool));
    expect(new Set(usages).size).toBe(usages.length);
    expect(new Set(external).size).toBe(external.length);
  });

  it("records a Tool's calls outside ai_usage under its external API provider ids", () => {
    expect(externalApiProvidersOf(toolById("stripe")!)).toEqual(["stripe"]);
    expect(externalApiProvidersOf(toolById("mistral")!)).toEqual(["mistral"]);
    expect(externalApiProvidersOf(toolById("openai")!)).toEqual([]);
  });
});

describe("the Tools with a quota (#1115)", () => {
  it("are the API Tools whose provider can refuse a call for its quota: AI models, web search, contact enrichment and Fantastic.jobs", () => {
    expect(TOOLS.filter((tool) => hasQuota(tool)).map((tool) => tool.id)).toEqual(["anthropic", "anthropic-bedrock", "anthropic-vertex", "mistral", "openai", "perplexity", "brave", "tavily", "fantastic-jobs", "lusha", "kaspr", "apollo"]);
  });

  it("each give the provider's billing page, where its quota is paid for or renewed, on HTTPS", () => {
    for (const tool of TOOLS.filter((tool) => hasQuota(tool))) {
      const billingUrl = (tool as Tool).billingUrl;
      expect(billingUrl, `${tool.id} has a quota: it needs its billingUrl`).toBeDefined();
      expect(new URL(billingUrl!).protocol, tool.id).toBe("https:");
    }
  });

  it("are the only Tools with a billing page: the public APIs and our own Tools have no quota", () => {
    expect(TOOLS.filter((tool) => (tool as Tool).billingUrl !== undefined)).toEqual(TOOLS.filter((tool) => hasQuota(tool)));
    expect(hasQuota(toolById("greenhouse")!)).toBe(false);
    expect(hasQuota(localRouteTool("applications"))).toBe(false);
  });

  it("each list the Platform Setting of their billing page among their settings, its default their billingUrl (#1123)", () => {
    for (const tool of TOOLS as readonly Tool[]) {
      const listed = (tool.settings ?? []).filter((setting) => setting.name.endsWith("_BILLING_URL")).map((setting) => setting.name);
      expect(listed, tool.id).toEqual(tool.billingUrl ? [billingUrlSettingName(tool)] : []);
    }
    expect(BILLING_URL_SETTINGS.map(({ name, tool }) => [name, tool])).toEqual([
      ["ANTHROPIC_BILLING_URL", "anthropic"],
      ["ANTHROPIC_BEDROCK_BILLING_URL", "anthropic-bedrock"],
      ["ANTHROPIC_VERTEX_BILLING_URL", "anthropic-vertex"],
      ["MISTRAL_BILLING_URL", "mistral"],
      ["OPENAI_BILLING_URL", "openai"],
      ["PERPLEXITY_BILLING_URL", "perplexity"],
      ["BRAVE_BILLING_URL", "brave"],
      ["TAVILY_BILLING_URL", "tavily"],
      ["FANTASTIC_JOBS_BILLING_URL", "fantastic-jobs"],
      ["LUSHA_BILLING_URL", "lusha"],
      ["KASPR_BILLING_URL", "kaspr"],
      ["APOLLO_BILLING_URL", "apollo"],
    ]);
    for (const setting of BILLING_URL_SETTINGS) expect(setting.default, setting.name).toBe(toolById(setting.tool)!.billingUrl);
  });

  it("send Perplexity's to the page its refusal names (#1123)", () => {
    expect(toolById("perplexity")!.billingUrl).toBe("https://console.perplexity.ai/project/billing");
  });
});
