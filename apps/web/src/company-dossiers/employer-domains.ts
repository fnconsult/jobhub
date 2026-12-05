/**
 * A Job Offer's employer's domain (ADR-0126 point 4, #1263): what its Entity Logo is read from, beside its employer's
 * name, in every read of it the web, the app and the extension make.
 *
 *   const jobOffers = withEmployerDomains(createJobOffers(database), database, officialDomains);
 *   await jobOffers.get(id, candidateId); // { ...jobOffer, employerDomain: "acme.fr" | null }
 *   await jobOffers.capture(input, "candidate", { employerUrl }); // a feed's company URL: its company's domain too
 *
 * Read, never stored with the Job Offer: the Official domain of the company its employer is matched to (the company the
 * reader's Application is linked to, their confirmed employer's; else the company of its employer's name, `name:<nameKey>`,
 * its merge into its SIREN followed), else the domain its job board's feed gave (`job_offer.employer_domain`), else none.
 * A feed's company URL becomes its employer's company's domain (source `feed`), unless a more reliable source gave one.
 */
import type { Pool } from "pg";
import type { JobOffers } from "../job-offers";
import { employerKeyOf } from "./companies";
import { companyDomainSql, type OfficialDomains } from "./official-domains";

/** The Job Offer `id`'s employer's domain, for `candidateId` (null: anyone). */
async function employerDomainOf(database: Pick<Pool, "query">, id: string, employer: string | undefined, candidateId: string | null): Promise<string | null> {
  const { rows } = await database.query<{ linked_key: string | null; linked: string | null; named: string | null; fed: string | null }>(
    `SELECT l.company_key AS linked_key,
            ${companyDomainSql("l.company_key")} AS linked,
            ${companyDomainSql("$3::text")} AS named,
            o.employer_domain AS fed
       FROM job_offer o
       LEFT JOIN LATERAL (
         SELECT d.company_key FROM application a JOIN company_dossier d ON d.application_id = a.id
          WHERE a.job_offer_id = o.id AND a.candidate_id = $2::text AND d.company_key IS NOT NULL LIMIT 1
       ) l ON true
      WHERE o.id = $1`,
    [id, candidateId, employer ? employerKeyOf(employer) : null],
  );
  const row = rows[0];
  if (!row) return null;
  // The company the Application is linked to stands for the employer, even when it has no domain (an agency's name would not).
  const company = row.linked_key ? row.linked : row.named;
  return company ?? row.fed;
}

/**
 * `jobOffers` whose reads give each Job Offer its `employerDomain`, and whose captures keep a feed's company URL as its
 * employer's company's domain (its logo queued when new). `database` holds the companies and the Applications.
 */
export function withEmployerDomains<T extends Pick<JobOffers, "get"> & Partial<Pick<JobOffers, "capture">>>(jobOffers: T, database: Pick<Pool, "query">, officialDomains: OfficialDomains): T {
  const withDomain = async <O extends { id: string; employer?: string }>(offer: O, candidateId: string | null) => ({
    ...offer,
    employerDomain: await employerDomainOf(database, offer.id, offer.employer, candidateId),
  });

  const decorated: Partial<JobOffers> = {
    async get(id: string, candidateId: string | null = null) {
      const jobOffer = await jobOffers.get(id, candidateId);
      return jobOffer && withDomain(jobOffer, candidateId);
    },
  };
  const { capture } = jobOffers;
  if (capture) {
    decorated.capture = async (input, capturedBy, trusted, options) => {
      const captured = await capture.call(jobOffers, input, capturedBy, trusted, options);
      if (!captured.ok) return captured;
      const employerUrl = trusted?.employerUrl;
      const key = captured.jobOffer.employer ? employerKeyOf(captured.jobOffer.employer) : null;
      if (employerUrl) {
        if (key) await officialDomains.keep(key, employerUrl, "feed");
        else if (captured.created) await officialDomains.queueLogo(employerUrl);
      }
      return { ...captured, jobOffer: await withDomain(captured.jobOffer, null) };
    };
  }
  return Object.assign(Object.create(jobOffers) as T, decorated);
}
