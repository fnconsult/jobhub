---
kind: page
audience: administrator
topic: plateforme
title: Companies (company logos)
synonyms: [companies, company, logo, logos, wrong logo, bad logo, no logo, monogram, domain, official domain, company website, fetch again, edit the domain, domain source, siren, company logos]
route: /admin/activite/entreprises
---
Activity's « Companies » tab lists the companies Jobbbox knows, with their official domain: the domain their logo is read from, never guessed from their name. Each row gives the company (its logo or its monogram, its name and its SIREN), its « Domain », its « Source » and the state of its « Logo ». Search for a company in « Name, SIREN or domain », then click « Search »; « Show all » goes back to the whole list. Only the first 200 are shown.

The « Source » says where the domain came from, from the most to the least reliable: « Administrator », « Company dossier » (its company dossier's website), « Careers site » (when on the company's own domain, never on a job board or an ATS) and « A job board's feed ». A more reliable source replaces the domain of a less reliable one; nothing replaces an Administrator's.

Click a company's name to open its sheet: its domain, its source, its « Current logo » as Jobbbox serves it, and the address it was read from, with the date of its last fetch or of its last failure. When a company has the wrong logo, or none:

- **« Edit the domain »**: type the domain of the company's own site, for example « acme.fr », then click « Save the domain ». A job board's or an ATS's domain is refused. The source becomes « Administrator » and its logo's fetch is queued: the new logo shows as soon as the worker has read it.
- **« Fetch again »**: reads the logo from the company's site again, even if it was fetched recently, for example when the site has just changed its icon. If a fetch is already queued, nothing is added.
- **« No logo »**: the company keeps its monogram (its initials on a colour) wherever it is named, in the inbox, the job offers, the applications, the agenda and the emails, even if another source later gives a domain. « Edit the domain » gives it one again.

Every edit, every « No logo » and every « Fetch again » is recorded in Administrator actions, section « Company logos », with the domain and the source before and after. No Candidate data here: a company and its logo are no one's.

Super-admins and Support read this tab and correct the domains.
