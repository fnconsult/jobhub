import { JobDigestsSection } from "../../job-searches/JobDigestsSection";

/** Mon compte's « Job Digests » (ADR-0124, #1235): the app's own page, not the web's in a WebView. */
export default function AccountJobDigests() {
  return <JobDigestsSection />;
}
