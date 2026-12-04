/**
 * The Sidebar menus whose Coach Conversation is retired (ADR-0124): the Job Digests', since they moved under Mon compte.
 * No new conversation of theirs starts and an existing one takes no message: it stays readable in the conversation
 * history, on the web and in the app.
 */
export const RETIRED_MENUS = ["jobDigests"] as const;

/** Whether a conversation about `subject` (null: a Free conversation) still takes messages: not a retired menu's. */
export function takesMessages(subject: { kind: string; id: string } | null): boolean {
  return !(subject?.kind === "menu" && (RETIRED_MENUS as readonly string[]).includes(subject.id));
}
