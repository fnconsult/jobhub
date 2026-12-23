// Groups the « même poste » cards already in the Offer boxes (#1385). docs/ops/same-job-cards-repair.md.
// Usage: npm run db:repair-same-job-cards               a dry run: lists the cards to group, changes nothing
//        npm run db:repair-same-job-cards -- --apply    groups them, only with the product owner's go-ahead
// Never in Production without the product owner. It prints entry ids, never a Candidate nor an offer's text.
import { Pool } from "pg";
import { repairSameJobCards } from "../src/offer-box/same-job-repair";

const args = process.argv.slice(2);
const apply = args.includes("--apply");
if (args.some((arg) => arg !== "--apply")) {
  console.error("[repair-same-job-cards] Usage: [--apply]");
  process.exit(2);
}
if (!process.env.DATABASE_URL) {
  console.error("[repair-same-job-cards] Missing environment variable DATABASE_URL");
  process.exit(2);
}
const database = new Pool({ connectionString: process.env.DATABASE_URL });
try {
  const report = await repairSameJobCards(database, { apply, onProgress: (line) => console.info(`[repair-same-job-cards] ${line}`) });
  console.info(
    `[repair-same-job-cards] ${apply ? "Appliqué" : "Essai à blanc (rien n'est changé ; --apply avec l'accord du PO)"} : ` +
      `${report.cards.length} cartes ${apply ? "regroupées" : "à regrouper"}, ` +
      `${report.cards.reduce((sum, card) => sum + card.joined.length, 0)} entrées ${apply ? "jointes" : "à joindre"}.`,
  );
} catch (error) {
  console.error(`[repair-same-job-cards] ${(error as Error).message}`);
  process.exitCode = 1;
} finally {
  await database.end();
}
