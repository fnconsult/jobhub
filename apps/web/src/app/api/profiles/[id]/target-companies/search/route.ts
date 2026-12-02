import { NextResponse } from "next/server";
import { getCurrentCandidate, isFromTrustedOrigin } from "@/auth/server";
import { searchInputOf, startedSearchOutcome } from "@/target-companies/http";
import { getTargetCompanySearches } from "@/target-companies/server";

/**
 * Where the Candidate's latest search for Target Companies on one of their Profiles stands (#1214), for the page polling it.
 * 200 { search: { status: "running" | "done" | "failed", added, requestedAt, finishedAt } | null } · 401
 */
export async function GET(_request: Request, { params }: RouteContext<"/api/profiles/[id]/target-companies/search">) {
  const candidate = await getCurrentCandidate();
  if (!candidate) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  return NextResponse.json({ search: await getTargetCompanySearches().latest(candidate.id, (await params).id) });
}

/**
 * « Rechercher des entreprises » (#1214): the worker searches La Bonne Boite and the company register for the Profile's
 * Sectors, Subsectors, Domains and places, and adds up to 20 new Target Companies. No Plan Quota: one search an hour.
 * Body (optional): { industries: { sectors, subsectors, domains }, basedOn }, saved into its Search Criteria first, from
 * the version the Candidate saw. 202 { search } · 400 { errors } · 401 · 403 · 404 ·
 * 409 { error: "criteria_required" | "running" | "conflict" | "archived" } · 429 { error: "too_soon", retryAt } · 503
 */
export async function POST(request: Request, { params }: RouteContext<"/api/profiles/[id]/target-companies/search">) {
  if (!isFromTrustedOrigin(request)) return NextResponse.json({ error: "forbidden" }, { status: 403 });
  const candidate = await getCurrentCandidate();
  if (!candidate) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const body: unknown = await request.json().catch(() => undefined);
  const { status, body: answer } = startedSearchOutcome(await getTargetCompanySearches().start(candidate.id, (await params).id, searchInputOf(body)));
  return NextResponse.json(answer, { status });
}
