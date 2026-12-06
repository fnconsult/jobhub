import { employerDomainsReader } from "@/company-dossiers/employer-domains";
import { sharedPool } from "@/database/pool";
import { createAgenda, type Agenda } from "./index";

let instance: Agenda | undefined;

/** The app's Agenda, on the database named by DATABASE_URL, each Interview with its employer's Official domain (ADR-0126, #1265). */
export function getAgenda(): Agenda {
  instance ??= createAgenda(sharedPool(), { employerDomains: employerDomainsReader(sharedPool()) });
  return instance;
}
