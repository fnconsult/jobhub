/**
 * The Platform Settings (CONTEXT.md, ADR-0033): the non-secret settings the code gives a
 * default and env can override, and that super-admins will set in the Back Office's
 * Paramètres. Each has a group, a type (an allowed list, a bounded number, text or a
 * boolean) and its code default, taken from the code that reads it: the AI layer's
 * (`AI_ROUTING_SETTINGS`), the mailers', and this catalog's own for the Job Digest and
 * Job discovery, which their env readers read through `readNumberSetting`. One source of
 * truth for each default.
 *
 * Also the settings only env holds (`ENV_ONLY_SETTINGS`): the bootstrap settings, and the
 * other variables the code reads. Every variable the code reads is one or the other, or a
 * Provider Secret (a test scans the code for them).
 */
import { AI_ROUTING_SETTINGS, PRICE_SETTINGS } from "@jobhub/ai";
// The light module, not the package's index: the proxy reads this catalog, and must not bundle every Help Article.
import { MOTION_MEDIA_ORIGIN } from "@jobhub/help/motion-scripts";
import { BILLING_URL_SETTINGS, MAX_POSTING_AGE_DAYS } from "@jobhub/shared";
import { DEVELOPMENT_MAIL_FROM, isSender } from "../auth/sender";
import { CONTACT_PROVIDERS, NO_PROVIDER } from "../enriched-contacts/providers/types";
import { SEARCH_TIMEOUT_MS } from "../job-searches";

/** The languages a Job Search's queries are worded in (JOB_DISCOVERY_QUERY_LANGUAGES): both, or one. */
export const QUERY_LANGUAGE_CHOICES = ["fr+en", "fr", "en"] as const;

/** The groups Paramètres shows the Platform Settings in, in order. */
export const PLATFORM_SETTING_GROUPS = ["ai_routing", "coach", "web_search", "prices", "billing_urls", "email", "email_intake", "job_digest", "job_discovery", "enriched_contacts", "extension", "public_site", "help_centre", "coach_space", "logos", "maintenance"] as const;
export type PlatformSettingGroup = (typeof PLATFORM_SETTING_GROUPS)[number];

/** What values a setting takes: the same rule the code applies to env's value. */
export type PlatformSettingType =
  /** One of `values`; `lowerCase`: compared and kept in lower case. */
  | { kind: "choice"; values: readonly string[]; lowerCase?: boolean }
  /** A number up to `max`, from `min` (or above it, with `aboveMin`); `whole`: no decimals. */
  | { kind: "number"; whole: boolean; min: number; max: number; aboveMin?: boolean }
  | { kind: "text" }
  /** An https URL (#303): a page people are sent to, never over plain http. */
  | { kind: "url" }
  /** An origin (scheme and host, no path), kept as `URL.origin` gives it: https, or http on this machine (development, tests). */
  | { kind: "origin" }
  /** An email sender our mailers send as: "Jobbbox <hello@jobbbox.ai>", or a bare address. */
  | { kind: "sender" }
  /** "true" or "false". */
  | { kind: "boolean" }
  /** A domain name, such as alertes.jobbbox.ai, kept in lower case. */
  | { kind: "domain" }
  /** A two-letter country code (ISO 3166-1 alpha-2), kept in upper case: a filter names a country by its code, never in words (ADR-0007). */
  | { kind: "country" };

export interface PlatformSetting {
  /** The environment variable of the same name. */
  name: string;
  group: PlatformSettingGroup;
  type: PlatformSettingType;
  /** The code's default, as env would hold it; empty: the code sets nothing (a provider's default model, another task's provider, off). */
  default: string;
  /** The value a super-admin confirms before it is set on Paramètres: a DPA marked signed (ADR-0015, #302). */
  confirm?: string;
}

/** The longest a Job discovery run may go: 5 minutes inside the 15-minute Job Search timeout, which stays the safety net. */
const MAX_DISCOVERY_SECONDS = SEARCH_TIMEOUT_MS / 1000 - 5 * 60;

const whole = (min: number, max: number): PlatformSettingType => ({ kind: "number", whole: true, min, max });
const decimal = (min: number, max: number): PlatformSettingType => ({ kind: "number", whole: false, min, max });
const aboveZero = (max: number, isWhole: boolean): PlatformSettingType => ({ kind: "number", whole: isWhole, min: 0, max, aboveMin: true });

export const PLATFORM_SETTINGS: readonly PlatformSetting[] = [
  ...AI_ROUTING_SETTINGS.map(
    (setting): PlatformSetting => ({
      name: setting.name,
      group: "ai_routing",
      type: setting.values ? { kind: "choice", values: setting.values } : setting.range ? whole(setting.range.min, setting.range.max) : { kind: "text" },
      default: setting.default,
    }),
  ),
  // The web search of Job discovery (#386, #402), on Paramètres' Recherche web tab: the country its pages are favoured from,
  // how old a posting may be, how many results a query asks for, how many job titles and in which languages its queries
  // are worded, how many Target Companies a run visits and how long before one is visited again (#406), and the monthly
  // web search spend that alerts super-admins (#403; 0: no alert, nothing is ever cut).
  { name: "JOB_DISCOVERY_COUNTRY", group: "web_search", type: { kind: "country" }, default: "FR" },
  { name: "JOB_DISCOVERY_MAX_POSTING_AGE_DAYS", group: "web_search", type: whole(1, 90), default: String(MAX_POSTING_AGE_DAYS) },
  { name: "JOB_DISCOVERY_RESULTS_PER_QUERY", group: "web_search", type: whole(5, 20), default: "20" },
  { name: "JOB_DISCOVERY_TITLES_PER_LANGUAGE", group: "web_search", type: whole(1, 5), default: "3" },
  { name: "JOB_DISCOVERY_QUERY_LANGUAGES", group: "web_search", type: { kind: "choice", values: QUERY_LANGUAGE_CHOICES, lowerCase: true }, default: "fr+en" },
  { name: "JOB_DISCOVERY_TARGET_COMPANIES_PER_RUN", group: "web_search", type: whole(0, 10), default: "5" },
  { name: "JOB_DISCOVERY_COMPANY_REVISIT_DAYS", group: "web_search", type: whole(1, 30), default: "7" },
  { name: "WEB_SEARCH_MONTHLY_ALERT_EUR", group: "web_search", type: decimal(0, 1000), default: "2" },
  // The price of each Tool's billed unit and the EUR/USD rate (#403, ADR-0042): list prices in code, overridden on the
  // Tool's sheet. AI Usage records each call at the prices in use, and a Job discovery run's budget spends that cost.
  ...PRICE_SETTINGS.map((price): PlatformSetting => ({ name: price.name, group: "prices", type: price.unit === "rate" ? decimal(0.01, 100) : decimal(0, 100), default: price.default })),
  // Each Tool with a quota's billing page (#1123), which the « Quota atteint » banner, the « API » block and the daily
  // email link to: the catalog's by default, changed on the Tool's sheet since it differs by account and project.
  ...BILLING_URL_SETTINGS.map((billing): PlatformSetting => ({ name: billing.name, group: "billing_urls", type: { kind: "url" }, default: billing.default })),
  { name: "MAIL_FROM", group: "email", type: { kind: "sender" }, default: DEVELOPMENT_MAIL_FROM },
  // Livraison's daily email (worker, 18:00 Paris): comma-separated addresses; empty, none is sent. Set on one environment only.
  { name: "DELIVERY_STATUS_EMAIL_TO", group: "email", type: { kind: "text" }, default: "" },
  // Email intake (#441, #580): the domain the Candidates' Forwarding addresses are on, whose emails Jobbbox's own MTA receives.
  { name: "EMAIL_INTAKE_DOMAIN", group: "email_intake", type: { kind: "domain" }, default: "alertes.jobbbox.ai" },
  // Email intake (#442, #580): how many emails one Linked mailbox may have read a day (past it: set aside, counted), from
  // how many a day its filter counts as « filtre trop large », and the networks its MTA posts from (CIDR, comma
  // separated; 0.0.0.0/0: from anywhere). The private ranges by default: the MTA reaches the app over the host's Docker
  // network, while a request through the public proxy carries the caller's public address.
  { name: "EMAIL_INTAKE_DAILY_CAP", group: "email_intake", type: whole(1, 1000), default: "50" },
  { name: "EMAIL_INTAKE_BROAD_FILTER_THRESHOLD", group: "email_intake", type: whole(1, 1000), default: "20" },
  { name: "EMAIL_INTAKE_MTA_IP_RANGES", group: "email_intake", type: { kind: "text" }, default: "10.0.0.0/8,172.16.0.0/12,192.168.0.0/16" },
  // The Employer lookup (ADR-0136, #1316): how many alert offers may be looked for at their employer a day (Paris), per
  // Linked mailbox and for the whole platform; past either, the offer is « À capturer » at once. An answer the lookup
  // memory gives counts against neither. Counted against no Plan Quota.
  { name: "EMAIL_INTAKE_EMPLOYER_LOOKUPS_PER_DAY", group: "email_intake", type: whole(1, 500), default: "30" },
  { name: "EMAIL_INTAKE_EMPLOYER_LOOKUPS_PLATFORM_PER_DAY", group: "email_intake", type: whole(1, 100000), default: "1000" },
  // Its last resort, one Fantastic.jobs search (#1318): how many jobs it asks for, at most. Each job returned costs a Jobs
  // credit: a few are enough to find the one posting of the organisation, title and place the email names.
  { name: "EMAIL_INTAKE_EMPLOYER_LOOKUP_FANTASTIC_MAX", group: "email_intake", type: whole(1, 50), default: "5" },
  // An Application's Exchanges (#1099, ADR-0115, proposed): off by default. Off, Email intake keeps no text of an email
  // about an Application (« autre », as ADR-0051 had it), and there is no « Échanges » Section nor Coach Action on them;
  // on, an email tied to an Application by rules is kept on it. Switched on only once its Legal Review is done.
  { name: "APPLICATION_EXCHANGES_ENABLED", group: "email_intake", type: { kind: "boolean" }, default: "false", confirm: "true" },
  // The Job Digest (worker): lowest Match Score, how many Job Offers it aims for, how far back a Profile's first one looks.
  { name: "JOB_DIGEST_MIN_MATCH_SCORE", group: "job_digest", type: whole(0, 100), default: "60" },
  { name: "JOB_DIGEST_TARGET_COUNT", group: "job_digest", type: whole(1, 100), default: "10" },
  { name: "JOB_DIGEST_FIRST_LOOK_BACK_DAYS", group: "job_digest", type: whole(0, 90), default: "7" },
  // A Job discovery run's budget (worker): Job Offers found, estimated € spent on AI calls, seconds run.
  { name: "JOB_DISCOVERY_BUDGET_JOB_OFFERS", group: "job_discovery", type: aboveZero(1000, true), default: "30" },
  { name: "JOB_DISCOVERY_BUDGET_EUR", group: "job_discovery", type: aboveZero(10, false), default: "0.08" },
  { name: "JOB_DISCOVERY_BUDGET_SECONDS", group: "job_discovery", type: aboveZero(MAX_DISCOVERY_SECONDS, true), default: "90" },
  // Enriched Contacts (ADR-0015): off without a provider, or until its DPA is signed.
  // "none" turns them off from Paramètres, over a provider env chose (#302).
  { name: "CONTACT_ENRICHMENT_PROVIDER", group: "enriched_contacts", type: { kind: "choice", values: [NO_PROVIDER, ...CONTACT_PROVIDERS], lowerCase: true }, default: "" },
  // The code cannot tell whether the agreement exists: marking it signed is a deliberate, confirmed step.
  { name: "CONTACT_ENRICHMENT_DPA_SIGNED", group: "enriched_contacts", type: { kind: "boolean" }, default: "false", confirm: "true" },
  // Contacts revealed by one Candidate shown to another with « Afficher » (ADR-0122, #1219): off until the providers'
  // terms allow it and the Legal Review of #1217 is done; switching it on is a deliberate, confirmed step.
  { name: "SHARED_ENRICHED_CONTACTS", group: "enriched_contacts", type: { kind: "boolean" }, default: "false", confirm: "true" },
  // The browser extension's Chrome Web Store page; empty: "coming soon".
  { name: "EXTENSION_STORE_URL", group: "extension", type: { kind: "url" }, default: "" },
  // The app's pages on the App Store and on Google Play, which the landing page links to (ADR-0105): empty, it shows no
  // link to that store.
  { name: "APP_STORE_URL", group: "extension", type: { kind: "url" }, default: "" },
  { name: "PLAY_STORE_URL", group: "extension", type: { kind: "url" }, default: "" },
  // The extension's reading of a LinkedIn page the Candidate opened, and the AI Coach's read of it (ADR-0119, #1164): off by
  // default, confirmed. Never on in Production until its Legal Review (#1160) is done, whatever it is set to
  // (coach-actions/settings.ts, LINKEDIN_READING_IN_PRODUCTION).
  { name: "LINKEDIN_READING_ENABLED", group: "extension", type: { kind: "boolean" }, default: "false", confirm: "true" },
  // The Human Coaches' path on the public site (ADR-0105): off, its page answers 404 and the landing page offers no
  // « Candidat | Coach humain » choice; to switch on once the coach space's enrolment is live.
  { name: "HUMAN_COACH_PAGE_ENABLED", group: "public_site", type: { kind: "boolean" }, default: "false" },
  // Where the Help Centre's Explainer Videos are played from (ADR-0066, #568): the Scaleway bucket's origin, whose
  // manifest.json says which video each Tutorial shows; the pages' CSP `media-src` allows it and nothing else.
  { name: "HELP_MEDIA_ORIGIN", group: "help_centre", type: { kind: "origin" }, default: MOTION_MEDIA_ORIGIN },
  // Maintenance (#542): on, every page but the Back Office's answers 503 and the worker's jobs wait.
  // Its message in each language (empty: the standard text) and how long it should last, from when it was switched on.
  { name: "MAINTENANCE_MODE", group: "maintenance", type: { kind: "boolean" }, default: "false" },
  { name: "MAINTENANCE_MESSAGE_FR", group: "maintenance", type: { kind: "text" }, default: "" },
  { name: "MAINTENANCE_MESSAGE_EN", group: "maintenance", type: { kind: "text" }, default: "" },
  { name: "MAINTENANCE_EXPECTED_MINUTES", group: "maintenance", type: whole(0, 1440), default: "30" },
  // The Coach Actions (ADR-0077, #713): off by default, the AI Coach then has no tool at all; on, the Coach Actions shipped are
  // offered, a reply making at most COACH_TOOL_ROUNDS_MAX rounds of calls (0: none, the reply as without them).
  // « Espace coach v2 » (#867, ADR-0107): off by default. Off, the Coach space, the Candidates' coaching pages, the
  // reminders and the apps behave as before the Human Coach epic; on, the new workspace and marketplace. #888 turns it on.
  { name: "COACH_SPACE_V2", group: "coach_space", type: { kind: "boolean" }, default: "false", confirm: "true" },
  { name: "CAL_COM_TEAM_ID", group: "coach", type: whole(1,2147483647), default: "" },
  { name: "CAL_COM_REMINDERS_DISABLED", group: "coach", type: { kind: "boolean" }, default: "false" },
  { name: "COACH_ACTIONS_ENABLED", group: "coach", type: { kind: "boolean" }, default: "false" },
  { name: "COACH_TOOL_ROUNDS_MAX", group: "coach", type: whole(0, 4), default: "2" },
  // The AI Coach's Web lookup (`search_web`, ADR-0119, #1159): on by default, for every Plan. Never on in Production
  // until its Legal Review (#1160) is done, whatever it is set to (coach-actions/settings.ts, WEB_LOOKUP_IN_PRODUCTION).
  { name: "COACH_WEB_LOOKUP_ENABLED", group: "coach", type: { kind: "boolean" }, default: "true" },
  // Sending on the Candidate's click (`propose_send`, ADR-0119, #1162): off by default, confirmed. Never on in Production
  // until its Legal Review (#1160) is done, whatever it is set to (coach-actions/settings.ts, SEND_IN_PRODUCTION).
  // COACH_SENDS_PER_DAY caps the emails Jobbbox sends in one Candidate's name a day (Paris), against abuse.
  { name: "COACH_SEND_ENABLED", group: "coach", type: { kind: "boolean" }, default: "false", confirm: "true" },
  { name: "COACH_SENDS_PER_DAY", group: "coach", type: whole(1, 200), default: "20" },
  // Logo.dev, the fallback of the logos (#1277, ADR-0126 point 3): off by default. On, with its key (LOGO_DEV_SECRET_KEY),
  // the worker asks its API, by domain only, for the logo of a site that gave none. Changed on its sheet in Paramètres.
  { name: "LOGO_DEV_ENABLED", group: "logos", type: { kind: "boolean" }, default: "false" },
];

const BY_NAME = new Map(PLATFORM_SETTINGS.map((setting) => [setting.name, setting]));

/** The Platform Setting named `name`, if it is one. */
export const platformSetting = (name: string): PlatformSetting | undefined => BY_NAME.get(name);

/**
 * The groups super-admins edit on Paramètres so far: the worker's Job Digest and Job discovery (#299),
 * AI routing (#301), the email sender (#300), Enriched Contacts (#302), the extension's store page (#303), the help videos' origin (#568), maintenance (#542),
 * the billing pages of the Tools with a quota (#1123)
 * (« Conversation au centre », #601, was one until it became the only layout, #608).
 * The others are shown read-only until their slice of ADR-0033 ships.
 */
const EDITABLE_GROUPS: readonly PlatformSettingGroup[] = [
  "ai_routing",
  "coach",
  "web_search",
  "prices",
  "billing_urls",
  "email",
  "email_intake",
  "job_digest",
  "job_discovery",
  "enriched_contacts",
  "extension",
  "public_site",
  "help_centre",
  "logos",
  "maintenance",
];

/** Whether super-admins set `setting` on Paramètres (and « Rétablir » it). */
export const isEditable = (setting: PlatformSetting): boolean => EDITABLE_GROUPS.includes(setting.group);

/** Whether setting `setting` to `raw` waits for the super-admin's confirmation: a DPA marked signed (#302). */
export function asksConfirmation(setting: PlatformSetting, raw: string): boolean {
  if (setting.confirm === undefined) return false;
  const parsed = parseSetting(setting, raw);
  return parsed.ok && String(parsed.value) === setting.confirm;
}

export type ParsedSetting = { ok: true; value: string | number | boolean } | { ok: false; error: string };

/** What `type` asks of a value, said as in an error: "a whole number from 0 to 100". */
function rule(type: PlatformSettingType): string {
  switch (type.kind) {
    case "choice":
      return `one of ${type.values.join(", ")}`;
    case "number":
      return `a ${type.whole ? "whole " : ""}number ${type.aboveMin ? `above ${type.min}, up to ${type.max}` : `from ${type.min} to ${type.max}`}`;
    case "text":
      return "some text";
    case "url":
      return "an https URL";
    case "origin":
      return "an https origin, such as https://media.jobbbox.ai";
    case "sender":
      return "an email sender, such as Jobbbox <hello@jobbbox.ai>";
    case "boolean":
      return "true or false";
    case "domain":
      return "a domain name, such as alertes.jobbbox.ai";
    case "country":
      return "a two-letter country code, such as FR";
  }
}

/** A domain name: two labels or more, of letters, digits and inner hyphens. */
const DOMAIN = /^(?!-)[a-z0-9-]{1,63}(?<!-)(\.(?!-)[a-z0-9-]{1,63}(?<!-))+$/i;

/** Whether `value` is an absolute https URL naming a host. */
function isHttpsUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && url.hostname !== "";
  } catch {
    return false;
  }
}

/** `value`'s origin when it is one: https, or http on localhost or 127.0.0.1 (development and the e2e suite); no path, query nor fragment. */
function originOf(value: string): string | null {
  try {
    const url = new URL(value);
    const local = url.protocol === "http:" && (url.hostname === "localhost" || url.hostname === "127.0.0.1");
    if ((url.protocol !== "https:" && !local) || url.username || url.password || url.search || url.hash || (url.pathname !== "/" && url.pathname !== "")) return null;
    return /^[a-z]+:\/\/[^/]+\/?$/i.test(value) ? url.origin : null;
  } catch {
    return null;
  }
}

/** `raw` (trimmed) as `setting` takes it, or why not. An empty value is not one: env leaving it empty means it is not set. */
export function parseSetting(setting: PlatformSetting, raw: string): ParsedSetting {
  const value = raw.trim();
  const refused: ParsedSetting = { ok: false, error: `${setting.name} must be ${rule(setting.type)} (got "${value}")` };
  if (!value) return refused;
  const { type } = setting;
  switch (type.kind) {
    case "choice": {
      const chosen = type.lowerCase ? value.toLowerCase() : value;
      return type.values.includes(chosen) ? { ok: true, value: chosen } : refused;
    }
    case "number": {
      const number = Number(value);
      const inRange = Number.isFinite(number) && (type.aboveMin ? number > type.min : number >= type.min) && number <= type.max;
      return inRange && (!type.whole || Number.isInteger(number)) ? { ok: true, value: number } : refused;
    }
    case "text":
      return { ok: true, value };
    case "url":
      return isHttpsUrl(value) ? { ok: true, value } : refused;
    case "origin": {
      const origin = originOf(value);
      return origin ? { ok: true, value: origin } : refused;
    }
    case "sender":
      return isSender(value) ? { ok: true, value } : refused;
    case "boolean":
      return value === "true" || value === "false" ? { ok: true, value: value === "true" } : refused;
    case "domain":
      return DOMAIN.test(value) ? { ok: true, value: value.toLowerCase() } : refused;
    case "country":
      return /^[a-z]{2}$/i.test(value) ? { ok: true, value: value.toUpperCase() } : refused;
  }
}

/**
 * The Platform Setting `name` from `env`, else its code default, as its type parses it (a number, a choice, a country
 * code…). A value the setting does not take throws, naming it.
 */
export function readSetting(env: Record<string, string | undefined>, name: string): string | number | boolean {
  const setting = platformSetting(name);
  if (!setting) throw new Error(`${name} is not a Platform Setting`);
  const parsed = parseSetting(setting, env[name]?.trim() || setting.default);
  if (!parsed.ok) throw new Error(parsed.error);
  return parsed.value;
}

/**
 * The number setting `name` from `env`, else its code default: how the Job Digest's and Job
 * discovery's env readers read theirs. A value the setting does not take throws, naming it.
 */
export function readNumberSetting(env: Record<string, string | undefined>, name: string): number {
  const setting = platformSetting(name);
  if (setting?.type.kind !== "number") throw new Error(`${name} is not a number Platform Setting`);
  const parsed = parseSetting(setting, env[name]?.trim() || setting.default);
  if (!parsed.ok) throw new Error(parsed.error);
  return parsed.value as number;
}

/** Why a variable stays in env alone, never set in the Back Office. */
export type EnvOnlyKind =
  /** Needed before the database can be read, or to open what it holds: Paramètres shows it, read-only. */
  | "bootstrap"
  /** Shown on Paramètres, read-only, but not editable there (yet): MAIL_TRANSPORT, Stripe Prices. */
  | "read_only"
  /** A key outside the Provider Secrets (a provider not offered in Clés, a Sign-in Provider's fallback): never shown. */
  | "secret"
  /** Set by the runtime or the deployment, not by an Administrator: never shown. */
  | "deployment"
  /** Another API origin for the e2e suite's fakes, or a switch only the e2e suite sets: never shown. */
  | "test";

/** How Paramètres shows a variable only env holds: its value, a URL without its password, only whether it is set, or a keyring's versions. */
export type EnvOnlyShown = false | "value" | "without_password" | "set_or_missing" | "key_versions";

/**
 * Every variable the code reads that is neither a Platform Setting nor a Provider Secret, in the
 * order Paramètres shows those it shows.
 */
export const ENV_ONLY_SETTINGS = {
  DATABASE_URL: { kind: "bootstrap", shown: "without_password" },
  AUTH_SECRET: { kind: "bootstrap", shown: "set_or_missing" },
  SECRETS_MASTER_KEYS: { kind: "bootstrap", shown: "key_versions" },
  APP_URL: { kind: "bootstrap", shown: "value" },
  ADMIN_EMAILS: { kind: "bootstrap", shown: "value" },
  JOBHUB_TARGET: { kind: "bootstrap", shown: "value" },
  AI_FAKE: { kind: "bootstrap", shown: "value" },
  MAIL_TRANSPORT: { kind: "read_only", shown: "value" },
  // The store review's sign-in code (#981, docs/ops/mobile.md): its switch and demo accounts shown, the code only set or missing.
  REVIEW_SIGN_IN: { kind: "read_only", shown: "value" },
  REVIEW_SIGN_IN_EMAILS: { kind: "read_only", shown: "value" },
  REVIEW_SIGN_IN_CODE: { kind: "read_only", shown: "set_or_missing" },
  // The extension builds the web app trusts (ADR-0033 amendment of 2026-11-13): shown with whether the test zip's fixed
  // origin is trusted and why (auth/extension-origins.ts, testBuildTrust); never editable here, a public key is at stake.
  EXTENSION_ORIGINS: { kind: "read_only", shown: "value" },
  // Fallbacks on their way out (#206), and the Coaching Session Prices.
  STRIPE_PRICE_STANDARD: { kind: "read_only", shown: "value" },
  STRIPE_PRICE_PREMIUM: { kind: "read_only", shown: "value" },
  STRIPE_PRICE_COACHING_SESSION: { kind: "read_only", shown: "value" },
  STRIPE_PRICE_COACHING_SESSION_PREMIUM: { kind: "read_only", shown: "value" },
  OPENAI_API_KEY: { kind: "secret", shown: false },
  BRAVE_SEARCH_API_KEY: { kind: "secret", shown: false },
  TAVILY_API_KEY: { kind: "secret", shown: false },
  // The Google client the Sign-in Providers are seeded with (Connexion), and its secret's fallback.
  GOOGLE_CLIENT_ID: { kind: "secret", shown: false },
  GOOGLE_CLIENT_SECRET: { kind: "secret", shown: false },
  NODE_ENV: { kind: "deployment", shown: false },
  NEXT_RUNTIME: { kind: "deployment", shown: false },
  // The deployed commit (deploy/compose.yml): the Jobbbox version a Signalement keeps (#374).
  JOBHUB_REVISION: { kind: "deployment", shown: false },
  // The repository Livraison reads (default fnconsult/jobhub).
  GITHUB_STATUS_REPOSITORY: { kind: "deployment", shown: false },
  // The commit .github/workflows/deploy.yml bakes into the image (#559): the Version's « (main·sha) » on the Beta, /api/health.
  JOBHUB_COMMIT: { kind: "deployment", shown: false },
  DATABASE_POOL_MAX: { kind: "deployment", shown: false },
  // The folder holding the extension's zips that apps/web/Dockerfile builds into the image (#989), served to Administrators in Outils.
  EXTENSION_ZIP_DIR: { kind: "deployment", shown: false },
  // Set by apps/web/Dockerfile's extension stage: its zips carry the test zip's fixed key, so their id is the one EXTENSION_ORIGINS lists, or the web app trusts outside Production (apps/extension/src/build-target.ts).
  JOBBBOX_EXTENSION_TEST_BUILD: { kind: "deployment", shown: false },
  // The native app's domain association files (#685, ADR-0076): its Apple team and its Android signing certificates.
  APPLE_TEAM_ID: { kind: "deployment", shown: false },
  // The Key ID of the .p8 key APNs' Push notifications are signed with (APNS_AUTH_KEY, #698); with APPLE_TEAM_ID.
  APNS_KEY_ID: { kind: "deployment", shown: false },
  ANDROID_CERT_SHA256: { kind: "deployment", shown: false },
  WXT_WEB_ORIGIN: { kind: "deployment", shown: false },
  // The web app the native app's builds call (apps/mobile/src/web-app-url.ts, #685, #704), as WXT_WEB_ORIGIN the extension's.
  EXPO_PUBLIC_WEB_APP_URL: { kind: "deployment", shown: false },
  // The native app's crash reports (#703): the EU-region Sentry DSN baked into a release build (apps/mobile/.env.example).
  // A build-time variable of the app on the device, which the web app and the worker never read.
  EXPO_PUBLIC_SENTRY_DSN: { kind: "deployment", shown: false },
  // Fantastic.jobs (ADR-0031): the € per job of the plan an environment pays for, and the jobs one search may spend.
  // ADR-0033 does not list them as Platform Settings: they stay in env until an amendment makes them one.
  FANTASTIC_JOBS_EUR_PER_JOB: { kind: "deployment", shown: false },
  FANTASTIC_JOBS_MAX_PER_SEARCH: { kind: "deployment", shown: false },
  BREVO_API_URL: { kind: "test", shown: false },
  STRIPE_API_URL: { kind: "test", shown: false },
  CONTACT_ENRICHMENT_API_URL: { kind: "test", shown: false },
  FANTASTIC_JOBS_API_URL: { kind: "test", shown: false },
  GITHUB_API_URL: { kind: "test", shown: false },
  // The e2e suite's server leaves a developer's repo-root .env unread (env/root-env.ts).
  JOBHUB_IGNORE_ROOT_ENV: { kind: "test", shown: false },
  // The e2e suite's fake Coach Action (#715, coach-actions/e2e-catalog.ts), on a spec's own server: "1", with JOBHUB_TARGET=e2e.
  E2E_FAKE_COACH_ACTIONS: { kind: "test", shown: false },
  // The « Quota atteint » banner kept off the e2e suite's shared server (#1115, quota-banner/index.ts): "1", with JOBHUB_TARGET=e2e.
  E2E_QUOTA_BANNER_OFF: { kind: "test", shown: false },
} as const satisfies Record<string, { kind: EnvOnlyKind; shown: EnvOnlyShown }>;

export type EnvOnlySettingName = keyof typeof ENV_ONLY_SETTINGS;

/** What took the place of a variable Jobbbox no longer reads. */
export type RetiredBy = "coaching_playbooks" | "email_intake_mta" | "conversation_first";

/**
 * The env variables Jobbbox once read and no longer does (#396): Paramètres' Environnement tab lists those an
 * environment still sets, so an old `.env` can be cleaned. A guard test keeps the code from reading one again.
 */
export const RETIRED_SETTINGS = {
  // The coaching knowledge's environment (#174): Coaching Playbooks are now edited and validated in the Back Office (ADR-0021).
  COACH_KNOWLEDGE_ENVIRONMENT: "coaching_playbooks",
  // Brevo Inbound Parsing (#442): Email intake now receives the forwarded emails on its own MTA (#580).
  BREVO_INBOUND_SECRET: "email_intake_mta",
  EMAIL_INTAKE_BREVO_IP_RANGES: "email_intake_mta",
  // « Conversation au centre » (#601, ADR-0070): switched on for good, the conversation is the Candidate's pages (#608).
  CONVERSATION_FIRST: "conversation_first",
} as const satisfies Record<string, RetiredBy>;

export type RetiredSettingName = keyof typeof RETIRED_SETTINGS;
