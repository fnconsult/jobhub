import { describe, expect, it } from "vitest";
import { asksConfirmation, isEditable, parseSetting, PLATFORM_SETTINGS, platformSetting, readSetting } from "./catalog";

/** Every Platform Setting ADR-0033 lists, by name, and ADR-0043's Search provider settings. */
const ADR_0033 = [
  "ANTHROPIC_ENDPOINT",
  "BEDROCK_REGION",
  "VERTEX_REGION",
  "VERTEX_PROJECT_ID",
  "OPENAI_DATA_RESIDENCY",
  ...["SCORING", "WRITING", "COACHING", "BACK_OFFICE_ASSISTANT", "GUARDRAIL", "EVAL", "CV_PARSING", "ONBOARDING_INTERVIEW", "OFFER_ANALYSIS", "JOB_TITLES", "OFFER_EMAIL_READING", "EMAIL_GUARDRAIL", "WEB_SEARCH"].flatMap((task) => [
    `AI_${task}_PROVIDER`,
    `AI_${task}_MODEL`,
  ]),
  "AI_IDENTITY_MODEL",
  "AI_WEB_SEARCH_FALLBACK_PROVIDER",
  "PERPLEXITY_SEARCH_TYPE",
  "PERPLEXITY_QUERIES_PER_CALL",
  "BRAVE_MAX_PAGES",
  "TAVILY_SEARCH_DEPTH",
  "MAIL_FROM",
  "JOB_DIGEST_MIN_MATCH_SCORE",
  "JOB_DIGEST_TARGET_COUNT",
  "JOB_DIGEST_FIRST_LOOK_BACK_DAYS",
  "JOB_DISCOVERY_BUDGET_JOB_OFFERS",
  "JOB_DISCOVERY_BUDGET_EUR",
  "JOB_DISCOVERY_BUDGET_SECONDS",
  "CONTACT_ENRICHMENT_PROVIDER",
  "CONTACT_ENRICHMENT_DPA_SIGNED",
  // Shared Enriched Contacts (#1219, ADR-0122), off until #1217.
  "SHARED_ENRICHED_CONTACTS",
  "EXTENSION_STORE_URL",
  "APP_STORE_URL",
  "PLAY_STORE_URL",
  "HUMAN_COACH_PAGE_ENABLED",
  // The extension's reading of a LinkedIn page (#1164, ADR-0119).
  "LINKEDIN_READING_ENABLED",
];

/** The web search's bounded settings (#386, #402), on Paramètres' Recherche web tab. */
const WEB_SEARCH = [
  "JOB_DISCOVERY_COUNTRY",
  "JOB_DISCOVERY_MAX_POSTING_AGE_DAYS",
  "JOB_DISCOVERY_RESULTS_PER_QUERY",
  "JOB_DISCOVERY_TITLES_PER_LANGUAGE",
  "JOB_DISCOVERY_QUERY_LANGUAGES",
  "JOB_DISCOVERY_TARGET_COMPANIES_PER_RUN",
  "JOB_DISCOVERY_COMPANY_REVISIT_DAYS",
  "WEB_SEARCH_MONTHLY_ALERT_EUR",
];

/** The prices of the Tools' billed units and the EUR/USD rate (#403), overridden on each Tool's sheet. */
const PRICES = ["PERPLEXITY_FAST_SEARCH_PRICE_USD", "PERPLEXITY_SEARCH_PRICE_USD", "BRAVE_SEARCH_PRICE_USD", "TAVILY_CREDIT_PRICE_USD", "EUR_PER_USD"];

/** The billing page of each Tool with a quota (#1123), changed on its sheet: what the « Quota atteint » links open. */
const BILLING_URLS = ["ANTHROPIC", "ANTHROPIC_BEDROCK", "ANTHROPIC_VERTEX", "MISTRAL", "OPENAI", "PERPLEXITY", "BRAVE", "TAVILY", "FANTASTIC_JOBS", "LUSHA", "KASPR", "APOLLO"].map((tool) => `${tool}_BILLING_URL`);

/** Email intake's: the domain of the Candidates' Forwarding addresses (#441), its daily cap, « filtre trop large » threshold and Brevo's IP ranges (#442), and the Applications' Exchanges switch (#1099). */
const EMAIL_INTAKE = [
  "EMAIL_INTAKE_DOMAIN",
  "EMAIL_INTAKE_DAILY_CAP",
  "EMAIL_INTAKE_BROAD_FILTER_THRESHOLD",
  "EMAIL_INTAKE_MTA_IP_RANGES",
  "EMAIL_INTAKE_EMPLOYER_LOOKUPS_PER_DAY",
  "EMAIL_INTAKE_EMPLOYER_LOOKUPS_PLATFORM_PER_DAY",
  "EMAIL_INTAKE_EMPLOYER_LOOKUP_FANTASTIC_MAX",
  "APPLICATION_EXCHANGES_ENABLED",
];

/** Livraison's daily email: who gets it (empty, nobody). */
const DELIVERY = ["DELIVERY_STATUS_EMAIL_TO"];

/** Maintenance (#542): on or off, its message in each language and how long it should last. */
const MAINTENANCE = ["MAINTENANCE_MODE", "MAINTENANCE_MESSAGE_FR", "MAINTENANCE_MESSAGE_EN", "MAINTENANCE_EXPECTED_MINUTES"];

/** The Help Centre (#568): the origin its Explainer Videos are played from. */
const HELP_CENTRE = ["HELP_MEDIA_ORIGIN"];

/** « Espace coach v2 » (ADR-0107): the Human Coach epic's one switch, off by default. */
const COACH_SPACE = ["COACH_SPACE_V2"];

/** The Coach Actions (ADR-0077, #713): switched on or off, how many rounds of calls a reply may make, and the Web lookup (#1159). */
const COACH = ["COACH_ACTIONS_ENABLED", "COACH_TOOL_ROUNDS_MAX", "COACH_WEB_LOOKUP_ENABLED", "COACH_SEND_ENABLED", "COACH_SENDS_PER_DAY", "CAL_COM_TEAM_ID", "CAL_COM_REMINDERS_DISABLED"];

/** Logo.dev, the logos' fallback (#1277): on or off, off by default. */
const LOGOS = ["LOGO_DEV_ENABLED"];

describe("the Platform Settings catalog", () => {
  it("has « Espace coach v2 » off by default, a confirmed boolean (ADR-0107)", () => {
    const setting = PLATFORM_SETTINGS.find(({ name }) => name === "COACH_SPACE_V2");
    expect(setting).toMatchObject({ type: { kind: "boolean" }, default: "false", confirm: "true" });
  });

  it("holds every Platform Setting of ADR-0033, the web search's bounded settings and the prices, once each", () => {
    const names = PLATFORM_SETTINGS.map((setting) => setting.name);
    expect([...names].sort()).toEqual([...ADR_0033, ...WEB_SEARCH, ...PRICES, ...BILLING_URLS, ...EMAIL_INTAKE, ...MAINTENANCE, ...DELIVERY, ...COACH, ...HELP_CENTRE, ...COACH_SPACE, ...LOGOS].sort());
    expect(new Set(names).size).toBe(names.length);
  });

  it("has Logo.dev off by default, a boolean super-admins switch on its sheet (#1277)", () => {
    expect(platformSetting("LOGO_DEV_ENABLED")).toMatchObject({ group: "logos", type: { kind: "boolean" }, default: "false" });
    expect(isEditable(platformSetting("LOGO_DEV_ENABLED")!)).toBe(true);
  });

  it("gives every setting a code default its own parser accepts (empty: the code sets nothing)", () => {
    for (const setting of PLATFORM_SETTINGS) {
      expect(typeof setting.default, setting.name).toBe("string");
      if (setting.default !== "") expect(parseSetting(setting, setting.default), setting.name).toMatchObject({ ok: true });
    }
  });

  it("takes each default from the code that reads it", () => {
    const defaultOf = (name: string) => platformSetting(name)?.default;
    expect(defaultOf("ANTHROPIC_ENDPOINT")).toBe("direct");
    expect(defaultOf("BEDROCK_REGION")).toBe("eu-north-1");
    expect(defaultOf("VERTEX_REGION")).toBe("europe-west1");
    expect(defaultOf("OPENAI_DATA_RESIDENCY")).toBe("eu");
    expect(defaultOf("AI_SCORING_PROVIDER")).toBe("anthropic");
    expect(defaultOf("AI_WEB_SEARCH_PROVIDER")).toBe("perplexity");
    expect(defaultOf("AI_WEB_SEARCH_FALLBACK_PROVIDER")).toBe("none");
    expect(defaultOf("PERPLEXITY_SEARCH_TYPE")).toBe("fast");
    expect(defaultOf("PERPLEXITY_QUERIES_PER_CALL")).toBe("5");
    expect(defaultOf("BRAVE_MAX_PAGES")).toBe("10");
    expect(defaultOf("TAVILY_SEARCH_DEPTH")).toBe("basic");
    // Job titles take the Job Offer analysis' provider: nothing of their own.
    expect(defaultOf("AI_JOB_TITLES_PROVIDER")).toBe("");
    expect(defaultOf("AI_SCORING_MODEL")).toBe("");
    expect(defaultOf("JOB_DIGEST_MIN_MATCH_SCORE")).toBe("60");
    expect(defaultOf("JOB_DIGEST_TARGET_COUNT")).toBe("10");
    expect(defaultOf("JOB_DIGEST_FIRST_LOOK_BACK_DAYS")).toBe("7");
    expect(defaultOf("JOB_DISCOVERY_BUDGET_JOB_OFFERS")).toBe("30");
    expect(defaultOf("JOB_DISCOVERY_BUDGET_EUR")).toBe("0.08");
    expect(defaultOf("JOB_DISCOVERY_BUDGET_SECONDS")).toBe("90");
    expect(defaultOf("MAIL_FROM")).toBe("Jobbbox <bonjour@localhost>");
    expect(defaultOf("CONTACT_ENRICHMENT_PROVIDER")).toBe("");
    expect(defaultOf("CONTACT_ENRICHMENT_DPA_SIGNED")).toBe("false");
    expect(defaultOf("EXTENSION_STORE_URL")).toBe("");
    // The list prices, in US dollars per billed unit, and € per US dollar (#403).
    expect(defaultOf("PERPLEXITY_FAST_SEARCH_PRICE_USD")).toBe("0.001");
    expect(defaultOf("TAVILY_CREDIT_PRICE_USD")).toBe("0.008");
    expect(defaultOf("EUR_PER_USD")).toBe("0.86");
  });

  it("takes a price of 0 or more, and a EUR/USD rate above 0, editable on Paramètres (#403)", () => {
    const price = platformSetting("BRAVE_SEARCH_PRICE_USD")!;
    expect(isEditable(price)).toBe(true);
    expect(parseSetting(price, "0")).toEqual({ ok: true, value: 0 });
    expect(parseSetting(price, "0.0045")).toEqual({ ok: true, value: 0.0045 });
    expect(parseSetting(price, "-1")).toMatchObject({ ok: false });
    expect(parseSetting(platformSetting("EUR_PER_USD")!, "0")).toMatchObject({ ok: false });
  });

  it("gives the web search's bounded settings the defaults #386 decided", () => {
    const defaultOf = (name: string) => platformSetting(name)?.default;
    expect(defaultOf("JOB_DISCOVERY_COUNTRY")).toBe("FR");
    expect(defaultOf("JOB_DISCOVERY_MAX_POSTING_AGE_DAYS")).toBe("30");
    expect(defaultOf("JOB_DISCOVERY_RESULTS_PER_QUERY")).toBe("20");
    expect(defaultOf("JOB_DISCOVERY_TITLES_PER_LANGUAGE")).toBe("3");
    expect(defaultOf("JOB_DISCOVERY_QUERY_LANGUAGES")).toBe("fr+en");
    expect(defaultOf("JOB_DISCOVERY_TARGET_COMPANIES_PER_RUN")).toBe("5");
    expect(defaultOf("JOB_DISCOVERY_COMPANY_REVISIT_DAYS")).toBe("7");
    expect(defaultOf("WEB_SEARCH_MONTHLY_ALERT_EUR")).toBe("2");
    for (const name of WEB_SEARCH) expect(platformSetting(name)?.group, name).toBe("web_search");
  });

  it("refuses a web search setting out of its bounds, with the reason", () => {
    const parse = (name: string, raw: string) => parseSetting(platformSetting(name)!, raw);
    expect(parse("JOB_DISCOVERY_RESULTS_PER_QUERY", "5")).toEqual({ ok: true, value: 5 });
    expect(parse("JOB_DISCOVERY_RESULTS_PER_QUERY", "20")).toEqual({ ok: true, value: 20 });
    expect(parse("JOB_DISCOVERY_RESULTS_PER_QUERY", "4")).toEqual({ ok: false, error: 'JOB_DISCOVERY_RESULTS_PER_QUERY must be a whole number from 5 to 20 (got "4")' });
    expect(parse("JOB_DISCOVERY_RESULTS_PER_QUERY", "21")).toMatchObject({ ok: false });
    expect(parse("JOB_DISCOVERY_MAX_POSTING_AGE_DAYS", "0")).toMatchObject({ ok: false });
    expect(parse("JOB_DISCOVERY_MAX_POSTING_AGE_DAYS", "90")).toEqual({ ok: true, value: 90 });
    expect(parse("JOB_DISCOVERY_MAX_POSTING_AGE_DAYS", "91")).toMatchObject({ ok: false });
    expect(parse("JOB_DISCOVERY_TITLES_PER_LANGUAGE", "6")).toMatchObject({ ok: false });
    expect(parse("JOB_DISCOVERY_TARGET_COMPANIES_PER_RUN", "0")).toEqual({ ok: true, value: 0 });
    expect(parse("JOB_DISCOVERY_TARGET_COMPANIES_PER_RUN", "11")).toMatchObject({ ok: false });
    expect(parse("JOB_DISCOVERY_COMPANY_REVISIT_DAYS", "31")).toMatchObject({ ok: false });
    expect(parse("JOB_DISCOVERY_QUERY_LANGUAGES", "fr")).toEqual({ ok: true, value: "fr" });
    expect(parse("JOB_DISCOVERY_QUERY_LANGUAGES", "de")).toMatchObject({ ok: false });
    // 0: no alert.
    expect(parse("WEB_SEARCH_MONTHLY_ALERT_EUR", "0")).toEqual({ ok: true, value: 0 });
    expect(parse("WEB_SEARCH_MONTHLY_ALERT_EUR", "12.5")).toEqual({ ok: true, value: 12.5 });
    expect(parse("WEB_SEARCH_MONTHLY_ALERT_EUR", "-1")).toMatchObject({ ok: false });
  });

  it("takes a country as a two-letter code, kept in upper case", () => {
    const country = platformSetting("JOB_DISCOVERY_COUNTRY")!;
    expect(parseSetting(country, " be ")).toEqual({ ok: true, value: "BE" });
    expect(parseSetting(country, "France")).toMatchObject({ ok: false, error: expect.stringContaining("a two-letter country code") });
    expect(parseSetting(country, "F1")).toMatchObject({ ok: false });
  });

  it("puts each setting in its group", () => {
    const groupOf = (name: string) => platformSetting(name)?.group;
    expect(groupOf("ANTHROPIC_ENDPOINT")).toBe("ai_routing");
    expect(groupOf("AI_IDENTITY_MODEL")).toBe("ai_routing");
    expect(groupOf("MAIL_FROM")).toBe("email");
    expect(groupOf("EMAIL_INTAKE_DOMAIN")).toBe("email_intake");
    expect(groupOf("JOB_DIGEST_TARGET_COUNT")).toBe("job_digest");
    expect(groupOf("JOB_DISCOVERY_BUDGET_EUR")).toBe("job_discovery");
    expect(groupOf("CONTACT_ENRICHMENT_DPA_SIGNED")).toBe("enriched_contacts");
    expect(groupOf("EXTENSION_STORE_URL")).toBe("extension");
  });

  it("keeps the Coach Actions off by default, and a reply's rounds of calls at 2, from 0 to 4 (ADR-0077, #713)", () => {
    const enabled = platformSetting("COACH_ACTIONS_ENABLED")!;
    const rounds = platformSetting("COACH_TOOL_ROUNDS_MAX")!;
    expect([enabled.group, enabled.type, enabled.default]).toEqual(["coach", { kind: "boolean" }, "false"]);
    expect([rounds.group, rounds.default]).toEqual(["coach", "2"]);
    expect(parseSetting(rounds, "0")).toEqual({ ok: true, value: 0 });
    expect(parseSetting(rounds, "4")).toEqual({ ok: true, value: 4 });
    for (const refused of ["5", "-1", "1.5"]) expect(parseSetting(rounds, refused), refused).toMatchObject({ ok: false });
    expect(isEditable(enabled) && isEditable(rounds)).toBe(true);
    expect(readSetting({}, "COACH_ACTIONS_ENABLED")).toBe(false);
    expect(readSetting({}, "COACH_TOOL_ROUNDS_MAX")).toBe(2);
  });

  it("keeps the AI Coach's Web lookup on by default, a boolean Paramètres sets (ADR-0119, #1159)", () => {
    const setting = platformSetting("COACH_WEB_LOOKUP_ENABLED")!;
    expect([setting.group, setting.type, setting.default]).toEqual(["coach", { kind: "boolean" }, "true"]);
    expect(isEditable(setting)).toBe(true);
    expect(readSetting({}, "COACH_WEB_LOOKUP_ENABLED")).toBe(true);
  });

  it("keeps the extension's reading of a LinkedIn page off by default, confirmed, with the extension's settings (ADR-0119, #1164)", () => {
    const enabled = platformSetting("LINKEDIN_READING_ENABLED")!;
    expect([enabled.group, enabled.type, enabled.default, enabled.confirm]).toEqual(["extension", { kind: "boolean" }, "false", "true"]);
    expect(readSetting({}, "LINKEDIN_READING_ENABLED")).toBe(false);
  });

  it("keeps sending on the Candidate's click off by default, confirmed, and caps it at 20 a day (ADR-0119, #1162)", () => {
    const enabled = platformSetting("COACH_SEND_ENABLED")!;
    expect([enabled.group, enabled.type, enabled.default, enabled.confirm]).toEqual(["coach", { kind: "boolean" }, "false", "true"]);
    expect(readSetting({}, "COACH_SEND_ENABLED")).toBe(false);
    const perDay = platformSetting("COACH_SENDS_PER_DAY")!;
    expect([perDay.group, perDay.default]).toEqual(["coach", "20"]);
    expect(readSetting({}, "COACH_SENDS_PER_DAY")).toBe(20);
  });

  it("parses a value the way the code parses env: an allowed list, a bounded number, text or a boolean", () => {
    const setting = (name: string) => platformSetting(name)!;
    expect(parseSetting(setting("ANTHROPIC_ENDPOINT"), "bedrock")).toEqual({ ok: true, value: "bedrock" });
    expect(parseSetting(setting("ANTHROPIC_ENDPOINT"), "us-east")).toMatchObject({ ok: false });
    expect(parseSetting(setting("JOB_DIGEST_MIN_MATCH_SCORE"), "75")).toEqual({ ok: true, value: 75 });
    expect(parseSetting(setting("JOB_DIGEST_MIN_MATCH_SCORE"), "101")).toMatchObject({ ok: false });
    expect(parseSetting(setting("JOB_DIGEST_FIRST_LOOK_BACK_DAYS"), "0")).toEqual({ ok: true, value: 0 });
    expect(parseSetting(setting("JOB_DIGEST_TARGET_COUNT"), "2.5")).toMatchObject({ ok: false });
    // The budget is above 0, not from it.
    expect(parseSetting(setting("JOB_DISCOVERY_BUDGET_EUR"), "0.15")).toEqual({ ok: true, value: 0.15 });
    expect(parseSetting(setting("JOB_DISCOVERY_BUDGET_EUR"), "0")).toMatchObject({ ok: false });
    expect(parseSetting(setting("JOB_DISCOVERY_BUDGET_SECONDS"), "600")).toEqual({ ok: true, value: 600 });
    expect(parseSetting(setting("JOB_DISCOVERY_BUDGET_SECONDS"), "601")).toMatchObject({ ok: false });
    expect(parseSetting(setting("CONTACT_ENRICHMENT_PROVIDER"), "Lusha")).toEqual({ ok: true, value: "lusha" });
    expect(parseSetting(setting("CONTACT_ENRICHMENT_PROVIDER"), "none")).toEqual({ ok: true, value: "none" });
    expect(parseSetting(setting("CONTACT_ENRICHMENT_DPA_SIGNED"), "true")).toEqual({ ok: true, value: true });
    expect(parseSetting(setting("CONTACT_ENRICHMENT_DPA_SIGNED"), "yes")).toMatchObject({ ok: false });
    expect(parseSetting(setting("MAIL_FROM"), "Jobbbox <hello@jobbbox.ai>")).toEqual({ ok: true, value: "Jobbbox <hello@jobbbox.ai>" });
  });

  it("takes the extension's store page as an https URL only (#303)", () => {
    const store = platformSetting("EXTENSION_STORE_URL")!;
    const page = "https://chromewebstore.google.com/detail/jobbbox/abcdefghijklmnopabcdefghijklmnop";
    expect(parseSetting(store, ` ${page} `)).toEqual({ ok: true, value: page });
    expect(parseSetting(store, "http://chromewebstore.google.com/detail/jobbbox")).toMatchObject({ ok: false, error: expect.stringContaining("an https URL") });
    expect(parseSetting(store, "chromewebstore.google.com/detail/jobbbox")).toMatchObject({ ok: false });
    expect(parseSetting(store, "javascript:alert(1)")).toMatchObject({ ok: false });
    expect(parseSetting(store, "https://")).toMatchObject({ ok: false });
  });

  it("takes each Tool's billing page as an https URL only, the catalog's page by default, editable on Paramètres (#1123)", () => {
    for (const name of BILLING_URLS) {
      const billing = platformSetting(name)!;
      expect(billing, name).toMatchObject({ group: "billing_urls", type: { kind: "url" } });
      expect(isEditable(billing), name).toBe(true);
      expect(parseSetting(billing, billing.default), name).toEqual({ ok: true, value: billing.default });
    }
    const perplexity = platformSetting("PERPLEXITY_BILLING_URL")!;
    expect(perplexity.default).toBe("https://console.perplexity.ai/project/billing");
    expect(parseSetting(perplexity, " https://console.perplexity.ai/project/abc123/billing ")).toEqual({ ok: true, value: "https://console.perplexity.ai/project/abc123/billing" });
    for (const refused of ["http://console.perplexity.ai/project/billing", "console.perplexity.ai/project/billing", "javascript:alert(1)", "ftp://console.perplexity.ai", "https://", ""]) {
      expect(parseSetting(perplexity, refused), refused).toMatchObject({ ok: false });
    }
  });

  it("takes as the help videos' origin an https origin, or http on this machine, kept without its slash (#568)", () => {
    const origin = platformSetting("HELP_MEDIA_ORIGIN")!;
    expect(origin.default).toBe("https://media.jobbbox.ai");
    // Set from the Back Office (Paramètres, « Environnement »), never by editing an environment's .env.
    expect(isEditable(origin)).toBe(true);
    expect(parseSetting(origin, " https://media.jobbbox.ai/ ")).toEqual({ ok: true, value: "https://media.jobbbox.ai" });
    expect(parseSetting(origin, "http://127.0.0.1:4567")).toEqual({ ok: true, value: "http://127.0.0.1:4567" });
    expect(parseSetting(origin, "http://media.jobbbox.ai")).toMatchObject({ ok: false, error: expect.stringContaining("an https origin") });
    for (const refused of ["https://media.jobbbox.ai/videos", "https://media.jobbbox.ai?x=1", "https://user:pw@media.jobbbox.ai", "media.jobbbox.ai", "https://"])
      expect(parseSetting(origin, refused), refused).toMatchObject({ ok: false });
  });

  it("takes as the Email intake domain a domain name, kept in lower case, alertes.jobbbox.ai by default (#441)", () => {
    const domain = platformSetting("EMAIL_INTAKE_DOMAIN")!;
    expect(domain.default).toBe("alertes.jobbbox.ai");
    expect(parseSetting(domain, " Alertes.Staging.Jobbbox.ai ")).toEqual({ ok: true, value: "alertes.staging.jobbbox.ai" });
    for (const refused of ["jobbbox", "alertes@jobbbox.ai", "https://alertes.jobbbox.ai", "alertes .jobbbox.ai", "-alertes.jobbbox.ai", "alertes.jobbbox.ai."]) {
      expect(parseSetting(domain, refused), refused).toMatchObject({ ok: false, error: expect.stringContaining("a domain name") });
    }
  });

  it("takes as MAIL_FROM an email sender, with or without a name, and refuses anything else", () => {
    const mailFrom = platformSetting("MAIL_FROM")!;
    expect(parseSetting(mailFrom, " hello@jobbbox.ai ")).toEqual({ ok: true, value: "hello@jobbbox.ai" });
    expect(parseSetting(mailFrom, '"Jobbbox" <hello@jobbbox.ai>')).toEqual({ ok: true, value: '"Jobbbox" <hello@jobbbox.ai>' });
    expect(parseSetting(mailFrom, "<hello@jobbbox.ai>")).toMatchObject({ ok: true });
    for (const refused of ["Jobbbox", "Jobbbox <hello>", "hello@", "@jobbbox.ai", "Jobbbox <hello@jobbbox.ai", "hello @jobbbox.ai", "a@b.ai, c@d.ai", "Jobbbox <hello@jobbbox.ai>\r\nBcc: x@y.z"]) {
      expect(parseSetting(mailFrom, refused), refused).toMatchObject({ ok: false });
    }
  });
});

describe("which Platform Settings super-admins edit on Paramètres", () => {
  const setting = (name: string) => platformSetting(name)!;

  it("are every group's, now that each slice of ADR-0033 has shipped (#299, #300, #301, #302, #303)", () => {
    for (const name of ["ANTHROPIC_ENDPOINT", "MAIL_FROM", "JOB_DIGEST_TARGET_COUNT", "JOB_DISCOVERY_BUDGET_EUR", "CONTACT_ENRICHMENT_PROVIDER", "CONTACT_ENRICHMENT_DPA_SIGNED", "EXTENSION_STORE_URL"]) {
      expect(isEditable(setting(name)), name).toBe(true);
    }
  });

  it("asks a super-admin to confirm a DPA marked signed, and nothing else (ADR-0015, #302)", () => {
    expect(asksConfirmation(setting("CONTACT_ENRICHMENT_DPA_SIGNED"), "true")).toBe(true);
    expect(asksConfirmation(setting("CONTACT_ENRICHMENT_DPA_SIGNED"), " true ")).toBe(true);
    expect(asksConfirmation(setting("CONTACT_ENRICHMENT_DPA_SIGNED"), "false")).toBe(false);
    expect(asksConfirmation(setting("CONTACT_ENRICHMENT_PROVIDER"), "lusha")).toBe(false);
    expect(asksConfirmation(setting("JOB_DIGEST_TARGET_COUNT"), "12")).toBe(false);
  });
});
