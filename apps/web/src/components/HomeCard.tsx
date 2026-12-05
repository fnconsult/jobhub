import type { TodayLine } from "@jobhub/shared/today";
import type { TFunction } from "i18next";
import Link from "next/link";
import type { ComponentType, ReactNode } from "react";
import { Icons } from "@/components/icons";
import { Card } from "@/design/Card";
import { EntityName } from "@/design/EntityLogo";
import type { HomeCard as HomeCardData } from "@/home";
import { routes } from "@/routes";
import "./HomeCard.css";

/** Agenda Items are written in French time (ADR-0028), whatever the browser's zone, as the app and the Agenda write them. */
const FRENCH_TIME = "Europe/Paris";

/** The card's one title: the page has one card, named by it. Level 3, in the thread under its conversation's title. */
const TITLE_ID = "home-card-title";

type Line = { icon: ComponentType; label: string; detail?: ReactNode; href: string };

/**
 * The home page's card in its Introduction (#983), the app's (#979) on the web: « Votre point du jour », each line
 * opening its page with what it is about under it, or « Pour commencer » for a Candidate without a Profile, both of its
 * lines on the Profile's creation (its CV sent, or the Onboarding Questionnaire). Written in the Interface Language
 * (`locale`).
 */
export function HomeCard({ card, t, locale }: { card: HomeCardData; t: TFunction; locale: string }) {
  if (card.kind === "start")
    return (
      <HomeCardFrame title={t("home.start.title")}>
        <HomeCardLine icon={Icons.upload} label={t("home.start.sendCv")} detail={t("home.start.sendCvDetail")} href={routes.newProfile} />
        <HomeCardLine icon={Icons.coach} label={t("home.start.noCv")} detail={t("home.start.noCvDetail")} href={routes.newProfile} />
      </HomeCardFrame>
    );

  const day = new Intl.DateTimeFormat(locale, { weekday: "long", day: "numeric", month: "long", timeZone: FRENCH_TIME });
  const time = new Intl.DateTimeFormat(locale, { timeStyle: "short", timeZone: FRENCH_TIME });
  const when = (instant: string) => t("home.when", { day: day.format(new Date(instant)), time: time.format(new Date(instant)) });

  const line = (shown: TodayLine): Line => {
    switch (shown.kind) {
      case "offersToHandle":
        return { icon: Icons.jobSearches, label: t("conversationFirst.offersToHandle", { count: shown.count }), href: routes.jobSearches() };
      case "interview":
        return {
          icon: Icons.agenda,
          label: t("home.interview", { when: when(shown.scheduledAt) }),
          // The employer's logo before what it is about (ADR-0126, #1265).
          detail: shown.employer ? (
            <EntityName entity={{ name: shown.employer, domain: shown.employerDomain }} size="sm">
              {`${shown.jobTitle} · ${shown.employer}`}
            </EntityName>
          ) : (
            shown.jobTitle
          ),
          href: routes.applicationSection(shown.applicationId, "entretiens"),
        };
      case "coachingSession":
        return { icon: Icons.humanCoaches, label: t("home.coachingSession", { when: when(shown.scheduledAt) }), detail: shown.coachName, href: routes.coachingSession(shown.id) };
      case "toSchedule":
        return { icon: Icons.agenda, label: t("home.toSchedule", { count: shown.count }), href: routes.agenda() };
      case "followUps":
        return {
          icon: Icons.applications,
          label: t("home.followUps", { count: shown.count }),
          detail: shown.titles.join(", ") + (shown.count > shown.titles.length ? "…" : ""),
          href: shown.applicationId ? routes.application(shown.applicationId) : routes.applications,
        };
      case "resume":
        return { icon: Icons.resume, label: t("home.resume", { title: shown.title }), href: routes.conversation(shown.conversationId) };
    }
  };

  return (
    <HomeCardFrame title={t("home.today")}>
      {card.lines.map((shown) => (
        <HomeCardLine key={shown.kind} {...line(shown)} />
      ))}
    </HomeCardFrame>
  );
}

function HomeCardFrame({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Card title={title} headingId={TITLE_ID} headingLevel={3} flat>
      {/* Lines, not a list: the thread's messages are its list's items, and a card's lines are not messages. */}
      <div className="home-card-lines">{children}</div>
    </Card>
  );
}

/** One line: the link that opens its page, and what it is about under it. */
function HomeCardLine({ icon: Icon, label, detail, href }: Line) {
  return (
    <div>
      <Link href={href}>
        <Icon />
        {label}
      </Link>
      {detail ? <span className="home-card-detail">{detail}</span> : null}
    </div>
  );
}
