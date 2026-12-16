import { applicationDates } from "@jobhub/shared";
import type { ApplicationRow } from "@jobhub/shared/reads";
import { Briefcase } from "lucide-react-native";
import { useTranslation } from "react-i18next";
import { shareLinkAction } from "../navigation/links";
import { paths } from "../navigation/pages";
import { useOpenFromCard } from "../shell/card-opening";
import { MatchScoreText, OfferEntryCard, SourceLink } from "../offer-box/OfferEntry";
import { AppText, CappedTextScale, ROW_MAX_SCALE } from "../ui/AppText";
import { employerEntity } from "../ui/EntityLogo";
import { ObjectRow } from "../ui/ObjectRow";

/**
 * One Application on Mes candidatures (#1325), drawn as the Boîte de réception draws an entry (OfferEntryCard), as the
 * web's card: named by its title, its employer and its status; its row (« title · employer », its employer's logo) opens
 * it (on its Fiche on a phone, #1334), its context menu shares it; its Match Score in words; then its status, the date of its Job Offer (« publiée le 3
 * déc. », else « enregistrée le 5 déc. »), « Entretien le 17 déc. » when one is to come, its Profile and what calls for
 * the Candidate; « Voir l'offre sur <site> » when its Job Offer has an address. A row from a web app built before #1325
 * has no dates: it says neither.
 */
export function ApplicationCard({ row }: { row: ApplicationRow }) {
  const { t, i18n } = useTranslation();
  const cards = useOpenFromCard();
  const status = t(`applicationStatuses.${row.status}`);
  // On its Fiche where the panes open full page (#1334, ADR-0138).
  const open = () => cards.page(paths.application(row.id));
  const dates = row.savedAt === null ? null : applicationDates({ postedAt: row.postedAt, savedAt: row.savedAt, nextInterviewAt: row.nextDeadline }, i18n.language);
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
        <MatchScoreText score={row.matchScore} compared={row.matchScoreCompared} />
        <AppText variant="meta" tone="secondary">
          {facts.join(" · ")}
        </AppText>
      </CappedTextScale>
      {row.url ? <SourceLink url={row.url} title={row.title} /> : null}
    </OfferEntryCard>
  );
}
