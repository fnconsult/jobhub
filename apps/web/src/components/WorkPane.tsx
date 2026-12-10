"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode, type RefObject } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import type { LogoEntity } from "@jobhub/shared";
import type { HelpArticle } from "@/coach-help";
import { CoachMemoryView } from "@/components/CoachMemory";
import { playCoachMotion } from "@/components/coach-motion";
import { ColumnCoachBoxPlace } from "@/components/column-coach-box";
import { ColumnHead } from "@/components/ColumnHead";
import { useClosesToCoach } from "@/components/Fiche";
import { OpenInHelpCentre } from "@/components/CoachHelp";
import { WatchVideo } from "@/components/WatchVideo";
import { HelpArticleText } from "@/components/HelpArticleText";
import { useConversationFirst } from "@/components/conversation-first";
import { Icons } from "@/components/icons";
import { SignalementPane, SignalementPaneForm, SignalementPaneTitle } from "@/components/Signalement";
import { PanelResizeHandle, useColumnsBeside } from "@/components/PanelResizeHandle";
import { WorkPaneContext, askCoachAddress, type AddressedKind, type WorkPaneItem, type WorkPaneOpenOptions } from "@/components/work-pane";
import { buttonClass } from "@/design/button-class";
import { EntityName } from "@/design/EntityLogo";
import { WORK_PANE_WIDTH } from "@/design/panel-width";

const MAIN_ID = "main";
const PANE_CLASS = "work-pane";

/**
 * What the pane shows, and how many times it was opened: each opening mounts its item afresh and, unless it was opened
 * with `focus: false`, takes the focus.
 */
type Shown = { item: WorkPaneItem; opening: number; focus: boolean };
type Showing = {
  shown: Shown | null;
  version: string;
  setSlot: (slot: HTMLElement | null) => void;
  /** The pane says whether closing it shows the conversation, on a phone: it then closes once the conversation has risen. */
  setToCoach: (toCoach: boolean) => void;
};
const ShownItem = createContext<Showing>({ shown: null, version: "", setSlot: () => {}, setToCoach: () => {} });
/** Where a Section or a Result shown in the pane is drawn (InWorkPane): the pane's body, while it shows one. */
const Slot = createContext<HTMLElement | null>(null);

/**
 * The Work Pane's state for the Candidate's pages under « Conversation au centre » (#602, ADR-0070): what is open, and
 * what had the focus before, which gets it back when the pane closes (or the page itself, when that is gone).
 * `version`: the Jobbbox version a Signalement's detail shows. On a phone, closed toward the coach (#1330, ADR-0138), it
 * stays open, out of reach behind it, while the conversation rises over it, then closes.
 */
export function WorkPaneProvider({ version, children }: { version: string; children: ReactNode }) {
  const [shown, setShown] = useState<Shown | null>(null);
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  const opener = useRef<HTMLElement | null>(null);
  // Counts every opening, closings in between included: an item opened as another closes still takes the focus.
  const openings = useRef(0);
  // Whether closing the pane shows the conversation, on a phone (the pane says, WorkPane), and while the conversation
  // rises over it, what stops that, the pane left open.
  const toCoach = useRef(false);
  const rising = useRef<(() => void) | null>(null);
  useEffect(() => () => rising.current?.(), []);
  const setToCoach = useCallback((value: boolean) => {
    toCoach.current = value;
  }, []);
  const open = useCallback((item: WorkPaneItem, options: WorkPaneOpenOptions = {}) => {
    rising.current?.();
    rising.current = null;
    const active = document.activeElement;
    // Another item opened from inside the pane: the focus still goes back to what opened the pane.
    if (active instanceof HTMLElement && !active.closest(`.${PANE_CLASS}`)) opener.current = active;
    openings.current += 1;
    setShown({ item, opening: openings.current, focus: options.focus !== false });
  }, []);
  // The focus goes back once the pane is gone: what opened it may only show again then (the Fiche, which gives the Work
  // Pane its place on a narrower screen, Fiche.tsx). Only when the pane had it: closed from elsewhere (« Fiche » in the
  // Top Bar, bringing the Fiche back), the focus stays where it is.
  const focusBack = useRef(false);
  // Where the focus goes instead of the opener, when the item asked (close's `focusTo`).
  const focusTo = useRef<(() => HTMLElement | null) | null>(null);
  const close = useCallback((to?: () => HTMLElement | null) => {
    if (rising.current) return;
    const active = document.activeElement;
    const hadFocus = !(active instanceof HTMLElement) || active === document.body || active.closest(`.${PANE_CLASS}`) !== null;
    const closed = () => {
      rising.current = null;
      focusBack.current = hadFocus;
      focusTo.current = typeof to === "function" ? to : null;
      setShown(null);
    };
    if (toCoach.current) rising.current = playCoachMotion("rise", closed);
    else closed();
  }, []);
  useLayoutEffect(() => {
    if (shown || !focusBack.current) return;
    focusBack.current = false;
    const asked = focusTo.current?.() ?? null;
    focusTo.current = null;
    const back = asked ?? (opener.current?.isConnected ? opener.current : document.getElementById(MAIN_ID));
    opener.current = null;
    back?.focus();
  }, [shown]);
  const control = useMemo(() => ({ item: shown?.item ?? null, open, close }), [shown, open, close]);
  const showing = useMemo(() => ({ shown, version, setSlot, setToCoach }), [shown, version, setToCoach]);
  return (
    <WorkPaneContext.Provider value={control}>
      <ShownItem.Provider value={showing}>
        <Slot.Provider value={slot}>{children}</Slot.Provider>
      </ShownItem.Provider>
    </WorkPaneContext.Provider>
  );
}

/**
 * The Work Pane (#602, ADR-0070): the column beside the page's conversation where one item opens to be acted on, never
 * over it; on phones it takes the whole screen (app.css). Its header holds the item's title, which takes the focus, its
 * actions and its ✕ « Fermer »; Escape closes it too. Nothing while it is closed, or outside a WorkPaneProvider. On a phone,
 * where closing it shows the conversation, ✕ says « Vers le coach » (#1330, ADR-0138).
 */
export function WorkPane() {
  const { t } = useTranslation();
  const { shown, version, setSlot, setToCoach } = useContext(ShownItem);
  const toCoach = useClosesToCoach("workPane");
  useLayoutEffect(() => setToCoach(toCoach), [setToCoach, toCoach]);
  const control = useContext(WorkPaneContext);
  const titleId = useId();
  const title = useRef<HTMLHeadingElement>(null);
  const opening = shown?.opening;
  // Opened without the focus (a form opened by itself as a reply arrives, #775): the focus stays where the Candidate is.
  const takesFocus = shown?.focus !== false;
  const beside = useColumnsBeside();

  useEffect(() => {
    if (opening && takesFocus) title.current?.focus();
  }, [opening, takesFocus]);

  if (!shown || !control) return null;
  const { close } = control;

  function onKeyDown(event: KeyboardEvent) {
    if (event.key !== "Escape" || event.defaultPrevented) return;
    event.stopPropagation();
    close();
  }

  const pane = (
    <aside className={PANE_CLASS} aria-labelledby={titleId} onKeyDown={onKeyDown}>
      {/* Its left edge widens it, as the side panel's does (#932). */}
      {beside ? <PanelResizeHandle spec={WORK_PANE_WIDTH} label={t("conversationFirst.resize")} /> : null}
      <ColumnHead className="work-pane-head" title={<ItemTitle item={shown.item} />} titleId={titleId} headingRef={title} toCoach={toCoach} onClose={() => close()}>
        {shown.item.kind === "help" ? <AskCoach article={shown.item.article} /> : null}
      </ColumnHead>
      {/* Scrolls with the keyboard too, when an article is longer than the pane and holds nothing to focus. */}
      <div key={shown.opening} className="work-pane-body" tabIndex={0}>
        <ItemBody item={shown.item} version={version} close={close} heading={title} setSlot={setSlot} />
      </div>
      {/* On a phone, over the conversation: its foot holds the object's coach box (#1331, ADR-0138). */}
      {toCoach ? <ColumnCoachBoxPlace close={close} /> : null}
    </aside>
  );
  // A Signalement's title has its type's glyph, which follows the type its form shows (ADR-0009).
  if (shown.item.kind === "signalement")
    return (
      <SignalementPane key={shown.opening} start={shown.item.start}>
        {pane}
      </SignalementPane>
    );
  return pane;
}

/** An item's title, in the pane's header. */
function ItemTitle({ item }: { item: WorkPaneItem }) {
  const { t } = useTranslation();
  switch (item.kind) {
    case "help":
      return item.article.title;
    case "memory":
      return t("coachMemory.title");
    case "signalement":
      return <SignalementPaneTitle start={item.start} />;
    case "section":
    case "result":
    case "form":
      // A company's item: its Entity Logo, large, before the title (ADR-0126, #1266).
      return item.logo ? (
        <EntityName entity={item.logo} size="lg">
          {item.title}
        </EntityName>
      ) : (
        item.title
      );
  }
}

/**
 * What each kind of item shows in the pane, under the title its header gives it (`heading`). A Section or a Result is
 * drawn into it from its page (InWorkPane), through `setSlot`.
 */
function ItemBody({
  item,
  version,
  close,
  heading,
  setSlot,
}: {
  item: WorkPaneItem;
  version: string;
  close: (focusTo?: () => HTMLElement | null) => void;
  heading: RefObject<HTMLHeadingElement | null>;
  setSlot: (slot: HTMLElement | null) => void;
}) {
  switch (item.kind) {
    case "section":
    case "result":
    case "form":
      return <div ref={setSlot} className="work-pane-slot" />;
    case "help":
      return <HelpArticleBody article={item.article} />;
    case "signalement":
      return <SignalementPaneForm version={version} start={item.start} onClose={close} />;
    case "memory":
      return <CoachMemoryView heading={heading} />;
  }
}

/** An Article card's text (ADR-0035): written by the Jobbbox team, never sent to the AI Coach (only its title, when asked next). */
function HelpArticleBody({ article }: { article: HelpArticle }) {
  const { t } = useTranslation();
  return (
    <article className="work-pane-article">
      <p className="help-card-label">{t("coachPanel.help.cardLabel")}</p>
      <HelpArticleText article={article} />
      <WatchVideo article={article} />
      <OpenInHelpCentre article={article} />
    </article>
  );
}

/**
 * « Demander au coach »: on a page that is a conversation, its box starts a question about the article, the article
 * staying open; elsewhere (Mon compte), a new Free conversation with the article as its context.
 */
function AskCoach({ article }: { article: HelpArticle }) {
  const { t } = useTranslation();
  const page = useConversationFirst()?.page;
  const label = (
    <>
      <Icons.coach />
      {t("conversationFirst.askCoach")}
    </>
  );
  if (page)
    return (
      <button className={buttonClass({ size: "sm" })} type="button" onClick={() => page.askAbout({ id: article.id, title: article.title })}>
        {label}
      </button>
    );
  return (
    <Link className={buttonClass({ size: "sm" })} href={askCoachAddress(article.id)}>
      {label}
    </Link>
  );
}

/**
 * An object's Section or Result, at its own address (`href`), shown in the Work Pane under `title` rather than in the page
 * (#603, ADR-0070): the page renders it here, its actions working as they do on the page, and the pane draws it. Opening
 * it takes the focus to its title, unless `takeFocus` is false (a form opened by itself, #775: the focus stays where it
 * is); closing it (✕, Escape) or opening another item in its place goes back to `back`, the
 * object's own address, so the address always says what is shown. Its address left otherwise (the browser's Back, a link
 * elsewhere), the pane closes with it; at another address (a Result of the Section shown, say), it is another item.
 * `stay`: a form at the page's own address (`href` its hash), whose page holds what it shows: closing it leaves the
 * address as it is, so the page is not fetched again from the server and keeps its state (the onboarding's review, #999).
 * `logo`: the company it is about, whose Entity Logo heads its title, large (ADR-0126, #1266).
 * Nothing outside a WorkPaneProvider.
 */
export function InWorkPane(props: { kind: AddressedKind; title: string; logo?: LogoEntity; href: string; back: string; takeFocus?: boolean; stay?: boolean; children: ReactNode }) {
  return <Addressed key={`${props.kind} ${props.href}`} {...props} />;
}

/** InWorkPane, for one address: another address mounts another one, so nothing it remembers carries over to it. */
function Addressed({
  kind,
  title,
  logo,
  href,
  back,
  takeFocus = true,
  stay = false,
  children,
}: {
  kind: AddressedKind;
  title: string;
  logo?: LogoEntity;
  href: string;
  back: string;
  takeFocus?: boolean;
  stay?: boolean;
  children: ReactNode;
}) {
  const control = useContext(WorkPaneContext);
  const slot = useContext(Slot);
  const router = useRouter();
  const open = control?.open;
  const close = control?.close;
  const item = control?.item;
  const mine = item?.kind === kind && item.href === href;
  const shownOnce = useRef(false);
  const shownNow = useRef(false);

  // The logo by its name and domain, so a page drawn again with the same company does not open its item again.
  const logoName = logo?.name;
  const logoDomain = logo?.domain;
  useEffect(() => {
    const entity = logoName === undefined ? undefined : { name: logoName, domain: logoDomain ?? null };
    open?.({ kind, title, href, ...(entity && { logo: entity }) }, { focus: takeFocus });
  }, [open, kind, title, href, takeFocus, logoName, logoDomain]);

  // Closed, or replaced by another item: the address goes back to the object's.
  useEffect(() => {
    shownNow.current = mine;
    if (mine) shownOnce.current = true;
    else if (shownOnce.current) {
      shownOnce.current = false;
      if (!stay) router.push(back, { scroll: false });
    }
  }, [mine, back, router, stay]);

  // Its address left while the pane still shows it: the pane closes, not to stay open and empty.
  useEffect(
    () => () => {
      if (shownNow.current) close?.();
    },
    [close],
  );

  if (!control || !mine || !slot) return null;
  // Drawn in the pane, it is still part of the page: its keys reach the page, not the pane, so it closes on Escape itself.
  return createPortal(
    <div
      className="work-pane-addressed"
      onKeyDown={(event) => {
        if (event.key !== "Escape" || event.defaultPrevented) return;
        event.stopPropagation();
        control.close();
      }}
    >
      {children}
    </div>,
    slot,
  );
}
