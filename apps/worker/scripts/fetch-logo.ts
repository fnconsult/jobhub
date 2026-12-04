// Fetches one domain's Entity Logo now (ADR-0126), whatever its last fetch, and keeps it in the logo store: for the Beta,
// to see a logo without waiting for an entity to be given its domain. From the repo root, or in the worker's container:
//
//   npm run logos:fetch -- acme.fr        # or https://www.acme.fr/carrieres: its domain, without www.
//
// Prints what it kept (the icon's address) or why it kept none; exits 1 when it kept none, 2 on a bad argument. The
// requests are recorded under the Tool « Logos des sites », as the worker's job records them.
import { Pool } from "pg";
import type { ExternalApiCall } from "@jobhub/shared";
import { createPostgresExternalApiLog } from "@jobhub/web/ai-usage";
import { createEntityLogos, logoDomain, migrateEntityLogos } from "@jobhub/web/entity-logos";
import { createEntityLogoFetch } from "../src/entity-logo-fetch";

const input = process.argv.slice(2).find((arg) => arg !== "--");
const domain = input ? logoDomain(input) : null;
if (!domain) {
  console.error(input ? `${input}: no logo is kept for it (not a public domain, a shared sending platform or Jobbbox's own).` : "Usage: npm run logos:fetch -- <domain>");
  process.exit(2);
}
if (!process.env.DATABASE_URL) {
  console.error("DATABASE_URL is not set (see .env.example)");
  process.exit(2);
}

const database = new Pool({ connectionString: process.env.DATABASE_URL });
const log = createPostgresExternalApiLog(database);
const recording: Promise<void>[] = [];
try {
  await migrateEntityLogos(database);
  const report = await createEntityLogoFetch({
    store: createEntityLogos(database, { queue: { send: async () => {} } }),
    externalApis: { record: (call: ExternalApiCall) => void recording.push(log.record(call)) },
  }).run(domain);
  await Promise.all(recording);
  if (report.outcome === "ok") console.info(`${domain}: logo kept, from ${report.sourceUrl}; served at /logos/d/${domain}.png?s=64 and ?s=128`);
  else console.info(`${domain}: no logo (${report.reasons.join(", ") || "no icon"})`);
  process.exitCode = report.outcome === "ok" ? 0 : 1;
} finally {
  await database.end();
}
