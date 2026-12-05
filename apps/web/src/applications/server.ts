import { notFound } from "next/navigation";
import { sharedPool } from "@/database/pool";
import { getCurrentCandidate, signInRedirect } from "@/auth/server";
import { sentByShareCapture } from "@/coach-conversations";
import { withListedEmployerDomains } from "@/company-dossiers/employer-domains";
import { getSharedJobOffers } from "@/job-offers/server";
import { getProfiles } from "@/profiles/server";
import { createApplications, type Application, type Applications } from "./index";

let instance: Applications | undefined;

/** The app's Applications module, on the database named by DATABASE_URL. */
export function getApplications(): Applications {
  // Each listed Application's Job Offer with its employer's Official domain (ADR-0126, #1263), as `get` reads it.
  instance ??= withListedEmployerDomains(
    createApplications(sharedPool(), {
      // Its own title (#1130) is read with the Application, the Job Offer's kept beside it.
      jobOffers: getSharedJobOffers(),
      profiles: getProfiles(),
      sentByShareCapture: (candidateId, jobOfferId) => sentByShareCapture(sharedPool(), candidateId, jobOfferId),
    }),
    sharedPool(),
  );
  return instance;
}

/**
 * For an Application's page: the signed-in Candidate and their Application `id`.
 * Sends anonymous visitors to sign in, and answers 404 for an Application that is not theirs.
 */
export async function requireOwnApplication(id: string): Promise<{ candidateId: string; application: Application }> {
  const candidate = await getCurrentCandidate();
  if (!candidate) return signInRedirect();
  const application = await getApplications().get(candidate.id, id);
  if (!application) notFound();
  return { candidateId: candidate.id, application };
}
