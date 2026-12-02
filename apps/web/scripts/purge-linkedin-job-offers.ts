// Purges what LinkedIn shows around a posting from the Job Offers already stored (#1224, #1210): their hiring team,
// insights « Généré par Bing », « À propos de l'entreprise », employees' posts. docs/ops/linkedin-job-offer-purge.md.
// Usage: npm run db:purge-linkedin-job-offers                 a dry run: counts what it would do, changes nothing
//        npm run db:purge-linkedin-job-offers -- --apply     purges them, only with the product owner's explicit go-ahead
// It prints counts and Job Offer ids, never a text.
import { Pool } from "pg";
import { purgeLinkedInSurroundings } from "../src/job-offers/linkedin-purge";

const args = process.argv.slice(2);
const unknown = args.filter((arg) => arg !== "--apply");
if (unknown.length > 0) {
  console.error("[purge-linkedin-job-offers] Usage: [--apply]");
  process.exit(2);
}
const apply = args.includes("--apply");
if (!process.env.DATABASE_URL) {
  console.error("[purge-linkedin-job-offers] Missing environment variable DATABASE_URL");
  process.exit(2);
}
const database = new Pool({ connectionString: process.env.DATABASE_URL });
try {
  const report = await purgeLinkedInSurroundings(database, { apply, onProgress: (line) => console.info(`[purge-linkedin-job-offers] ${line}`) });
  console.info(
    `[purge-linkedin-job-offers] ${apply ? "Appliqué" : "Essai à blanc (rien n'est changé ; --apply avec l'accord du PO)"} : ` +
      `${report.read} offres LinkedIn lues, ${report.cleaned.length} ${apply ? "nettoyées" : "à nettoyer"}, ` +
      `${report.toRecapture.length} à recapturer, ${report.untouched} sans bloc LinkedIn, ${report.changedMeanwhile.length} changées entre-temps.`,
  );
} catch (error) {
  console.error(`[purge-linkedin-job-offers] ${(error as Error).message}`);
  process.exitCode = 1;
} finally {
  await database.end();
}
