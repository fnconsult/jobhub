import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getCurrentCandidate, signInRedirect } from "@/auth/server";
import { CandidateLayout } from "@/components/CandidateLayout";
import { JobSearchesMenuPage, type JobSearchesPane } from "@/components/JobSearchesMenuPage";
import { OfferBoxFilterProvider, OfferBoxTopBarTitle } from "@/components/OfferBox";
import { getServerT } from "@/i18n/server";
import { readOfferBox } from "@/offer-box/server";
import { routes } from "@/routes";
import "./recherches.css";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getServerT();
  return { title: `${t("sidebar.jobSearches")} · ${t("app.name")}` };
}

/** What the address opens in the Work Pane: « profils=1 » the Job Searches by Profile, « offre=… » a Job Offer of the Offer box. */
function paneOf(params: { profils?: string; offre?: string }): JobSearchesPane {
  if (typeof params.offre === "string" && params.offre) return { kind: "offer", jobOfferId: params.offre };
  if (params.profils !== undefined) return { kind: "byProfile" };
  return null;
}

/**
 * The Boîte de réception (ADR-0124, amending ADR-0090 and ADR-0070): the Offer box (« Offres à traiter ») is the page, the
 * menu's conversation following it (see JobSearchesMenuPage); « Recherches par Profil » and an entry's Job Offer open
 * in the Work Pane at their own addresses; `source=` chooses a source chip (`?source=email`). The former « Reçues par
 * email » address, `?recues=1`, leads to the « Email » chip, where those offers are now (#1234). On a phone, the Offer
 * box's header is behind the filter icon of the Top Bar, beside the title (#898); wider, the icon folds it (#1312): its
 * filter and the Candidate's fold are held around the layout, for the Top Bar and the page.
 */
export default async function JobSearchesPage({ searchParams }: { searchParams: Promise<{ profils?: string; recues?: string; offre?: string; source?: string | string[] }> }) {
  const params = await searchParams;
  if (params.recues !== undefined) redirect(routes.offerBoxSource("email"));
  const candidate = await getCurrentCandidate();
  if (!candidate) return signInRedirect();
  const [t, box] = await Promise.all([getServerT(), readOfferBox(candidate.id)]);
  return (
    <OfferBoxFilterProvider candidateId={candidate.id} toHandle={box.toHandle} source={params.source}>
      <CandidateLayout candidateId={candidate.id} title={<OfferBoxTopBarTitle title={t("sidebar.jobSearches")} />}>
        <JobSearchesMenuPage candidateId={candidate.id} pane={paneOf(params)} />
      </CandidateLayout>
    </OfferBoxFilterProvider>
  );
}
