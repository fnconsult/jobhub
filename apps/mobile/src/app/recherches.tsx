import { useLocalSearchParams } from "expo-router";
import { JobSearchesMenu } from "../menus/MenuPages";

/**
 * The Boîte de réception (ADR-0124): the Offer box (« Offres à traiter », ADR-0090, #815), its menu's Coach Conversation
 * following it; `/recherches?source=email` opens it on the « Email » chip (#1231).
 */
export default function JobSearches() {
  const { source } = useLocalSearchParams<{ source?: string | string[] }>();
  return <JobSearchesMenu source={source} />;
}
