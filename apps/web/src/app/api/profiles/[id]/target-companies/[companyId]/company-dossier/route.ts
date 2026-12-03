import type { CompanyDossierResponse } from "@jobhub/shared/reads";
import { NextResponse } from "next/server";
import { getCurrentCandidate, isFromTrustedOrigin } from "@/auth/server";
import { companyDossierOutcome, companyDossierRead } from "@/company-dossiers/http";
import { getCompanyDossiers } from "@/company-dossiers/server";
import { actionResponse } from "@/ndjson";
import { getTargetCompanies } from "@/target-companies/server";

/**
 * The Company Dossier of one of a Profile's Target Companies, as last built: what its « Recherche en cours » asks until
 * it is built (#1221 review). 200 CompanyDossierResponse · 401 · 404
 */
export async function GET(_request: Request, { params }: RouteContext<"/api/profiles/[id]/target-companies/[companyId]/company-dossier">) {
  const candidate = await getCurrentCandidate();
  if (!candidate) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const { id, companyId } = await params;
  const company = await getTargetCompanies().find(candidate.id, id, companyId);
  if (!company) return NextResponse.json({ error: "not_found" }, { status: 404 });
  return NextResponse.json<CompanyDossierResponse>(companyDossierRead(await getCompanyDossiers().ofCompany(company)));
}

/**
 * Builds (again) the Company Dossier of one of a Profile's Target Companies (#1157): the company's own, shared by every
 * Candidate (ADR-0122, #1218), never an Application's: no Spontaneous Application is prepared or opened. Read as it is
 * while fresh; `building` while another build of it runs. What the Profile's « Dossier entreprise » and the AI Coach's
 * card « Mettre à jour » run on the Candidate's click (ADR-0119).
 * 200 CompanyDossierState · 400 { errors } (not a company) · 401 · 403 · 404 · 499 { error: "stopped", state } · 503 { error: "unavailable", reason? }
 *
 * Live, with `Accept: application/x-ndjson`, as /api/applications/[id]/company-dossier: aborting the request is the Stop.
 */
export async function POST(request: Request, { params }: RouteContext<"/api/profiles/[id]/target-companies/[companyId]/company-dossier">) {
  if (!isFromTrustedOrigin(request)) return NextResponse.json({ error: "forbidden" }, { status: 403 });
  const candidate = await getCurrentCandidate();
  if (!candidate) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const { id, companyId } = await params;
  const company = await getTargetCompanies().find(candidate.id, id, companyId);
  if (!company) return NextResponse.json({ error: "not_found" }, { status: 404 });
  return actionResponse(request, async (live) => companyDossierOutcome(await getCompanyDossiers().buildForCompany(candidate.id, company, live)));
}
