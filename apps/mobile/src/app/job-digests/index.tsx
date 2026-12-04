import { Redirect } from "expo-router";
import { paths } from "../../navigation/pages";

/** The former Job Digests page: a link or a deep link to it opens Mon compte's « Job Digests » (ADR-0124, #1235). */
export default function JobDigests() {
  return <Redirect href={paths.accountJobDigests} />;
}
