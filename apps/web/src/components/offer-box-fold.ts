"use client";

import { useCallback, useSyncExternalStore } from "react";

/**
 * Whether the Boîte de réception's header is folded behind the Top Bar's filter icon on a computer or an iPad (#1312):
 * folded, only its first line is left (the heading, the counts, the progress bar), the source chips hidden. Null while it
 * is not known (the server's HTML, and hydration): OfferBox.css then folds it by the screen's width, as the default does.
 * A phone's header is behind the icon at all times (#898), whatever this says.
 */
export type HeaderFold = "folded" | "unfolded" | null;

/** Below this width, an iPad held upright, the header is folded until the Candidate unfolds it; OfferBox.css has the same. */
const FOLDED_BY_DEFAULT = "(width < 64rem)";
/** Each Candidate's choice on this device (a per-browser convenience, like the hidden Sidebar). */
const storageKey = (candidateId: string) => `jobbbox.offerBoxHeader.${candidateId}`;

const listeners = new Set<() => void>();
/** The choices made while this browser's storage is out of reach: they hold until the page is left. */
const inMemory = new Map<string, "folded" | "unfolded">();

function stored(candidateId: string): "folded" | "unfolded" | null {
  if (inMemory.has(candidateId)) return inMemory.get(candidateId)!;
  try {
    const value = window.localStorage.getItem(storageKey(candidateId));
    return value === "folded" || value === "unfolded" ? value : null;
  } catch {
    return null;
  }
}

function store(candidateId: string, fold: "folded" | "unfolded") {
  try {
    window.localStorage.setItem(storageKey(candidateId), fold);
    inMemory.delete(candidateId);
  } catch {
    inMemory.set(candidateId, fold);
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
 * The Candidate's header fold on this device, and the way to toggle it (the filter icon, on a computer or an iPad):
 * their last choice, else folded on an iPad held upright, unfolded wider.
 */
export function useOfferBoxHeaderFold(candidateId: string): { fold: HeaderFold; toggle: () => void } {
  const fold = useSyncExternalStore<HeaderFold>(subscribe, () => stored(candidateId) ?? (foldedByDefault() ? "folded" : "unfolded"), unknownOnServer);
  const toggle = useCallback(() => {
    const now = stored(candidateId) ?? (foldedByDefault() ? "folded" : "unfolded");
    store(candidateId, now === "folded" ? "unfolded" : "folded");
  }, [candidateId]);
  return { fold, toggle };
}
