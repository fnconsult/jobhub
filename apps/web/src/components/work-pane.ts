"use client";

import { createContext, useContext } from "react";
import type { LogoEntity } from "@jobhub/shared";
import type { HelpArticle } from "@/coach-help";
import type { SignalementStart } from "@/components/Signalement";

/**
 * What opens in the Work Pane (#602, ADR-0070), one at a time: a Help Article (an Article card), a Signalement's form
 * (`start`, as the Drawer took it), the Coach Memory, or an object's Section or Result (#603), a menu's view or a form
 * (#606), shown at its own address (`href`) under its `title` (see InWorkPane), headed by its company's `logo` when it
 * is a company's (a Target Company's dossier, #1266). Other forms join with their own issues.
 */
export type WorkPaneItem =
  | { kind: "help"; article: HelpArticle }
  | { kind: "signalement"; start: SignalementStart }
  | { kind: "memory" }
  | { kind: AddressedKind; title: string; href: string; logo?: LogoEntity };

/**
 * What opens in the Work Pane at its own address: an object's Section or Result (#603), a menu's view (the Agenda's week
 * or month, « Recherches par Profil ») or a form (adding an Interview), #606.
 */
export type AddressedKind = "section" | "result" | "form";

/**
 * The Work Pane of the Candidate's pages under « Conversation au centre »: `item`, what it shows (null: closed); `open`
 * shows `item` in its place, the focus on its title (unless `focus: false`, #775), and remembers what had the focus;
 * `close` gives the focus back to it when the pane had it, or to what `focusTo` finds when the item's work changed the page
 * (a Signalement sent from « Mes signalements »).
 */
export interface WorkPaneControl {
  item: WorkPaneItem | null;
  open: (item: WorkPaneItem, options?: WorkPaneOpenOptions) => void;
  close: (focusTo?: () => HTMLElement | null) => void;
}

/** How an item opens: `focus: false` leaves the focus where it is (a form opened by itself as a reply arrives, #775). */
export interface WorkPaneOpenOptions {
  focus?: boolean;
}

export const WorkPaneContext = createContext<WorkPaneControl | null>(null);

/** The Work Pane, or null where there is none (« Conversation au centre » off, the Back Office, signed-out pages). */
export function useWorkPane(): WorkPaneControl | null {
  return useContext(WorkPaneContext);
}

/** The address's parameter naming the Help Article a new Free conversation is asked about (« Demander au coach »). */
const ASK_ABOUT = "aide";

/** The home page, a new Free conversation, asked about the Help Article `articleId`: « Demander au coach » off a conversation. */
export function askCoachAddress(articleId: string): string {
  return `/?${new URLSearchParams({ [ASK_ABOUT]: articleId })}`;
}

/** The Help Article an address's query (`location.search`) asks the conversation about, or null. */
export function askedAbout(search: string): string | null {
  return new URLSearchParams(search).get(ASK_ABOUT) || null;
}

/** The address's parameter that opens the Coach Memory in the Work Pane (`routes.coachMemory`, a Typed redirect's, ADR-0114). */
const COACH_MEMORY = "memoire";

/** Whether an address's query (`location.search`) asks for the Coach Memory in the Work Pane. */
export function opensCoachMemory(search: string): boolean {
  return new URLSearchParams(search).has(COACH_MEMORY);
}
