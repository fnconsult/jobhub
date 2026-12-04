"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/design/Button";
import { Drawer } from "@/design/Drawer";
import { INDUSTRY_FIELDS } from "./industry-choices";
import { IndustryInput, useIndustryReference, type IndustryValue } from "./IndustryInputs";

/** The Profile's latest search, as its route answers it (dates as ISO strings). */
export interface TargetCompanySearchView {
  status: "running" | "done" | "failed";
  added: number | null;
  requestedAt: string;
  finishedAt: string | null;
}

/** What the Candidate is told of their search. */
type Said = { kind: "running" } | { kind: "added"; count: number } | { kind: "tooSoon" } | { kind: "failed" } | { kind: "conflict" } | null;

/** The criteria Drawer's form, its submit button in the Drawer's footer. */
const CRITERIA_FORM = "target-companies-criteria";

const hasIndustries = (value: IndustryValue) => value.sectors.length + value.subsectors.length + value.domains.length > 0;

/**
 * « Rechercher des entreprises » (#1214): the worker searches La Bonne Boite and the company register by the Profile's
 * Sectors, Subsectors, Domains and places, and adds up to 20 new Target Companies. With none of the three, the click
 * opens a Drawer asking for them (the Search Criteria's own inputs): saved into the Search Criteria from the version
 * the page holds (`criteriaVersion`), then the search starts. While it runs, « Recherche en cours… », asked again every
 * `pollMs`; then how many companies it added, and the list is read again. A search running when the page opens is
 * followed the same way.
 */
export function TargetCompanySearch({
  profileId,
  industries,
  criteriaVersion,
  latest,
  pollMs = 2000,
}: {
  profileId: string;
  industries: IndustryValue;
  criteriaVersion: string;
  latest: TargetCompanySearchView | null;
  pollMs?: number;
}) {
  const { t } = useTranslation();
  const router = useRouter();
  const reference = useIndustryReference();
  const [said, setSaid] = useState<Said>(latest?.status === "running" ? { kind: "running" } : null);
  const [sending, setSending] = useState(false);
  const [asking, setAsking] = useState(false);
  const [chosen, setChosen] = useState<IndustryValue>(industries);
  const [required, setRequired] = useState(false);
  const following = useRef(false);
  const url = `/api/profiles/${encodeURIComponent(profileId)}/target-companies/search`;
  const running = said?.kind === "running";

  /** Asks where the search stands until it is no longer running; then says its outcome and reads the list again. */
  async function follow() {
    if (following.current) return;
    following.current = true;
    try {
      for (;;) {
        await new Promise((resolve) => setTimeout(resolve, pollMs));
        const response = await fetch(url).catch(() => null);
        const search: TargetCompanySearchView | null | undefined = response?.ok ? (await response.json().catch(() => ({}))).search : undefined;
        if (search === undefined || search?.status === "running") continue;
        if (search?.status === "done") {
          setSaid({ kind: "added", count: search.added ?? 0 });
          router.refresh();
        } else setSaid({ kind: "failed" });
        return;
      }
    } finally {
      following.current = false;
    }
  }

  useEffect(() => {
    if (latest?.status === "running") void follow();
    // Once, for a search running when the page opened.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function start(body: object): Promise<boolean> {
    setSending(true);
    setSaid(null);
    try {
      const response = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
      const answer = await response.json().catch(() => ({}));
      if (response.ok || answer.error === "running") {
        setSaid({ kind: "running" });
        void follow();
        return true;
      }
      if (answer.error === "criteria_required") {
        setAsking(true);
        return false;
      }
      setSaid(answer.error === "too_soon" ? { kind: "tooSoon" } : answer.error === "conflict" ? { kind: "conflict" } : { kind: "failed" });
      return answer.error === "too_soon" || answer.error === "conflict";
    } catch {
      setSaid({ kind: "failed" });
      return false;
    } finally {
      setSending(false);
    }
  }

  async function saveAndSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!hasIndustries(chosen)) return setRequired(true);
    setRequired(false);
    if (await start({ industries: chosen, basedOn: criteriaVersion })) setAsking(false);
  }

  function click() {
    if (!hasIndustries(industries)) {
      setSaid(null);
      setAsking(true);
      return;
    }
    void start({});
  }

  const message =
    said?.kind === "running"
      ? t("targetCompanies.search.running")
      : said?.kind === "added"
        ? said.count === 0
          ? t("targetCompanies.search.none")
          : t("targetCompanies.search.added", { count: said.count })
        : "";
  const alert =
    said?.kind === "tooSoon" ? t("targetCompanies.search.tooSoon") : said?.kind === "conflict" ? t("targetCompanies.search.conflict") : said?.kind === "failed" ? t("targetCompanies.search.failed") : null;

  return (
    <div className="stack target-company-search" role="group" aria-labelledby="target-companies-search">
      <h3 id="target-companies-search">{t("targetCompanies.search.title")}</h3>
      <p className="hint" id="target-companies-search-hint">
        {t("targetCompanies.search.hint")}
      </p>
      <div>
        <button className="button" type="button" disabled={running || sending} aria-describedby="target-companies-search-hint" onClick={click}>
          {running ? t("targetCompanies.search.running") : t("targetCompanies.search.button")}
        </button>
      </div>
      {/* A live region of its own: the Section's « status » tells what was added or set aside by hand. */}
      <p aria-live="polite" aria-atomic="true" id="target-companies-search-said" className={message ? "hint" : "visually-hidden"}>
        {message}
      </p>
      {alert ? (
        <p className="notice notice-failed" role="alert">
          {alert}
        </p>
      ) : null}

      <Drawer
        open={asking}
        onOpenChange={setAsking}
        title={t("targetCompanies.search.criteriaTitle")}
        footer={
          <Button variant="primary" type="submit" form={CRITERIA_FORM} disabled={sending}>
            {t("targetCompanies.search.criteriaSubmit")}
          </Button>
        }
      >
        <form id={CRITERIA_FORM} className="stack" onSubmit={saveAndSearch} noValidate>
          <p className="hint">{t("targetCompanies.search.criteriaIntro")}</p>
          {INDUSTRY_FIELDS.map((field) => (
            <IndustryInput key={field} field={field} value={chosen} reference={reference} onChange={setChosen} />
          ))}
          {required ? (
            <p className="field-error" role="alert">
              {t("targetCompanies.search.criteriaRequired")}
            </p>
          ) : null}
          {alert && asking ? (
            <p className="notice notice-failed" role="alert">
              {alert}
            </p>
          ) : null}
        </form>
      </Drawer>
    </div>
  );
}
