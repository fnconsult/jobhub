import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { takesMessages } from "@jobhub/shared";
import { getCurrentCandidate, signInRedirect } from "@/auth/server";
import { getCoachConversations } from "@/coach-conversations/server";
import { CandidateLayout } from "@/components/CandidateLayout";
import { CoachConversationPage } from "@/components/CoachConversationPage";
import { FreeConversationPage } from "@/components/FreeConversationPage";
import { getServerT } from "@/i18n/server";
import { routes } from "@/routes";

type Params = { params: Promise<{ id: string }> };

/**
 * The Candidate's conversation `id` this page shows, or none (another Candidate's, or one with a Subject, which has its
 * object's or menu's page): a Free conversation, or a retired menu's (ADR-0124), which has no page left but this one.
 */
async function historyConversation(id: string) {
  const candidate = await getCurrentCandidate();
  if (!candidate) return signInRedirect();
  const conversation = await getCoachConversations().open(candidate.id, id);
  return conversation && (conversation.subject === null || !takesMessages(conversation.subject)) ? { candidate, conversation } : null;
}

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const t = await getServerT();
  const found = await historyConversation((await params).id);
  return { title: found ? `${found.conversation.title} · ${t("app.name")}` : t("app.name") };
}

/**
 * A Free conversation of the Candidate's (#601, ADR-0070): the conversation is the page, listed under « Coach » in the
 * Sidebar, named by its title in the Top Bar. A retired menu's conversation (the Job Digests', ADR-0124) is listed there
 * too and opens here to be read: it takes no message, and says where the Job Digests are now.
 */
export default async function ConversationPage({ params }: Params) {
  const found = await historyConversation((await params).id);
  if (!found) notFound();
  const { candidate, conversation } = found;
  const t = await getServerT();
  return (
    <CandidateLayout candidateId={candidate.id} title={conversation.title}>
      {conversation.subject === null ? (
        <FreeConversationPage candidateId={candidate.id} conversationId={conversation.id} />
      ) : (
        <CoachConversationPage
          key={conversation.id}
          conversationId={conversation.id}
          closed={
            <>
              {t("conversationFirst.retiredMenu")} <Link href={routes.accountJobDigests}>{t("conversationFirst.retiredMenuLink")}</Link>
            </>
          }
        />
      )}
    </CandidateLayout>
  );
}
