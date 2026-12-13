// Reads, once, the text of the Job Offers stored before #1382 that lack a required field (skills, years of experience,
// place, salary, contract type) and were never read. docs/ops/job-offer-text-backfill.md.
// Usage: npm run db:backfill-job-offer-texts                            a dry run: lists them, calls no AI, changes nothing
//        npm run db:backfill-job-offer-texts -- --apply [--max-eur=5]   reads them, only with the product owner's go-ahead
// Never in Production without the product owner. It prints Job Offer ids and counts, never a text.
import { createJobOffers } from "../src/job-offers";
import { backfillJobOfferTexts, DEFAULT_BACKFILL_MAX_EUR } from "../src/job-offers/text-reading";

const args = process.argv.slice(2);
const apply = args.includes("--apply");
const cap = args.find((arg) => arg.startsWith("--max-eur="));
const maxEur = cap ? Number(cap.slice("--max-eur=".length)) : DEFAULT_BACKFILL_MAX_EUR;
if (args.some((arg) => arg !== "--apply" && arg !== cap) || !(maxEur > 0)) {
  console.error("[backfill-job-offer-texts] Usage: [--apply] [--max-eur=<€ > 0>]");
  process.exit(2);
}
if (!process.env.DATABASE_URL) {
  console.error("[backfill-job-offer-texts] Missing environment variable DATABASE_URL");
  process.exit(2);
}
// The app's pool, AI layer (its Provider Secrets, routing and AI Usage) and task Playbooks: imported after the checks.
const { sharedPool } = await import("../src/database/pool");
const database = sharedPool();
try {
  const ai = apply ? (await import("../src/ai/server")).getAi() : undefined;
  const reading =
    ai && (await (await import("../src/task-playbooks")).servedTaskRun((await import("../src/task-playbooks/server")).getTaskPlaybooks(), "job-offer-reading", ai));
  const report = await backfillJobOfferTexts(database, createJobOffers(database), {
    apply,
    ai,
    reading: reading?.instructions() ?? null,
    maxEur,
    onProgress: (line) => console.info(`[backfill-job-offer-texts] ${line}`),
  });
  console.info(
    `[backfill-job-offer-texts] ${apply ? "Appliqué" : "Essai à blanc (aucun appel IA, rien n'est changé ; --apply avec l'accord du PO)"} : ` +
      `${report.toRead} offres à lire` +
      (apply ? `, ${report.read} lues, ${report.failed} échecs, ${report.costEur.toFixed(4)} € sur ${maxEur} €${report.capped ? " (plafond atteint)" : ""}.` : "."),
  );
} catch (error) {
  console.error(`[backfill-job-offer-texts] ${(error as Error).message}`);
  process.exitCode = 1;
} finally {
  // AI Usage is written without being waited on: the pool is ended once its inserts are done (10 s at most).
  const until = Date.now() + 10_000;
  do await new Promise((resolve) => setTimeout(resolve, 500));
  while ((database.totalCount > database.idleCount || database.waitingCount > 0) && Date.now() < until);
  // The AI layer keeps watching its Provider Secrets and Platform Settings (a client held for good): the script ends here.
  await Promise.race([database.end(), new Promise((resolve) => setTimeout(resolve, 2000))]);
  process.exit(process.exitCode ?? 0);
}
