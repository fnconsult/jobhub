import { useSyncExternalStore } from "react";

/**
 * A conversation's draft, what its box holds (#1333, ADR-0138): kept outside React's state so that the box reads it
 * itself, wherever it is drawn. The box at the foot of a full page is lent by the conversation and drawn by the shell
 * (column-foot.tsx) a commit after the conversation's: with the draft in the conversation's state, its TextInput got each
 * keystroke's text a commit late, and React Native wrote the text it had before back to native in between, the
 * keystroke's event count with it (TextInput.js): the keystrokes typed meanwhile were lost, « E2E Depuis la fiche »
 * typed on CI's iPhones becoming « E2E Depuis la fihec » (run 48669239736). The box reading the draft itself
 * (`useDraftText`), each keystroke reaches its TextInput in the commit of the keystroke, as in the conversation.
 */
export type Draft = {
  /** The draft now, for what reads it on an event rather than as it draws (« Envoyer », ⌘↩). */
  get: () => string;
  /** The draft changed: typed, sent (emptied), or given by the app (« Non, demander au coach », a link kept). */
  set: (next: string | ((current: string) => string)) => void;
  subscribe: (watcher: () => void) => () => void;
};

export function createDraft(initial = ""): Draft {
  let text = initial;
  const watchers = new Set<() => void>();
  return {
    get: () => text,
    set(next) {
      const changed = typeof next === "function" ? next(text) : next;
      if (changed === text) return;
      text = changed;
      watchers.forEach((watcher) => watcher());
    },
    subscribe(watcher) {
      watchers.add(watcher);
      return () => void watchers.delete(watcher);
    },
  };
}

/** The draft's text, drawn again as it changes. */
export function useDraftText(draft: Draft): string {
  return useSyncExternalStore(draft.subscribe, draft.get, draft.get);
}
