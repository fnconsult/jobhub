import { notFound, redirect } from "next/navigation";
import { getCurrentCandidate, getCurrentSession } from "@/auth/server";
import { getBilling } from "@/billing/server";
import { getCoachingPlaybooks } from "@/coaching-playbooks/server";
import { getEvals } from "@/evals/server";
import { sharedPool } from "@/database/pool";
import { getGuardrailStore } from "@/guardrails/server";
import { getHumanCoaches } from "@/human-coaches/server";
import { routes } from "@/routes";
import { getAiUsageLog } from "@/ai-usage/server";
import { platformSettingsStore } from "@/platform-settings";
import { aiRoutingCheck } from "@/platform-settings/ai-routing";
import { getSecretResolver } from "@/provider-secrets/server";
import { getRecognisedSenderList } from "@/email-intake/server";
import { getSearchSites } from "@/search-sites/server";
import { needsSsoForBackOffice } from "@/sign-in-providers/policy";
import { getQuotaReductions } from "@/quota-reductions/server";
import { currentSignInConfiguration } from "@/sign-in-providers/server";
import { tellTwoStepChange } from "@/two-step-verification/server";
import { permanentSuperAdminsFromEnv, type BackOfficeResource, type Permission } from "./access";
import { getAgentKeys } from "@/agent-keys/server";
import { createAdministrators, type AdministratorAccess, type Administrators, type Person } from "./administrators";
import { createAgentKeysBackOffice, type AgentKeysBackOffice } from "./agent-keys-back-office";
import { createBackOffice, type BackOffice } from "./back-office";
import { createCoachingPlaybooksBackOffice, type CoachingPlaybooksBackOffice } from "./coaching-playbooks-back-office";
import { createEvalCasesBackOffice, type EvalCasesBackOffice } from "./eval-cases-back-office";
import { createGuardrailsBackOffice, type GuardrailsBackOffice } from "./guardrails-back-office";
import { createPlatformSettingsBackOffice, type PlatformSettingsBackOffice } from "./platform-settings-back-office";
import { createRecognisedSendersBackOffice, type RecognisedSendersBackOffice } from "./recognised-senders-back-office";
import { createSearchSitesBackOffice, type SearchSitesBackOffice } from "./search-sites-back-office";
import { createSignalementsBackOffice, type SignalementsBackOffice } from "./signalements-back-office";
import { createUnansweredQuestionsBackOffice, type UnansweredQuestionsBackOffice } from "./unanswered-questions-back-office";
import { getEntityLogos, queueEntityLogo } from "@/entity-logos/server";
import { createCompanyLogosBackOffice, type CompanyLogosBackOffice } from "./company-logos-back-office";
import { getSignalements } from "@/signalements/server";
import { getUnansweredQuestions } from "@/unanswered-questions/server";

let backOffice: BackOffice | undefined;
let administrators: Administrators | undefined;
let searchSitesBackOffice: SearchSitesBackOffice | undefined;
let recognisedSendersBackOffice: RecognisedSendersBackOffice | undefined;
let coachingPlaybooksBackOffice: CoachingPlaybooksBackOffice | undefined;
let guardrailsBackOffice: GuardrailsBackOffice | undefined;
let evalCasesBackOffice: EvalCasesBackOffice | undefined;
let platformSettingsBackOffice: PlatformSettingsBackOffice | undefined;
let unansweredQuestionsBackOffice: UnansweredQuestionsBackOffice | undefined;
let signalementsBackOffice: SignalementsBackOffice | undefined;
let agentKeysBackOffice: AgentKeysBackOffice | undefined;
let companyLogosBackOffice: CompanyLogosBackOffice | undefined;

/** The app's Back Office writes and their Back Office Audit, on the database named by DATABASE_URL. */
export function getBackOffice(): BackOffice {
  backOffice ??= createBackOffice(sharedPool(), { billing: getBilling(), humanCoaches: getHumanCoaches(), quotaReductions: getQuotaReductions() });
  return backOffice;
}

/** The app's Administrators and their Back Office Roles; ADMIN_EMAILS names the permanent super-admins. A reset of Two-step verification is emailed. */
export function getAdministrators(): Administrators {
  administrators ??= createAdministrators(sharedPool(), {
    backOffice: getBackOffice(),
    isPermanentSuperAdmin: permanentSuperAdminsFromEnv(process.env),
    tellTwoStepReset: (account) => tellTwoStepChange(account, "reset"),
  });
  return administrators;
}

/** The Search sites' Back Office writes, each recorded in the Back Office Audit. */
export function getSearchSitesBackOffice(): SearchSitesBackOffice {
  searchSitesBackOffice ??= createSearchSitesBackOffice(getSearchSites(), getBackOffice(), { queueLogo: queueEntityLogo });
  return searchSitesBackOffice;
}

/** The platform's Recognised senders' Back Office writes, on the Email intake sheet, each recorded in the Back Office Audit (#448). */
export function getRecognisedSendersBackOffice(): RecognisedSendersBackOffice {
  recognisedSendersBackOffice ??= createRecognisedSendersBackOffice(getRecognisedSenderList(), getBackOffice(), { queueLogo: queueEntityLogo });
  return recognisedSendersBackOffice;
}

/** The Coaching Playbooks' Back Office writes, each recorded in the Back Office Audit (#225). */
export function getCoachingPlaybooksBackOffice(): CoachingPlaybooksBackOffice {
  coachingPlaybooksBackOffice ??= createCoachingPlaybooksBackOffice(getCoachingPlaybooks(), getBackOffice());
  return coachingPlaybooksBackOffice;
}

/** The Guardrails' Back Office writes, each recorded in the Back Office Audit (#228); a new setting after its Eval Run (#231). */
export function getGuardrailsBackOffice(): GuardrailsBackOffice {
  guardrailsBackOffice ??= createGuardrailsBackOffice(getGuardrailStore(), getBackOffice(), getEvals());
  return guardrailsBackOffice;
}

/** A Coaching Playbook's Eval Cases' Back Office writes, each recorded in the Back Office Audit (#231). */
export function getEvalCasesBackOffice(): EvalCasesBackOffice {
  evalCasesBackOffice ??= createEvalCasesBackOffice(getEvals(), getBackOffice());
  return evalCasesBackOffice;
}

/**
 * The Platform Settings' Back Office writes (Paramètres), each recorded in the Back Office Audit (#299). An AI
 * routing change is checked first as the AI layer would build it, with the Provider Secrets in use (#301); each
 * model test call it makes is recorded in AI Usage, as the app's other AI calls.
 */
export function getPlatformSettingsBackOffice(): PlatformSettingsBackOffice {
  const check = aiRoutingCheck(() => getSecretResolver().current().env, { usage: getAiUsageLog() });
  platformSettingsBackOffice ??= createPlatformSettingsBackOffice(platformSettingsStore(sharedPool(), process.env, { check }), getBackOffice());
  return platformSettingsBackOffice;
}

/** « Questions sans réponse »: a Help editor's marks on the Unanswered Questions, each recorded in the Back Office Audit (#344). */
export function getUnansweredQuestionsBackOffice(): UnansweredQuestionsBackOffice {
  unansweredQuestionsBackOffice ??= createUnansweredQuestionsBackOffice(getUnansweredQuestions(), getBackOffice());
  return unansweredQuestionsBackOffice;
}

/** « Signalements »: what each Administrator may read of them, their status changes and replies, each recorded in the Back Office Audit (#376). */
export function getSignalementsBackOffice(): SignalementsBackOffice {
  signalementsBackOffice ??= createSignalementsBackOffice(getSignalements(), getBackOffice());
  return signalementsBackOffice;
}

/** « Clés d'agent »: a super-admin's Agent Keys created and revoked, each recorded in the Back Office Audit by its name (#1139). */
export function getAgentKeysBackOffice(): AgentKeysBackOffice {
  agentKeysBackOffice ??= createAgentKeysBackOffice(getAgentKeys(), getBackOffice());
  return agentKeysBackOffice;
}

/** Activité › Entreprises: the companies' Official domains, an Administrator's corrections each recorded in the Back Office Audit (#1264). */
export function getCompanyLogosBackOffice(): CompanyLogosBackOffice {
  companyLogosBackOffice ??= createCompanyLogosBackOffice(sharedPool(), { backOffice: getBackOffice(), logos: getEntityLogos() });
  return companyLogosBackOffice;
}

/** Whether the person signed in on this request is an Administrator (holds any Back Office Role). */
export async function currentIsAdministrator(): Promise<boolean> {
  const person = await getCurrentCandidate();
  return person ? (await getAdministrators().access(person)).isAdministrator : false;
}

/**
 * Where the person on this request stands with the Back Office, read afresh: not signed in,
 * signed in with no Back Office Role, an Administrator whom Require SSO for Administrators
 * asks to sign in again with a provider allowed for them (signed in by magic link; never an
 * ADMIN_EMAILS super-admin), or one the Back Office lets in. The one place this is decided.
 */
async function backOfficeStanding(): Promise<
  | { state: "anonymous" }
  | { state: "not_administrator" }
  | { state: "needs_sso" | "signed_in"; person: Person; access: AdministratorAccess }
> {
  const current = await getCurrentSession();
  if (!current) return { state: "anonymous" };
  const access = await getAdministrators().access(current.user);
  if (!access.isAdministrator) return { state: "not_administrator" };
  const needsSso = needsSsoForBackOffice(currentSignInConfiguration(), { signInMethod: current.session.signInMethod ?? null, permanentSuperAdmin: access.permanent });
  const { id, email, emailVerified } = current.user;
  return { state: needsSso ? "needs_sso" : "signed_in", person: { id, email, emailVerified }, access };
}

/** Where the person on the Back Office sign-in page stands (see backOfficeStanding). */
export async function backOfficeSignInState(): Promise<"anonymous" | "not_administrator" | "needs_sso" | "signed_in"> {
  return (await backOfficeStanding()).state;
}

/**
 * For the Back Office's API routes: the Administrator signed in on this request (their Candidate id) and what
 * they may do, read afresh from the database; null for anyone else (signed out, with no
 * Back Office Role, or signed in by magic link while Require SSO for Administrators asks for
 * a provider), whom the route answers 404, so the Back Office stays unseen.
 */
export async function backOfficeAdministrator(): Promise<{ id: string; access: AdministratorAccess } | null> {
  const standing = await backOfficeStanding();
  return standing.state === "signed_in" ? { id: standing.person.id, access: standing.access } : null;
}

/**
 * The Administrator signed in on this request, and what they may do, read afresh
 * from the database. Sends anonymous visitors to sign in, and answers 404 to
 * anyone else, so the Back Office stays unseen: to everyone but Administrators,
 * and, with `resource`, to those whose roles do not allow `permission` on it.
 * With Require SSO for Administrators on, an Administrator signed in by magic link is
 * sent to the Back Office sign-in to sign in again with a provider allowed for them
 * (ADMIN_EMAILS super-admins excepted); their Candidate pages are untouched.
 * An Administrator denied `resource` by their roles is recorded in the Back Office Audit (#264),
 * once per section and minute; a visitor with no Back Office Role, or signed out, is not.
 * Every Back Office page and write calls it first.
 */
export async function requireBackOffice(
  resource?: BackOfficeResource,
  permission: Permission = "read",
): Promise<{ administrator: Person; access: AdministratorAccess; /** Whether their roles also let them change `resource`. */ canWrite: boolean }> {
  const standing = await backOfficeStanding();
  if (standing.state === "anonymous" || standing.state === "needs_sso") redirect(routes.backOfficeSignIn);
  if (standing.state === "not_administrator") notFound();
  const { person: administrator, access } = standing;
  if (resource && !access.can(resource, permission)) {
    // In the Journal (#264); the answer stays a 404 whether or not it could be recorded.
    await getBackOffice()
      .recordDenied({ id: administrator.id, email: administrator.email }, resource, permission)
      .catch((error: unknown) => console.error("Back Office Audit: an Administrator's denied access could not be recorded", error));
    notFound();
  }
  return {
    administrator,
    access,
    canWrite: resource ? access.can(resource, "write") : false,
  };
}
