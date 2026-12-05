import { notFound, redirect } from "next/navigation";
import { getCurrentCandidate } from "@/auth/server";
import { requireCoachSpace } from "@/coach-space/server";
import { requireAssociation } from "@/coach-associations/server";
import { buttonClass } from "@/design/button-class";
import { Card } from "@/design/Card";
import { EntityName } from "@/design/EntityLogo";
import { toolEntity } from "@jobhub/shared";
import { getServerT } from "@/i18n/server";
import { sharedPool } from "@/database/pool";
import { getCoachingConnect } from "./server";
import { connectLegalReady } from "./legal";

/** Stripe, where a label names it, with its Entity Logo (ADR-0126 point 5, #1271). */
const STRIPE = toolEntity("stripe");
const SELLER = "sellerId",
  OPERATION = "operation",
  ONBOARD = "onboard",
  DASHBOARD = "dashboard";
async function openConnect(form: FormData) {
  "use server";
  const sellerId = String(form.get(SELLER)),
    person = await getCurrentCandidate();
  if (!person || !/^[0-9a-f-]{36}$/i.test(sellerId)) notFound();
  const seller = (
    await sharedPool().query<{ kind: string; coachId: string | null; associationId: string | null }>(
      `SELECT kind,coach_id AS "coachId",association_id AS "associationId" FROM coaching_seller WHERE id=$1`,
      [sellerId],
    )
  ).rows[0];
  if (!seller) notFound();
  let returnPath: string;
  if (seller.kind === "human_coach") {
    const coach = await requireCoachSpace();
    if (coach.id !== seller.coachId) notFound();
    returnPath = "/espace-coach/revenus";
  } else if (seller.kind === "association" && seller.associationId) {
    await requireAssociation(seller.associationId);
    returnPath = `/espace-association/${seller.associationId}/revenus`;
  } else notFound();
  const connect = getCoachingConnect(),
    url = form.get(OPERATION) === DASHBOARD ? await connect.dashboard(sellerId, person.id) : await connect.onboarding(sellerId, returnPath, person.id);
  redirect(url ?? `${returnPath}?connect=unavailable`);
}
export async function ConnectOnboarding({ sellerId }: { sellerId: string | null }) {
  const t = await getServerT();
  if (!connectLegalReady()) return <p>{t("coachConnect.legalPending")}</p>;
  if (!sellerId) return <p>{t("coachConnect.identityPending")}</p>;
  const seller = await getCoachingConnect().seller(sellerId);
  return (
    <Card title={t("coachConnect.accountTitle")}>
      <p>{t("coachConnect.hostedKyc")}</p>
      <form className="actions" action={openConnect}>
        <input type="hidden" name={SELLER} value={sellerId} />
        <button className={buttonClass({ variant: "primary" })} type="submit" name={OPERATION} value={ONBOARD}>
          {/* Stripe, named by the label, with its Entity Logo (ADR-0126 point 5, #1271). */}
          <EntityName entity={STRIPE}>{t(seller?.accountId ? "coachConnect.complete" : "coachConnect.start")}</EntityName>
        </button>
        {seller?.accountId ? (
          <button className={buttonClass()} type="submit" name={OPERATION} value={DASHBOARD}>
            <EntityName entity={STRIPE}>{t("coachConnect.dashboard")}</EntityName>
          </button>
        ) : null}
      </form>
    </Card>
  );
}
