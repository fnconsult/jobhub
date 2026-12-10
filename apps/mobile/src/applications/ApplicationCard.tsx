import { applicationDates } from "@jobhub/shared";
import type { ApplicationRow } from "@jobhub/shared/reads";
import { useRouter } from "expo-router";
import { Briefcase } from "lucide-react-native";
import { useTranslation } from "react-i18next";
import { shareLinkAction } from "../navigation/links";
import { paths } from "../navigation/pages";
import { MatchScoreText, OfferEntryCard, SourceLink } from "../offer-box/OfferEntry";
import { AppText, CappedTextScale, ROW_MAX_SCALE } from "../ui/AppText";
import { employerEntity } from "../ui/EntityLogo";
import { ObjectRow } from "../ui/ObjectRow";

/**
 * One Application on Mes candidatures (#1325), drawn as the Boîte de réception draws an entry (OfferEntryCard), as the
 * web's card: named by its title, its employer and its status; its row (« title · employer », its employer's logo) opens
 * it, its context menu shares it; its Match Score in words; then its status, the date of its Job Offer (« publiée le 3
 * déc. », else « enregistrée le 5 déc. »), « Entretien le 17 déc. » when one is to come, its Profile and what calls for
 * the Candidate; « Voir l'offre sur <site> » when its Job Offer has an address. `today`: the day it is in Paris, which
 * year the dates leave out. A row from a web app built before #1325 has no dates: it says neither.
 */
export function ApplicationCard({ row, today }: { row: ApplicationRow; today: string }) {
  const { t, i18n } = useTranslation();
  const router = useRouter();
  const status = t(`applicationStatuses.${row.status}`);
  const open = () => router.navigate(paths.application(row.id));
  const dates = row.savedAt === null ? null : applicationDates({ postedAt: row.postedAt, savedAt: row.savedAt, nextInterviewAt: row.nextDeadline }, { language: i18n.language, today });
  const facts = [
    status,
    dates ? t(dates.dated.kind === "posted" ? "applicationsMenu.postedOn" : "applicationsMenu.savedOn", { date: dates.dated.day }) : null,
    dates?.interview ? t("applicationsMenu.interviewOn", { date: dates.interview }) : null,
    row.profileName,
    row.toHandle ? t(row.toHandle === "follow_up" ? "applicationsMenu.followUpReady" : "applicationsMenu.noAnswer") : null,
    row.reportedByYou ? t("applicationsMenu.reported") : row.expired ? t("applications.expired") : null,
  ].filter(Boolean);
  return (
    <OfferEntryCard label={[row.title, row.employer, status].filter(Boolean).join(", ")}>
      <ObjectRow
        label={[row.title, row.employer].filter(Boolean).join(" · ")}
        entity={employerEntity(row)}
        icon={Briefcase}
        onPress={open}
        actions={[{ label: t("mobile.rowMenu.open"), onPress: open }, shareLinkAction(t("mobile.rowMenu.shareLink"), paths.application(row.id))]}
      />
      {/* The row's lines grow as the row does, up to twice their size (ROW_MAX_SCALE, #705). */}
      <CappedTextScale scale={ROW_MAX_SCALE}>
        <MatchScoreText score={row.matchScore} />
        <AppText variant="meta" tone="secondary">
          {facts.join(" · ")}
        </AppText>
      </CappedTextScale>
      {row.url ? <SourceLink url={row.url} title={row.title} /> : null}
    </OfferEntryCard>
  );
}
