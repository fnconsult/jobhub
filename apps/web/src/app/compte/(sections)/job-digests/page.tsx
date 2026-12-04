import { getCurrentCandidate, signInRedirect } from "@/auth/server";
import { JobDigestsSection } from "@/components/JobDigestsSection";

/** Mon compte's « Job Digests » Section (ADR-0124, #1235): each active Profile's frequency and every Job Digest sent. */
export default async function AccountJobDigestsPage() {
  const candidate = await getCurrentCandidate();
  if (!candidate) return signInRedirect();
  return <JobDigestsSection candidateId={candidate.id} />;
}
