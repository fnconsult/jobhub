"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

/** How often the dossier's state is asked while it is built, and for how long at most (a build holds its company 10 minutes). */
const EVERY_MS = 3_000;
const AT_MOST_MS = 10 * 60_000;

/** Whether the dossier read `answer` is done being built: no longer `building`, and newer than the one shown (`since`). */
function done(answer: unknown, since: string | null): boolean {
  const read = answer as { status?: string; dossier?: { builtAt?: string } } | null;
  if (!read?.status || read.status === "building") return false;
  if (read.status === "built" && since !== null) return read.dossier?.builtAt !== since;
  return true;
}

/**
 * « Recherche en cours » on a Company Dossier being built (for another Candidate, say; ADR-0122): it asks the dossier's
 * state (`url`, its GET) every few seconds and, once built, refreshes the page to show it, with no reload (#1221 review).
 * `since`: when the dossier shown was built, for an outdated one built again; null when none is shown. It stops asking
 * once gone from the page.
 */
export function DossierBuildingNotice({ url, since, text }: { url: string; since: string | null; text: string }) {
  const router = useRouter();
  useEffect(() => {
    const controller = new AbortController();
    const started = Date.now();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const ask = async () => {
      try {
        const response = await fetch(url, { signal: controller.signal, headers: { accept: "application/json" } });
        if (response.ok && done(await response.json(), since)) {
          router.refresh();
          return;
        }
      } catch {
        if (controller.signal.aborted) return;
      }
      if (!controller.signal.aborted && Date.now() - started < AT_MOST_MS) timer = setTimeout(ask, EVERY_MS);
    };
    timer = setTimeout(ask, EVERY_MS);
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [url, since, router]);
  return (
    <p className="notice" role="status">
      {text}
    </p>
  );
}
