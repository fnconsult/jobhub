import os from "node:os";
import path from "node:path";
import { defineConfig, devices } from "@playwright/test";
import { e2eExtensionDir, unpackedExtensionId } from "./e2e/support/extension";
import { utf8Locale } from "./e2e/support/locale";
import { webPort as e2eWebPort } from "./e2e/support/ports";
import { utf8CharacterType } from "./e2e/support/utf8-locale";

// End-to-end suite (`npm run test:e2e`). Exercises each public entry point:
// the built web app over HTTP, the built Chrome extension, the local docker
// compose stack (Postgres + worker), the repo's CLI/CI tooling and the AI layer
// (driven in a separate process through its env-configured entry point).
// Run `npm run build` first: the web and extension projects use the build output.
//
// The web server gets its own throwaway database (E2E_DATABASE_URL, derived from
// DATABASE_URL), migrated with `npm run db:migrate` and dropped afterwards.
// Sign-in emails land in E2E_SERVER_LOG (MAIL_TRANSPORT=console), and Google's
// token endpoint is faked inside the server (e2e/support/fake-google.mjs), and so
// is Mistral's API, which serves every AI task (e2e/support/fake-mistral.mjs),
// and so are the French company register and Perplexity's and Brave's web searches behind
// Company Dossiers (e2e/support/fake-company-sources.mjs), and so is Apollo, the
// contact-data provider behind Enriched Contacts (e2e/support/fake-contact-provider.mjs), and so are
// Brave and Tavily, for their keys' connection tests (e2e/support/fake-search-providers.mjs), and so is
// the careers site of a Job Offer link pasted in the Coach Panel (e2e/support/fake-coach-link-sites.mjs), and so is
// geo.api.gouv.fr, which suggests the Search Criteria's places (e2e/support/fake-geo-api.mjs), and so
// are INSEE and France Travail's ROME open data, the Sectors' and Domains' labels (e2e/support/fake-reference-data.mjs),
// and so is France Travail's token endpoint, for its sheet's connection test in Paramètres (e2e/support/fake-france-travail.mjs).
// Stripe is a fake HTTP API (apps/web/src/billing/fake-stripe.ts) on
// E2E_STRIPE_URL; webhooks are signed with its test secret. ADMIN_EMAILS names
// the e2e Administrators: permanent super-admins (#204). SECRETS_MASTER_KEYS lets
// the Clés section save Provider Secrets (#208); its specs only change keys the suite's
// server does not use (Lusha's: Enriched Contacts run on Apollo).
const webPort = e2eWebPort();
const webOrigin = `http://localhost:${webPort}`;
const stripePort = Number(process.env.E2E_STRIPE_PORT ?? webPort + 9000);

// Set once in the main process; Playwright workers inherit them, and the browsers and servers they start.
// A UTF-8 locale whatever the machine's: under POSIX, Chromium saves a download named in another script as « download »
// (e2e/support/locale.ts).
Object.assign(process.env, utf8Locale(process.env));
process.env.E2E_WEB_PORT = String(webPort);
// One id per run of the suite: the e2e extension is built once in it, by whichever spec asks first (e2e/support/extension.ts).
process.env.E2E_RUN_ID ??= `${Date.now()}-${process.pid}`;
process.env.E2E_WEB_ORIGIN = webOrigin;
process.env.E2E_STRIPE_PORT = String(stripePort);
process.env.E2E_STRIPE_URL = `http://127.0.0.1:${stripePort}`;
// A UTF-8 character type, whatever the shell has: under none, Chromium names a download « download » when its name is
// not ASCII, « CV-Zoë-Łukasz.pdf » (e2e/support/utf8-locale.ts, e2e/export.spec.ts).
Object.assign(process.env, utf8CharacterType());
// Every `next dev` a spec starts begins with no Turbopack cache of an earlier one's (apps/web/next.config.ts): restored
// from a session that served other Legal Text Versions, it answered 404 for routes it has (#673).
process.env.JOBHUB_DEV_CACHE = "off";
process.env.E2E_SERVER_LOG ??= path.join(os.tmpdir(), `jobhub-e2e-${webPort}`, "server.log");
// Where the web server looks for the extension's zips, as an image's EXTENSION_ZIP_DIR (apps/web/Dockerfile, #989): empty
// until e2e/version.spec.ts writes one there.
process.env.E2E_EXTENSION_ZIP_DIR ??= path.join(os.tmpdir(), `jobhub-e2e-${webPort}`, "extension");
if (!process.env.E2E_DATABASE_URL) {
  const url = new URL(process.env.DATABASE_URL ?? "postgres://jobhub:jobhub@localhost:5433/jobhub");
  url.pathname = `/jobhub_e2e_${webPort}`;
  process.env.E2E_DATABASE_URL = url.toString();
}

/** The Human Coach epic's specs (#867), run with « Espace coach v2 » on, in the coach-v2 project. */
const COACH_SPACE_V2_SPECS = /\/(coach-v2\/[^/]+|coach-enrolments|coach-contracts|coach-associations|coach-pages|coaching-connect|coaching-dac7|coaching-earnings|coaching-booking|coaching-cancellations|coaching-notifications|coaching-content-reports)\.spec\.ts$/;

/**
 * Where a run's traces and failed screenshots go. The coach-v2 projects keep their own beside it: CI's screenshots job runs
 * them after the web project, and a run empties its projects' folders as it starts, which lost the web screens' expected,
 * actual and diff images from the job's artifact.
 */
const OUTPUT_DIR = `test-results/e2e-${webPort}`;
const COACH_V2_OUTPUT_DIR = `${OUTPUT_DIR}-coach-v2`;

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  reporter: [["list"]],
  timeout: 60_000,
  globalTeardown: "./e2e/support/global-teardown.ts",
  // Per web port, like the server's log and database: a run empties its output folder as it starts, so two runs in one
  // checkout (each on its own E2E_WEB_PORT) would delete each other's traces mid-test (ENOENT, #544).
  outputDir: OUTPUT_DIR,
  use: { trace: "retain-on-failure" },
  // Screenshot baselines (#463, #464, #465, #466): one set, drawn in Linux Chromium, CI's, whatever platform runs the suite
  // (e2e/support/screenshots.ts, e2e/shell-screenshots.spec.ts), kept in the repo beside the specs. A difference beyond a few pixels in a thousand fails; animations stop and the caret hides first.
  // How to update one on purpose: docs/agents/screenshot-baselines.md.
  snapshotPathTemplate: "{testDir}/__screenshots__/{testFilePath}/{arg}{ext}",
  // e2e/support/screenshots.css leaves out what changes with each Version and commit (#559), and the « Quota atteint » banner (#1115).
  expect: { toHaveScreenshot: { maxDiffPixelRatio: 0.002, animations: "disabled", caret: "hide", timeout: 20_000, stylePath: "e2e/support/screenshots.css" } },
  projects: [
    // « Espace coach v2 » (ADR-0107): the Human Coach epic's specs, with the setting on. It is global to the suite's
    // database, so the project runs after every web spec (CI gives it a shard of its own), between its setup
    // and teardown, which turn it on and back off. Every other project runs with it off, as before the epic. Locally the
    // setup itself waits for the web project: a project with no dependencies starts first, and the setting went on as the
    // suite began, under every web spec (e2e/support/coach-space-v2-order.test.ts).
    { name: "coach-v2-setup", testMatch: /coach-v2\/coach-space-v2\.setup\.ts/, teardown: "coach-v2-teardown", dependencies: process.env.CI ? [] : ["web"], outputDir: COACH_V2_OUTPUT_DIR },
    { name: "coach-v2-teardown", testMatch: /coach-v2\/coach-space-v2\.teardown\.ts/, outputDir: COACH_V2_OUTPUT_DIR },
    {
      name: "coach-v2",
      testMatch: COACH_SPACE_V2_SPECS,
      dependencies: ["coach-v2-setup"],
      outputDir: COACH_V2_OUTPUT_DIR,
      workers: 1,
      use: { ...devices["Desktop Chrome"], baseURL: webOrigin, locale: "en-US" },
    },
    {
      name: "web",
      // The coach-v2 project's copies of web specs, with « Espace coach v2 » on, run there only.
      testIgnore: /\/coach-v2\//,
      testMatch: /(web|home-today-card|account-job-digests|landing|landing-coach|ai-activity|database-connections|auth|agenda|account-data|back-office-audit|back-office-roles|back-office-assistant|ai-consumption|tool-quota-consumption|provider-secrets|sign-in-providers|profiles|master-cv|match-score|ats-score|coach|coach-ai-disclosure|coach-provenance-line|coach-live-steps|coach-proposal-card|coach-agenda-actions|coach-application-actions|coach-job-search-actions|coach-document-actions|coach-panel-reply|coach-job-offer-link|coach-job-offer-link-provenance|job-posting-reading|coach-context|coach-subject|conversation-first|coach-memory|coach-playbooks|coach-actions|coach-actions-profile|coach-target-companies|coach-web-lookup|coach-never-writes|coach-scope|billing|plans|coupons|applications|applications-filter|applications-cards|company-dossier|enriched-contacts|export|tailored-documents|tailored-cv|tailored-live-steps|human-coaches|eu-ai-consent|two-step-verification|email-intake|appointment-reminders|nouveautes-email|cv-draft-ai-config|stripe-price-ids|plan-prices|sidebar-layout|application-page|application-conversation|profile-page|coaching-playbooks-back-office|guardrails|eval-runs|tools|platform-settings|parametres-tabs|parametres-ai-tasks|text-size-preferences|text-size-small|usage-meter|stripe-checkout|ai-warnings|ai-activity-digest-cards|ai-activity-dossier-cv|ai-activity-ended|ai-activity-failure-reason|ai-activity-history|coach-help|help-terms|unanswered-questions|signalements|signalement-dialog|signalements-back-office|coach-panel-signalement|mes-signalements|tool-prices|explainable-labels|back-office-dashboard|back-office-dashboard-api|target-companies-profile|private-job-offers|agenda-account-screenshots|dark-mode|design-system-tokens|design-system-components|design-system-page|design-system-access|shell-screenshots|back-office-pages-screenshots|received-by-email|public-pages|public-shell|public-site-en|help-centre|micro-animations|back-office-sections-screenshots|candidate-pages-screenshots|file-upload|document-viewer|withdrawal|withdrawal-coaching|subscription-cancellation|conversation-applications|version|conversation-objects|conversation-menus|offer-box|offer-box-arrival-source|offer-box-source-link|offer-box-phone|offer-box-phone-width|offer-box-same-job-phone|card-opens-fiche-phone|offer-box-header|offer-box-header-fold|offer-box-to-capture-layout|offer-box-to-capture-employer|conversation-activity|conversation-phone-a11y|conversation-scroll|back-office-help|exit-page|recipient-list|app-reads|push-notifications|coach-tool-activity|coach-reply-cost|push-notification-events|consumption|consumption-section|top-bar-compact|fiche-resize|panel-resize|found-offers|ai-calls-for-whom|identity|origin-ai-calls|sidebar-account|preferred-name-ai-emails|ai-activity-profile-creation|onboarding-first-offers|onboarding-blocks|onboarding-arrival|onboarding-summary-changes|first-welcome|message-box|extension-events-activite|logo-web|entity-logos|employer-logos|target-company-logos|site-logos|\/official-domain|coach-draft-actions|coach-send|coach-interviews-dossier|document-versions|application-exchanges|coach-tailored-cv-rework|quota-banner|logos-vendors|company-logos-back-office|logo-dev-fallback|logos-back-office)\.spec\.ts/,
      use: { ...devices["Desktop Chrome"], baseURL: webOrigin, locale: "en-US" },
    },
    // Quota Reductions (#514) change Standard's and Free's quotas for real for a few seconds, and put them back: run after
    // every web spec (they read those quotas: the plan comparison, Upgrade Prompts), never beside them. Skipped when a web
    // spec failed, as Playwright does with a dependency.
    { name: "plan-quotas", testMatch: /quota-reduction\.spec\.ts/, dependencies: ["web"], use: { ...devices["Desktop Chrome"], baseURL: webOrigin, locale: "en-US" } },
    // The Coach context limits (#731) change Free's for real for a few seconds, and schedule and cancel a reduction of Standard's:
    // after the Quota Reductions' spec, which saves the same Plans' quotas.
    { name: "plan-coach-context", testMatch: /coach-context-limits\.spec\.ts/, dependencies: ["plan-quotas"], use: { ...devices["Desktop Chrome"], baseURL: webOrigin, locale: "en-US" } },
    // « Pour bien commencer » (#1069) publishes the extension for real (EXTENSION_STORE_URL, global to the suite's database),
    // which Mon compte › Outils and the Sidebar read: after every web spec, never beside them, and puts it back.
    { name: "getting-started", testMatch: /\/getting-started\.spec\.ts/, dependencies: ["plan-coach-context"], use: { ...devices["Desktop Chrome"], baseURL: webOrigin, locale: "en-US" } },
    { name: "extension", testMatch: /extension(-events|-unrecognised|-logo|-linkedin|-posting-isolation|-escaped-description)?\.spec\.ts/, use: { baseURL: webOrigin } },
    // The motions' captures (#567, ADR-0066): the test Motion Scripts filmed on the demo Candidate; with MOTIONS_WORK, the
    // `motions` workflow's capture stage (packages/motions, docs/ops/motions.md).
    // After the extension's specs, never beside them: one of those runs the worker's clean-up of Guest captures a day
    // ahead on the suite's database (« forgotten by the worker within 24 hours »), which deleted the Job Offer a `guest`
    // Motion Script had just captured, so its Application was answered 404 (#987).
    { name: "motions", testMatch: /\/motions\.spec\.ts/, dependencies: process.env.MOTIONS_WORK ? [] : ["extension"], use: { ...devices["Desktop Chrome"], baseURL: webOrigin } },
    { name: "stack", testMatch: /stack\.spec\.ts/ },
    // Email intake's MTA image (#580), built and run in docker, driven over SMTP. Needs no web app.
    { name: "mta", testMatch: /email-intake-mta\.spec\.ts/ },
    // The seeded test stack of the app's Maestro flows (#705): its helper, checked as the flows use it; held open for them
    // by the mobile-e2e workflow (MOBILE_STACK_READY, docs/ops/mobile.md).
    { name: "mobile-stack", testMatch: /mobile-stack\.spec\.ts/, use: { ...devices["Desktop Chrome"], baseURL: webOrigin, locale: "fr-FR" } },
    // The edge in front of the web app (ADR-0094): Traefik, deploy/compose.yml's `edge` and a stand-in web container in docker,
    // the stand-in forwarding to the suite's web server. Needs docker; E2E_SKIP_DOCKER=1 skips it.
    { name: "edge", testMatch: /\/edge\.spec\.ts/, use: { ...devices["Desktop Chrome"], baseURL: webOrigin } },
    { name: "repo", testMatch: /(repo|migrate|agent-runs|setup-wizards|legal-text-notices)\.spec\.ts/ },
    { name: "ai", testMatch: /(ai|ai-tool-calls|ai-actions-coach|ai-coach-scope|offer-email-reading|tool-quota-states|tool-quota-alert)\.spec\.ts/ },
    // The coach-knowledge package (#128), loaded in a fresh process through its public entry point.
    { name: "coach-knowledge", testMatch: /coach-knowledge\.spec\.ts/ },
    // The static Notion-like layout prototype (#132), served by the spec itself and driven in Chromium.
    // Needs no web app: run it alone with E2E_NO_WEB_SERVER=1 npx playwright test --project=prototype.
    { name: "prototype", testMatch: /notion-layout-prototype\.spec\.ts/, use: { ...devices["Desktop Chrome"], locale: "fr-FR" } },
    // The eight emails' HTML (#472): screenshot baselines, light and dark, rendered from their samples with no web app.
    // Run it alone with E2E_NO_WEB_SERVER=1 npx playwright test --project=emails. Its baselines stay per platform, next to the spec.
    { name: "emails", testMatch: /(email-html|job-digest-email-logos)\.spec\.ts/, snapshotPathTemplate: "{testDir}/{testFilePath}-snapshots/{arg}-{projectName}-{platform}{ext}", use: { ...devices["Desktop Chrome"], viewport: { width: 680, height: 800 }, locale: "fr-FR" } },
    // The logo's files, the emails' header, the edge's pages (#988), checked with no web app: E2E_NO_WEB_SERVER=1 npx playwright test --project=logo.
    { name: "logo", testMatch: /logo-files\.spec\.ts/, use: { ...devices["Desktop Chrome"], viewport: { width: 680, height: 800 }, locale: "fr-FR" } },
    // The worker's background jobs, run by `tsx src/main.ts` against the web server's database.
    // One spec at a time: each starts its own worker on the same queue, which would take the other's jobs. The Email
    // intake specs are in it for that reason: a worker running beside them takes the emails they queue to read
    // (#442, #445, #449), and the inbound webhook spec's purge, with its clock set ahead, deletes the text of every
    // Received offer email in the database, the Emails reçus spec's included.
    { name: "worker", testMatch: /(en-ce-moment|email-intake-(inbound|reading|activite|senders|to-capture|employer-lookup)|job-(discovery|search|digest)|job-discovery-budget|job-discovery-web-search-settings|job-discovery-listing-pages|job-discovery-ats|job-discovery-teamtailor|job-discovery-france-travail(-access)?|job-discovery-fantastic-jobs|job-discovery-search-keys|job-discovery-target-companies|job-discovery-official-domain|target-company-search|job-freshness|job-offer-provenance|job-search-provenance-progress|job-search-stop|consumption-job-search|origin-ai-calls-worker|job-search-metrics|job-search-activite|follow-ups|expired-job-offers(-confirmation)?)\.spec\.ts/, workers: 1, use: { ...devices["Desktop Chrome"], baseURL: webOrigin, locale: "en-US" } },
    // One spec at a time: root-env and worker-env both write the repo-root .env (the compose
    // worker reads it, #64); root-env and dev-servers (the web app's and the extension's dev
    // servers started in either order, #71) both run `npm run dev`, plan-prices-dev (#103) runs
    // `next dev`, and Next.js refuses a second `next dev` in apps/web. legal-shell (#546) and acceptances (#510) write
    // fixture Legal Text Versions into packages/help/legal and rebuilds @jobhub/help, which
    // help-content-package also builds and tests (#347), hiding an article meanwhile; privacy-change
    // (#547) writes a fixture version of the privacy policy, rebuilds it and serves it with `next dev`; order (#512) does
    // the same with a CGV version, for the Order page's CGV box; recipients-outside-eu (#548) writes a privacy policy
    // version naming an unknown Tool and checks the build refuses it.
    // Projects run in parallel with each other, so they share this one.
    { name: "root-env", testMatch: /(root-env|worker-env|dev-servers|plan-prices-dev|legal-shell|acceptances|order|help-content-package|privacy-change|recipients-outside-eu|help-centre-videos)\.spec\.ts/, workers: 1 },
  ],
  webServer: process.env.E2E_NO_WEB_SERVER ? undefined : {
    command: "node e2e/support/web-server.mjs",
    url: `${webOrigin}/api/health`,
    reuseExistingServer: false,
    timeout: Number(process.env.E2E_WEB_SERVER_TIMEOUT ?? 120_000), // a loaded machine migrates slowly
    env: {
      NEXT_TELEMETRY_DISABLED: "1",
      // The e2e environment serves the latest Playbook Versions, validated or not: a production build
      // naming no target serves only Human-validated ones (ADR-0021, #225).
      JOBHUB_TARGET: "e2e",
      // A developer's repo-root .env stays unread (apps/web/src/env/root-env.ts): the server runs on these settings
      // alone, as in CI, which has none. A copy of .env.example would set BEDROCK_REGION and MAIL_FROM, which the
      // Outils and Paramètres specs expect at their code default.
      JOBHUB_IGNORE_ROOT_ENV: "1",
      // No « Quota atteint » banner on this shared server (#1115): specs side by side make calls refused for a quota, and
      // it would join their pages' own status. e2e/quota-banner.spec.ts checks it on a server of its own.
      E2E_QUOTA_BANNER_OFF: "1",
      // Candidate accounts in a local production build: sign-in links go to the server log.
      APP_URL: webOrigin,
      AUTH_SECRET: process.env.AUTH_SECRET ?? "e2e-only-secret-e2e-only-secret-e2e-only",
      MAIL_TRANSPORT: "console",
      GOOGLE_CLIENT_ID: "e2e-client.apps.googleusercontent.com", // see e2e/auth.spec.ts
      GOOGLE_CLIENT_SECRET: "e2e-client-secret",
      EXTENSION_ORIGINS: `chrome-extension://${unpackedExtensionId(e2eExtensionDir)}`,
      // AI layer (ADR-0007): every text task on Mistral (EU), faked in-process by e2e/support/fake-mistral.mjs.
      AI_SCORING_PROVIDER: "mistral",
      AI_WRITING_PROVIDER: "mistral",
      AI_COACHING_PROVIDER: "mistral",
      AI_CV_PARSING_PROVIDER: "mistral",
      AI_OFFER_ANALYSIS_PROVIDER: "mistral",
      AI_OFFER_EMAIL_READING_PROVIDER: "mistral",
      MISTRAL_API_KEY: "e2e-mistral-key",
      // An older .env's endpoint (ADR-0033): Paramètres shows it from env, flagged as differing from the default (#298).
      // No task runs on Claude here, and no Claude key is set, so nothing reaches Bedrock.
      ANTHROPIC_ENDPOINT: "bedrock",
      // An editable setting set by env (#299): Paramètres shows it from env, and « Rétablir » falls back to it. Only the web
      // server has it; the specs start their own workers with the suite's environment.
      JOB_DISCOVERY_BUDGET_SECONDS: "75",
      EXTENSION_ZIP_DIR: process.env.E2E_EXTENSION_ZIP_DIR,
      PERPLEXITY_API_KEY: "e2e-perplexity-key",
      NODE_OPTIONS: [
        `--import=${path.resolve("e2e/support/fake-google.mjs")}`,
        `--import=${path.resolve("e2e/support/fake-mistral.mjs")}`,
        `--import=${path.resolve("e2e/support/fake-company-sources.mjs")}`,
        `--import=${path.resolve("e2e/support/fake-contact-provider.mjs")}`,
        `--import=${path.resolve("e2e/support/fake-search-providers.mjs")}`,
        `--import=${path.resolve("e2e/support/fake-coach-link-sites.mjs")}`,
        `--import=${path.resolve("e2e/support/fake-geo-api.mjs")}`,
        `--import=${path.resolve("e2e/support/fake-reference-data.mjs")}`,
        `--import=${path.resolve("e2e/support/fake-france-travail.mjs")}`,
        // The mobile stack's timings (#1326, apps/mobile/maestro/start-stack.sh): its slow requests and stalls, in its log.
        ...(process.env.E2E_SERVER_TIMING ? [`--import=${path.resolve("e2e/support/server-timing.mjs")}`] : []),
      ].join(" "),
      STRIPE_SECRET_KEY: "sk_test_fake",
      STRIPE_WEBHOOK_SECRET: "whsec_test_fake",
      STRIPE_PRICE_STANDARD: "price_standard_monthly",
      STRIPE_PRICE_PREMIUM: "price_premium_monthly",
      // Coaching Sessions (#24): 90 €, 72 € on Premium (FAKE_STRIPE_COACHING_SESSION_PRICES).
      STRIPE_PRICE_COACHING_SESSION: "price_coaching_session",
      STRIPE_PRICE_COACHING_SESSION_PREMIUM: "price_coaching_session_premium",
      STRIPE_API_URL: process.env.E2E_STRIPE_URL,
      ADMIN_EMAILS: "quota-office@e2e.jobbbox.test,back-office@e2e.jobbbox.test,coach-office@e2e.jobbbox.test,account-office@e2e.jobbbox.test,cost-office@e2e.jobbbox.test,playbook-office@e2e.jobbbox.test,playbook-validator-office@e2e.jobbbox.test,journal-office@e2e.jobbbox.test,audit-departing-office@e2e.jobbbox.test,roles-office@e2e.jobbbox.test,keys-office@e2e.jobbbox.test,assistant-office@e2e.jobbbox.test,ai-office@e2e.jobbbox.test,guardrails-office@e2e.jobbbox.test,guardrails-validator-office@e2e.jobbbox.test,eval-runs-office@e2e.jobbbox.test,tools-office@e2e.jobbbox.test,ai-warnings-office@e2e.jobbbox.test,fantastic-office@e2e.jobbbox.test,settings-office@e2e.jobbbox.test,digest-threshold-office@e2e.jobbbox.test,contacts-settings-office@e2e.jobbbox.test,provenance-office@e2e.jobbbox.test,ai-activity-office@e2e.jobbbox.test,help-office@e2e.jobbbox.test,france-travail-office@e2e.jobbbox.test,signalements-office@e2e.jobbbox.test,mes-signalements-office@e2e.jobbbox.test,parametres-office@e2e.jobbbox.test,search-keys-office@e2e.jobbbox.test,web-search-settings-office@e2e.jobbbox.test,ai-tasks-office@e2e.jobbbox.test,prices-office@e2e.jobbbox.test,activite-office@e2e.jobbbox.test,explain-office@e2e.jobbbox.test,dashboard-office@e2e.jobbbox.test,design-system-office@e2e.jobbbox.test,email-intake-office@e2e.jobbbox.test,design-system-page-office@e2e.jobbbox.test,design-system-access-office@e2e.jobbbox.test,design-system-screens-office@e2e.jobbbox.test,shell-office@e2e.jobbbox.test,emails-recus-office@e2e.jobbbox.test,pilot-pages-office@e2e.jobbbox.test,sections-office@e2e.jobbbox.test,withdrawals-office@e2e.jobbbox.test,quota-reduction-office@e2e.jobbbox.test,version-office@e2e.jobbbox.test,recipients-eu-office@e2e.jobbbox.test,public-shell-office@e2e.jobbbox.test,back-office-help-office@e2e.jobbbox.test,providers-help-office@e2e.jobbbox.test,mandatory-two-step-office@e2e.jobbbox.test,coach-actions-office@e2e.jobbbox.test,app-reads-office@e2e.jobbbox.test,motions-office@e2e.jobbbox.test,coach-limits-office@e2e.jobbbox.test,plans-office@e2e.jobbbox.test,coupons-office@e2e.jobbbox.test,email-intake-senders-office@e2e.jobbbox.test,guardrails-qa-office@e2e.jobbbox.test,push-office@e2e.jobbbox.test,push-events-office@e2e.jobbbox.test,ai-calls-for-whom-office@e2e.jobbbox.test,origin-office@e2e.jobbbox.test,origin-worker-office@e2e.jobbbox.test,extension-office@e2e.jobbbox.test,logo-office@e2e.jobbbox.test,document-versions-office@e2e.jobbbox.test,onboarding-arrival-office@e2e.jobbbox.test,entity-logos-office@e2e.jobbbox.test,company-logos-office@e2e.jobbbox.test,logo-dev-office@e2e.jobbbox.test,logos-back-office@e2e.jobbbox.test",
      // Provider Secrets (#208): an obviously fake master key, for the providers' sheets in Paramètres (#396).
      SECRETS_MASTER_KEYS: "1:ZTJlLW9ubHktbWFzdGVyLWtleS1lMmUtb25seS0wMDA=",
      // Enriched Contacts (#23) on Apollo, faked; the DPA flag stands for the signed agreement.
      CONTACT_ENRICHMENT_PROVIDER: "apollo",
      APOLLO_API_KEY: "e2e-apollo-key",
      // No Lusha key, whatever the shell has: the Clés specs (#208) enter one.
      LUSHA_API_KEY: "",
      // No Fantastic.jobs key either: its spec (#243) enters one in the Clés section.
      FANTASTIC_JOBS_API_KEY: "",
      // Nor Kaspr's: Paramètres' spec (#396) enters one on its sheet.
      KASPR_API_KEY: "",
      // Nor France Travail's: its access spec (#400) enters them on its sheet in Paramètres, its fake token endpoint answering.
      FRANCE_TRAVAIL_CLIENT_ID: "",
      FRANCE_TRAVAIL_CLIENT_SECRET: "",
      // Nor Brave's or Tavily's: the Search providers' keys spec (#399) enters Brave's (faked by fake-search-providers.mjs).
      BRAVE_SEARCH_API_KEY: "",
      TAVILY_API_KEY: "",
      CONTACT_ENRICHMENT_DPA_SIGNED: "true",
      // Email intake's inbound door (#442, #580): the secret its MTA sends, and the MTA's network (TEST-NET-3: the e2e specs send X-Forwarded-For).
      EMAIL_INTAKE_INBOUND_SECRET: "e2e-email-intake-inbound-secret-0123456789",
      EMAIL_INTAKE_MTA_IP_RANGES: "203.0.113.0/24",
    },
  },
});
