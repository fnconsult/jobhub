import { sharedPool } from "@/database/pool";
import { enqueueEntityLogo } from "@/entity-logos/server";
import { createOfficialDomains, type OfficialDomains } from "./official-domains";

let instance: OfficialDomains | undefined;

/** The companies' Official domains (ADR-0126, #1263), on the database named by DATABASE_URL: each new one has its logo queued for the worker. */
export function getOfficialDomains(): OfficialDomains {
  instance ??= createOfficialDomains(sharedPool(), { enqueue: enqueueEntityLogo });
  return instance;
}
