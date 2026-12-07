import { sharedPool } from "@/database/pool";
import { getJobQueue } from "@/job-queue/server";
import { createEntityLogos, logoQueue, type EnqueueOutcome, type EntityLogos, type LogoQueue } from "./index";

let instance: EntityLogos | undefined;

/** The app's logo store (ADR-0126), on the database named by DATABASE_URL; its fetches go to the worker's queue. */
export function getEntityLogos(): EntityLogos {
  instance ??= createEntityLogos(sharedPool(), { queue: getJobQueue() });
  return instance;
}

/**
 * Queues the fetch of the logo of `hostOrUrl`'s domain, when one is due (ADR-0126): called when an entity gets a domain
 * (a Job Offer saved or found, a Company Dossier built, a Careers site found...), never when a page is viewed.
 */
export function enqueueEntityLogo(hostOrUrl: string, options?: { again?: boolean }): Promise<EnqueueOutcome> {
  return getEntityLogos().enqueue(hostOrUrl, options);
}

/** The app's LogoQueue (#1269): queues the fetch of a site's logo, when one is due, never throwing. */
export const queueEntityLogo: LogoQueue = (hostOrUrl) => logoQueue(getEntityLogos())(hostOrUrl);
