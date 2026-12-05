import type { TFunction } from "i18next";
import Link from "next/link";
import { RecogniseSenderButton } from "@/components/RecogniseSenderButton";
import { SiteName } from "@/components/SiteName";
import { Card } from "@/design/Card";
import type { EmailIntakeWeek } from "@/email-intake/received-offers";
import { routes } from "@/routes";

/** The ids of the ignored emails' title and of « Filtre trop large ». */
const IGNORED_ID = "email-intake-ignored";
const TOO_BROAD_ID = "email-intake-too-broad";

const dayFormat = (locale: string) => new Intl.DateTimeFormat(locale, { dateStyle: "long", timeZone: "Europe/Paris" });

/**
 * How the Candidate's forwarding fared this week, on Mon compte › Réception par email and only there (ADR-0124, #1233):
 * « Filtre trop large » past the daily threshold (leading to the forwarding setup wizard), then the emails ignored
 * this week with their reason, sender's domain and date, never their content. An email ignored as from an
 * unrecognised sender offers « C'est une alerte d'offres » (#450), unless the Candidate already added its domain
 * (`ownSenders`: the domains they added). With Email intake off and nothing ignored, nothing: the page itself invites
 * to set it up.
 */
export function EmailIntakeStanding({
  week: { ignored, tooBroad },
  switchedOn,
  ownSenders = [],
  t,
  locale,
}: {
  week: EmailIntakeWeek;
  switchedOn: boolean;
  ownSenders?: readonly string[];
  t: TFunction;
  locale: string;
}) {
  if (!switchedOn && ignored.length === 0 && tooBroad === null) return null;
  const addedByThem = (domain: string) => ownSenders.some((own) => domain === own || domain.endsWith(`.${own}`));
  const day = dayFormat(locale);
  return (
    <>
      {tooBroad ? (
        <div className="notice notice-failed" role="note" aria-labelledby={TOO_BROAD_ID}>
          <p>
            <strong id={TOO_BROAD_ID}>{t("emailIntake.tooBroad.title")}</strong>{" "}
            {t("emailIntake.tooBroad.text", { count: tooBroad.count, date: day.format(new Date(`${tooBroad.day}T12:00:00Z`)) })}
          </p>
          <p>
            <Link className="props-action" href={routes.accountEmailIntakeWizard}>
              {t("emailIntake.tooBroad.link")}
            </Link>
          </p>
        </div>
      ) : null}
      <Card title={ignored.length > 0 ? t("emailIntake.ignored.title", { count: ignored.length }) : t("emailIntake.ignored.none")} headingId={IGNORED_ID}>
        {ignored.length > 0 ? (
          <>
            <p className="hint">{t("emailIntake.ignored.intro")}</p>
            <ul className="received-by-email-ignored" aria-label={t("emailIntake.ignored.listLabel")}>
              {ignored.map((email, index) => (
                <li key={`${email.receivedAt.toISOString()}-${index}`}>
                  <IgnoredItem t={t} reason={t(`emailIntake.ignored.reasons.${email.reason}`)} domain={email.senderDomain} date={day.format(email.receivedAt)} />
                  {email.reason === "unrecognised_sender" ? (
                    <>
                      {" "}
                      <RecogniseSenderButton domain={email.senderDomain} recognised={addedByThem(email.senderDomain)} />
                    </>
                  ) : null}
                </li>
              ))}
            </ul>
          </>
        ) : null}
        {ignored.some((email) => email.reason === "not_a_forward") ? <p className="hint">{t("emailIntake.ignored.notAForward")}</p> : null}
      </Card>
    </>
  );
}

/** Where the sender's domain goes in its sentence, whatever the language's word order. */
const DOMAIN_MARK = "\u{E000}";

/** « <reason> : <domain>, le <date> », the sender's logo beside its domain (#1269). */
function IgnoredItem({ t, reason, domain, date }: { t: TFunction; reason: string; domain: string; date: string }) {
  const [before, after] = t("emailIntake.ignored.item", { reason, domain: DOMAIN_MARK, date }).split(DOMAIN_MARK);
  return (
    <>
      {before}
      <SiteName site={domain} />
      {after}
    </>
  );
}
