import { resources } from "@jobhub/shared/i18n";
import { describe, expect, it } from "vitest";
import { articles } from "./index";
import { HELP_SETTINGS_STATES } from "./requirements";
import { HELP_LOCALES, type HelpLocale } from "./types";

/**
 * #1233 (ADR-0124): how the Candidate's forwarding fared this week (the emails ignored, « C'est une alerte d'offres »,
 * « Pas un transfert », « Filtre trop large ») moved from « Reçues par email » to Mon compte › Réception par email, and
 * only there. The Help Articles of both pages say so: page-account quotes those labels, page-job-searches no longer does.
 */
function movedLabels(locale: HelpLocale): string[] {
  const { emailIntake } = resources[locale].translation as unknown as {
    emailIntake: {
      ignored: { title_other: string; recognise: string; reasons: { unrecognised_sender: string; not_a_forward: string } };
      tooBroad: { title: string; link: string };
    };
  };
  return [
    emailIntake.ignored.title_other.replace(/\{\{\s*count\s*\}\}/, "…"),
    emailIntake.ignored.recognise,
    emailIntake.ignored.reasons.unrecognised_sender,
    emailIntake.ignored.reasons.not_a_forward,
    emailIntake.tooBroad.title,
    emailIntake.tooBroad.link,
  ];
}

const article = (locale: HelpLocale, id: string, settings: (typeof HELP_SETTINGS_STATES)[number]) => {
  const found = articles(locale, settings).find((each) => each.id === id);
  expect(found, `${locale} ${id}`).toBeDefined();
  return found!.body;
};

describe("the forwarding's week, documented on Mon compte only (#1233)", () => {
  it.each(HELP_LOCALES)("in %s, page-account quotes each of its labels", (locale: HelpLocale) => {
    for (const settings of HELP_SETTINGS_STATES) {
      const body = article(locale, "page-account", settings);
      for (const label of movedLabels(locale)) expect(body, JSON.stringify(settings)).toContain(`« ${label} »`);
    }
  });

  it.each(HELP_LOCALES)("in %s, page-job-searches quotes none of them, nor « Reçues par email »'s former invitation", (locale: HelpLocale) => {
    const wizardLink = (resources[locale].translation as unknown as { emailIntake: { wizardLink: string } }).emailIntake.wizardLink;
    for (const settings of HELP_SETTINGS_STATES) {
      const body = article(locale, "page-job-searches", settings);
      for (const label of [...movedLabels(locale), wizardLink]) expect(body, JSON.stringify(settings)).not.toContain(`« ${label} »`);
    }
  });
});
