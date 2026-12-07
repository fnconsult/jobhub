// Repairs a Job Offer captured with a whole page's text instead of its posting's (#1303). docs/ops/job-offer-capture-repair.md.
// Usage: npm run db:repair-job-offer-capture -- <job offer id>...            a dry run: how each was captured, changes nothing
//        npm run db:repair-job-offer-capture -- <job offer id>... --apply    marks them « à recapturer », only with the product owner's go-ahead
// Never in Production without the product owner. It prints how each was captured and Job Offer ids, never a text nor who captured it.
import { Pool } from "pg";
import { captureTrail, markToRecapture } from "../src/job-offers/capture-repair";

const args = process.argv.slice(2);
const apply = args.includes("--apply");
const ids = args.filter((arg) => arg !== "--apply");
if (ids.length === 0 || ids.some((id) => id.startsWith("--"))) {
  console.error("[repair-job-offer-capture] Usage: <job offer id>... [--apply]");
  process.exit(2);
}
if (!process.env.DATABASE_URL) {
  console.error("[repair-job-offer-capture] Missing environment variable DATABASE_URL");
  process.exit(2);
}
const database = new Pool({ connectionString: process.env.DATABASE_URL });
try {
  for (const id of ids) {
    const trail = await captureTrail(database, id);
    console.info(`[repair-job-offer-capture] ${id} ${trail ? JSON.stringify(trail) : "introuvable"}`);
  }
  const report = await markToRecapture(database, ids, { apply });
  console.info(
    `[repair-job-offer-capture] ${apply ? "Appliqué" : "Essai à blanc (rien n'est changé ; --apply avec l'accord du PO)"} : ` +
      `${report.toRecapture.length} ${apply ? "marquées" : "à marquer"} « à recapturer » (${report.toRecapture.join(", ") || "aucune"}), ` +
      `${report.alreadyMarked.length} déjà marquées, ${report.notFound.length} introuvables.`,
  );
} catch (error) {
  console.error(`[repair-job-offer-capture] ${(error as Error).message}`);
  process.exitCode = 1;
} finally {
  await database.end();
}
