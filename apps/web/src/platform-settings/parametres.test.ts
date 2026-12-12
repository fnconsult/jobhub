import { toolById, type Tool } from "@jobhub/shared";
import { describe, expect, it } from "vitest";
import { PROVIDER_SECRET_NAMES } from "../provider-secrets/catalog";
import type { ProviderSecretStatus } from "../provider-secrets/index";
import { ADD_TYPES, addTypeFor, billingOfTool, keyHref, legacyRedirect, PARAMETRES_TABS, parametresHref, parametresTab, possibleProviders, providerSheetHref, settingHref, sheetSettingsOf, type ProvidersState } from "./parametres";
import { snapshotOfSettings, type StoredPlatformSettings } from "./resolver";

const tool = (id: string): Tool => toolById(id)!;

/** What a tab's providers are read from: `env` (Provider Secrets over it), what the Back Office set, the keys as Clés lists them (null: not shown). */
const stateOf = (env: Record<string, string> = {}, options: { stored?: StoredPlatformSettings; secrets?: ProviderSecretStatus[] | null } = {}): ProvidersState => ({
  env,
  signInTypes: [],
  settings: snapshotOfSettings(env, options.stored ?? {}),
  secrets: options.secrets === undefined ? null : options.secrets,
});
const BY_CLAIRE = { updatedBy: "claire@jobbbox.fr", updatedAt: new Date("2026-10-20T10:00:00Z") };
const secret = (name: string, provider: string, status: Partial<ProviderSecretStatus>): ProviderSecretStatus =>
  ({ name, provider, source: "missing", fingerprint: null, keyVersion: null, updatedBy: null, updatedAt: null, lastTest: null, ...status }) as ProviderSecretStatus;
const tab = (slug: string) => parametresTab(slug);

describe("Paramètres in tabs (#396, ADR-0042)", () => {
  it("has one tab per kind of Tool, then Extension and, last, Environnement", () => {
    expect(PARAMETRES_TABS.map((tab) => tab.slug)).toEqual(["recherche-web", "ia", "sources", "enrichissement", "e-mail", "paiement", "connexion", "extension", "environnement", "cles-agent"]);
  });

  it("routes every editable Provider Secret to a provider sheet", () => {
    expect(PROVIDER_SECRET_NAMES.filter((name) => !keyHref(name))).toEqual([]);
  });

  it("keeps Cal keys and booking controls together under Paiement rather than IA", () => {
    const sheet = "/admin/parametres?tab=paiement&fournisseur=cal-com";
    expect(providerSheetHref(tool("cal-com"))).toBe(sheet);
    for (const name of ["CAL_COM_API_KEY", "CAL_COM_WEBHOOK_SECRET"]) expect(keyHref(name)).toBe(sheet);
    for (const name of ["CAL_COM_TEAM_ID", "CAL_COM_REMINDERS_DISABLED"]) {
      expect(sheetSettingsOf(tool("cal-com"))).toContain(name);
      expect(settingHref(name)).toBe(`${sheet}#setting-${name}`);
      expect(tab("ia").settings).not.toContain(name);
    }
    const env = { CAL_COM_API_KEY: "test-key", CAL_COM_WEBHOOK_SECRET: "test-signature", CAL_COM_TEAM_ID: "7", CAL_COM_REMINDERS_DISABLED: "true" };
    expect(possibleProviders(tab("paiement"), stateOf(env)).find((row) => row.tool.id === "cal-com")).toMatchObject({ status: "configured", usedBy: ["coaching_booking"] });
    expect(possibleProviders(tab("paiement"), stateOf({ ...env, CAL_COM_TEAM_ID: "0" })).find((row) => row.tool.id === "cal-com")).toMatchObject({ status: "setting_missing" });
    expect(possibleProviders(tab("paiement"), stateOf({ ...env, CAL_COM_TEAM_ID: "" })).find((row) => row.tool.id === "cal-com")).toMatchObject({ status: "setting_missing" });
  });

  it("reads the tab from the address, the first one when it names none or an unknown one", () => {
    expect(parametresTab("sources").id).toBe("sources");
    expect(parametresTab("connexion").id).toBe("sign_in");
    expect(parametresTab(undefined).id).toBe("web_search");
    expect(parametresTab("cles").id).toBe("web_search");
  });

  it("says a tab's address, with its query and an anchor", () => {
    expect(parametresHref("web_search")).toBe("/admin/parametres?tab=recherche-web");
    expect(parametresHref("sign_in", { tested: "jobbbox-sso", empty: undefined })).toBe("/admin/parametres?tab=connexion&tested=jobbbox-sso");
    expect(parametresHref("sources", {}, "setting-JOB_DIGEST_TARGET_COUNT")).toBe("/admin/parametres?tab=sources#setting-JOB_DIGEST_TARGET_COUNT");
  });

  it("links a setting to the tab that shows it, Environnement for one only env holds", () => {
    expect(settingHref("AI_WEB_SEARCH_PROVIDER")).toBe("/admin/parametres?tab=recherche-web#setting-AI_WEB_SEARCH_PROVIDER");
    for (const name of ["AI_WEB_SEARCH_FALLBACK_PROVIDER", "PERPLEXITY_SEARCH_TYPE", "PERPLEXITY_QUERIES_PER_CALL", "BRAVE_MAX_PAGES", "TAVILY_SEARCH_DEPTH"]) {
      expect(settingHref(name), name).toBe(`/admin/parametres?tab=recherche-web#setting-${name}`);
    }
    // The web search's bounded settings (#402).
    for (const name of ["JOB_DISCOVERY_COUNTRY", "JOB_DISCOVERY_RESULTS_PER_QUERY", "JOB_DISCOVERY_QUERY_LANGUAGES", "WEB_SEARCH_MONTHLY_ALERT_EUR"]) {
      expect(settingHref(name), name).toBe(`/admin/parametres?tab=recherche-web#setting-${name}`);
    }
    // A Tool's price on its sheet, the EUR/USD rate on Recherche web (#403).
    expect(settingHref("PERPLEXITY_FAST_SEARCH_PRICE_USD")).toBe("/admin/parametres?tab=recherche-web&fournisseur=perplexity#setting-PERPLEXITY_FAST_SEARCH_PRICE_USD");
    expect(settingHref("TAVILY_CREDIT_PRICE_USD")).toBe("/admin/parametres?tab=recherche-web&fournisseur=tavily#setting-TAVILY_CREDIT_PRICE_USD");
    expect(settingHref("EUR_PER_USD")).toBe("/admin/parametres?tab=recherche-web#setting-EUR_PER_USD");
    expect(settingHref("AI_IDENTITY_MODEL")).toBe("/admin/parametres?tab=ia#setting-AI_IDENTITY_MODEL");
    // The Coach Actions' switch and rounds (#713), with the AI tasks' routing.
    expect(settingHref("COACH_ACTIONS_ENABLED")).toBe("/admin/parametres?tab=ia#setting-COACH_ACTIONS_ENABLED");
    expect(settingHref("COACH_TOOL_ROUNDS_MAX")).toBe("/admin/parametres?tab=ia#setting-COACH_TOOL_ROUNDS_MAX");
    expect(settingHref("JOB_DISCOVERY_BUDGET_EUR")).toBe("/admin/parametres?tab=sources#setting-JOB_DISCOVERY_BUDGET_EUR");
    expect(settingHref("CONTACT_ENRICHMENT_DPA_SIGNED")).toBe("/admin/parametres?tab=enrichissement#setting-CONTACT_ENRICHMENT_DPA_SIGNED");
    expect(settingHref("MAIL_FROM")).toBe("/admin/parametres?tab=e-mail#setting-MAIL_FROM");
    expect(settingHref("EXTENSION_STORE_URL")).toBe("/admin/parametres?tab=extension#setting-EXTENSION_STORE_URL");
    expect(settingHref("DATABASE_URL")).toBe("/admin/parametres?tab=environnement#setting-DATABASE_URL");
  });

  it("opens a Tool's sheet on the tab of its kind; none for a Tool no tab holds", () => {
    expect(providerSheetHref(tool("brave"))).toBe("/admin/parametres?tab=recherche-web&fournisseur=brave");
    expect(providerSheetHref(tool("mistral"))).toBe("/admin/parametres?tab=ia&fournisseur=mistral");
    expect(providerSheetHref(tool("france-travail"))).toBe("/admin/parametres?tab=sources&fournisseur=france-travail");
    expect(providerSheetHref(tool("stripe"))).toBe("/admin/parametres?tab=paiement&fournisseur=stripe");
    expect(providerSheetHref(tool("brevo-smtp"))).toBe("/admin/parametres?tab=e-mail&fournisseur=brevo-smtp");
    expect(providerSheetHref(tool("geo-api-gouv"))).toBeUndefined();
  });

  it("puts Logo.dev's Tool, its key and its switch on its sheet, on Environnement with the other reference data (#1277)", () => {
    const sheet = "/admin/parametres?tab=environnement&fournisseur=logo-dev";
    expect(providerSheetHref(tool("logo-dev"))).toBe(sheet);
    expect(keyHref("LOGO_DEV_SECRET_KEY")).toBe(sheet);
    expect(sheetSettingsOf(tool("logo-dev"))).toEqual(["LOGO_DEV_ENABLED"]);
    expect(settingHref("LOGO_DEV_ENABLED")).toBe(`${sheet}#setting-LOGO_DEV_ENABLED`);
    expect(PARAMETRES_TABS.some((each) => each.settings.includes("LOGO_DEV_ENABLED"))).toBe(false);
    // Off by default; on without its key, « clé manquante », and the fallback does not run.
    const row = (env: Record<string, string>) => possibleProviders(tab("environnement"), stateOf(env)).find((each) => each.tool.id === "logo-dev");
    expect(row({})).toMatchObject({ status: "disabled" });
    expect(row({ LOGO_DEV_ENABLED: "true" })).toMatchObject({ status: "key_missing" });
    expect(row({ LOGO_DEV_ENABLED: "true", LOGO_DEV_SECRET_KEY: "sk_test_fake_0000" })).toMatchObject({ status: "configured" });
  });

  it("puts Email intake's Tool, its key and its settings on its sheet, on the Sources tab (#448)", () => {
    const sheet = "/admin/parametres?tab=sources&fournisseur=email-intake";
    expect(providerSheetHref(tool("email-intake"))).toBe(sheet);
    expect(keyHref("EMAIL_INTAKE_INBOUND_SECRET")).toBe(sheet);
    for (const name of ["EMAIL_INTAKE_DOMAIN", "EMAIL_INTAKE_DAILY_CAP", "EMAIL_INTAKE_BROAD_FILTER_THRESHOLD", "EMAIL_INTAKE_MTA_IP_RANGES", "EMAIL_INTAKE_EMPLOYER_LOOKUPS_PER_DAY", "EMAIL_INTAKE_EMPLOYER_LOOKUPS_PLATFORM_PER_DAY", "EMAIL_INTAKE_EMPLOYER_LOOKUP_FANTASTIC_MAX"]) {
      expect(settingHref(name), name).toBe(`${sheet}#setting-${name}`);
      expect(sheetSettingsOf(tool("email-intake")), name).toContain(name);
      // Shown on the sheet only: neither the E-mail tab nor the Sources tab lists them again.
      expect(PARAMETRES_TABS.some((each) => each.settings.includes(name)), name).toBe(false);
    }
    expect(sheetSettingsOf(tool("brevo-smtp"))).toEqual([]);
  });

  it("puts each Tool with a quota's billing page on its sheet, and no tab's list (#1123)", () => {
    expect(settingHref("PERPLEXITY_BILLING_URL")).toBe("/admin/parametres?tab=recherche-web&fournisseur=perplexity#setting-PERPLEXITY_BILLING_URL");
    expect(settingHref("MISTRAL_BILLING_URL")).toBe("/admin/parametres?tab=ia&fournisseur=mistral#setting-MISTRAL_BILLING_URL");
    expect(settingHref("FANTASTIC_JOBS_BILLING_URL")).toBe("/admin/parametres?tab=sources&fournisseur=fantastic-jobs#setting-FANTASTIC_JOBS_BILLING_URL");
    expect(settingHref("LUSHA_BILLING_URL")).toBe("/admin/parametres?tab=enrichissement&fournisseur=lusha#setting-LUSHA_BILLING_URL");
    expect(billingOfTool(tool("anthropic-vertex"))).toEqual(["ANTHROPIC_VERTEX_BILLING_URL"]);
    expect(billingOfTool(tool("stripe"))).toEqual([]);
    expect(billingOfTool(tool("greenhouse"))).toEqual([]);
    expect(PARAMETRES_TABS.some((each) => each.settings.some((name) => name.endsWith("_BILLING_URL")))).toBe(false);
  });

  it("links a key to the sheet of the Tool it is for", () => {
    expect(keyHref("PERPLEXITY_API_KEY")).toBe("/admin/parametres?tab=recherche-web&fournisseur=perplexity");
    expect(keyHref("SMTP_URL")).toBe("/admin/parametres?tab=e-mail&fournisseur=brevo-smtp");
    expect(keyHref("NOT_A_KEY")).toBeUndefined();
  });

  describe("the old addresses", () => {
    it("Clés goes to the sheet of the Tool a key is for, else the first tab", () => {
      expect(legacyRedirect("cles", { key: "MISTRAL_API_KEY" })).toBe("/admin/parametres?tab=ia&fournisseur=mistral");
      expect(legacyRedirect("cles", { key: "FANTASTIC_JOBS_API_KEY" })).toBe("/admin/parametres?tab=sources&fournisseur=fantastic-jobs");
      expect(legacyRedirect("cles", { key: "STRIPE_WEBHOOK_SECRET" })).toBe("/admin/parametres?tab=paiement&fournisseur=stripe");
      expect(legacyRedirect("cles", { key: "STRIPE_CONNECT_WEBHOOK_SECRET" })).toBe("/admin/parametres?tab=paiement&fournisseur=stripe");
      expect(legacyRedirect("cles", { key: "NOT_A_KEY" })).toBe("/admin/parametres?tab=recherche-web");
      expect(legacyRedirect("cles", {})).toBe("/admin/parametres?tab=recherche-web");
    });

    it("Connexion goes to its tab, keeping what a test sign-in came back with", () => {
      expect(legacyRedirect("connexion", {})).toBe("/admin/parametres?tab=connexion");
      expect(legacyRedirect("connexion", { testFailed: "okta", error: "access_denied", other: ["a", "b"] })).toBe("/admin/parametres?tab=connexion&testFailed=okta&error=access_denied");
    });

    it("Sites de recherche goes to Sources", () => {
      expect(legacyRedirect("sites", { notice: "saved" })).toBe("/admin/parametres?tab=sources");
    });
  });

  describe("« Fournisseurs possibles »", () => {
    it("lists every web search Tool, the active one marked, the others ready to be made active, a missing key named", () => {
      const rows = possibleProviders(tab("recherche-web"), stateOf({ PERPLEXITY_API_KEY: "pplx-0123456789abcdef" }));
      expect(rows.map((row) => row.tool.id)).toEqual(["perplexity", "brave", "tavily"]);
      expect(rows[0]).toMatchObject({ active: true, selectable: false, status: "configured", usedBy: ["web_search"] });
      expect(rows[1]).toMatchObject({ active: false, selectable: true, status: "key_missing", usedBy: [], keys: [{ name: "BRAVE_SEARCH_API_KEY", set: false }] });
    });

    it("follows the active provider the Back Office set, over env's and the code's default", () => {
      const rows = possibleProviders(tab("recherche-web"), stateOf({ AI_WEB_SEARCH_PROVIDER: "perplexity", TAVILY_API_KEY: "tvly-key" }, { stored: { AI_WEB_SEARCH_PROVIDER: { value: "tavily", ...BY_CLAIRE } } }));
      expect(rows.filter((row) => row.active).map((row) => row.tool.id)).toEqual(["tavily"]);
      expect(rows.find((row) => row.tool.id === "tavily")).toMatchObject({ usedBy: ["web_search"], selectable: false });
      expect(rows.find((row) => row.tool.id === "perplexity")).toMatchObject({ usedBy: [], selectable: true });
    });

    it("shows a key's source, last 4 characters and last connection test to who reads the Provider Secrets, only whether it is set to others", () => {
      const tested = { at: new Date("2026-10-21T08:00:00Z"), passed: false };
      const secrets = [secret("PERPLEXITY_API_KEY", "perplexity", { source: "database", fingerprint: "cdef", ...BY_CLAIRE, lastTest: tested })];
      const env = { PERPLEXITY_API_KEY: "pplx-0123456789abcdef" };
      expect(possibleProviders(tab("recherche-web"), stateOf(env, { secrets }))[0]!.keys).toEqual([
        { name: "PERPLEXITY_API_KEY", secret: true, set: true, source: "database", fingerprint: "cdef", lastTest: tested },
      ]);
      expect(possibleProviders(tab("recherche-web"), stateOf(env))[0]!.keys).toEqual([{ name: "PERPLEXITY_API_KEY", secret: true, set: true }]);
      // Brave's and Tavily's keys are Provider Secrets since #399: shown as they are, here missing.
      expect(possibleProviders(tab("recherche-web"), stateOf(env, { secrets })).slice(1).map((row) => row.keys)).toEqual([
        [{ name: "BRAVE_SEARCH_API_KEY", secret: true, set: false }],
        [{ name: "TAVILY_API_KEY", secret: true, set: false }],
      ]);
    });

    it("says which AI tasks each AI model serves, the identity route Mistral's; none is « made active » on IA", () => {
      const rows = possibleProviders(tab("ia"), stateOf({ AI_SCORING_PROVIDER: "mistral", AI_COACHING_PROVIDER: "mistral", MISTRAL_API_KEY: "key", ANTHROPIC_ENDPOINT: "bedrock", AWS_BEARER_TOKEN_BEDROCK: "token" }));
      const mistral = rows.find((row) => row.tool.id === "mistral")!;
      expect(mistral.usedBy).toEqual(expect.arrayContaining(["scoring", "coaching", "back_office_assistant", "guardrail", "eval", "identity"]));
      expect(mistral.usedBy).not.toContain("writing");
      expect(rows.find((row) => row.tool.id === "anthropic-bedrock")!.usedBy).toEqual(expect.arrayContaining(["writing", "offer_analysis", "job_titles"]));
      expect(rows.some((row) => row.active || row.selectable)).toBe(false);
    });

    it("marks the contact-enrichment provider chosen as active, used by Enriched Contacts once its DPA is signed", () => {
      const signed = { CONTACT_ENRICHMENT_PROVIDER: "apollo", APOLLO_API_KEY: "key", CONTACT_ENRICHMENT_DPA_SIGNED: "true" };
      const rows = possibleProviders(tab("enrichissement"), stateOf(signed));
      expect(rows.find((row) => row.tool.id === "apollo")).toMatchObject({ active: true, usedBy: ["enriched_contacts"], status: "configured" });
      expect(rows.find((row) => row.tool.id === "lusha")).toMatchObject({ active: false, selectable: true, usedBy: [] });
      const unsigned = possibleProviders(tab("enrichissement"), stateOf({ ...signed, CONTACT_ENRICHMENT_DPA_SIGNED: "false" }));
      expect(unsigned.find((row) => row.tool.id === "apollo")).toMatchObject({ active: true, usedBy: [], status: "disabled" });
    });

    it("says what each other Tool serves while it can be called", () => {
      expect(possibleProviders(tab("paiement"), stateOf({ STRIPE_SECRET_KEY: "sk", STRIPE_WEBHOOK_SECRET: "whsec" })).find((row) => row.tool.id === "stripe")).toMatchObject({ usedBy: ["billing"] });
      expect(possibleProviders(tab("paiement"), stateOf()).find((row) => row.tool.id === "stripe")).toMatchObject({ usedBy: [], status: "key_missing" });
      expect(possibleProviders(tab("sources"), stateOf()).find((row) => row.tool.id === "greenhouse")).toMatchObject({ usedBy: ["job_discovery"] });
    });

    it("lists nothing on the tabs with no kind of Tool, and GitHub (Livraison's token), the Push notification providers and Logo.dev on Environnement", () => {
      expect(possibleProviders(tab("extension"), stateOf())).toEqual([]);
      expect(possibleProviders(tab("environnement"), stateOf()).map((row) => row.tool.id)).toEqual(["apns", "fcm", "logo-dev", "github"]);
      expect(keyHref("GITHUB_STATUS_TOKEN")).toContain("tab=environnement");
      expect(keyHref("APNS_AUTH_KEY")).toContain("tab=environnement");
      expect(keyHref("FCM_SERVICE_ACCOUNT")).toContain("tab=environnement");
    });
  });

  describe("« + Ajouter »", () => {
    it("adds a provider, a key, a model, a source, a Job discovery site, a Job Site or a Sign-in Provider", () => {
      expect(ADD_TYPES).toEqual(["provider", "key", "model", "source", "job_discovery_site", "job_site", "sign_in_provider"]);
    });

    it("preselects the type of the tab it is opened from, a type asked for over it, among those the Administrator may add", () => {
      const all = ADD_TYPES;
      expect(addTypeFor(tab("recherche-web"), undefined, all)).toBe("provider");
      expect(addTypeFor(tab("ia"), undefined, all)).toBe("model");
      expect(addTypeFor(tab("sources"), undefined, all)).toBe("source");
      expect(addTypeFor(tab("e-mail"), undefined, all)).toBe("key");
      expect(addTypeFor(tab("connexion"), undefined, all)).toBe("sign_in_provider");
      expect(addTypeFor(tab("extension"), undefined, all)).toBe("job_site");
      expect(addTypeFor(tab("extension"), "job_discovery_site", all)).toBe("job_discovery_site");
      expect(addTypeFor(tab("extension"), "nonsense", all)).toBe("job_site");
      // Without the right to add a key, the first type they may add.
      expect(addTypeFor(tab("e-mail"), undefined, ["model", "source"])).toBe("model");
      expect(addTypeFor(tab("e-mail"), "key", [])).toBeUndefined();
    });
  });
});
