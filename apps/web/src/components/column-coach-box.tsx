"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useCoachMotion } from "@/components/coach-motion";

/**
 * On a phone, the coach box at the foot of a column over the conversation (#1331, ADR-0138): the side panel, or the Work
 * Pane when closing it shows the conversation. The column offers its foot (`ColumnCoachBoxPlace`); the conversation of an
 * object draws its own box there (`CoachBoxInColumn`), the same box, with its one draft, so it is never drawn twice.
 * Whatever it sends closes the column toward the coach; its grab handle, swiped up, does so without sending.
 */

/** Where a column holds the box: its foot, and how it closes toward the coach, the focus then going to `focusTo`'s element. */
export type ColumnFoot = { element: HTMLElement; close: (focusTo?: () => HTMLElement | null) => void };

type Places = { foot: ColumnFoot | null; offer: (foot: ColumnFoot) => () => void };
const Places = createContext<Places | null>(null);

/** Shares the foot a column offers with the conversation under it: around both, in the Candidate's layout. */
export function ColumnCoachBoxProvider({ children }: { children: ReactNode }) {
  const [foot, setFoot] = useState<ColumnFoot | null>(null);
  const offer = useCallback((offered: ColumnFoot) => {
    setFoot(offered);
    return () => setFoot((shown) => (shown === offered ? null : shown));
  }, []);
  const places = useMemo(() => ({ foot, offer }), [foot, offer]);
  return <Places.Provider value={places}>{children}</Places.Provider>;
}

/**
 * A column's foot, offered to the conversation's box while the column is over it and closing it shows it (« Vers le
 * coach »): `close` does what that button does. Empty, and not drawn, on a page whose conversation keeps its box.
 */
export function ColumnCoachBoxPlace({ close }: { close: (focusTo?: () => HTMLElement | null) => void }) {
  const offer = useContext(Places)?.offer;
  const [element, setElement] = useState<HTMLElement | null>(null);
  // The column's close changes as it draws again: the foot offered stays the same, always closing as it does now.
  const closing = useRef(close);
  useEffect(() => {
    closing.current = close;
  });
  useEffect(() => {
    if (!offer || !element) return;
    return offer({ element, close: (focusTo) => closing.current(focusTo) });
  }, [offer, element]);
  return <div ref={setElement} className="column-coach-box" />;
}

/**
 * The column's foot the conversation's box goes to: null where it stays in the conversation (`wanted` false: not an
 * object's conversation, or one that takes no message), with no column over it, and while the conversation rises or falls,
 * the box moving with it.
 */
export function useColumnFoot(wanted: boolean): ColumnFoot | null {
  const foot = useContext(Places)?.foot ?? null;
  const motion = useCoachMotion();
  return wanted && motion === null ? foot : null;
}

/** How far up the handle must be swiped to show the conversation, in CSS pixels. */
const SWIPE_UP_PX = 32;

/**
 * The conversation's box (`children`) drawn at the column's `foot`, under its grab handle, still part of the conversation:
 * its keys reach the conversation, not the column, so Escape closes the column here, as « Vers le coach » does.
 */
export function CoachBoxInColumn({ foot, children }: { foot: ColumnFoot; children: ReactNode }) {
  return createPortal(
    <div
      className="column-coach-box-content"
      onKeyDown={(event: KeyboardEvent<HTMLDivElement>) => {
        // Escape in the help's suggestions brings the focus back to the box (#342), not away from the column.
        if (event.key !== "Escape" || event.defaultPrevented || (event.target instanceof Element && event.target.closest("[data-help]"))) return;
        event.stopPropagation();
        foot.close();
      }}
    >
      <GrabHandle onSwipeUp={() => foot.close()} />
      {children}
    </div>,
    foot.element,
  );
}

/**
 * The grab handle above the box: swiped up, it shows the conversation, as « Vers le coach » does, which stays the way
 * everyone can (so the handle is hidden from assistive technologies). Nothing on a swipe down (ADR-0138).
 */
function GrabHandle({ onSwipeUp }: { onSwipeUp: () => void }) {
  const from = useRef<number | null>(null);
  return (
    <div
      className="coach-box-handle"
      aria-hidden="true"
      onPointerDown={(event: PointerEvent<HTMLDivElement>) => {
        from.current = event.clientY;
        event.currentTarget.setPointerCapture?.(event.pointerId);
      }}
      onPointerUp={(event: PointerEvent<HTMLDivElement>) => {
        const start = from.current;
        from.current = null;
        if (start !== null && start - event.clientY >= SWIPE_UP_PX) onSwipeUp();
      }}
      onPointerCancel={() => {
        from.current = null;
      }}
    />
  );
}
