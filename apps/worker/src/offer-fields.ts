/**
 * The fields a stated posting (its JobPosting JSON-LD, or an ATS's API) does not state, read by the AI from its text
 * (`readOfferFields`, the offer_analysis task), as Email intake, the Employer lookup and Job discovery read a posting
 * before it becomes a Job Offer (#1357). What the posting states is kept over what the AI reads.
 *
 *   const details = await completeOfferFields(ai, readJobPosting(html)!); // the same details, with what the AI read added
 *
 * No call when the posting states every field the Match Score compares: its skills, years of experience, place,
 * salary, contract type and remote work. Only the posting's title and text are sent: no Candidate data.
 *
 *   await completeOfferFields(ai, details, { candidateId }); // in AI Usage under the Candidate whose Job Search reads it
 */
import { readOfferFields, type AiLayer } from "@jobhub/ai";
import type { JobOfferDetails } from "@jobhub/shared";

/** The fields read when a posting does not state them, each with what « not stated » means for it. */
const UNSTATED: { [K in keyof JobOfferDetails]?: (value: JobOfferDetails[K]) => boolean } = {
  skills: (skills) => !skills?.length,
  requiredExperienceYears: (years) => years === undefined,
  location: (location) => !location,
  salary: (salary) => salary?.min === undefined && salary?.max === undefined,
  contractType: (contract) => !contract,
  remoteWork: (remote) => !remote,
};

const unstated = (details: JobOfferDetails, key: keyof JobOfferDetails): boolean => {
  const check = UNSTATED[key] as ((value: unknown) => boolean) | undefined;
  return check ? check(details[key]) : details[key] === undefined;
};

/** Whether the posting leaves one of the compared fields unstated, so the AI is to read them. */
export function lacksOfferFields(details: JobOfferDetails): boolean {
  return (Object.keys(UNSTATED) as (keyof JobOfferDetails)[]).some((key) => unstated(details, key));
}

/**
 * `details` with the fields it does not state read by the AI from its title and text (a new object; `details` is left
 * as is). Never throws: the AI failing (recorded in AI Usage and, through a recorder, in Provenance) leaves them unknown.
 * `candidateId`: whose action the call is in AI Usage (a Job Search's Candidate); none by default. Never sent.
 */
export async function completeOfferFields(ai: AiLayer, details: JobOfferDetails, { candidateId = null }: { candidateId?: string | null } = {}): Promise<JobOfferDetails> {
  if (!lacksOfferFields(details)) return details;
  let read: Partial<JobOfferDetails>;
  try {
    read = await readOfferFields(ai, { candidateId, jobOffer: details });
  } catch {
    return details;
  }
  const completed: JobOfferDetails = { ...details };
  for (const [key, value] of Object.entries(read) as [keyof JobOfferDetails, unknown][]) {
    if (value !== undefined && unstated(details, key)) Object.assign(completed, { [key]: value });
  }
  return completed;
}
