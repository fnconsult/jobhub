import Link from "next/link";
import { EmptyStateHelp } from "@/components/HelpTerm";
import { JobDigestFrequency } from "@/components/JobDigestSettings";
import { Card } from "@/design/Card";
import { Table, type Column } from "@/design/Table";
import { getRequestLocale, getServerT } from "@/i18n/server";
import type { ListedJobDigest } from "@/job-digests";
import { jobDigestsSection } from "@/job-digests/section";
import { getJobDigests } from "@/job-digests/server";
import { getProfiles } from "@/profiles/server";
import { routes } from "@/routes";
import "./MenuCards.css";

/** The card's title, which names it. */
const CARD_TITLE_ID = "job-digests-section-title";

/**
 * Mon compte's « Job Digests » Section (ADR-0124, #1235), where `/job-digests` leads: for each active Profile, how often
 * its Job Digest is sent (within the Plan's Quota) and the way to change it, then every one sent (when, how many Job
 * Offers), each line to its page. An Archived Profile is not there. No conversation: the AI Coach changes a frequency
 * from any conversation, through its Coach Actions.
 */
export async function JobDigestsSection({ candidateId }: { candidateId: string }) {
  const [t, locale, profiles, digests] = await Promise.all([getServerT(), getRequestLocale(), getProfiles().list(candidateId), getJobDigests().list(candidateId)]);
  const groups = jobDigestsSection({ profiles, digests });
  const settings = new Map(await Promise.all(groups.map(async ({ profile }) => [profile.id, await getJobDigests().settings(candidateId, profile.id)] as const)));
  const date = new Intl.DateTimeFormat(locale, { dateStyle: "full", timeZone: "Europe/Paris" });
  const columns: Column<ListedJobDigest>[] = [
    { key: "sentAt", header: t("jobDigestsSection.sentOn"), rowHeader: true, cell: (digest) => <Link href={routes.jobDigest(digest.id)}>{date.format(digest.sentAt)}</Link> },
    { key: "count", header: t("jobDigestsSection.count"), numeric: true, cell: (digest) => digest.count },
  ];
  return (
    <Card title={t("jobDigestsSection.title")} headingId={CARD_TITLE_ID}>
      <p>{t("jobDigestsSection.intro")}</p>
      {groups.length === 0 ? (
        <p>
          {t("profiles.none")} <Link href={routes.newProfile}>{t("profiles.create")}</Link> <EmptyStateHelp of="profiles" />
        </p>
      ) : (
        groups.map(({ profile, digests: sent }) => {
          const jobDigest = settings.get(profile.id);
          return (
            <section key={profile.id} className="menu-card-group" aria-labelledby={`job-digests-of-${profile.id}`}>
              <h3 id={`job-digests-of-${profile.id}`}>
                <Link href={routes.profile(profile.id)}>{profile.name}</Link>
              </h3>
              {jobDigest ? <JobDigestFrequency profileId={profile.id} jobDigest={jobDigest} t={t} /> : null}
              {sent.length === 0 ? (
                <p>{t("jobDigestsSection.none")}</p>
              ) : (
                <Table label={t("jobDigestsSection.tableLabel", { profile: profile.name })} columns={columns} rows={sent} rowKey={(digest) => digest.id} data-row-links="" />
              )}
            </section>
          );
        })
      )}
    </Card>
  );
}
