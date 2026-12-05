/**
 * The Tools' logos (ADR-0126 point 3, #1271): each Official domain of the catalogue, the Tools' and the Hosts', is queued
 * for the logo store when the worker starts, so a vendor's logo is there before a Candidate's page names it. The store
 * fetches a domain again only when it is due (90 days after a success, 30 after a failure): a restart queues nothing new.
 *
 *   await enqueueToolLogos(logos)   { queued: 3, not_due: 25, ignored: 0, failed: 0 }
 */
import { toolLogoDomains } from "@jobhub/shared";
import type { EnqueueOutcome, EntityLogos } from "./index";

export type ToolLogosOutcome = Record<EnqueueOutcome | "failed", number>;

/** Queues the logo of every Official domain of the catalogue, one after the other; one the queue refuses is counted `failed`. */
export async function enqueueToolLogos(logos: Pick<EntityLogos, "enqueue">): Promise<ToolLogosOutcome> {
  const outcomes: ToolLogosOutcome = { queued: 0, not_due: 0, ignored: 0, failed: 0 };
  for (const domain of toolLogoDomains()) {
    try {
      outcomes[await logos.enqueue(domain)] += 1;
    } catch {
      outcomes.failed += 1;
    }
  }
  return outcomes;
}
