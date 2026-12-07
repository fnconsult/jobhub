import { notFound } from "next/navigation";
import { EnrichedContactsPanel } from "@/components/EnrichedContactsPanel";
import { InWorkPane } from "@/components/WorkPane";
import type { AddressedKind } from "@/components/work-pane";
import { getCompanyDossiers } from "@/company-dossiers/server";
import { enrichedContactsRead } from "@/enriched-contacts/http";
import { getEnrichedContacts } from "@/enriched-contacts/server";
import { getServerT } from "@/i18n/server";
import { routes, type ProfileSection } from "@/routes";
import { getTargetCompanies } from "@/target-companies/server";
import { loadProfilePage } from "../../../profile-page";

/** What it is in the Work Pane: a Result of the « Entreprises cibles » Section, where closing it goes back. */
const SECTION: AddressedKind = "section";
const TARGET_COMPANIES: ProfileSection = "entreprises-cibles";

/**
 * « Contacts enrichis » of one of the Profile's Target Companies (#1219, ADR-0122): the company's contacts as the
 * Candidate reaches them, kept by company, in the Profile's Work Pane. No Application is created or opened to search,
 * reveal or show them; closing it goes back to « Entreprises cibles ». Searching needs the company's Company Dossier.
 * Its title is headed by the company's Entity Logo, large (ADR-0126, #1266).
 */
export default async function TargetCompanyContactsPage({ params }: { params: Promise<{ id: string; companyId: string }> }) {
  const { id, companyId } = await params;
  const { candidateId, profile, locale } = await loadProfilePage(id);
  const company = await getTargetCompanies().find(candidateId, profile.id, companyId);
  if (!company) notFound();
  const [state, dossier, t] = await Promise.all([getEnrichedContacts().get(candidateId, { company }), getCompanyDossiers().ofCompany(company), getServerT()]);
  if (!state) notFound();
  return (
    <InWorkPane
      kind={SECTION}
      title={t("targetCompanies.contactsTitle", { name: company.name })}
      logo={{ name: company.name, domain: company.domain }}
      href={routes.targetCompanyContacts(profile.id, company.id)}
      back={routes.profileSection(profile.id, TARGET_COMPANIES)}
    >
      <EnrichedContactsPanel
        key={`contacts-${company.id}`}
        url={`/api/profiles/${encodeURIComponent(profile.id)}/target-companies/${encodeURIComponent(company.id)}/enriched-contacts`}
        initial={enrichedContactsRead(state)}
        hasDossier={dossier.status === "built"}
        locale={locale}
      />
    </InWorkPane>
  );
}
