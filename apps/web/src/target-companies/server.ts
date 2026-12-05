import { getExternalApiLog } from "@/ai-usage/server";
import { getApplications } from "@/applications/server";
import { createFrenchRegister } from "@/company-dossiers/french-register";
import { getOfficialDomains } from "@/company-dossiers/official-domains-server";
import { sharedPool } from "@/database/pool";
import { getJobOffers } from "@/job-offers/server";
import { getJobQueue } from "@/job-queue/server";
import { getProfiles } from "@/profiles/server";
import { createTargetCompanies, type TargetCompanies } from "./index";
import { createTargetCompanySearches, type TargetCompanySearches } from "./search";

let instance: TargetCompanies | undefined;

/**
 * The app's Target Companies module, on the database named by DATABASE_URL: a company the Candidate adds is resolved
 * in the public French register, and their Spontaneous Applications are Applications like any other.
 */
export function getTargetCompanies(): TargetCompanies {
  instance ??= createTargetCompanies(sharedPool(), {
    register: createFrenchRegister({ externalApis: getExternalApiLog() }),
    jobOffers: getJobOffers(),
    applications: getApplications(),
    officialDomains: getOfficialDomains(),
  });
  return instance;
}

let searches: TargetCompanySearches | undefined;

/** The Candidate's search for Target Companies (#1214): started here, run by the worker on its queue. */
export function getTargetCompanySearches(): TargetCompanySearches {
  searches ??= createTargetCompanySearches(sharedPool(), { profiles: getProfiles(), queue: getJobQueue() });
  return searches;
}
