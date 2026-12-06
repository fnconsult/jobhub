/**
 * The Job Offer or the Application a Coach proposal changes, as its Action Card names it (ADR-0077): « title · employer »,
 * its employer with its Official domain, for its Entity Logo beside the name (ADR-0126, #1265).
 *
 *   offerTarget("application", application.id, application.jobOffer, routes.application(application.id))
 *   // { kind: "application", id, name: "DAF H/F · Acme", href, employer: { name: "Acme", domain: "acme.fr" } }
 */
import type { JobOffer } from "@jobhub/shared";
import type { ProposedChange } from "./index";

/** « title · employer », or its title alone. */
export const offerName = (jobOffer: { title: string; employer?: string | null }) => [jobOffer.title, jobOffer.employer].filter(Boolean).join(" · ");

/**
 * The target of a proposal on an Application or a Job Offer: with its employer when it names one and its domain was read
 * (`employerDomain` absent: not read, as in a reading made without it).
 */
export function offerTarget(kind: "application" | "job_offer", id: string, jobOffer: Pick<JobOffer, "title" | "employer" | "employerDomain">, href: string): ProposedChange["target"] {
  const employer = jobOffer.employer?.trim();
  return { kind, id, name: offerName(jobOffer), href, ...(employer && jobOffer.employerDomain !== undefined ? { employer: { name: employer, domain: jobOffer.employerDomain } } : {}) };
}
