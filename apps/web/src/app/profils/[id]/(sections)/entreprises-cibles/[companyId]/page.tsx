import { notFound } from "next/navigation";
import { CompanyDossierView } from "@/components/CompanyDossierView";
import { InWorkPane } from "@/components/WorkPane";
import type { AddressedKind } from "@/components/work-pane";
import { getCompanyDossiers } from "@/company-dossiers/server";
import { getServerT } from "@/i18n/server";
import { routes, type ProfileSection } from "@/routes";
import { getTargetCompanies } from "@/target-companies/server";
import { loadProfilePage } from "../../profile-page";

/** What it is in the Work Pane: a Result of the « Entreprises cibles » Section, where closing it goes back. */
const SECTION: AddressedKind = "section";
const TARGET_COMPANIES: ProfileSection = "entreprises-cibles";

/**
 * « Dossier entreprise » of one of the Profile's Target Companies (#1218, ADR-0122): the company's Company Dossier,
 * shared by every Candidate, in the Profile's Work Pane. No Application is created or opened to read or build it; closing
 * it goes back to « Entreprises cibles ». Its title is headed by the company's Entity Logo, large (ADR-0126, #1266).
 */
export default async function TargetCompanyDossierPage({ params }: { params: Promise<{ id: string; companyId: string }> }) {
  const { id, companyId } = await params;
  const { candidateId, profile, locale } = await loadProfilePage(id);
  const company = await getTargetCompanies().find(candidateId, profile.id, companyId);
  if (!company) notFound();
  const [state, t] = await Promise.all([getCompanyDossiers().ofCompany(company), getServerT()]);
  return (
    <InWorkPane
      kind={SECTION}
      title={t("targetCompanies.dossierTitle", { name: company.name })}
      logo={{ name: company.name, domain: company.domain }}
      href={routes.targetCompanyDossier(profile.id, company.id)}
      back={routes.profileSection(profile.id, TARGET_COMPANIES)}
    >
      <CompanyDossierView key={`dossier-${company.id}`} of={{ kind: "target_company", profileId: profile.id, id: company.id }} state={state} t={t} locale={locale} />
    </InWorkPane>
  );
}
