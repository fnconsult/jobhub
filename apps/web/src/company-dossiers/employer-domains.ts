/**
 * A Job Offer's employer's domain (ADR-0126 point 4, #1263): what its Entity Logo is read from, beside its employer's
 * name, in every read of it the web, the app and the extension make.
 *
 *   const jobOffers = withEmployerDomains(createJobOffers(database), database, officialDomains);
 *   await jobOffers.get(id, candidateId); // { ...jobOffer, employerDomain: "acme.fr" | null }
 *   await jobOffers.capture(input, "candidate", { employerUrl }); // a feed's company URL: its company's domain too
 *   await withListedEmployerDomains(applications, database).list(candidateId); // each Application's Job Offer, the same
 *   await employerDomainsOf(database, [{ id, employer }], candidateId); // Map { id => "acme.fr" | null }, for an email
 *
 * Read, never stored with the Job Offer: the Official domain of the company its employer is matched to (the company the
 * reader's Application is linked to, their confirmed employer's; else the company of its employer's name, `name:<nameKey>`,
 * its merge into its SIREN followed), else the domain its job board's feed gave (`job_offer.employer_domain`), else none.
 * An Administrator's « Aucun logo » for the company (#1264) makes it none, its feed's domain no longer read.
 * A feed's company URL becomes its employer's company's domain (source `feed`), unless a more reliable source gave one.
 */
import type { Pool } from "pg";
import type { Applications } from "../applications";
import type { JobOffers } from "../job-offers";
import { employerKeyOf } from "./companies";
import { companyDomainSourceSql, companyDomainSql, type OfficialDomains } from "./official-domains";

/**
 * Each Job Offer's employer's domain, for `candidateId` (null: anyone), in one read: by Job Offer id, none for an unknown one.
 * Also what an email naming a Job Offer's employer reads its Entity Logo from (the Appointment Reminder, #1276).
 */
export async function employerDomainsOf(database: Pick<Pool, "query">, offers: readonly { id: string; employer?: string }[], candidateId: string | null): Promise<Map<string, string | null>> {
  if (offers.length === 0) return new Map();
  const { rows } = await database.query<{ id: string; linked_key: string | null; linked: string | null; linked_source: string | null; named: string | null; named_source: string | null; fed: string | null }>(
    `SELECT o.id,
            l.company_key AS linked_key,
            ${companyDomainSql("l.company_key")} AS linked,
            ${companyDomainSourceSql("l.company_key")} AS linked_source,
            ${companyDomainSql("x.employer_key")} AS named,
            ${companyDomainSourceSql("x.employer_key")} AS named_source,
            o.employer_domain AS fed
       FROM unnest($1::uuid[], $2::text[]) AS x(id, employer_key)
       JOIN job_offer o ON o.id = x.id
       LEFT JOIN LATERAL (
         SELECT d.company_key FROM application a JOIN company_dossier d ON d.application_id = a.id
          WHERE a.job_offer_id = o.id AND a.candidate_id = $3::text AND d.company_key IS NOT NULL LIMIT 1
       ) l ON true`,
    [offers.map((offer) => offer.id), offers.map((offer) => (offer.employer ? employerKeyOf(offer.employer) : null)), candidateId],
  );
  // The company the Application is linked to stands for the employer, even when it has no domain (an agency's name would
  // not). A company's word on its domain stands, even « Aucun logo » from an Administrator (#1264); else its feed's.
  return new Map(
    rows.map((row) => {
      const [domain, source] = row.linked_key ? [row.linked, row.linked_source] : [row.named, row.named_source];
      return [row.id, source ? domain : row.fed];
    }),
  );
}

/**
 * Reads each Job Offer's employer's domain as `candidateId` reads it, in one read, by Job Offer id (none for an unknown
 * one): for the pages that read their Job Offers in rows of their own (the Agenda's Interviews, the AI Coach's Job Offer
 * cards), the same domain `get` gives.
 */
export function employerDomainsReader(database: Pick<Pool, "query">): EmployerDomainsReader {
  return (candidateId, offers) => employerDomainsOf(database, offers, candidateId);
}

/** Each Job Offer's employer's Official domain as `candidateId` reads it, by Job Offer id (none for an unknown one). */
export type EmployerDomainsReader = (candidateId: string, offers: readonly { id: string; employer?: string }[]) => Promise<ReadonlyMap<string, string | null>>;

/** `offer` with its employer's domain, for `candidateId`. */
async function withDomain<O extends { id: string; employer?: string }>(database: Pick<Pool, "query">, offer: O, candidateId: string | null) {
  return { ...offer, employerDomain: (await employerDomainsOf(database, [offer], candidateId)).get(offer.id) ?? null };
}

/**
 * `jobOffers` whose reads give each Job Offer its `employerDomain`, and whose captures keep a feed's company URL as its
 * employer's company's domain (its logo queued when new). `database` holds the companies and the Applications.
 */
export function withEmployerDomains<T extends Pick<JobOffers, "get"> & Partial<Pick<JobOffers, "capture">>>(jobOffers: T, database: Pick<Pool, "query">, officialDomains: OfficialDomains): T {
  const decorated: Partial<JobOffers> = {
    async get(id: string, candidateId: string | null = null) {
      const jobOffer = await jobOffers.get(id, candidateId);
      return jobOffer && withDomain(database, jobOffer, candidateId);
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
      return { ...captured, jobOffer: await withDomain(database, captured.jobOffer, null) };
    };
  }
  return Object.assign(Object.create(jobOffers) as T, decorated);
}

/** `applications` whose `list` gives each Application's Job Offer its `employerDomain`, as `get` reads it, in one read. */
export function withListedEmployerDomains<T extends Pick<Applications, "list">>(applications: T, database: Pick<Pool, "query">): T {
  return Object.assign(Object.create(applications) as T, {
    async list(candidateId: string) {
      const listed = await applications.list(candidateId);
      const domains = await employerDomainsOf(database, listed.map((application) => application.jobOffer), candidateId);
      return listed.map((application) => ({ ...application, jobOffer: { ...application.jobOffer, employerDomain: domains.get(application.jobOffer.id) ?? null } }));
    },
  });
}
