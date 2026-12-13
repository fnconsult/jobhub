/**
 * The fields a stated posting (its JobPosting JSON-LD, or an ATS's API) does not state, read by the AI from its text
 * (`readOfferFields`, the offer_analysis task), as Email intake, the Employer lookup and Job discovery read a posting
 * before it becomes a Job Offer (#1357). What the posting states is kept over what the AI reads.
 *
 *   const details = await completeOfferFields(ai, readJobPosting(html)!); // the same details, with what the AI read added
 *
 * No call when the posting states its skills, years of experience, place, salary and contract type, as Email intake
 * always did: remote work alone does not call it, since a JSON-LD can only state full remote (`TELECOMMUTE`), so an
 * on-site posting would always look incomplete. When the AI is called, the remote work it reads is kept too, like any
 * other field the posting does not state (the employer included). Only the posting's title and text are sent: no
 * Candidate data.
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

/** The fields whose absence calls the AI: all the read fields but remote work (see the module doc). */
const REQUIRED: (keyof JobOfferDetails)[] = ["skills", "requiredExperienceYears", "location", "salary", "contractType"];

/** Whether the posting leaves one of the required fields unstated, so the AI is to read them. */
export function lacksOfferFields(details: JobOfferDetails): boolean {
  return REQUIRED.some((key) => unstated(details, key));
}

/**
 * `details` with the fields it does not state read by the AI from its title and text (a new object; `details` is left
 * as is). Never throws: the AI failing (recorded in AI Usage and, through a recorder, in Provenance) leaves them unknown.
 * `candidateId`: whose action the call is in AI Usage (a Job Search's Candidate); none by default. Never sent.
 */
export async function completeOfferFields(ai: AiLayer, details: JobOfferDetails, options: { candidateId?: string | null } = {}): Promise<JobOfferDetails> {
  return (await readMissingOfferFields(ai, details, options)).details;
}

/**
 * `completeOfferFields`, saying whether the AI read the posting's text (`read`): false when no field was missing, or the
 * AI failed. A Job discovery run marks a posting read only when it was (#1382).
 */
export async function readMissingOfferFields(
  ai: AiLayer,
  details: JobOfferDetails,
  { candidateId = null }: { candidateId?: string | null } = {},
): Promise<{ details: JobOfferDetails; read: boolean }> {
  if (!lacksOfferFields(details)) return { details, read: false };
  let read: Partial<JobOfferDetails>;
  try {
    read = await readOfferFields(ai, { candidateId, jobOffer: details });
  } catch {
    return { details, read: false };
  }
  const completed: JobOfferDetails = { ...details };
  for (const [key, value] of Object.entries(read) as [keyof JobOfferDetails, unknown][]) {
    if (value !== undefined && unstated(details, key)) Object.assign(completed, { [key]: value });
  }
  return { details: completed, read: true };
}
