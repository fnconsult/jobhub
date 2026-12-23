/**
 * Grouping the « même poste » cards already in the Offer boxes (#1385). Before #1385, each Job Offer that reached a
 * Candidate made its own entry, so one job published on two sites made two cards; an Arrival now makes a Job Offer
 * « même poste » as a card that card's copy (`recordArrivals`). Run per environment by `npm run db:repair-same-job-cards`
 * (docs/ops/same-job-cards-repair.md), first as a dry run, `--apply` only with the product owner's go-ahead.
 *
 *  - Each Candidate's box alone: the shared Job Offers, and other Candidates' boxes, are never touched.
 *  - The card is the entry of the first Arrival: it keeps its Profile and its Job Offer, which gives the title. Each
 *    later entry « même poste » joins it: its Job Offer (and its copies) become the card's copies, its sources join the
 *    card's at their earliest date, and the entry is removed.
 *  - The card keeps its strongest decision: « Suivie » (an Application of any copy, which replaces a dismissal, as
 *    following does), then « Écartée » (its Dismissal reason and date), then « Plus tard » (its latest date), then à traiter.
 *  - Idempotent: once grouped, nothing is left to group.
 *  - It prints entry ids, never a Candidate nor an offer's text.
 */
import type { Pool } from "pg";
import { sameJob, type SameJobFacts } from "./same-job";

/** Where a grouped card stands. */
export type SameJobCardDecision = "followed" | "dismissed" | "later" | "to_handle";

export interface SameJobCardRepair {
  /** The entry that stays: the first Arrival's. */
  entryId: string;
  /** The entries that join it, removed once applied. */
  joined: string[];
  decision: SameJobCardDecision;
}

export interface SameJobCardsReport {
  cards: SameJobCardRepair[];
  applied: boolean;
}

interface EntryRow {
  id: string;
  candidate_id: string;
  state: "to_handle" | "later" | "dismissed";
  decided_at: Date | null;
  dismissal_reason: string | null;
  later_until: Date | null;
  followed: boolean;
  /** Its Job Offers, its own first, each with what « même poste » reads of it. */
  offers: { title: string; employer: string | null; employer_domain: string | null; location: string | null; contract_type: string | null }[];
}

const factsOf = (offer: EntryRow["offers"][number]): SameJobFacts => ({
  title: offer.title,
  employer: offer.employer,
  employerDomain: offer.employer_domain,
  location: offer.location,
  contractType: offer.contract_type,
});

const sameCard = (a: EntryRow, b: EntryRow) => a.offers.some((one) => b.offers.some((other) => sameJob(factsOf(one), factsOf(other))));

/** The strongest decision of a card's entries: « Suivie » > « Écartée » > « Plus tard » > à traiter. */
function decisionOf(entries: EntryRow[]): SameJobCardDecision {
  if (entries.some((entry) => entry.followed)) return "followed";
  if (entries.some((entry) => entry.state === "dismissed")) return "dismissed";
  return entries.some((entry) => entry.state === "later") ? "later" : "to_handle";
}

/** Lists the cards « même poste » of each Candidate's Offer box; with `apply`, makes each group one card. */
export async function repairSameJobCards(
  database: Pick<Pool, "query" | "connect">,
  { apply, onProgress }: { apply: boolean; onProgress?: (line: string) => void },
): Promise<SameJobCardsReport> {
  const { rows } = await database.query<EntryRow>(
    `SELECT e.id, e.candidate_id, e.state, e.decided_at, e.dismissal_reason, e.later_until,
            EXISTS (SELECT 1 FROM application a WHERE a.candidate_id = e.candidate_id
                     AND a.job_offer_id IN (SELECT e.job_offer_id UNION ALL SELECT c.job_offer_id FROM offer_box_copy c WHERE c.entry_id = e.id)) AS followed,
            (SELECT json_agg(json_build_object('title', o.title, 'employer', o.employer, 'employer_domain', o.employer_domain,
                                               'location', o.location, 'contract_type', o.contract_type) ORDER BY j.n)
               FROM (SELECT e.job_offer_id AS id, 0 AS n UNION ALL SELECT c.job_offer_id, 1 FROM offer_box_copy c WHERE c.entry_id = e.id) j
               JOIN job_offer o ON o.id = j.id
              WHERE o.private_to_candidate_id IS NULL OR o.private_to_candidate_id = e.candidate_id) AS offers
       FROM offer_box_entry e
      WHERE e.job_offer_id IS NOT NULL
      ORDER BY e.candidate_id, e.first_arrival_at, e.id`,
  );
  const groups: EntryRow[][] = [];
  let candidate: string | null = null;
  let theirs: EntryRow[][] = [];
  for (const row of rows) {
    if (!row.offers) continue;
    if (row.candidate_id !== candidate) [candidate, theirs] = [row.candidate_id, []];
    const group = theirs.find((card) => sameCard(card[0]!, row));
    if (group) group.push(row);
    else {
      const card = [row];
      theirs.push(card);
      groups.push(card);
    }
  }
  const report: SameJobCardsReport = { cards: [], applied: apply };
  for (const group of groups) {
    if (group.length < 2) continue;
    const [kept, ...joining] = group as [EntryRow, ...EntryRow[]];
    const card: SameJobCardRepair = { entryId: kept.id, joined: joining.map((entry) => entry.id), decision: decisionOf(group) };
    if (apply) await groupCard(database, kept, joining, card.decision);
    report.cards.push(card);
    onProgress?.(`${apply ? "regroupée" : "à regrouper"} ${kept.id} ← ${card.joined.join(", ")} (${card.decision})`);
  }
  return report;
}

/** Makes `joining` copies of `kept`, in one transaction, with the card's decision. */
async function groupCard(database: Pick<Pool, "connect">, kept: EntryRow, joining: EntryRow[], decision: SameJobCardDecision): Promise<void> {
  const ids = joining.map((entry) => entry.id);
  const dismissed = joining.concat(kept).filter((entry) => entry.state === "dismissed").sort((a, b) => (b.decided_at?.getTime() ?? 0) - (a.decided_at?.getTime() ?? 0))[0];
  const laterUntil = joining.concat(kept).reduce<Date | null>((latest, entry) => (entry.later_until && (!latest || entry.later_until > latest) ? entry.later_until : latest), null);
  const client = await database.connect();
  try {
    await client.query("BEGIN");
    // Their copies first, then their own Job Offers, each from when it first came by.
    await client.query(`UPDATE offer_box_copy SET entry_id = $1 WHERE entry_id = ANY ($2::uuid[])`, [kept.id, ids]);
    await client.query(
      `INSERT INTO offer_box_copy (entry_id, candidate_id, job_offer_id, first_arrival_at)
       SELECT $1, candidate_id, job_offer_id, first_arrival_at FROM offer_box_entry WHERE id = ANY ($2::uuid[])
       ON CONFLICT (candidate_id, job_offer_id) DO UPDATE SET entry_id = EXCLUDED.entry_id`,
      [kept.id, ids],
    );
    // A later Arrival's date at every source, its earliest; the day, the earliest Arrival's.
    await client.query(
      `UPDATE offer_box_entry x SET
         first_arrival_at = (SELECT min(first_arrival_at) FROM offer_box_entry WHERE id = x.id OR id = ANY ($2::uuid[])),
         arrival_sources = (
           SELECT jsonb_object_agg(key, value) FROM (
             SELECT key, min(value) AS value
               FROM offer_box_entry s CROSS JOIN LATERAL jsonb_each_text(s.arrival_sources)
              WHERE s.id = x.id OR s.id = ANY ($2::uuid[])
              GROUP BY key
           ) earliest
         )
       WHERE x.id = $1`,
      [kept.id, ids],
    );
    await client.query(`DELETE FROM offer_box_entry WHERE id = ANY ($1::uuid[])`, [ids]);
    // « Suivie » is read from the Application, which replaces a dismissal; « Plus tard » keeps its latest date.
    if (decision === "dismissed") {
      await client.query(`UPDATE offer_box_entry SET state = 'dismissed', decided_at = $2, dismissal_reason = $3, later_until = $4 WHERE id = $1`, [
        kept.id,
        dismissed!.decided_at,
        dismissed!.dismissal_reason,
        laterUntil,
      ]);
    } else {
      await client.query(
        `UPDATE offer_box_entry SET state = CASE WHEN $2::timestamptz IS NULL THEN 'to_handle' ELSE 'later' END, decided_at = NULL, dismissal_reason = NULL, later_until = $2 WHERE id = $1`,
        [kept.id, laterUntil],
      );
    }
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}
