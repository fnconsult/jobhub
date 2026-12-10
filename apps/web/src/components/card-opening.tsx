"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useLayoutEffect, useState, type ComponentProps, type MouseEvent } from "react";

/**
 * On a phone, a card opens on its Fiche (#1332, ADR-0138): a card of « Mes candidatures », or an entry of the Boîte de
 * réception, opens its object on what it is rather than on its conversation, the list's coach box leaving by the bottom as
 * it goes. Other ways to the object (the Sidebar, a link in a reply, a notification, the address typed or reloaded) still
 * open on the conversation.
 *
 * The signal is a navigation state, not an address: the card's link remembers, in this page's memory, the address it
 * opens; the page there reads it once as it is drawn (`useOpenedFromCard`), then forgets it. A reload starts afresh with
 * nothing remembered, back and forward draw the page again after it was forgotten, and a link opened in a new tab (a key
 * held, a middle click) is left to the browser: each opens on the conversation, and the address never shows a parameter.
 */

/** Wide enough for the side panel beside the conversation: there it opens on the Fiche anyway (ADR-0070). */
const WIDE = "(width >= 64rem)";
/** The keyframes app.css plays as the list's box leaves (and under reduced motion): only their end lets the card open. */
const KEYFRAMES: readonly string[] = ["card-box-leave", "card-box-fade-out"];
/** Long enough for the box's 200 ms and a late frame, counted from the first frame: when no `animationend` comes. */
const SETTLE_MS = 400;
/** Long enough for the opened page to come: the box is back if it never does (the navigation failed). */
const GIVE_UP_MS = 5000;
/** <html data-card-opening>: while it says « leaving », app.css takes the list's box out by the bottom and keeps it out. */
const LEAVING = "leaving";

/** The address a card's link opened, until the page there reads it. */
let opened: string | null = null;
/** The box's last leave: what a late give-up must not undo. */
let leaves = 0;

const wideScreen = () => typeof window.matchMedia !== "function" || window.matchMedia(WIDE).matches;
const pathOf = (href: string) => new URL(href, window.location.href).pathname;

/** The list's coach box, at the page's foot, which leaves as its card opens; none from inside a column (the side panel). */
function listBox(link: HTMLElement): HTMLElement | null {
  if (link.closest(".fiche, .work-pane")) return null;
  return document.querySelector<HTMLElement>(".workspace > .page .page-conversation-foot");
}

/** Takes the list's `box` out by the bottom, then `navigate`s; the box stays out until the page opened is drawn. */
function leaveThen(box: HTMLElement, navigate: () => void) {
  const root = document.documentElement;
  const leave = ++leaves;
  root.dataset.cardOpening = LEAVING;
  let done = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const finish = () => {
    if (done) return;
    done = true;
    cancelAnimationFrame(frame);
    clearTimeout(timer);
    box.removeEventListener("animationend", ended);
    navigate();
    setTimeout(() => {
      if (leave === leaves) delete root.dataset.cardOpening;
    }, GIVE_UP_MS);
  };
  const ended = (event: AnimationEvent) => {
    if (KEYFRAMES.includes(event.animationName)) finish();
  };
  box.addEventListener("animationend", ended);
  const frame = requestAnimationFrame(() => {
    timer = setTimeout(finish, SETTLE_MS);
  });
}

/**
 * A card's link (#1332): Next's Link wherever the screen is 64rem or wider, or the click asks for a new tab. On a phone, a
 * plain tap remembers that the page opened comes from a card, and, where the list's coach box is in view, holds the
 * navigation while the box leaves by the bottom (200 ms; a 120 ms fade under reduced motion), then opens it.
 */
export function CardLink({ href, onClick, ...props }: Omit<ComponentProps<typeof Link>, "href"> & { href: string }) {
  const router = useRouter();
  const pathname = usePathname();
  const open = (event: MouseEvent<HTMLAnchorElement>) => {
    onClick?.(event);
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    if (wideScreen()) return;
    const to = pathOf(href);
    // Another page: the same one (an offer opened in its Work Pane, `?offre=`) is not drawn anew, and has no Fiche first.
    if (to !== pathname) opened = to;
    const box = listBox(event.currentTarget);
    if (!box) return;
    event.preventDefault();
    router.prefetch(href);
    leaveThen(box, () => router.push(href));
  };
  return <Link href={href} onClick={open} {...props} />;
}

/**
 * Whether this page was opened from a card's link (#1332), read once as it is drawn, then forgotten: drawn again (back,
 * forward, a reload), it was not. Also brings the list's box back once what the card opened is drawn: another page, or
 * the same page's Work Pane on another item (`workPaneItem`, an entry's Job Offer at `?offre=`), over the box.
 */
export function useOpenedFromCard(workPaneItem: unknown): boolean {
  const pathname = usePathname();
  const [fromCard] = useState(() => opened !== null && opened === pathname);
  useEffect(() => {
    opened = null;
  }, []);
  // Before what was opened is painted: the box under it is the conversation's, and stays.
  useLayoutEffect(() => {
    delete document.documentElement.dataset.cardOpening;
  }, [pathname, workPaneItem]);
  return fromCard;
}
