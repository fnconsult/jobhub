import type { ReactNode } from "react";
import { CandidateLayout } from "@/components/CandidateLayout";
import { SectionsLayout } from "@/components/SectionsLayout";
import { getServerT } from "@/i18n/server";
import { currentRelease, releaseLabel } from "@/release";
import { routes } from "@/routes";

/**
 * Mon compte's frame: the sidebar layout titled Mon compte, around its Sections
 * (ADR-0024). The Subscription is one of them, though it keeps its own address
 * (/abonnement), which Stripe and shared promotion links lead to. Under each Section, « Version de Jobbbox » (#559).
 * Identité comes first (#918); /compte itself, where a Candidate lands once signed in, still shows the Profiles. The Job
 * Digests are one of them (ADR-0124), where `/job-digests` leads.
 */
export async function AccountSections({ candidateId, children }: { candidateId: string; children: ReactNode }) {
  const t = await getServerT();
  const sections = [
    { href: routes.accountIdentity, label: t("account.sections.identity") },
    { href: routes.accountProfiles, label: t("account.sections.profiles") },
    { href: routes.subscription, label: t("sidebar.subscription") },
    { href: routes.accountFollowUps, label: t("account.sections.followUps") },
    { href: routes.accountReminders, label: t("account.sections.reminders") },
    { href: routes.accountJobDigests, label: t("account.sections.jobDigests") },
    { href: routes.accountEmailIntake, label: t("account.sections.emailIntake") },
    { href: routes.accountEuAi, label: t("account.sections.euAi") },
    { href: routes.accountSignIn, label: t("account.sections.signIn") },
    { href: routes.accountSecurity, label: t("account.sections.security") },
    { href: routes.accountPreferences, label: t("account.sections.preferences") },
    { href: routes.accountTools, label: t("account.sections.tools") },
    { href: routes.accountSignalements, label: t("account.sections.signalements") },
    { href: routes.accountData, label: t("account.sections.data") },
  ];
  return (
    <CandidateLayout candidateId={candidateId} title={t("account.title")}>
      <SectionsLayout base={routes.account} baseShows={routes.accountProfiles} label={t("account.sections.sectionsLabel")} backLabel={t("account.sections.backToSections")} sections={sections}>
        {children}
        <p className="release-line">{t("release.line", { version: releaseLabel(currentRelease()) })}</p>
      </SectionsLayout>
    </CandidateLayout>
  );
}
