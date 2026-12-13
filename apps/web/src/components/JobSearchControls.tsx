"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type { UpgradePrompt as Prompt } from "@/billing/upgrade-prompt";
import { UpgradePrompt } from "@/components/UpgradePrompt";
import { buttonClass, type ButtonSize, type ButtonVariant } from "@/design/button-class";
import { routes } from "@/routes";

async function post(url: string, body: object): Promise<{ status: number; result: Record<string, unknown> }> {
  try {
    const response = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    return { status: response.status, result: await response.json().catch(() => ({})) };
  } catch {
    return { status: 0, result: {} };
  }
}

type StartProblem = { prompt: Prompt } | { error: "archived" | "generic" };

/**
 * Asks the AI Coach to search for Job Offers for a Profile, then opens the
 * Job Search's page. When the Plan Quota is used up, shows the Upgrade Prompt.
 * `icon` is decoration beside the label (see icons.tsx); `variant` and `size` the Design System button it is drawn as
 * (primary unless told; small for a menu's suggestion, #606).
 */
export function StartJobSearchButton({
  profileId,
  label,
  variant = "primary",
  size = "md",
  icon,
}: {
  profileId: string;
  label?: string;
  variant?: ButtonVariant;
  size?: ButtonSize;
  icon?: ReactNode;
}) {
  const { t } = useTranslation();
  const router = useRouter();
  const [working, setWorking] = useState(false);
  const [problem, setProblem] = useState<StartProblem | null>(null);

  async function start() {
    setWorking(true);
    setProblem(null);
    const { status, result } = await post("/api/job-searches", { profileId });
    if (status === 201 && typeof result.id === "string") {
      router.push(routes.jobSearch(result.id));
      return;
    }
    setWorking(false);
    if (status === 402 && typeof result.prompt === "object" && result.prompt !== null) setProblem({ prompt: result.prompt as Prompt });
    else setProblem({ error: result.error === "archived" ? "archived" : "generic" });
  }

  return (
    <div className="stack">
      <button className={buttonClass({ variant, size })} type="button" onClick={start} disabled={working}>
        {icon}
        {working ? t("jobSearch.starting") : (label ?? t("jobSearch.start"))}
      </button>
      {problem && "prompt" in problem ? <UpgradePrompt prompt={problem.prompt} /> : null}
      {problem && "error" in problem ? (
        <p className="field-error" role="alert">
          {t(`jobSearch.errors.${problem.error}`)}
        </p>
      ) : null}
    </div>
  );
}

/** Saving one Job Offer a Job Search found as an Application with a Profile: whether it is under way, whether it failed. */
export type SaveSearchResult = { working: boolean; failed: boolean; save: () => Promise<void> };

/**
 * Saving one Job Offer a Job Search found as an Application, with the Job Search's Profile, apart from its button: what
 * shows that button in two places, one at a time, keeps « Enregistrement… » and the error from one to the other (#1377).
 */
export function useSaveSearchResult(jobOfferId: string, profileId: string): SaveSearchResult {
  const router = useRouter();
  const [working, setWorking] = useState(false);
  const [failed, setFailed] = useState(false);

  async function save() {
    setWorking(true);
    setFailed(false);
    const { status } = await post("/api/applications", { jobOfferId, profileId });
    if (status === 200 || status === 201) {
      // The page then shows the link to the Application instead of this button.
      router.refresh();
      return;
    }
    setWorking(false);
    setFailed(true);
  }

  return { working, failed, save };
}

/**
 * Saves one Job Offer a Job Search found as an Application, with the Job Search's Profile, in one click. `saving`, when
 * given, is the saving it shows (useSaveSearchResult), held by its parent; otherwise it holds its own.
 */
export function SaveSearchResultButton({ jobOfferId, profileId, describedBy, saving }: { jobOfferId: string; profileId: string; describedBy?: string; saving?: SaveSearchResult }) {
  const { t } = useTranslation();
  const own = useSaveSearchResult(jobOfferId, profileId);
  const { working, failed, save } = saving ?? own;

  return (
    <>
      <button className={buttonClass({ variant: "primary", size: "sm" })} type="button" onClick={save} disabled={working} aria-describedby={describedBy}>
        {working ? t("jobSearch.saving") : t("jobSearch.save")}
      </button>
      {failed ? (
        <p className="field-error" role="alert">
          {t("jobSearch.saveError")}
        </p>
      ) : null}
    </>
  );
}

/**
 * Stops the Candidate's Job Search still searching (#331): the worker stops it between two steps and keeps the Job
 * Offers found until then; the page, refreshing itself, then shows it stopped.
 */
export function StopJobSearchButton({ jobSearchId }: { jobSearchId: string }) {
  const { t } = useTranslation();
  const router = useRouter();
  const [stopping, setStopping] = useState(false);
  const [failed, setFailed] = useState(false);

  async function stop() {
    setStopping(true);
    setFailed(false);
    const { status } = await post(`/api/job-searches/${encodeURIComponent(jobSearchId)}/stop`, {});
    // 409: it ended meanwhile; the page shows how.
    if (status === 202 || status === 409) {
      router.refresh();
      return;
    }
    setStopping(false);
    setFailed(true);
  }

  return (
    <div className="stack">
      <button className={buttonClass()} type="button" onClick={stop} disabled={stopping}>
        {stopping ? t("jobSearch.stopping") : t("jobSearch.stop")}
      </button>
      {failed ? (
        <p className="field-error" role="alert">
          {t("jobSearch.stopError")}
        </p>
      ) : null}
    </div>
  );
}

/** While the AI Coach is still searching, reloads the page's data every few seconds. Renders nothing. */
export function RefreshWhileSearching({ everyMs = 3000 }: { everyMs?: number }) {
  const router = useRouter();
  useEffect(() => {
    const timer = setInterval(() => router.refresh(), everyMs);
    return () => clearInterval(timer);
  }, [router, everyMs]);
  return null;
}
