import { getCandidateReads } from "@/candidate-reads/server";
import { CoachConversationPage } from "@/components/CoachConversationPage";
import { HomeCard } from "@/components/HomeCard";
import { QuickActions } from "@/components/QuickActions";
import { readHomeCard } from "@/home";
import { getRequestLocale, getServerT } from "@/i18n/server";

/**
 * A Free conversation as its page (#601, ADR-0070), under « Conversation au centre »: the home page's new one
 * (`conversationId` null) or a saved one of the Candidate's. Keyed by the conversation, so another one starts its page
 * afresh. Its first message holds the Introduction, after the AI disclosure. On the home page, as in the app (#983,
 * #979): « Que voulez-vous faire aujourd'hui ? » then « Votre point du jour », what calls for the Candidate's action, the
 * Quick actions the suggestions above the box until the first message; without any Profile, « Pour commencer » instead,
 * and no Quick actions. A saved one: the tagline and what Jobbbox does, the Quick actions above the box.
 */
export async function FreeConversationPage({ candidateId, conversationId }: { candidateId: string; conversationId: string | null }) {
  const t = await getServerT();
  if (conversationId !== null)
    return (
      <CoachConversationPage
        key={conversationId}
        conversationId={conversationId}
        introduction={
          <>
            <p>{t("app.tagline")}</p>
            <p>{t("home.intro")}</p>
          </>
        }
        suggestions={<QuickActions />}
      />
    );

  const [card, locale] = await Promise.all([readHomeCard(getCandidateReads(), candidateId, new Date()), getRequestLocale()]);
  const start = card?.kind === "start";
  return (
    <CoachConversationPage
      key="new"
      conversationId={null}
      introduction={
        <>
          <p>{t(start ? "home.start.intro" : "home.ask")}</p>
          {card ? <HomeCard card={card} t={t} locale={locale} /> : null}
        </>
      }
      // Without a Profile, no suggestions above the box, and not the help's « Souvent demandé » either: the home page has its own.
      suggestions={start ? null : <QuickActions />}
    />
  );
}
