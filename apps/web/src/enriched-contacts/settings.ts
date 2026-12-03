/**
 * The feature flag of shared Enriched Contacts (ADR-0122, #1219): SHARED_ENRICHED_CONTACTS, a Platform Setting off by
 * default, switched on in Paramètres (« Enrichissement de contacts ») only once the providers' terms allow handing their
 * data to other users and the Legal Review of #1217 is done, with a confirmation. Off, each Candidate sees only the
 * contacts their own searches found and their own reveals gave, kept by company with no Application, and nothing of
 * theirs reaches another Candidate. On, a contact another Candidate revealed, still fresh, is shown with « Afficher ».
 */
import type { PlatformSettingsSnapshot } from "../platform-settings/resolver";

export const SHARED_ENRICHED_CONTACTS = "SHARED_ENRICHED_CONTACTS";

/** Whether Enriched Contacts are shared between Candidates in `settings`: only once set to "true". */
export function sharedContactsEnabled(settings: Pick<PlatformSettingsSnapshot, "setting">): boolean {
  const flag = settings.setting(SHARED_ENRICHED_CONTACTS);
  return flag?.valid === true && flag.value === "true";
}
