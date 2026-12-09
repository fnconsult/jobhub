"use client";

import { useCallback, useSyncExternalStore } from "react";

/**
 * Whether a filter header (FilterHeader: the Boîte de réception's, #1312, Mes candidatures', #1314) is folded behind the
 * Top Bar's filter icon on a computer or an iPad: folded, only its first line is left (the heading, the counts, the
 * progress bar), its chips hidden. Null while it is not known (the server's HTML, and hydration): FilterHeader.css then
 * folds it by the screen's width, as the default does. A phone's header is behind the icon at all times (#898), whatever
 * this says.
 */
export type HeaderFold = "folded" | "unfolded" | null;

/** Below this width, an iPad held upright, the header is folded until the Candidate unfolds it; FilterHeader.css has the same. */
const FOLDED_BY_DEFAULT = "(width < 64rem)";
/**
 * Each page's header, each Candidate's choice on this device (a per-browser convenience, like the hidden Sidebar): the
 * Boîte de réception's, `jobbbox.offerBoxHeader.<candidateId>` (#1312), Mes candidatures', `jobbbox.applicationsHeader.<candidateId>` (#1314).
 */
export const HEADER_FOLD_KEYS = {
  offerBox: (candidateId: string) => `jobbbox.offerBoxHeader.${candidateId}`,
  applications: (candidateId: string) => `jobbbox.applicationsHeader.${candidateId}`,
} as const;

const listeners = new Set<() => void>();
/** The choices made while this browser's storage is out of reach: they hold until the page is left. */
const inMemory = new Map<string, "folded" | "unfolded">();

function stored(key: string): "folded" | "unfolded" | null {
  if (inMemory.has(key)) return inMemory.get(key)!;
  try {
    const value = window.localStorage.getItem(key);
    return value === "folded" || value === "unfolded" ? value : null;
  } catch {
    return null;
  }
}

function store(key: string, fold: "folded" | "unfolded") {
  try {
    window.localStorage.setItem(key, fold);
    inMemory.delete(key);
  } catch {
    inMemory.set(key, fold);
  }
  for (const listener of listeners) listener();
}

const foldedByDefault = () => typeof window.matchMedia === "function" && window.matchMedia(FOLDED_BY_DEFAULT).matches;

function subscribe(listener: () => void) {
  listeners.add(listener);
  // Chosen in another tab of this browser, or the screen turned (the default): this one follows.
  window.addEventListener("storage", listener);
  const query = typeof window.matchMedia === "function" ? window.matchMedia(FOLDED_BY_DEFAULT) : null;
  query?.addEventListener?.("change", listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", listener);
    query?.removeEventListener?.("change", listener);
  };
}

const unknownOnServer = () => null;

/**
 * A header's fold on this device, kept under `key` (HEADER_FOLD_KEYS), and the way to toggle it (the filter icon, on a
 * computer or an iPad): the Candidate's last choice, else folded on an iPad held upright, unfolded wider.
 */
export function useHeaderFold(key: string): { fold: HeaderFold; toggle: () => void } {
  const fold = useSyncExternalStore<HeaderFold>(subscribe, () => stored(key) ?? (foldedByDefault() ? "folded" : "unfolded"), unknownOnServer);
  const toggle = useCallback(() => {
    const now = stored(key) ?? (foldedByDefault() ? "folded" : "unfolded");
    store(key, now === "folded" ? "unfolded" : "folded");
  }, [key]);
  return { fold, toggle };
}

/** The Boîte de réception's header fold on this device, for the Candidate signed in (#1312). */
export const useOfferBoxHeaderFold = (candidateId: string) => useHeaderFold(HEADER_FOLD_KEYS.offerBox(candidateId));
