// Repairs the Job Offers stored with HTML tags in clear in their text (#1353). docs/ops/job-offer-markup-repair.md.
// Usage: npm run db:repair-job-offer-markup               a dry run: lists the Job Offers whose text holds tags, changes nothing
//        npm run db:repair-job-offer-markup -- --apply    rewrites their text alone, only with the product owner's go-ahead
// Never in Production without the product owner. It prints Job Offer ids and lengths, never a text.
import { Pool } from "pg";
import { repairJobOfferMarkup } from "../src/job-offers/markup-repair";

const args = process.argv.slice(2);
const apply = args.includes("--apply");
if (args.some((arg) => arg !== "--apply")) {
  console.error("[repair-job-offer-markup] Usage: [--apply]");
  process.exit(2);
}
if (!process.env.DATABASE_URL) {
  console.error("[repair-job-offer-markup] Missing environment variable DATABASE_URL");
  process.exit(2);
}
const database = new Pool({ connectionString: process.env.DATABASE_URL });
try {
  const report = await repairJobOfferMarkup(database, { apply, onProgress: (line) => console.info(`[repair-job-offer-markup] ${line}`) });
  console.info(
    `[repair-job-offer-markup] ${apply ? "Appliqué" : "Essai à blanc (rien n'est changé ; --apply avec l'accord du PO)"} : ` +
      `${report.repairs.length} offres ${apply ? "réparées" : "à réparer"}.`,
  );
} catch (error) {
  console.error(`[repair-job-offer-markup] ${(error as Error).message}`);
  process.exitCode = 1;
} finally {
  await database.end();
}
