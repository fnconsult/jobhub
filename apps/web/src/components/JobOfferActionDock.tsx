"use client";

import Link from "next/link";
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { SaveSearchResultButton, useSaveSearchResult } from "@/components/JobSearchControls";
import { buttonClass } from "@/design/button-class";

/** Which of its two places shows the action, and whether the keyboard focus goes with it. */
type Where = { docked: boolean; carryFocus: boolean };

/** The first control in `element`, to take the focus the action had in its other place. */
function firstControl(element: HTMLElement | null): HTMLElement | null {
  return element?.querySelector<HTMLElement>("a[href], button:not([disabled])") ?? null;
}

/** How far below what scrolls its place still counts as in sight: beyond any page's length. */
const BELOW_THE_SCREEN = "0px 0px 1000000px 0px";

/**
 * Whether the action's place has scrolled away upwards (#1381): out of sight, its bottom above the top of what scrolls.
 * Out of sight below the screen, not yet reached, it is not: nothing is docked then, the action waits in its place.
 */
function passedAbove(entry: Pick<IntersectionObserverEntry, "isIntersecting" | "boundingClientRect" | "rootBounds">): boolean {
  return !entry.isIntersecting && entry.boundingClientRect.bottom <= (entry.rootBounds?.top ?? 0);
}

/**
 * The action on a Job Offer in JobOfferInPane, « Enregistrer en candidature » or, once saved, « Voir la candidature »,
 * within reach while its text is read (#1377): in its place under the Match Score, then, once that place has scrolled
 * out of sight upwards (never while it is still below the screen, #1381), docked across the whole width at the bottom of
 * what scrolls (the Work Pane's body, or the window) as far as the end of the Job Offer's text, after which it rests
 * under it, covering none of it. One action at a time, for screen readers and the keyboard: while it is docked its place
 * stays empty, at its height so nothing below moves, and the focus it held goes with it. Saving keeps « Enregistrement… »
 * and the error from one place to the other (useSaveSearchResult).
 * `children` is what scrolls under it: the Job Offer's text.
 */
export function JobOfferActionDock({ jobOfferId, profileId, applicationHref, children }: { jobOfferId: string; profileId: string; applicationHref: string | null; children: ReactNode }) {
  const { t } = useTranslation();
  const saving = useSaveSearchResult(jobOfferId, profileId);
  const place = useRef<HTMLDivElement>(null);
  const dock = useRef<HTMLDivElement>(null);
  const [where, setWhere] = useState<Where>({ docked: false, carryFocus: false });
  const [height, setHeight] = useState<number>();

  useEffect(() => {
    const element = place.current;
    if (!element || typeof IntersectionObserver === "undefined") return;
    // What scrolls: the Work Pane's body, beside the conversation or over it on a phone; otherwise the window.
    const root = element.closest<HTMLElement>(".work-pane-body");
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry) return;
        const docked = passedAbove(entry);
        if (docked) setHeight(element.offsetHeight);
        setWhere((now) => {
          if (now.docked === docked) return now;
          const from = now.docked ? dock.current : element;
          return { docked, carryFocus: from?.contains(document.activeElement) ?? false };
        });
      },
      // What scrolls, stretched far downwards: its place below the screen still counts as in sight, so the observer
      // also speaks when that place goes from above the screen to below it in one jump (back to the top at once).
      { root, rootMargin: BELOW_THE_SCREEN },
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  // The focus follows the action to its other place, without scrolling to it (which would move it back).
  useLayoutEffect(() => {
    if (!where.carryFocus) return;
    firstControl(where.docked ? dock.current : place.current)?.focus({ preventScroll: true });
  }, [where]);

  const action = applicationHref ? (
    <Link className={buttonClass({ size: "sm" })} href={applicationHref}>
      {t("jobSearch.seeApplication")}
    </Link>
  ) : (
    <SaveSearchResultButton jobOfferId={jobOfferId} profileId={profileId} saving={saving} />
  );

  return (
    <>
      <div ref={place} className="btn-row job-offer-action" style={where.docked ? { minHeight: height } : undefined}>
        {where.docked ? null : action}
      </div>
      {children}
      {where.docked ? (
        <div ref={dock} className="btn-row job-offer-action job-offer-action--docked">
          {action}
        </div>
      ) : null}
    </>
  );
}
