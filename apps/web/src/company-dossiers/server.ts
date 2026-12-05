import { getExternalApiLog } from "@/ai-usage/server";
import { sharedPool } from "@/database/pool";
import { getAi } from "@/ai/server";
import { getApplications } from "@/applications/server";
import { getTargetCompanies } from "@/target-companies/server";
import { enqueueEntityLogo } from "@/entity-logos/server";
import { getTaskPlaybooks } from "@/task-playbooks/server";
import { createFrenchRegister } from "./french-register";
import { createCompanyDossiers, type CompanyDossiers } from "./index";
import { createOfficialDomains, type OfficialDomains } from "./official-domains";

let instance: CompanyDossiers | undefined;
let domains: OfficialDomains | undefined;

/** The companies' Official domains (ADR-0126, #1263): each new one has its logo queued for the worker. */
export function getOfficialDomains(): OfficialDomains {
  domains ??= createOfficialDomains(sharedPool(), { enqueue: enqueueEntityLogo });
  return domains;
}

/** The app's Company Dossiers module, on the database named by DATABASE_URL and the public French register. */
export function getCompanyDossiers(): CompanyDossiers {
  instance ??= createCompanyDossiers(sharedPool(), {
    applications: getApplications(),
    register: createFrenchRegister({ externalApis: getExternalApiLog() }),
    ai: getAi(),
    taskPlaybooks: getTaskPlaybooks(),
    // A Spontaneous Application reads its Target Company's dossier (#409, ADR-0122).
    spontaneousApplications: { companyOf: (applicationId) => getTargetCompanies().ofSpontaneousApplication(applicationId) },
    officialDomains: getOfficialDomains(),
  });
  return instance;
}
