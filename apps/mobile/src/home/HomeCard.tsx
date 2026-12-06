import { applicationsResponseSchema } from "@jobhub/shared/reads";
import { useRouter } from "expo-router";
import { Briefcase, Calendar, FileUp, MessageSquare, RotateCcw, Search, Users, type LucideIcon } from "lucide-react-native";
import { useMemo, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { View } from "react-native";
import { agendaFormats, frenchDay } from "../agenda/french-time";
import { useAgenda, useOffersToHandle, useProfiles, useRead } from "../api/reads";
import { useCoachBox } from "../coach/CoachConversation";
import { useFreeConversations } from "../navigation/FreeConversations";
import { INTERVIEWS, paths } from "../navigation/pages";
import { useWorkPane } from "../shell/Shell";
import { radius, space, useTheme } from "../theme/theme";
import { AppText, CappedTextScale, ROW_MAX_SCALE } from "../ui/AppText";
import { employerEntity, LogoLine, type Entity } from "../ui/EntityLogo";
import { ObjectRow } from "../ui/ObjectRow";
import { SessionWebPage } from "../web-pages/WebPageScreen";
import { todayLines, type TodayLine } from "@jobhub/shared/today";

/** The web's page creating a Profile: its Onboarding Questionnaire for a Candidate with no CV to send (#979). */
const NEW_PROFILE_ON_WEB = "/profils/nouveau";

/**
 * Whether the Candidate has a Profile yet: `null` while it is not known (loading, or not read), so the home page shows
 * neither card rather than the wrong one.
 */
export function useHasProfile(): boolean | null {
  const profiles = useProfiles();
  return profiles.data ? profiles.data.length > 0 : null;
}

/**
 * The home page's card (#979), in its Introduction: « Votre point du jour » for a Candidate with a Profile, its lines
 * only what calls for their action, each opening its page; none when there is nothing to show. « Pour commencer » for
 * one without a Profile: « Envoyer mon CV » opens the box's own CV picker, « Je n'ai pas de CV à jour » the web's
 * Profile creation and its questionnaire.
 */
export function HomeCard({ hasProfile }: { hasProfile: boolean | null }) {
  if (hasProfile === null) return null;
  return hasProfile ? <TodayCard /> : <StartCard />;
}

function TodayCard() {
  const { t, i18n } = useTranslation();
  const router = useRouter();
  const offers = useOffersToHandle();
  const agenda = useAgenda();
  const applications = useRead("applications", "/api/applications", applicationsResponseSchema, []);
  const conversations = useFreeConversations();
  const formats = useMemo(() => agendaFormats(i18n.language), [i18n.language]);
  const when = (instant: string) => t("home.when", { day: formats.day(frenchDay(new Date(instant))), time: formats.time(instant) });
  const lines = todayLines(
    { offersToHandle: offers.data?.toHandle, agenda: agenda.data, applications: applications.data, conversations: conversations.data },
    new Date(),
  );
  if (lines.length === 0) return null;

  // An Interview's employer's Official domain, from its Application's row, read for the card already (ADR-0126, #1267).
  const employerDomainOf = (applicationId: string) => applications.data?.applications.find((application) => application.id === applicationId)?.employerDomain ?? null;
  const row = (line: TodayLine): { icon: LucideIcon; label: string; detail?: string; entity?: Entity; open: () => void } => {
    switch (line.kind) {
      case "offersToHandle":
        return { icon: Search, label: t("conversationFirst.offersToHandle", { count: line.count }), open: () => router.navigate(paths.jobSearches) };
      case "interview":
        return {
          icon: Calendar,
          label: t("home.interview", { when: when(line.scheduledAt) }),
          detail: [line.jobTitle, line.employer].filter(Boolean).join(" · "),
          entity: employerEntity({ employer: line.employer, employerDomain: employerDomainOf(line.applicationId) }),
          open: () => router.navigate(paths.applicationSection(line.applicationId, INTERVIEWS)),
        };
      case "coachingSession":
        return { icon: Users, label: t("home.coachingSession", { when: when(line.scheduledAt) }), detail: line.coachName, open: () => router.navigate(paths.coachingSession(line.id)) };
      case "toSchedule":
        return { icon: Calendar, label: t("home.toSchedule", { count: line.count }), open: () => router.navigate(paths.agenda) };
      case "followUps":
        return {
          icon: Briefcase,
          label: t("home.followUps", { count: line.count }),
          detail: line.titles.join(", ") + (line.count > line.titles.length ? "…" : ""),
          open: () => router.navigate(line.applicationId ? paths.application(line.applicationId) : paths.applications),
        };
      case "resume":
        return { icon: RotateCcw, label: t("home.resume", { title: line.title }), open: () => router.navigate(paths.conversation(line.conversationId)) };
    }
  };

  return (
    <HomeCardFrame title={t("home.today")}>
      {lines.map((line) => {
        const shown = row(line);
        return <Line key={line.kind} {...shown} />;
      })}
    </HomeCardFrame>
  );
}

function StartCard() {
  const { t } = useTranslation();
  const box = useCoachBox();
  const workPane = useWorkPane();
  return (
    <HomeCardFrame title={t("home.start.title")}>
      <Line icon={FileUp} label={t("home.start.sendCv")} detail={t("home.start.sendCvDetail")} open={box.pickCv} />
      <Line
        icon={MessageSquare}
        label={t("home.start.noCv")}
        detail={t("mobile.home.start.noCvDetail")}
        open={() => workPane.open({ title: t("mobile.attachments.newProfile"), fill: true, content: <SessionWebPage path={NEW_PROFILE_ON_WEB} /> })}
      />
    </HomeCardFrame>
  );
}

/** One line: the row that opens its page, and what it is about under it, its employer's logo before it (`entity`). */
function Line({ icon, label, detail, entity, open }: { icon: LucideIcon; label: string; detail?: string; entity?: Entity; open: () => void }) {
  return (
    <View>
      <ObjectRow label={label} icon={icon} onPress={open} actions={[]} />
      {detail ? (
        <CappedTextScale scale={ROW_MAX_SCALE}>
          <LogoLine entity={entity} size="xs">
            <AppText variant="meta" tone="secondary">
              {detail}
            </AppText>
          </LogoLine>
        </CappedTextScale>
      ) : null}
    </View>
  );
}

function HomeCardFrame({ title, children }: { title: string; children: ReactNode }) {
  const { colors } = useTheme();
  return (
    <View style={{ gap: space[2], padding: space[4], borderRadius: radius.card, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface }}>
      <AppText variant="h3" heading>
        {title}
      </AppText>
      {children}
    </View>
  );
}
