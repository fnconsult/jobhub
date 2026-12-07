// Fetches Entity Logos now (ADR-0126), whatever their last fetch, and keeps them in the logo store: for the Beta, to see
// a logo without waiting for an entity to be given its domain. From the repo root, or in the worker's container:
//
//   npm run logos:fetch -- acme.fr        # or https://www.acme.fr/carrieres: its domain, without www.
//   npm run logos:fetch -- --tools        # every Official domain of the Tools' catalogue (#1271), one after the other
//
// Prints what it kept (the icon's address) or why it kept none; exits 1 when it kept none (for --tools: when it kept
// none of them), 2 on a bad argument. The requests are recorded under the Tool « Logos des sites », as the worker's job
// records them. As the worker, it asks Logo.dev when a site gives none (#1277), while LOGO_DEV_ENABLED is true and
// LOGO_DEV_SECRET_KEY is set (Paramètres, or env).
import { Pool } from "pg";
import { toolLogoDomains, type ExternalApiCall } from "@jobhub/shared";
import { createPostgresExternalApiLog } from "@jobhub/web/ai-usage";
import { createEntityLogos, logoDomain, migrateEntityLogos } from "@jobhub/web/entity-logos";
import { secretsWithSettings, watchPlatformSettings } from "@jobhub/web/platform-settings";
import { watchProviderSecrets } from "@jobhub/web/provider-secrets";
import { createEntityLogoFetch, createLogoDev } from "../src/entity-logo-fetch";

const args = process.argv.slice(2).filter((arg) => arg !== "--");
const tools = args.includes("--tools");
const input = args.find((arg) => !arg.startsWith("--"));
const domain = input ? logoDomain(input) : null;
if (!tools && !domain) {
  console.error(input ? `${input}: no logo is kept for it (not a public domain, a shared sending platform or Jobbbox's own).` : "Usage: npm run logos:fetch -- <domain> | --tools");
  process.exit(2);
}
if (!process.env.DATABASE_URL) {
  console.error("DATABASE_URL is not set (see .env.example)");
  process.exit(2);
}

const database = new Pool({ connectionString: process.env.DATABASE_URL });
const log = createPostgresExternalApiLog(database);
const recording: Promise<void>[] = [];
const secrets = watchProviderSecrets({ database, env: process.env });
const settings = watchPlatformSettings({ database, env: process.env });
try {
  await Promise.all([secrets.ready, settings.ready, migrateEntityLogos(database)]);
  const externalApis = { record: (call: ExternalApiCall) => void recording.push(log.record(call)) };
  const fetcher = createEntityLogoFetch({
    store: createEntityLogos(database, { queue: { send: async () => {} } }),
    externalApis,
    fallback: createLogoDev({ env: () => secretsWithSettings(secrets.resolver, settings.resolver).current().env, externalApis }),
  });
  let kept = 0;
  for (const each of tools ? toolLogoDomains() : [domain!]) {
    const report = await fetcher.run(each);
    if (report.outcome === "ok") {
      kept += 1;
      console.info(`${each}: logo kept, from ${report.source === "logo_dev" ? "Logo.dev" : report.sourceUrl}; served at /logos/d/${each}.png?s=64 and ?s=128`);
    } else console.info(`${each}: no logo (${report.reasons.join(", ") || "no icon"})`);
  }
  await Promise.all(recording);
  process.exitCode = kept > 0 ? 0 : 1;
} finally {
  await Promise.all([secrets.stop(), settings.stop()]);
  await database.end();
}
