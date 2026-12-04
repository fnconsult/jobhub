import { getCurrentCandidate, signInRedirect } from "@/auth/server";
import { EmailIntakeForm } from "@/components/EmailIntakeForm";
import { EmailIntakeStanding } from "@/components/EmailIntakeStanding";
import { emailIntakeLimits } from "@/email-intake/domain";
import { getCandidateSenders, getEmailIntake, getReceivedOffers } from "@/email-intake/server";
import { getRequestLocale, getServerT } from "@/i18n/server";
import { getPlatformSettingsResolver } from "@/platform-settings/server";

/**
 * Mon compte's « Réception par email » Section (#441): switch Email intake on or off, the Forwarding address, how the
 * forwarding fared this week (the emails ignored, « Filtre trop large »: ADR-0124, #1233), the Candidate's sending
 * addresses, and their Recognised senders (#450).
 */
export default async function AccountEmailIntakePage() {
  const candidate = await getCurrentCandidate();
  if (!candidate) return signInRedirect();
  const emailIntake = getEmailIntake();
  const { broadFilterThreshold } = emailIntakeLimits(getPlatformSettingsResolver().current());
  const [forwardingAddress, sendingAddresses, recognisedSenders, week, t, locale] = await Promise.all([
    emailIntake.forwardingAddress(candidate.id),
    emailIntake.sendingAddresses(candidate.id),
    getCandidateSenders().list(candidate.id),
    getReceivedOffers().standing(candidate.id, { broadFilterThreshold }),
    getServerT(),
    getRequestLocale(),
  ]);
  // The domains the Candidate added (#450): their ignored emails no longer offer « C'est une alerte d'offres ».
  const ownSenders = recognisedSenders.own.filter((sender) => sender.match === "domain").map((sender) => sender.value);
  return (
    <EmailIntakeForm
      forwardingAddress={forwardingAddress}
      sendingAddresses={sendingAddresses}
      recognisedSenders={recognisedSenders}
      locale={locale}
      standing={<EmailIntakeStanding week={week} switchedOn={forwardingAddress !== null} ownSenders={ownSenders} t={t} locale={locale} />}
    />
  );
}
