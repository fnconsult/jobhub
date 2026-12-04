import { redirect } from "next/navigation";
import { routes } from "@/routes";

/**
 * The former Job Digests page: the Job Digests are a Section of Mon compte now (ADR-0124, #1235), where this address
 * leads, so the links already given keep working. Each Job Digest keeps its own page, `/job-digests/[id]`.
 */
export default function JobDigestsPage() {
  redirect(routes.accountJobDigests);
}
