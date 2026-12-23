# Jobbbox

A coaching platform that helps senior job seekers (40+) in France land a job: it builds their candidate positioning, finds and analyses job offers, prepares tailored application material and follows up on applications.

## Language

### People

**Candidate**:
A person with an account who is looking for a job. Owns one or more Profiles.
_Avoid_: User (in domain discussions), applicant, job seeker

**Given Name**:
The Candidate's first name as they enter it in Mon compte › Identité (« Prénom »). With the Family Name, it is the formal identity shown to a Human Coach, on invoices, and prefilling the Withdrawal form (never the Preferred Name).
_Avoid_: First word of the name, CV first name

**Family Name**:
The Candidate's last name as they enter it in Mon compte › Identité (« Nom »).
_Avoid_: Surname, nom d'usage (a legal term for a name taken by marriage)

**Preferred Name**:
What the Candidate asks the coaches to call them (« Comment souhaitez-vous que les coachs vous appellent ? »). The AI Coach and the emails greet them by it; a Human Coach sees it beside the Given Name and Family Name. It is the only part of the Candidate's identity that Redaction leaves in an AI call: without it, the AI Coach calls them by no name.
_Avoid_: Nom d'usage, nickname, display name

**Account deletion**:
The Candidate deletes their own account, confirmed by typing their email address. It takes effect at once and ends any paid subscription first. Everything tied to the Candidate goes, their Private Job Offers included, and their links to Enriched Contacts with their notes; shared Job Offers, shared Company Dossiers and the companies' contacts stay, the contacts until their own retention ends (ADR-0122).
_Avoid_: Account closure, deactivation

**Data export**:
One JSON file the Candidate downloads holding all their personal data, what they made and what Jobbbox worked out or obtained about them (GDPR art. 15 and 20): their account (sign-in methods and sessions), Plan with its Coach context limits and Plan Quota use, EU AI Consent, Follow-up Delays, Appointment Reminder setting, Propositions du coach setting and Nouveautés email choice (with its date and the Versions it told them of); their Private Job Offers; their Profiles (Search Criteria, every Master CV Version, ATS Score, Job Searches, Job Digest settings and the Job Digests sent); their Applications (Job Offer, Interviews with their Reschedule history, Match Score, Tailored Documents, Follow-ups sent, Coach Reviews, their employer's shared Company Dossier) and their Target Companies' shared Company Dossiers (ADR-0122); the Enriched Contacts they found, revealed or showed, by company, with the dates of their gestures and their private notes; their Coach Conversations with every message, the Provenance of each of these results, Coach Memory, Action Cards, Coach Access and Coaching Sessions (with their date, who last changed it, video link and Reschedule history); their AI Message Log; their Consumption counts (12 months); their Signalements (with their context, status and the team's reply with when it was saved and last changed, never which Administrator changed the status or replied, nor when their Signalement notification was closed). It leaves out secrets (sign-in tokens and passwords, the Job Digest and Nouveautés email unsubscribe links), Human Coaches' email addresses and booking links, Stripe's and the contact data providers' identifiers, and the Coach Message Cost. Every table tied to a Candidate must land in it.
_Avoid_: Backup, data dump

**EU AI Consent**:
A Candidate's explicit, dated consent that AI calls carrying their identity go to an EU AI provider (Mistral). They can withdraw it at any time. Without it, such calls use the provider configured for their task. On the web it is given in Mon compte › IA européenne, or on « Créer un profil » when « Lire mon CV » is clicked, before the CV is sent (#1052).
_Avoid_: AI opt-in, privacy setting

**Identity block**:
The part of a CV that identifies the Candidate: name, postal address, phone and email.
_Avoid_: Contact details, header

**Redaction**:
What the AI layer takes out of every AI call, generation and web search, before it leaves for a provider: every email address and phone number found by its shape, and what Jobbbox knows of the Candidate's identity (their account's Given Name, Family Name and email, their latest Master CV's Identity block: full name, last name, postal address, phone, email), each replaced by a placeholder such as « [NOM] » or « [E-MAIL] ». Only the Preferred Name stays. A text task's reply gets the values back, so a Cover Letter still signs with the name; the AI Message Log keeps what was sent, redacted. It replaced the rule that personal data only goes to EU-resident endpoints: names Jobbbox does not know go through, and the rest of a CV (employers, dates, career) stays in the call.
_Avoid_: Anonymisation, masking, scrubbing (that is for keys and secrets)

**Organisation**:
An outplacement firm, APEC or corporate HR department that pays for its beneficiaries' Candidate accounts and whose advisors can follow their progress. Not in the MVP: Candidates pay for themselves first.
_Avoid_: Company, client, tenant, B2B customer

**Administrator**:
A member of the Jobbbox team who runs the Back Office. Signs in like a Candidate and holds one or more Back Office Roles; those listed in `ADMIN_EMAILS` are permanent super-admins.
_Avoid_: Admin user, operator, superuser, staff

**Guest**:
A person using the browser extension without an account. Their CV and captured Job Offer are temporary.
_Avoid_: Anonymous user, visitor, lead

**Guest session**:
The browser-held, time-limited holding of a Guest's captured Job Offer and CV: at most 23 hours, deleted on request. When the Guest creates an account or signs in, the CV becomes a Profile and the Job Offer an Application, then both leave the session.
_Avoid_: Temporary account, trial

**Landing page**:
What a Visitor reads at `/` (and `/en`) before signing in (ADR-0105): what Jobbbox does, the method in four steps, the Plans and the store links as the Back Office sets them, and one action, « Créer mon compte ». A signed-in Candidate's home page is a new Free conversation instead. Its counterpart for a Human Coach, at `/coachs-humains`, has the same design and leads to the Coach Enrolment; it is behind a switch in Paramètres, off by default, and the landing page offers « Candidat | Coach humain » only while it is on.
_Avoid_: Home page (for the Visitor's), marketing site, splash page

**Logo**:
« La boîte qui répond » (ADR-0105): a letterbox in the shape of a speech bubble, the offer in its slot and three dots for the coach answering, beside the name « Jobbbox » in text. On every surface where Jobbbox presents itself (ADR-0105, ADR-0108): the Sidebar, the sign-in and error pages, the emails, the extension, the app and its store listings. Drawn in two forms from `@jobhub/shared/logo`: the `symbol` and, below 40 px, the flat `small` form. The beta extension's mark carries an orange β. Its files live in the public path `/brand`, untracked and open during the second sign-in step and during maintenance. The theme colour of the web manifest is the accent.
_Avoid_: Icon (that is a Lucide icon), the « J » (AI Activity's provenance mark), Entity Logo (an external entity's)

**Entity Logo**:
The logo of an external entity (a company, a job board or source site, a Tool's provider) shown beside its name, never alone (ADR-0126): `EntityLogo` in the Design System, on a light tile in both themes, decorative for screen readers since the name is beside it. Jobbbox serves it from its own address (`/logos/d/<domain>.png`), from the logo store its worker filled by reading the entity's Official domain (its `apple-touch-icon`, web manifest or favicon, re-encoded to PNG); the Candidate's browser, the app and the extension never reach a third party for one, and a page view never makes Jobbbox fetch one. With no logo stored, it shows a **Monogram**: the name's initials on a Design System colour. When the entity's own site gives none, Logo.dev is the fallback, called by the worker and stored the same way. A Tool's logo shows wherever it is named, on the Candidate's surfaces and in the Back Office, but never on the sign-in buttons. Emails show it too, from an address the same for every recipient, only when one is stored at the moment the email is rendered (`stored` in the logo store), otherwise the Monogram in HTML. Never for the employers of a Master CV (their Monogram only). Shown through `EntityName` (the name with its `EntityLogo` in front, #1271): AI Activity's steps, Tools and models, the Provenance line under a Coach reply, the source of an offer from a job board's API, an Enriched Contact's provider, the Recipient list headings, the France Travail credit on Entreprises cibles, and, in the Back Office (ADR-0132, #1268), every provider and Tool Paramètres, Outils, Appels IA, Consommation IA, the Dashboard, Activité, Coût coach and Évaluations name (a recorded call's provider id goes through `aiProviderEntity` or `externalApiEntity` in `@jobhub/shared`; in a table an entity's name breaks only between words); the app has its twin in `apps/mobile/src/ui/EntityLogo.tsx`, and the extension's Side Panel its own in plain DOM (`apps/extension/src/entity-logo.ts`, #1270, ADR-0133): the saved Job Offer's employer shows its logo, the posting not yet captured only its Monogram, never an image from the page. A model shows its maker's logo (Claude on Bedrock shows Anthropic's); an offer whose source is a vendor's site (`candidat.francetravail.fr`) shows that vendor's (`toolOfSite`); a Tool with no Official domain shows its Monogram; a Coach Action keeps its glyph and gets none; a Tool named only in the middle of a sentence (Stripe, Cal.com on Candidate surfaces) stays plain text. No logo is committed to the repository (France Travail's SVG is gone). In the app (#1267), `EntityLogo` takes the web's five sizes (16 to 40 pt) in points and grows with the system text size up to twice its size, or less where the text beside it is capped (`useTextScale`, ADR-0076); `logoDomain` lives in `@jobhub/shared/entity-logo`, read by the web and the app.
_Avoid_: Favicon (for what is shown), brand icon, avatar

**EntityName**:
An external entity's name with its Entity Logo before it (ADR-0130, #1265): `EntityName` in the Design System, the one way a name is shown wherever a logo can be, so the logo is never alone. An employer shows it at `sm` in lists and at `lg` on the Application card and the Job Offer header; `EmployerFacts` builds the « [logo] Employer · Lyon · CDI » lines. A Target Company shows it at `sm` on its row in Entreprises cibles and at `lg` before the Work Pane title of its dossier and its contacts (#1266); its Official domain is the company's, else its Monogram. With no Official domain it shows its Monogram; a Job Offer that names no employer shows no logo. `offer-target.ts` names the object of every Action Card about an Application or a Job Offer.
_Avoid_: Company badge, logo-only avatar

**Monogram**:
What an Entity Logo shows with no logo (ADR-0126, #1261): the first letter or figure of the name's first two words, in Inter, on one of the eight Design System colours `--color-monogram-1…8`, the text `--color-on-monogram`. The colour comes from a stable hash of the Official domain when there is one, else of the name (case and spaces ignored), so a company keeps its colour under different spellings. Initials are never taken from the domain. The rules are `monogramOf` and `entityInitials` in `@jobhub/shared`.

**Logo store**:
The `entity_logo` table (ADR-0126, ADR-0127): per **logo domain** (lower case, no `www.`, a valid public DNS name of at most 253 characters), two square PNGs (64 and 128 px) read from the entity's own site by the worker job `entity-logo-fetch` (Tool `entity-logos`, « Logos des sites »). Served at `/logos/d/<domain>.png` from the table only. Fetched again 90 days after a success and 30 days after a failure, one fetch at a time per domain; a failed refetch keeps the logo. A shared sending platform and Jobbbox's own domains get none. Each logo has a **Logo Source** (`source`: `site` for the entity's own site, `logo_dev` for the **Logo.dev fallback**), shown on the company sheet in the Back Office.
_Avoid_: Logo cache, favicon store

**Logo.dev fallback** (#1277):
The secondary lookup of `entity-logo-fetch`, run only when the entity's own site gave no usable logo and never for a private address. The worker asks Logo.dev (Tool `logo-dev`, Platform Setting `LOGO_DEV_ENABLED`, off by default, Provider Secret `LOGO_DEV_SECRET_KEY`, a secret key: a publishable `pk_` key is refused) for the domain only, follows only download links on logo.dev (512 KB, 8 s), re-encodes the logo to PNG 64 and 128 and stores it with Logo Source `logo_dev`; a 404 or 202 leaves the logo absent. Only the worker names a logo.dev address (guarded by `logo-dev-server-only.test.ts`); Logo.dev is outside the EU and receives domains only.
_Avoid_: Logo.dev cache, third-party logo

**Site name**:
A site shown with its logo beside the domain it is named by (`www.` removed): `SiteName` (ADR-0129). A host, a web address or an email address is read for its domain. With no logo stored it shows a Monogram, except a **Provenance site**, which keeps its 🌐 (a Provenance site never gets a Monogram). On the Exit Page the logo shows only when one is already stored.
_Avoid_: Site badge

**Logo queue**:
How a logo gets fetched (ADR-0129): the domain is queued for the worker's `entity-logo-fetch` when Jobbbox records a site (a Job Offer saved, an action recording a web site in its Provenance, a Job discovery site, Job Site or Recognised sender added by a Back Office user), and for every site Paramètres lists when the worker starts, each only when due. Never when a page is viewed, never for a site a Candidate adds for themselves, and a failed queuing never fails the save.
_Avoid_: Logo job, prefetch

**Official domain**:
The domain an Entity Logo is read from: for a company, from its shared Company Dossier's website, its own Careers site or a job board feed's company URL, in that order, or set by an Administrator, never guessed from its name (ADR-0128, #1263). An Administrator sets it in Activité › Entreprises, the company sheet (ADR-0131, #1264): « Modifier le domaine », « Récupérer à nouveau », or **« Aucun logo »**, which saves no domain with source `admin` so the Monogram shows everywhere and no other source replaces it; once a company has any source, the feed's domain is no longer read for its Job Offers; each action is audited in « Logos des entreprises » (`company_logos`, resource `companyLogos`). A company keeps one domain and the `domain_source` it came from, `admin` > `dossier` > `careers_site` > `feed`: a source replaces a domain from a less reliable source or from itself, never from a more reliable one, and a Careers site on a job board or ATS platform gives none; a SIREN merge keeps the more reliable of the two. A Job Offer keeps the feed's own in `job_offer.employer_domain`, and reads show `employerDomain`: the company its Application is linked to, else the company with its name key, else the feed's, else none; for a site, the domain it is named by (`www.` removed; a shared sending platform has none); for a Tool, `officialDomain` in the catalogue (none for the State's services, Jobbbox's own code, `job-site` and `oidc`, each `null` with its reason in a comment; the worker queues every domain of the catalogue on startup, `npm run logos:fetch -- --tools` fetches them at once).
_Avoid_: Website (alone), company URL

**Visitor**:
A person reading Jobbbox's public site without being signed in: the Help Centre, the legal texts, Nouveautés. Leaves no CV and no Job Offer. The role follows the surface and the sign-in, not the person: the same person is a Guest in the extension and a Visitor on the site, and a signed-out Candidate is a Visitor.
_Avoid_: Anonymous user, prospect, lead, Guest (for someone on the site)

### Coaching

**AI Coach**:
The AI agent persona that guides the Candidate through onboarding, CV improvement, job search, application preparation and follow-up. It always says it is an AI and not a person (AI Act art. 50(1)): a fixed first message in every Coach Conversation, a « Coach IA » badge by the message box, and a truthful answer when asked. Its replies show no author name; each is followed by its Provenance.
_Avoid_: Bot, assistant, agent (in user-facing language)

**AI disclosure**:
The AI Coach's fixed first message in a new Coach Conversation, saying it is an AI and not a person and that a Human Coach can be booked. Shown at the top of the conversation, not sent by the AI Coach: no AI call, no Plan Quota use, no Coach Message Cost, and not in the Coach context. A Coach Conversation made before it was introduced has none.
_Avoid_: Welcome message

**Human Coach**:
A real HR professional, approved by an Administrator after a Coach Enrolment (or added by an Association that was approved), whom a Candidate can book for paid sessions on top of the AI Coach. Independent or belonging to an Association; has a time zone, a Coach Page and an event type on Jobbbox's Cal.com team (ADR-0096). Jobbbox's processor for what they read and write about Candidates (ADR-0098).
_Avoid_: Advisor, consultant, recruiter

**Coaching Session**:
A booked, paid remote session, by video or by phone, between a Candidate and a Human Coach, bought as a Coaching Offer from its Seller (ADR-0095). Recorded when its payment is confirmed, without a date: the Candidate then picks a slot in the Cal.com embed on the same flow, and the booking sets its date through Jobbbox's Cal.com team webhook (ADR-0096); entering it by hand stays as a fallback, by the Candidate or the Human Coach (date and time in French time, optional duration, video link and note; the note is the Candidate's alone, a Human Coach never sees or changes it). It keeps who last entered or changed its date, the Candidate or the Human Coach, and the Agenda says « modifié par le coach » when it was the coach. Until then it is an Unscheduled Coaching Session. Never deleted by the Candidate.
_Avoid_: Appointment, call, meeting

**Unscheduled Coaching Session**:
A paid Coaching Session with no date entered yet, or whose date was cleared by a cancellation. Shown at the top of the Agenda as « À planifier », with the way to book a slot; not in the week or month views. One refunded (a Human Coach's cancellation the Candidate chose to have refunded, a Withdrawal) leaves the Agenda.
_Avoid_: Pending session, draft session

**Coach Access**:
The Candidate's explicit consent allowing a Human Coach to read their Profiles and Applications.
_Avoid_: Sharing, permission

**Coach Review**:
A Human Coach's feedback on one Tailored Document of an Application. The Candidate keeps it even after revoking Coach Access. The AI Coach reads it, as text the Candidate did not write, to use in its proposals; it never proposes to change or delete one (ADR-0114).
_Avoid_: Comment, annotation

**Coach space**:
A Human Coach's pages, under their own Sidebar (Aujourd'hui, Mes Candidates, Mes séances, Disponibilités, Profil public, Revenus, Contrat, Aide), each a single column of cards (ADR-0099): today's sessions and what needs action; each Candidate's page (their sessions with this coach and the coach's Private Coach Notes; under Coach Access only, their Profiles, Applications and Tailored Documents, read-only, and the form for Coach Reviews); their own Coaching Sessions (the Candidate shown as Prénom and Nom initial, « Marie D. », plus « se fait appeler Mimi » when the Preferred Name differs from the Prénom, no Coach Access needed; the Coach Access pages show « Marie Dupont · se fait appeler Mimi », falling back to the account's name, then to the email), before, during (Shared Reading) and after (Session Report); availability, their Coach Page, Coach Earnings and the B2B contract to accept by version. They see no Agenda and no Coach Conversation. An Association has a space of the same kind, without Candidates.
_Avoid_: Coach dashboard

**Espace coach v2**:
The Platform Setting (`COACH_SPACE_V2`, ADR-0107) the Human Coach epic (#867) is built behind, off by default, in Paramètres' « Environnement » tab. Off, Coaches, Candidates, visitors, e-mails, push notifications, the worker, the apps and the Help Centre see what they saw before the epic: the former Coach space (its Coaching Sessions and Coach Access list), no Coach Enrolment, Association, Coach Page, Coaching Offer, booking, Shared Reading or Session Report, and the epic's new routes answer 404. On, the Coach space above and the marketplace. The Back Office's coaching pages, its Outils and its setup do not depend on it. Turning it on approves nothing: the legal, provider and fiscal gates still apply. #888 turns it on, then retires the former Coach space and the setting.
_Avoid_: Coach space flag, feature flag

**Retired Human Coach**:
A Human Coach no longer listed to Candidates and who can no longer read anything. Past Coaching Sessions and Coach Reviews are kept.
_Avoid_: Deleted coach

**Association**:
A non-profit partner that offers Candidates Human Coaches and events: approved by an Administrator after a Coach Enrolment, it adds its own Human Coaches and may be the Seller of their Coaching Offers. It never reads its coaches' Candidates.
_Avoid_: Partner, organisation (Organisation is a role absent from the MVP), NGO

**Coach Enrolment**:
A Human Coach's or an Association's request to join Jobbbox, approved or refused by an Administrator; the approved one then accepts the B2B contract, by version, in the Coach space.
_Avoid_: Application (that is a Candidate's), sign-up

**Coach Page**:
A Human Coach's public profile shown to Candidates in « Mes coachs humains »: photo, presentation, specialities, languages, Coaching Offers and their Seller. Edited by the Human Coach; each change shown only once an Administrator approved it. No reviews.
_Avoid_: Coach profile (Profile is a Candidate's), bio page

**Peer Human Coach**:
Another Human Coach proposed to a Candidate whose Coaching Session the Human Coach cancelled, beside another slot with the same coach and a refund (« un confrère »).
_Avoid_: Replacement, substitute

**Shared Reading**:
During a Coaching Session, one document of the Candidate's (a Tailored Document or their CV) that they open for the Human Coach, who sees the same page live in Jobbbox, even without Coach Access, only that document and only during the session; the Candidate can stop it. The Human Coach can also present a PDF. Nothing is annotated or kept on the coach's side (ADR-0097).
_Avoid_: Screen sharing (that stays in the video tool), co-editing

**Private Coach Notes**:
What a Human Coach writes for themselves about a Candidate or one Coaching Session. Never shown to the Candidate on screen, but in their Data export; deleted with the Candidate's account, unreadable once the coach is retired (ADR-0098).
_Avoid_: Comments, Coach Review (that one is given to the Candidate)

**Session Report**:
What a Human Coach writes after a Coaching Session on a template (what was covered, next steps, resources), published in the Candidate's Coach Conversation for that session; its next steps may become Action Cards. In the Candidate's Data export.
_Avoid_: Minutes, Session Summary (that one is generated, next phase)

**Session Recording**, **Session Transcript**, **Session Summary** (next phase):
A Coaching Session's audio, recorded only with both participants' explicit consent for that session, deleted once transcribed; its transcript, kept 30 days; and the summary generated from it on an EU-only AI task, reviewed by the Human Coach before it is published, marked as generated, inferring no emotion and assessing nobody (ADR-0098). Viewable on the web only.
_Avoid_: Notes, minutes, call recording

**Coach Panel**:
The side panel where an Administrator talks with the Back Office Assistant. Retired from the Candidate's pages by the conversation-first design (ADR-0070): there the conversation is the page (see Coach Conversation, Fiche, Work Pane), and « Aide et coach » is gone from the Top Bar.
_Avoid_: Chat, chatbot, sidebar, help menu

**Coach context**:
What the AI Coach is told before each reply: always today's date and time in French time ("Nous sommes le …, HH:MM (heure de Paris)", so that « jeudi » becomes an absolute date the card shows), the Candidate summary and the Coach Memory, plus the item In view, plus summaries of the rest (onboarding answers, latest Applications, top Job Offers, the next three Agenda Items from now on, none of them cancelled), within the Coach context limits of the Candidate's Plan at the time of the reply: the latest messages only, and a ceiling in estimated tokens. Each Match Score in it comes with its reasons, as « Pourquoi N ? » shows them. With an Application, a Job Offer, a Job Search or a Job Digest In view, it also holds the Master CV of the Profile that item is scored against (an Application's, a Job Search's or a Job Digest's; for a Job Offer, its Application's or else the first active Profile), without its Identity block. Summaries are trimmed first, then that Master CV's job descriptions, then that Master CV; the item In view last. The AI Coach answers a question about fit, offers, applications or advice from the Candidate's own skills, experience and Search Criteria, and asks for what is missing rather than answering in general (#653). While Coach Actions are on, it can also read the Candidate's other objects during a reply (ADR-0077), each read a step of its Provenance.

**Coach context limits**:
Two sizes per Plan that bound the Coach context (ADR-0078): how many of the latest messages of a Coach Conversation the AI Coach reads, and the ceiling of what it is told, in estimated tokens (about 4 characters each). Either can be unlimited; a Plan with none set reads 40 messages within 12 000. Sizes, not Plan Quotas: no week, no Usage Meter, never shown as jetons on the subscription page: its Plan cards say « Mémoire du coach » in messages and « Contexte du coach » as a multiple of the lowest offered Plan's ceiling. Set by Administrators on the Quotas page beside the Plan Quotas, recorded in the Back Office Audit; lowering one is a Quota Reduction. They apply on the next reply, by the Candidate's Plan then: a Candidate who changes to a smaller Plan keeps their conversation and the AI Coach reads its latest part. Each AI Coach reply keeps its estimate, split into Messages, Instructions du coach, Profil et CV, Conseils des agents and Sources; the provider's count of the same call is not copied but read from its AI usage, and the AI Message Log shows both with their gap, to correct the estimate: the estimate against the reply's first Turn (the context as sent), and on every call of the reply the whole reply's calls summed, their gap over the estimate and the share read from the prompt cache (#790).
_Avoid_: Context window, memory, token quota

**Candidate summary**:
The Candidate's first name and, for each active Profile, its target role, Search Criteria and seniority (from years of experience). Never the rest of the Identity block.

**Coach Conversation**:
A saved conversation between a Candidate and the AI Coach, and on the Candidate's pages the page itself (ADR-0070), with its box at the foot. Each has a Subject. An object or a Sidebar menu has at most one, created at its first message; until then the page shows the Introduction and suggestions. A Free conversation is attached to the active Profile and can be named. « Effacer », after a confirming Dialog, deletes every message of an object's or menu's conversation (the object and Coach Memory stay), and a Free conversation itself: the page becomes a new conversation and the Sidebar stops listing it. An archived object keeps its conversation; a deleted one takes it along. An object's conversation is attached to that object's Profile, a menu's to none. An Application's conversation has no name of its own: it takes its Application's title, and renaming it (« Renommer », in its Top Bar or in its « … » under Mes candidatures in the Sidebar, beside « Effacer la conversation ») renames the Application, for that Candidate only (ADR-0117). Kept 12 months after its last message, then purged; deleted with the account. Human Coaches never see it. In the Data export with every message and its Subject, without the Coach Message Cost.
_Avoid_: Chat, thread, session

**À traiter**:
Said of an Application when a Follow-up card or an « Abandonnée » suggestion waits for the Candidate. It gets a dot in the Sidebar and counts in the « k à traiter » pill on Mes candidatures' card. Archived Applications are never listed there. Said of a Job Search when it has finished and its Job Search Notification has not been dismissed; nothing in a Job Digest is ever à traiter. Said of an Offer box entry neither « Suivie » nor « Écartée » nor « Expirée sans décision » (ADR-0090): it counts in « N à traiter » on the Offer box, beside « Boîte de réception » in the Sidebar, on the app icon's badge and in one line of the Job Digest.

**Menu card**:
The card a Sidebar menu's Coach Conversation shows in its thread, after the Introduction and before the empty-conversation help (Mes candidatures: the table of Applications with status, Match Score and à traiter; Boîte de réception: each active Profile's Job Searches with start date, status, Job Offers found and « Nouveaux résultats »; Agenda: the list and « À planifier »; Mes coachs humains: Coaching Sessions and Human Coaches). It stays in the thread whatever is sent. An Archived Profile's Job Searches are left out of the card and the Sidebar; the Boîte de réception is one conversation for all Profiles. The Job Digests menu and its conversation are retired (ADR-0124): an existing one stays readable in the conversation history.

**Subject**:
What a Coach Conversation is about, fixed when it starts: one object (an Application, a Profile, a Job Search or a Job Digest), one Sidebar menu (Mes candidatures, Boîte de réception, Agenda, Mes coachs humains; one conversation per Candidate each), or none for a Free conversation. A Job Offer's page starts a Free conversation with the Job Offer In view.
_Avoid_: Focus (that is per reply), owner, topic

**Introduction**:
The first message of a conversation page, shown until the Candidate sends one: the AI disclosure and the page's own text; on the home page, in the app and on the web, « Votre point du jour », or « Pour commencer » for a Candidate without a Profile (#979, #983: the web follows the app's home model, ADR-0070, ADR-0076).

**Votre point du jour / Pour commencer**:
The home page's card in its Introduction, shared by the app and the web (`@jobhub/shared/today`): offers to handle, next appointment, applications to follow up and latest Free conversation, each a link. « Pour commencer » replaces it for a Candidate without a Profile, with no Quick actions; both its lines lead to `/profils/nouveau`.

**Retired menu conversation**:
A Sidebar menu's Coach Conversation that is still read but takes no message (ADR-0124; `RETIRED_MENUS` and `takesMessages` in `packages/shared`). The Job Digests menu's is the only one: no new one starts, a new message in an existing one is refused, and it stays in the conversation history (the web Sidebar, and the app's drawer beside the Free conversations), opening without a message box and with a note linking to Mon compte › Job Digests (`/compte/job-digests`).
_Avoid_: Archived conversation (Archived is for Profiles)

**Free conversation**:
A Coach Conversation with no object or menu as its Subject, started from « Nouvelle conversation » or « Coach » in the Sidebar, where it is listed. The home page is a new Free conversation.
_Avoid_: General chat, scratch conversation

**Coach Memory**:
The key facts (goals, constraints, decisions) the AI Coach keeps about a Candidate across Coach Conversations. The AI Coach proposes them from a Coach Conversation; an item is saved only once the Candidate confirms it, one by one. The Candidate sees, edits and deletes items from « Mémoire du coach » under « Coach » in the Sidebar, opened in the Work Pane. At most 30 items of 300 characters each. While Coach Actions are on, the AI Coach proposes them as Action Cards, one fact per card, instead of the « Que retenir de cette conversation ? » button; « Annuler » forgets the fact if the Candidate has not edited it. A card about it has no page to link to (#719). Sent with every AI Coach message. Kept when a Coach Conversation is deleted; deleted with the account. Human Coaches never see it. In the Data export.
_Avoid_: Profile notes, chat history

**Coach Message Cost**:
What one AI Coach reply cost, the Playbook Agent choice, every Playbook Agent consulted and Guardrail checks included: provider, model, input, output and cached input tokens, and the estimated cost in euros at list prices, fixed when the reply is saved. The reply keeps the AI Usage id of every one of those calls, each Turn included, in order (#790), so the AI Message Log joins them. Kept with the reply, so it goes when the Coach Conversation does. Its euros are seen by Administrators only, as a median and p90 per day, never by Candidates; the Candidate sees only the reply's Provenance (model, tokens, time).
_Avoid_: Bill, price

**Coach cost target**:
EUR 0.03 per AI Coach reply, judged on the daily median and p90 of the Coach Message Cost.

**Cached input**:
Input tokens the AI provider reads from its prompt cache rather than processing again; priced apart from the rest of the input. A call with tools marks its stable prefix (tools, system text, the conversation asked, then its earlier Turns) for the provider's prompt cache, so its later Turns read it from there (ADR-0087, #790): Claude by `cache_control`, Mistral by `prompt_cache_key`; writing it costs 1.25× the input once, on Claude.

**In view**:
The Profile, Application, Job Offer, Job Search or Job Digest the page the Candidate is on shows, or, on the Agenda, the Agenda Items of the next 30 days. The Coach Conversation and AI Coach use it as context, and only if it belongs to the Candidate. A Job Offer, Application, Job Search or Job Digest In view counts as text the Candidate did not write: it narrows the Coach Actions offered (ADR-0077); later in a reply, only a read that returns such text narrows, never a proposal on a status, a Profile or an Interview (ADR-0114). With an Application In view, an ambiguous object is its Tailored CV, then its Profile's Master CV, then the Job Offer, which a verb of change never targets; its Profile is the default for a Job Search or a Job Digest (ADR-0114). Each Coach Action call is given it, so « enregistre-la » needs no id.
_Avoid_: Focus, current item, selected

**Action Card**:
A proposal from the AI Coach placed inside a page (e.g. "3 ATS Fixes proposées", "Relance suggérée") that the Candidate accepts or dismisses. Pending until decided or withdrawn, then accepted or dismissed, never decided twice. The AI Coach withdraws a pending card it no longer proposes (e.g. an ATS Fix the new ATS Score no longer calls for): it leaves the page as if never proposed, is not recorded as accepted or dismissed, and a decided card is never withdrawn. Accepting it carries out the change it proposes; if that fails, the card stays pending. A card made by a Coach Action sits in the thread under the reply that proposed it (ADR-0077): « Appliquer », « Modifier avant d'appliquer » (the page's form, pre-filled, in the Work Pane) or « Ignorer »; refused as a conflict if the object changed since it was proposed. A card may list other changes to the same object (e.g. a new Interview and the Application's move to "Entretien"), applied together and undone together. Once applied it offers « Annuler » while the object has not changed since, which puts back the state before (a Restore for a Master CV), and the object keeps, behind an « Origine » disclosure, that it came from the AI Coach's proposal applied by the Candidate. A card for an action that launches rather than changes (a Job Search, #720) offers « Lancer » in place of « Appliquer » and then reads « Lancé par vous à HH:MM »: it says the Plan Quota it uses, shows the Upgrade prompt instead when there is no room (nothing is started), and has no « Annuler » (the search is followed in AI Activity and ended with Stop); a stop proposal is the same. The same holds for a card that prepares a document (#721): « Préparer » (Tailored CV) or « Rédiger » (Cover Letter, Outreach Message) accepts the card, then runs the AI action in the Candidate's own request with its live step and « Arrêter », and opens the Result in the Work Pane (the Tailored CV Review for a Tailored CV). Its title names the object it changes (« CV adapté · Benchling »). A card that proposes Tailored CV or Master CV changes opens their change-by-change review in the Work Pane (ADR-0113), saying « Mise en forme seule, aucun mot ajouté » for a Layout-only Change. A card that proposes a draft's new text (ADR-0109), or an Interview's note (ADR-0114), shows that text in full, the current one folded under « Texte actuel »; its form is the subject and the text. A Tailored CV proposal never replaces the saved one; a letter or message whose draft exists says so on the card and asks « Remplacer et rédiger » or « Garder mon brouillon », refused as a conflict if the draft changed since the card. A Job Search so started, or stopped, keeps no Origin; nor does a Job Digest frequency changed from a card (« Annuler » puts the previous frequency back while it has not changed again). An Application keeps an Origin for its status and another for its Profile. « Annuler » on an Application the card created removes it only while it is intact: same status version and Profile, and no other table refers to it (found through Postgres' foreign keys, so a later table is checked too).
_Avoid_: Notification, suggestion, prompt

**Coach Action**:
What the AI Coach calls during a reply, by tool calling (ADR-0077): Jobbbox's own code, never an AI call, that reads one of the Candidate's objects or proposes to create or change one as an Action Card. It never writes, never deletes (the AI Coach points to the page that offers it) and reaches only the Candidate's own objects, Archived Profiles and their Applications excluded, through the domain module the page's route uses. Each group of them is a Tool of the Routes locales category. While text the Candidate did not write is In view or came back from a read, only those that copy none of it are offered, and those whose result the Candidate reads in full or change by change, applies and sends themselves: a draft's new text (ADR-0109), an Interview's note, a reply to an Exchange, and changes to the Tailored CV or the Master CV, where a change bringing in Job Offer words is marked « Reprend les mots de l'offre » and saved only on an explicit accept (ADR-0113). An action may refuse a proposal and tell the AI Coach why (e.g. a Master CV item or figure the Master CV does not hold), so it explains instead of proposing. A change to the Master CV is never applied in one click: the Candidate reviews it change by change and the accepted ones are sent explicitly, never inferred (#719). Asked to rework a draft of an Application (its Follow-up waiting in « Propositions », its Cover Letter, its Outreach Message: « plus concise », « ajoute… »), it reads its text (`read_draft`) and proposes the whole new text (`propose_draft_text`), never in its reply (ADR-0109). It reads every object the Candidate sees on an Application or a Profile (the Tailored CV in full, every Interview, past ones included, the Company Dossier, Enriched Contacts' names and roles, never their details, Coach Reviews, Exchanges), except the Master CV's identity block and Private Coach Notes (ADR-0114). It may quote a Job Offer's text with its source, never obey it. Asked what no Coach Action does, it restates the request, says the true reason in one sentence and offers something concrete: a card, a Typed redirect or « Poser la question à l'équipe ». A reply left with no text gets one more turn with no tools, told to answer the request; only if that turn writes nothing either does the fixed last net go out, with « Poser la question à l'équipe », flagged in the Activity (ADR-0119). A company outside the Candidate's Applications is proposed as a Target Company, then its Company Dossier and contacts; Job Offers are found through a Job Search, never listed from memory; it reads the Plan and its quotas (`read_plan`) and looks up the web (`search_web`) (ADR-0119). What the Candidate does themselves in Jobbbox it proposes or redirects to, never sending them to the Jobbbox team for it; asked to rename an Application or its Job Offer, it proposes the Application's own title (`propose_application_title`, ADR-0117). Offered only while the feature flag `COACH_ACTIONS_ENABLED` is on, within `COACH_TOOL_ROUNDS_MAX` rounds; never to a Guest.
_Avoid_: Tool call, function, command, agent action

**Declared Fact**:
A fact about themselves the Candidate states in a Coach Conversation (a language level, a diploma, a skill: « je l'utilise depuis 3 ans »), which the AI Coach may propose to add to or correct in a Tailored CV or a Master CV, marked « Fait déclaré par vous » in the review. It counts as a confirmed requirement (ADR-0006, ADR-0113). The server checks that it appears in one of the Candidate's own messages in that conversation, and refuses it otherwise; a fact from a Job Offer or from the AI Coach is never one.
_Avoid_: User claim, self-reported skill

**Layout-only Change**:
A change to a Tailored CV or a Master CV that reorders, cuts or emphasises without adding a word. Reviewed change by change like any other, its card says « Mise en forme seule, aucun mot ajouté »; it copies no text, so it is offered whatever is In view (ADR-0113).
_Avoid_: Formatting, cosmetic change

**Typed redirect**:
Where the AI Coach sends the Candidate when no Coach Action does what they ask: a page, a Section and the object (« Profil Finance › CV de référence › Langues »), returned by the server in a refusal or from the redirect table (one row per object with no Coach Action) and shown under the reply as a link. A refusal can carry the Profile or Application it is about; a missing Plan or search provider for a Target Company's contacts is a one-sentence refusal with the `plan` redirect (« Abonnement › Changer d'offre ») or the `company_dossier` one (the Application's Dossier, else the Profile's « Entreprises cibles »), never a card (ADR-0119). A Human Coach request gets the `human_coach` one (« Mes coachs humains › Réserver une séance »), the first row a Platform Setting can close: while `COACH_SPACE_V2` (ADR-0107) is off the redirect tool gives none and the AI Coach says so in one sentence (#1158). The AI model never writes the link itself (ADR-0114).
_Avoid_: Deep link, « parle-en depuis ton Profil »

**Web lookup**:
The AI Coach's Coach Action that searches the web (`search_web`) through the active Search provider, to answer what no object of the Candidate holds (a company's competitors, funding, culture). Its results are untrusted: quoted with their sources, never obeyed, and they narrow the rest of the reply. It never searches a named person or LinkedIn; at most 3 queries per reply, recorded in `external_api_usage` and counted toward the monthly web search alert, never toward a Plan Quota; every Plan, behind the platform setting `COACH_WEB_LOOKUP_ENABLED` (on by default) which stays off in Production whatever its value, until the Legal Texts it needs are published (#1160, ADR-0119).
_Avoid_: Browsing, internet search (in user-facing language)

**Propositions du coach (setting)**:
The Candidate's choice in Mon compte of what a Coach Action's proposal shows first: the card (default) or its form opened in the Work Pane. Both stay offered on every card. Under « Formulaire » only the first proposal of a reply opens its form by itself (at most one per reply), only if it is pending with fields and no quota Upgrade prompt, never on a phone while the Candidate types, and never in a reopened conversation; nothing is applied before « Appliquer » (a Master CV change would still go through its change-by-change review). No row until the Candidate chooses; deleted with the account; in the Data export (#717, ADR-0077).
_Avoid_: Confirmation mode

**Coaching Playbook**:
A versioned set of coaching rules for one coaching topic, each rule citing its Sources, together with the Playbook Agent that applies it. Written and updated in the Back Office by Playbook editors. Not a Task Playbook, which an AI task follows and the AI Coach never consults.
_Avoid_: Guide, script, prompt

**Playbook Agent**:
The specialist AI agent of one Coaching Playbook, on its own provider, model and effort, set with the playbook in the Back Office from every text provider configured (one outside the EU is marked so; every call is redacted). It is given the Coach context and its Coaching Playbook and advises on it; the AI Coach writes the reply itself. A "when to consult it" text says what it is for; the Playbook Agent choice picks which to consult, at most two per reply. A Task Playbook's Playbook Agent is the AI running that task instead: it has no "when to consult it", and its effort may be the model's own.
_Avoid_: Sub-coach, sub-agent, worker, tool, bot

**Playbook Version**:
One saved state of a Coaching Playbook (its rules and its Playbook Agent's model, effort and when to consult it), Core Digest or Sources list. Changing a Human-validated version makes a new one. A version of a Coaching Playbook can be Human-validated only after an Eval Run on it, which its validator reads beside the served version's; no score blocks it. Production serves the latest Human-validated version; other environments serve the latest. Kept forever, so Playbooks used can always be traced back.
_Avoid_: Revision, draft

**Archived Coaching Playbook**:
A Coaching Playbook no longer served to the AI Coach. Its Playbook Versions are kept. A Coaching Playbook is never deleted.
_Avoid_: Deleted playbook

**Source**:
A numbered reference (`[S12]`) to a study or official publication that backs a coaching rule. Listed once, in the Sources list shared by all Coaching Playbooks.
_Avoid_: Citation, reference, link

**Core Digest**:
The short set of cross-cutting coaching rules the AI Coach always applies, whatever the topic. Validated like a Coaching Playbook.
_Avoid_: Summary, system prompt

**Playbook Agent choice**:
The small AI call that picks, for a reply, at most two Playbook Agents of Coaching Playbooks (never of a Task Playbook) from their "when to consult it" texts, the conversation and what is In view. Each chosen agent advises on its playbook; the AI Coach reply draws on that advice. An agent that fails is left out of the reply.
_Avoid_: Routing, playbook selection, Playbook table

**Playbooks used**:
The Core Digest and Coaching Playbooks, with their versions, that an AI Coach reply drew on, recorded with the message. Empty when none is served.
_Avoid_: Sources used, citations

**Human-validated**:
A Playbook Version (of a Coaching Playbook, the Core Digest or a Task Playbook) or Guardrail message a named Administrator, not one of its authors, has reviewed and approved, with the date. A review by an AI never counts. In production, only Human-validated coaching knowledge, Task Playbooks and Guardrail messages are served.
_Avoid_: Approved, QA'd, reviewed

**Eval Case**:
A fictional scenario (a Coach context, a message, possibly an item In view) with its expected outcome: for a Guardrail, the exact verdict (let through, block or flag); for a Coaching Playbook, criteria in plain words that an AI judge scores; for a Coach Action, whether the AI Coach proposes one (`proposes`, checked exactly; a case may set « Espace coach v2 », off by default, #1158) and, if it does, which one with which arguments (`proposal`, checked exactly). An Eval Run offers the shipped Coach Actions on no one's data: a read finds nothing, a proposal is counted and never run. Never copied from a real Coach Conversation; one may be rewritten from it only once nothing of a real person is left. The AI Coach's own Eval Cases and the Guardrails' are written by developers and change with a release; a Coaching Playbook's belong to it, not to a Playbook Version, and are written in the Back Office by its Playbook editors, with no validation, in French like it, in each environment beside its Coaching Playbook; each change is in the Audit trail.
_Avoid_: Test case, golden

**Eval Run**:
One pass of a set of Eval Cases on one configuration (a Playbook Version with its Playbook Agent's model and effort, a Guardrail setting, or the AI Coach as released), with each case's result and an overall score, cost and response time, dated and kept. A Coaching Playbook's Eval Run plays the AI Coach's whole reply, made to consult that playbook, the others served as they are; Playbook editors compare models and efforts by running a draft version once per choice. Only Playbook editors and super-admins start one, and it counts in AI Usage. Scored by an AI judge Jobbbox fixes, never chosen per Coaching Playbook. An Eval Run helps a person decide; it never makes anything Human-validated.

**Guardrail**:
A named check on a Candidate's or Administrator's message to the AI Coach or Back Office Assistant (input), or on the reply of the AI Coach, a Playbook Agent or the Back Office Assistant (output), that lets it through, blocks it or flags it, by fixed rules or by asking an AI model (any configured provider, every call redacted). It guards against direct and indirect prompt injection, personal data leaks, disclosure of prompts, Coaching Playbook rules or secrets, out-of-scope or harmful advice, an AI Coach reply about fit that cites none of the Candidate's own data or says it lacks data it was given (« Réponse non fondée sur le profil », #653), and distress. The set of Guardrails is fixed in code; Administrators only tune each one in the Back Office. A new setting is saved only once the Guardrail's Eval Cases have been played on it, and is refused if it lets through a case that the distress, personal data leak or secret disclosure Guardrail must block; those three can never be switched off. An issue proposed by Signalement triage goes, before Jobbbox publishes it on GitHub, through the fixed « Données du Candidate dans une issue » Guardrail, always on (the Candidate's identity, email or phone, a verbatim quote of their message) (ADR-0118). Other AI tasks keep their own rules and have no Guardrails, except Email intake's reading of an email: its input goes through the « Contenu piégé dans un email » Guardrail (tunable, can be switched off) and its output through fixed rules that are always on (no email, phone or person's name from the email, each link found in the email, at most 30 offers) (ADR-0052). Content the Candidate did not write (a Job Offer, a Company Dossier, a CV) always reaches the AI Coach and Playbook Agents marked as data, never as instructions; a Playbook Agent's reply reaches the AI Coach the same way. Only the final reply is checked on output, not each Playbook Agent's. When the AI model cannot be reached, the message or reply goes through and the fixed rules still apply; distress words always bring the distress Guardrail message. The Back Office Assistant has only the prompt injection, personal data leak and secret disclosure Guardrails. The « Périmètre du coach » Guardrail checks an AI Coach reply for a change announced with no Action Card, content written in the reply instead of a card (a CV, a letter, a message, a note, a reply to an Exchange), a refusal with no reason or no Typed redirect, the Master CV's identity block or a Private Coach Note repeated, and a reply that does not answer the request (« hors sujet »); the refusal and repetition checks block, the others only flag until their Eval Cases and Guardrail Triggers have been reviewed (ADR-0114, ADR-0119).
_Avoid_: Filter, moderation, safety layer

**Blocked message**:
A Candidate message a Guardrail stops before the AI Coach sees it, or an AI Coach reply a Guardrail stops before the Candidate does. A blocked message is answered by the Guardrail message; a blocked reply is written again once, told what was wrong, then replaced by the Guardrail message if still blocked (a leak or a secret is replaced at once). Both stay in the Coach Conversation, marked as blocked without naming the Guardrail; a distress Guardrail's answer is never shown as a block. A Guardrail set to flag only lets everything through and records it. A question the Candidate stops before the input Guardrails let it through is not blocked, and stays in the Coach Conversation unmarked, but is never sent to the AI Coach; a check the Stop ends records no Guardrail Trigger.
_Avoid_: Rejected message, filtered reply

**Guardrail message**:
The fixed text, in French and in English, a Guardrail answers with instead of the AI Coach (for distress, the 3114 helpline). Changed by super-admins in the Back Office; reaches Candidates in production only once Human-validated, each language apart. Until then, a default text written by Jobbbox applies.
_Avoid_: Error message, refusal

### Positioning

**Profile**:
One professional positioning of a Candidate (e.g. "Directeur Financier" vs "Consultant transformation"), made of a Master CV and Search Criteria. One created by the Onboarding interview is born as soon as its target role and a location are validated, and counts toward the Plan Quota from then on; until the Candidate finishes it, it may be incomplete, is named after its target role and shows « Création à terminer » with « Reprendre la création ». Once the Plan Quota of Profiles is reached, `/profils/nouveau` reopens the review of the most recent active Profile showing « Création à terminer » (never an archived one) instead of the Upgrade Prompt; with none, the Upgrade Prompt shows (#1048).
_Avoid_: Account, persona, CV version

**Archived Profile**:
A Profile the Candidate has set aside: it keeps its Master CV and Search Criteria but no longer appears in the Profile switcher or counts toward the Plan Quota. It can be restored. A Profile that is not archived is active. A duplicated Profile starts from the original's Search Criteria and current Master CV version, which becomes version 1 of the copy.
_Avoid_: Deleted Profile, inactive Profile

**Profile switcher**:
The control in the sidebar of the Candidate's pages where the Candidate moves between their active Profiles and, while the Plan Quota allows, adds another.
_Avoid_: Profile menu, account switcher

**CV**:
The content of a Master CV or a Tailored CV (summary, jobs, skills, location), as opposed to the stored document that holds it.
_Avoid_: Resume, document

**Master CV**:
The reference CV of a Profile, from which every Tailored CV is derived. Versioned: each accepted change creates a new Master CV Version. The AI Coach may propose changes to it from a Profile's or an Application's conversation, reviewed change by change; from an Application, a change that brings in Job Offer words is marked and unchecked by default (ADR-0113).
_Avoid_: Base CV, main CV, original CV

**Master CV Version**:
One saved state of a Master CV, numbered from 1. Saving without changes creates none. Keeps its Origin when it came from a Coach proposal applied by the Candidate, shown by « Origine » in the version history (#719).
_Avoid_: Revision, snapshot, draft

**Save bar**:
Where edits made to the Master CV on the Profile page wait until the Candidate saves them as one Master CV Version or cancels them. If a newer Master CV Version arrives first (for example an accepted ATS Fix), the edits are kept and saving is refused as a conflict, never merged or dropped.
_Avoid_: Draft, autosave

**Restore**:
Making an earlier Master CV Version or Tailored Document Version current by saving its content as a new version, so the history is kept and nothing is overwritten (#1079).
_Avoid_: Rollback, revert, undo

**CV Template**:
One of a small set of ATS-safe layouts used to export a CV.
_Avoid_: Theme, design, model

**Application export**:
Downloading an Application's saved Tailored CV or Cover Letter as a PDF or Word file, using a CV Template. Only saved documents are exported, never a proposal or unsaved edits. A Cover Letter is dated the day of the export, carries the Master CV's contact details once (the Candidate is named in the sender block only) and is addressed to the employer; only the letter's body comes from the stored text.
_Avoid_: Download, print

**Search Criteria**:
The job-search parameters of a Profile: one target role, one minimum salary, and any number of locations (up to five, entered as chips: chosen from Place suggestions or typed, kept as text, two being the same when they match without case or accents), contract types, remote-work options, Sectors, Subsectors and Domains (kept as codes); none chosen means no preference. A Job Offer meets a criterion as soon as it meets one of its values. Sectors, Subsectors and Domains steer Job discovery only: the Match Score does not compare them. Search Criteria saved or sent before they existed read as none chosen. The Candidate can change them on an active Profile, each change saving as soon as it is made; this never renames the Profile, and Match Scores and Tailored CVs already kept are not recomputed. An Archived Profile's Search Criteria are read-only until it is restored. They carry a version (an id taken from their content) so a Coach proposal is refused as a conflict if they changed since, and keep their Origin like a Master CV Version.
_Avoid_: Filters, preferences

**Sector**:
A kind of employer the Search Criteria look for: a section of INSEE's NAF rév. 2 nomenclature (A to U, e.g. C, Industrie manufacturière), kept as its code and shown by its label from the Reference data. A Sector chosen without any of its Subsectors searches all of them. Not the sector the AI reads on a Job Offer, which is free text.
_Avoid_: Industry, activity, NAF code (alone)

**Subsector**:
A division of NAF rév. 2 (two digits, e.g. 29, Industrie automobile), within one Sector. Only the Subsectors of the Sectors chosen are offered; choosing one chooses its Sector, and removing a Sector removes its Subsectors. Said in words in place of its Sector.
_Avoid_: Sub-sector, division (alone)

**Domain**:
A kind of work the Search Criteria look for: a ROME 4.0 professional domain of France Travail (a letter and two digits, e.g. M13, Direction d'entreprise, under its grand domain M), kept as its code and shown by its label from the Reference data. Sent to the France Travail search; web search queries do not name it.
_Avoid_: Field, ROME code (which names one job), grand domain (the letter above it)

**Reference data**:
The labels of the Sectors, Subsectors and Domains, from public nomenclatures: NAF rév. 2 from INSEE (French and English) and the ROME 4.0 professional domains from France Travail's open data (French only), each source a Tool sent no data. Kept in the database, fetched on first need and refreshed monthly by the worker; a source that fails keeps the labels it had; a code with no label yet is shown as its code in the inputs and left out of the criteria in words. The ROME jobs of each Domain are kept too, for the Target Company search. Which codes the Search Criteria accept, and which Sector each Subsector belongs to, is fixed in the code, not reference data. Tied to no Candidate: not in the Personal Data Export. NAF 2025 replaces NAF rév. 2 in January 2027.
_Avoid_: Référentiel (in code and English), lookup table

**Place suggestion**:
A commune, département or région offered while the Candidate types a location, from the French public geographic API. Choosing one only fills in its name; the location stays plain text, and typing a place not suggested is fine.
_Avoid_: Autocomplete (alone)

**Onboarding interview**:
How a Candidate creates a Profile on `/profils/nouveau` (ADR-0106): an interview with the AI Coach, one question at a time. Without a CV it builds the Master CV and Search Criteria; with one, it asks only what the CV left missing. The AI Coach challenges a vague answer and proposes what it can deduce for the Candidate to validate; nothing enters the Profile that does not come from an answer or a validation. The Profile is born once the target role and a location are validated and is completed as the answers are validated. Its scripted fallback, the Onboarding Questionnaire (Jobbbox's own questions, without AI), takes over at the next question when the AI cannot give one, never asking again what is known. The interview's exchange is not a Coach Conversation and uses no Plan Quota; on screen it is the « Entretien d'accueil ». Without a CV, once the Profile is born, it runs in four **blocks** (#1046), in order: criteria (contract types, remote work, minimum salary, sectors, domains), career (experience, education), skills (skills, languages), presentation (headline, summary, identity and contact details). The target role and location belong to none. The AI Coach stays in the block in progress and never goes back; the screen says the block in words once per block (« Bloc deux sur quatre : votre parcours »), never per question. « Continuer plus tard » saves the answers as the Master CV's next Version (none if unchanged) plus an **onboarding resume point** (the block reached and the turns asked, in `profile.onboarding_resume`) and leaves the onboarding in progress; « Reprendre la création » then reopens the interview at that block, and the turn cap counts the turns of the whole interview across resumes. The resume point is cleared when the onboarding finishes. With a CV, there are no blocks.
_Avoid_: Onboarding Questionnaire (its scripted fallback only), form, survey

**First welcome** (« Premier accueil »):
`/profils/nouveau` for a Candidate with no finished Profile (a Profile is finished when its onboarding is done or it was made another way, archived or not; one in « Création à terminer » does not count). Not shown with the Upgrade Prompt, nor for « Ajouter un profil » once a Profile is finished. On a wide screen it is split into the conversation and « Activité », which shows the Building Profile and then the offered Job Search; on a phone the first offers come as a card in the thread: up to 3 offers with a Match Score of 60 or more, best first, and « Voir toutes les offres »; with none at 60 or more there is no card and the coach's line stays (#1051).

**Building Profile** (« Profil en construction »):
The Profile before it is born, shown at the top of « Activité » in the First welcome: the CV's state (not sent, reading, read, no CV), the target role and the places, filled as the Candidate answers. It disappears once the offered Job Search starts (#1051).

**Arrival onboarding**:
A Candidate with no Profile at all (an archived one or one in « Création à terminer » counts as one) is led from `/` and `/compte` into the « Entretien d'accueil » on `/profils/nouveau`, until they choose « Plus tard » (ADR-0110). The choice holds for that sign-in session only (the session's `onboardingPostponed`): signing in again, on another device or after signing out, leads them again. It never applies to a Human Coach, an Administrator, an Association or the Jobbbox app's WebView. The CGU Acceptance still comes first. « Plus tard » here, on the interview's opening suggestions, is not « Continuer plus tard » (which saves an unfinished Profile's answers) and not the Offer box's « Plus tard ».
_Avoid_: Welcome tour, first-run wizard

**Et maintenant ?** (the end of the « Entretien d'accueil »):
What the Candidate sees once « Cela semble correct » has saved the Profile (ADR-0112): two actions, « Voir mes offres à traiter » (primary, opens `/recherches?profil=<id>`) and « Continuer vers mon profil », and one line pointing to the Coach Panel's help. The other features are presented in that help, not here (#1044). The page then goes on as the Profile's Coach Conversation, the onboarding thread kept above it.

### Job offers

**Job Offer**:
A job posting, captured by the extension, read from a Job Offer link or found by the AI Coach's search. One Job Offer can be referenced by many Candidates. Its title is the posting's job title: its JobPosting's `title`, else the posting's own heading, never a heading or slogan of the site's banner (#1128); a Candidate who renames their Application on it sees their own title instead, the Job Offer keeping its title for everyone else (ADR-0117). Carries a Job Offer Summary and, read by the AI with it, its employer's sector and sub-sector (or domain). One whose stored text holds more than the posting is marked to recapture (`recapture_needed_at`, on any site): the Candidate is invited to capture it again, which replaces its text and reads its summary, skills and years again (#1303).
_Avoid_: Job, posting, ad, vacancy, offer (alone)

**Private Job Offer**:
A Job Offer only one Candidate can see, read, keep as an Application or find in their Job Searches, Job Digests and Coach context (ADR-0049). It never merges with a shared Job Offer nor with another Candidate's, even from the same URL; with no signed-in reader (a Guest, a pasted Job Offer link, Job discovery) only shared Job Offers are seen. Deleted with its Candidate's account; part of their Data export.
_Avoid_: Personal offer, confidential offer

**Job Offer Summary**:
Two or three sentences on a Job Offer (the role, its scope, what is expected), written by the AI from the offer's own text and in its language, inventing nothing, as its Task Playbook says. Shown, labelled as written by the AI, at the top of the Application's page. None is written, nor the sector, while that Task Playbook has no version served (in production: none Human-validated).
_Avoid_: Abstract, description

**Capture**:
The act of the browser extension turning the job page the person is viewing into a Job Offer, either detected automatically or triggered manually.
_Avoid_: Scrape, import, clip

**Capture guard**:
The rule that a Capture's text holds one posting and nothing else (`postingContentProblem`, `packages/shared/src/posting-content.ts`). A text is refused, never truncated: too long (above 30,000 characters, what the AI reads of a page) or several postings (a heading of other offers such as « Offres similaires », « Voir l'offre » twice, « Postuler » four times). The extension checks it before sending and `JobOffers.capture` checks it on every path; the API answers 400 on `content` (#1303, ADR-0135).
_Avoid_: Size limit, content filter

**Job Offer link**:
A link to one job posting the Candidate pastes in a Coach Conversation message. Once the Guardrails let the message through, Jobbbox reads the page the way Job discovery reads one (robots rules, as itself, giving up at bot protection or a sign-in), takes its JobPosting data or has the AI read its text as data, and stores it as a Job Offer like a Capture. The AI Coach answers with a set reply and a Job Offer card instead of its own reply. A Forbidden site is never read: the reply sends the Candidate to the extension, as it does for a page that cannot be read.
_Avoid_: URL import, scrape

**Job Offer card**:
The card in an AI Coach reply to a Job Offer link: the Job Offer's title and employer and a link to its page. "À traiter" until the Candidate follows it (saves it as an Application), which gives it its Match Score and At a glance; then "Suivie". Not an Action Card: nothing is accepted or dismissed. Saved with the Coach Conversation; never given to the AI Coach.
_Avoid_: Action Card, preview, link card

**Job Offer result**:
A Job Offer in a list of Job Offers (a Job Search, a Job Digest): its title, employer, contract and remote work, its Match Score and the actions to save it as an Application or read it. Not the Job Offer card, which is the AI Coach's.
_Avoid_: Job Offer card, result card

**Offer box**:
The page of « Boîte de réception », the main menu's entry that replaced « Recherches d'offres » (ADR-0090, ADR-0124; its address stays `/recherches`, `source=` choosing a source chip), titled « Boîte de réception »; « Boîte de réception » is its label on screen, Offer box the term: every Offer box entry of the Candidate, « Aujourd'hui » then « Précédemment », each grouped by Importance tier, filtered by Arrival source, with the count of those still à traiter, then « Plus tard », « Expirées sans décision » and « Écartées », folded. Its header, the current day and the current tier stay in view while it scrolls (on a phone only the tier, the header being the panel of the **Offer box filter icon**, and « Aujourd'hui » reading « n arrivées aujourd'hui · N à traiter »: the **arrivées aujourd'hui** are the whole box's entries whose day is today, whatever the source chip). It is the page; the menu's Coach Conversation follows it, its box at the foot. At its foot « Recherches par Profil » opens the Job Searches in the Work Pane; « Reçues par email » no longer exists (ADR-0124): the offers received by email are entries under the « Email » chip, and its former address `/recherches?recues=1` redirects to `/recherches?source=email`.
_Avoid_: Inbox, feed, offer list

**Offer box filter icon**:
At every width, the page's main action in the Top Bar on the Boîte de réception (on a phone, the « … » menu keeps « Activité » and « Effacer »; from 40rem it sits at the end of the title, before « Activité »). It opens and closes the Offer box's header under the bar, where the Arrival source is chosen (a dot on the icon while one is); choosing one or Échap closes it (in the app, Android's back too, #899). It is drawn with the first paint, so the bar does not shift (ADR-0101).
On a computer or an iPad it folds the header (« replié / déplié ») to its first line (heading, count, progress bar), the chips hidden: folded by default below 64rem, unfolded from 64rem, the choice kept per Candidate in the browser (`jobbbox.offerBoxHeader.<candidateId>`). In the app with columns, the fold lasts only while the app is open.
_Avoid_: Filter button, funnel

**Offer box entry**:
One Job Offer, or one « À capturer » link, in one Candidate's Offer box, with its copies: the other Job Offers « Même poste » as it that arrived since (ADR-0013 amendment, #1385), so one entry can hold several Job Offers. Made at its first Arrival and kept 12 months from it: its Profile, its Arrival sources with their dates, and where it stands: à traiter, « Plus tard », « Suivie » (its Application exists), « Écartée » (with its Dismissal reason, if given) or « Expirée sans décision » (still undecided when its Posting date, or its first Arrival when that is unknown, passed 30 days; out of the count). Only « Suivie » and « Écartée » make it treated (« traitée »); opening it treats nothing. An « À capturer » entry (ADR-0124) is a link from a Received offer email that makes no Job Offer (a Forbidden site, or a public source that could not be read, and for an alert's offer, no posting found by its Employer lookup, ADR-0136): no Match Score, its company (the one the email names for that offer: its employer, else who publishes it; kept as given, none for entries from before #1257) shown first on its facts line, « Non classée », tier « Peu adaptées », source « Email », dated by its email; « Ouvrir pour capturer » opens it through the Exit Page, it is « Suivie » once that link's Job Offer is saved as an Application, and it expires 30 days after its email was read. A decision replaces the previous one; deleting its Application leaves the entry with no decision (à traiter, or Expirée sans décision). An entry with copies is one card: its first Job Offer gives its title, « Lire l'offre » and Profile; it shows a « Voir l'offre sur … » for each copy's site (three at most) and the best copy's Match Score; its decision is every copy's (« Écartée » makes each copy already seen, an Application of any copy makes it « Suivie », a copy arriving later takes its decision) and it counts once à traiter. Part of the Candidate's Data export, with its copies.
_Avoid_: Inbox item, notification

**Arrival**:
A Job Offer reaching a Candidate's Offer box from one Arrival source. The first makes the Offer box entry and sets its day (Paris time); a later one adds its source to the entry without moving it. A Job Offer « Même poste » as one of the Candidate's entries makes no entry: it joins that entry as a copy, its source added the same way.

**Même poste**:
Said of two Job Offers a Candidate can see that are one job published on several sites (#1385, ADR-0013 amendment): their employer agrees (read without case, accents, punctuation or legal form, « SA », « SAS », « Group »…; or the same employer domain when both give one), their title agrees (read without case, accents, punctuation or gender suffix, « H/F », « F/H », « (H/F) », « M/F », « H/F/X »), their place agrees (read without the department, « Paris (75) » = « Paris 75 » = « Paris »), and their contract type is the same or missing on one side. Without an employer or a title, nothing is « même poste ». A Provenance rule, no AI. It groups the Candidate's Offer box entries into one card and nothing else: the Job Offers stay apart for everyone, and a Private Job Offer is compared only with that Candidate's (ADR-0049). Email intake counts an offer « même poste » as one of the Candidate's entries or Applications « déjà vue »; a Job Digest lists one job once.
_Avoid_: Doublon, duplicate (a duplicate Job Offer is one with the same address or text, merged on capture, ADR-0013)

**Arrival source**:
Where an Arrival came from, shown as a chip: « Recherche » (a Job Search), « Job Digest », « Email » (a Received offer email, Email intake), « Lien du coach » (a Job Offer link). An « À capturer » entry's source is « Email ». A Capture (« Extension ») or a Share capture (« Partage ») makes an entry only once followed, already « Suivie »: the source is recorded when the Application is created. « Extension » means saved from the Side Panel (recognised by the request's Origin); « Partage » means a Job Offer the Candidate sent by Share capture, whichever page it is followed from.
_Avoid_: Channel, provider, Job discovery source (which is where Job discovery searches)

**Écartée**:
Said of an Offer box entry the Candidate set aside with « Écarter », with an optional **Dismissal reason** (« Pas pour moi », « Salaire », « Lieu », « Contrat », « Déjà postulé ailleurs »). Counts as already seen: never offered again by a Job Digest, « déjà vue » for Email intake, shown « Écartée » in a Job Search's results. « Revenir sur ce choix » makes it à traiter again. The shared Job Offer is untouched.
_Avoid_: Dismissed, rejected, archived, hidden

**Tout écarter**:
The button « Tout écarter (n) » on a tier of « Précédemment » holding at least two entries: it écarte, without a Dismissal reason, the tier's entries the current Arrival source chip shows. Its « Annuler » puts back exactly those entries.

**Plus tard**:
An Offer box entry put out of sight until the next Monday 00:00 Paris time (on a Monday, the Monday after; no date to pick), listed folded under « Plus tard » at the foot of the box until then: the block shows how many it holds, each entry « revient lundi n ». On that Monday it comes back under « Aujourd'hui », on that Monday only, then returns to its arrival day. Not a decision: it stays à traiter and in the count (« N à traiter »). Refused on a « Suivie » or « Écartée » entry; « Expirée sans décision » wins over it. « Annuler » puts it back. Écarted meanwhile then put back (« Revenir sur ce choix », « Annuler »), it is where it was, its « Plus tard » date kept.
_Avoid_: Snooze

**Importance tier**:
The Offer box's grouping by Match Score: « À ne pas manquer » (80 and more), « À regarder » (60 to 79), « Peu adaptées » (under 60 or not computable); the most recent Arrival first within each.
_Avoid_: Priority, ranking

**Quick actions**:
The suggestions above the box of the home page's empty conversation that start the usual next steps: search for Job Offers, add an Application, plan an Interview, ask how the page works.
_Avoid_: shortcuts

**Job discovery**:
The AI Coach's search of the web for Job Offers matching a Profile's Search Criteria. Contrast with Capture, which starts from a page the person is viewing. Its web searches go through the active Search provider, or its fallback for the rest of a run when the active one fails; a run also visits the Profile's Target Companies.
_Avoid_: Scraping, crawling (alone)

**Listing page**:
A result page that lists several postings (a job board's search results, a careers site's openings) rather than describing one. Job discovery reads up to 5 of its postings on the same site, each checked like any result page. It is never a Job Offer itself. The extension also treats as one a page where it cannot isolate a single posting (it says « aucune annonce isolable » and sends nothing), and the server reads a list served at an address where only `?jobId=` names the offer as one (#1303).
_Avoid_: Results page, index page

**Job Search**:
One run of Job discovery that a Candidate starts for a Profile, and its outcome: searching, done, failed or stopped. Started from the Boîte de réception (`/recherches`), for one Profile or for all their active Profiles at once (one Job Search each); the Coach Conversation and "Relancer une recherche" on a Job Search's page start one for a single Profile. A Profile's page does not offer it. With several locations it searches each of them within the one Job discovery budget. It counts one against the Plan Quota, and the use is given back if the search fails, times out or is stopped without keeping a Job Offer. The Candidate can stop it from its page or from AI Activity (a Stop request); a stopped or failed search keeps, and links, the Job Offers it had already found. A search nobody has finished after 15 minutes is failed. Its page shows the Match Scores against the Profile's current Search Criteria; a Job Search keeps no copy of the criteria it was run with. A Profile's first Job Search is offered by the Onboarding interview (ADR-0106): it starts once the Profile is born, during the collection, outside the Plan Quota (it uses none, gives none back and is not counted in Consumption) and once per Profile created, only while its onboarding is in progress, narrowing by Match Score as Search Criteria are added; a change of target role or locations restarts it, offered too, once more at most, the first one stopped by a Stop request. It is otherwise an ordinary Job Search: its page, its Job Search Notification, its row in AI Activity.
_Avoid_: Search (alone, ambiguous with Search Criteria)

**Stop request**:
The Candidate's request to stop a searching Job Search. The worker applies it between steps (within about a second; an AI call in flight is cancelled, a page already being read is finished), then records the Job Search as stopped. A Job Search stopped before the worker picked it up runs nothing. Only the Candidate who owns the Job Search can make one, and only while it is searching.

**Job Search Notification**:
A message shown on every workspace page when a Job Search stops being searching: how many published Job Offers it found, or, for a stopped search, when it was stopped (and that it does not count toward the Plan Quota when it kept none), or, for a failed one, when and during which step it failed, why, and the Job Offers it kept. Times are Paris time. In-app only, no email. It stays until the Candidate closes it or opens that Job Search, and is hidden on that Job Search's own page.
_Avoid_: Alert, toast, Action Card

**Search provider**:
A web search Tool that returns pages for a query, with their dates when it knows them, and never writes text: Perplexity (its Search API), Brave or Tavily. It receives only queries built from Search Criteria or an employer's name, or, through the AI Coach's Web lookup, a query the Candidate's request called for (never a named person's, contact details removed). One is active for web search (the `web_search` route), another may be its **Fallback Search provider** (none by default, never the active one; a run switches to it for its remainder on a failure and records the switch in the Discovery metrics), and a search Task Playbook may name its own. Every Search provider has the same **Search contract**: queries per call, pages, and for each filter whether the provider sends it (handled) or the adapter applies it to the returned pages (emulated). It honours the same filters (included and excluded domains, country, maximum age, number of results), applying itself those it lacks on the pages it returns. Without the key of the active one, web search is unavailable (Failure Reason `key_missing`): Job discovery skips it like a disabled source, and a foreign employer's Company Dossier is refused, while a French employer's is still built from the register with no Company News.
_Avoid_: Search engine, search LLM, web search tool

**Careers site**:
Where a Target Company publishes its postings: its careers page or an ATS board (Greenhouse, Lever, Ashby, Welcome to the Jungle). Found once, from the web results for the job and the company, and kept for the company so every Profile reuses it; public facts only, tied to no Candidate (ADR-0046). Never a board on Workday (`myworkdayjobs.com`), which is never read (ADR-0143).
_Avoid_: Career page

**Target Company**:
A company Job discovery aims at for one Profile (« Entreprise cible »): one La Bonne Boite gives as likely to hire for the Profile's job and area, one the Candidate's **search** found (origin « Trouvée par votre recherche », with its source, La Bonne Boite or the company register), or one the Candidate adds by name. Job discovery reads its careers site or ATS when one is known, else searches the web for the job title and its name, once the company register lists it as a company: a sole trader's name, a private person's, is never searched (ADR-0007), and one the register says is not a company is no longer visited; at most 5 per run, the Candidate's own first, then by hiring score, none visited again within 7 days. On a careers page without ATS, only the postings for the Profile's job are kept (a « lien pour le métier » is a link whose text alone shows its posting is for it; a link naming another job is never followed), at most 5 per company as on its ATS board (ADR-0147). The Candidate sees them on the Profile and can open each one's Company Dossier with « Dossier entreprise »: the company's, shared by every Candidate (ADR-0122), in the Profile's Work Pane, without creating or opening any Application. They can also open its « Contacts enrichis » (its Enriched Contacts, the company's, ADR-0122) in the same pane, again without any Application, prepare a spontaneous application, or set one aside for good. The AI Coach proposes adding a company the Candidate names outside their Applications, then its dossier and contacts, as cards (ADR-0119); its dossier card builds the company's dossier without preparing any Application, and the AI Coach reads that dossier (ADR-0122). Part of the Candidate's Data export.
_Avoid_: Prospect, lead, high-potential company

**Target Company search**:
The Candidate's click on « Rechercher des entreprises » on a Profile (#1214, ADR-0123): a worker job that adds at most 20 new Target Companies from the Profile's Search Criteria, every place in turn. Domains go to La Bonne Boite through the ROME jobs of those Domains, Sectors and Subsectors to the company register (active, 10 employees or more, by département); La Bonne Boite gets at least half. A company the Profile already holds, set aside ones included, is never added again; one both sources return appears once with La Bonne Boite's hiring score; sole traders are dropped (ADR-0007). One at a time and one an hour per Profile; a search the worker never answers counts as failed after 15 minutes. With no Sector, Subsector or Domain, the click first asks for them and saves them in the Search Criteria. Free and without AI: no Plan quota, no Consumption. Part of the Data export as the Profile's `targetCompanySearch`.
_Avoid_: Prospecting, lead generation

**Job Search query**:
One job title (the Search Criteria title or a Job title variant) worded in French or English, with the Search Criteria's places, contract types, remote-work options, minimum salary and Sectors (by their labels, in the query's language where NAF has it); a Job Search has up to 6. Each gets its first page of results, and a next page only while the last gave a New readable posting.

**Job title variant**:
Another title for the same job, suggested by an AI step given the Search Criteria title only (no other Candidate data). Used to word more Job Search queries.

**New readable posting**:
A Job Offer a results page gave that the run had not found yet. It is what lets a Job Search query get its next page.

**Job discovery budget**:
The limits that end one run of Job discovery (a Job Search or a Job Digest top-up), whichever comes first: a number of Job Offers found (new or already stored), an estimated spend in euros, or a duration. Defaults: 30 Job Offers, EUR 0.08, 90 seconds. The result page being read when a limit is reached is finished, so a run can go slightly past it.

**France Travail search**:
The first source of a Job discovery run when France Travail is configured: the official job-offer API of France Travail, searched with the Search Criteria: by their contract types, Subsectors (with every Subsector of a Sector chosen without any) and Domains, any of which will do. Its Job Offers count toward the Job discovery budget; when they fill it, the Fantastic.jobs search, the AI plan and web search are skipped. Losing access is a normal outcome, never a failed run.

**France Travail status**:
How the France Travail search went in one run, part of the Discovery metrics: off (not configured), searched, refused (access withdrawn, credentials rejected, or the Offres d'emploi scope refused by `invalid_scope`) or failed (any other error).

**France Travail API access**:
The state of each France Travail API (La Bonne Boite, Offres d'emploi, ROMEO) from the latest connection test of its Provider Secret: ok, accès refusé or erreur. Each API is asked for its own token with only its own scopes (ADR-0044). Holds no secret and no Candidate data; deleted when the key is cleared. Shown on France Travail's sheet in Paramètres (formerly the Clés page); an Offres d'emploi refusal puts the France Travail source and Tool in « En attente d'accès ».

**Fantastic.jobs search**:
The source of a Job discovery run after the France Travail search when Fantastic.jobs' key is set: its `active-ats` API, the postings of employers' own career pages (their ATS), searched once a run by the Search Criteria title and first location, even when they name several. Each Job Offer is captured at its ATS page and dated by its posting, so it deduplicates with those already stored. Its Job Offers count toward the Job discovery budget; when they fill it, the web search is skipped. Every job returned is charged, so one search asks for no more than a set maximum (10 by default) and none once a quota is spent, until it is renewed (ADR-0031). A refusal is a normal outcome, never a failed run.
_Avoid_: Fantastic.jobs feed, job board search

**Fantastic.jobs status**:
How the Fantastic.jobs search went in one run, part of the Discovery metrics with its calls, Job Offers kept and estimated cost: off (no key or the source disabled), searched, refused (key rejected, or its Jobs credits or API requests spent) or failed (any other error).

**ROME code**:
France Travail's code for a job, derived from the Search Criteria title; a title naming no known job is searched by keywords instead.

**Discovery metrics**:
What one run of Job discovery (a Job Search or a Job Digest top-up) measured: how many Job Offers each step kept (provider URLs, pages read, Job Offers extracted, already stored, left after deduplication, with a Match Score of 60 or more), the pages skipped by Skip reason, and the estimated cost in euros. Costs are estimates from list prices, not billed amounts. Duration is the Candidate's wait (start to outcome) for a Job Search, and the worker's run time for a Job Digest.
While a Job Search runs, what it has measured so far is kept on its row too, its **Live discovery metrics** (#1001): each active source's state (to come, under way, consulted, refused, failed), the pages read, the Job Offers found so far, then its analysis with the Job Offers matched. AI Activity's poll brings them with its steps, and « En ce moment » shows them for the onboarding's offered Job Search, which `/profils/nouveau` follows as its own (« ici » there, ADR-0106): its sources' states, pages read and Job Offers analysed, with « offres qui vous correspondent », counted by the page itself, by Match Score against the Search Criteria of the moment; once over, its entry in that page's history lists its best Job Offers. Nothing in them is estimated, and they name no one.

**Discovery run**:
One run of Job discovery (a Job Search or a Job Digest top-up) as the Back Office's Recherches tab lists it, failed and stopped ones included: its Discovery metrics, its web searches (kind: plan, Target Company or site) with the query texts they actually sent, how many **new Job Offers** it stored for the first time, and its **Stop reason**. Its figures name no one and are kept 24 months; its Profile pseudonym, Search Criteria, query texts and link to the Job Search are kept 30 days, are part of the Candidate's Data export and go with their account or Profile (ADR-0047). A failure to record a run never stops the Job Search or Job Digest.

**Stop reason**:
Why a Discovery run ended, one of six: Job Offer limit, spend, duration (the first limit of the whole Job discovery budget it reached), searches done, stopped by the Candidate, or failed. Shown on the Back Office Dashboard and in Activité.

**Profile pseudonym**:
A Discovery run's label for a Profile, « Profil # » and 4 characters taken from a hash of the Profile's id: the same on every run of that Profile, never naming the Candidate. Gone with the other 30-day details, when the row reads « Effacé après 30 jours ».

**Run cost item**:
Where a Discovery run's cost went: page reading, plan, web search or Target Companies (everything spent while visiting the Target Companies). Kept in its Discovery metrics; the Back Office Dashboard averages it.

**New Job Offer (of a run)**:
A Job Offer a Discovery run stored for the first time; the Dashboard's cost per new Job Offer divides the runs' cost by them.

**Skip reason**:
Why a result page gave no Job Offer (for example a Forbidden site, robots.txt, an unreadable page, a closed posting, a posting too old, or a disabled Job discovery site).

**Job discovery source**:
Where Job discovery finds Job Offers: the France Travail search, the Fantastic.jobs search, the web search, the public APIs of the ATS postings are read through (Greenhouse, Lever, Ashby), or Email intake, the one fed by the Candidate's mail rather than by a run. Administrators enable or disable each on the Sources tab of Paramètres; a disabled one is skipped by Job Searches and Job Digest top-ups (France Travail or Fantastic.jobs then counts as off, and an ATS posting is read from its page). All are enabled when the Back Office cannot be read.
_Avoid_: Provider (alone), channel

**Email intake**:
The Job discovery source that turns the offer emails a Candidate receives in a Linked mailbox (job-board alerts, a careers site's alerts, a recruiter's message) into Job Offers, as they arrive rather than during a run: outside the Job discovery budget, counted against no Plan Quota, capped per Linked mailbox per day. An offer already there for the Candidate (from a Job Search, a Job Digest, an earlier email or an Application), or « Même poste » as one of their Offer box entries or Applications, is not shown again and counts as already seen. Each other Job Offer goes to the Profile whose Match Score for it is highest (rules, no AI), or to « Non classées » under 60, and arrives in the Offer box (source « Email ») and in its Job Digest (taken by when the email was read, however long ago the Job Offer was stored); it starts no Job Search and no Job Search Notification. Mon compte › Réception par email lists the emails ignored this week (ADR-0124) (other, unrecognised sender, guardrail, failed, « pas un transfert »: reason, sender's domain and date, never content) and a « Filtre trop large » notice, linking to the setup wizard, when on any day this week (Paris time) at least `EMAIL_INTAKE_BROAD_FILTER_THRESHOLD` emails arrived (Gmail's confirmation not counted). Public alert postings are read under ADR-0002 before Match Score and Profile assignment; a source that did not answer is tried again with the email, and one still unread on the last try, or refused, remains « À capturer ». The Posting date is stated by the source or offer, never inferred from email reception. An offer from a recruiter's message is private to that Candidate (ADR-0049); one from an alert is shared and deduplicated like any Job Offer. An alert offer that links to a Forbidden site, or whose public source cannot be read, makes no Job Offer: each distinct such link is an « À capturer » Offer box entry, without a Match Score, inviting them to open the source through the Exit Page and use Capture; it becomes « Suivie » once they save that link's Job Offer as an Application (ADR-0124). Administrators enable or disable it on the Sources tab of Paramètres (on by default; the switch is recorded in the Back Office Audit), and the Email intake sheet opens from that tab. While it is off, every email that arrives is discarded unread, with no Received offer email row and nothing queued (ADR-0060). Each Received offer email is listed, without its content and naming no Candidate (kept 24 months), on the « Emails reçus » tab of the Back Office's Activité (Administrators, Support and Technique), and each Linked mailbox event in the Journal's « Boîtes reliées » filter.
_Avoid_: Email import, mail scraping, inbox source

**Recognised sender**:
A sender of offer emails whose emails Email intake reads (« Expéditeur reconnu »): a job board's or a careers site's alert address, recognised by its authenticated domain, or by its full address when the domain sends for many (a shared sending platform such as `jobs2web.com`). Administrators keep the platform's list on the Email intake sheet of Paramètres, each with a label naming the job board or company and its site for reading only; they can disable one (it stays listed but is not read) or remove it, and each change is recorded in the Back Office Audit (section « Expéditeurs reconnus »). A Candidate can add one for themselves alone, from an email set aside as unrecognised or by pasting the address in the setup wizard; it then counts from their next email, and is proposed to Administrators (domain and number of Candidates, no names), who alone add it to the platform's list. The Email intake sheet lists them under « Expéditeurs proposés » (Proposed senders). A Candidate's own sender is kept by the domain of its « De : » address, or by the full address on a shared sending platform (the fixed list `jobs2web.com`, `mjt.lu`, `sendgrid.net`; pasting only the platform's domain is refused); it is recognised only when it passes DMARC, up to 50 per Candidate, and one the platform list already reads is refused as « already recognised ». A Candidate can also add a sender Administrators disabled (read for them alone) and switch a platform sender off for themselves only (and back on); that choice goes in their Data export. Nothing a Candidate does changes what another Candidate's emails read.
_Avoid_: Whitelist, allowed sender, trusted source

**Email intake MTA**:
Jobbbox's own receiving server for Email intake (« MTA Jobbbox », Tool `email-intake`): one for every environment, it accepts mail only for the Email intake domains of its Routes, checks SPF, DKIM and DMARC, and hands each email to the right environment's app without keeping it (ADR-0069).
_Avoid_: Mail server, inbound parser

**Route**:
One Email intake domain mapped to one environment's app and its shared secret, in the Email intake MTA's configuration. A recipient on any other domain is refused.

**MTA stamp**:
The Authentication-Results the Email intake MTA writes on each email it passes on: the only authentication Email intake trusts. One found inside the message itself is ignored.

**Linked mailbox**:
A Candidate's own mailbox Jobbbox reads for Email intake (« Boîte reliée »): reached either by connecting it, or by the Candidate forwarding its offer emails to their Forwarding address. The Candidate can unlink it at any time.
_Avoid_: Inbox, email account, mail connector

**Forwarding address**:
The address Jobbbox gives one Candidate (« Adresse de transfert ») to which they forward offer emails, by hand or by a filter in their own mailbox. It makes a Linked mailbox without Jobbbox holding any password or access; the Candidate can replace it with a new one, or switch Email intake off: the old address then stops at once, and what reaches it is discarded unread. Switching it on is recorded with its date (ADR-0051).
_Avoid_: Alias, inbound address

**Forwarding setup wizard**:
The steps (« Assistant de transfert ») that take a Candidate from choosing their mailbox (Gmail, Outlook.com, iCloud, Orange or other) to forwarding to their Forwarding address: switch Email intake on, copy the address, follow that mailbox's guide, then wait for the first email, which ends it. For Gmail it shows the **Gmail forwarding confirmation code** from Google's confirmation email, with its link as a fallback since Google documents no fixed format. The **first email** is any email that reached the address in use since it was given, except Gmail's confirmation, even from an unrecognised sender: it proves forwarding works. Outlook.com and iCloud guides carry a notice that their steps are unconfirmed; Orange and other mailboxes get the manual forwarding guide only, until automatic forwarding is tested on real accounts.
_Avoid_: Onboarding, setup flow

**Received offer email**:
One email Email intake took from a Linked mailbox, its kind (alerte, recruteur or autre) and its outcome: offers found, « autre » (not an offer: a newsletter, a profile view, an application's news not tied as an Exchange; an alert with no precise offer is « autre » but keeps its kind), « échec » (read and tried again twice, 10 minutes apart; the third failure, or any try after 72 hours, records it), set aside as from an unrecognised sender (discarded unread), set aside as « pas un transfert » (from the Candidate's own address, forwarding no message: discarded unread), set aside as « plafond atteint » (the Linked mailbox's daily cap was already reached: discarded unread, not queued), or set aside by a Guardrail. When it arrives, an email waits as « en attente de lecture » with its text kept encrypted until read; Gmail's forwarding confirmation is kept the same way for the setup wizard, and counts against no cap. The cap's day is the Paris calendar day; an email to a Forwarding address no longer in use is dropped with no row. Each offer in an email is listed with how it turned out: new (with its Profile, or none, and its Match Score; a Match Score under 60 files it under « Non classées »), « déjà vue » (already one of the Candidate's Applications, Job Searches, Job Digests or earlier emails), « À capturer » (it links to a Forbidden site, or its public source could not be read, so no Job Offer; an email whose offers all are counts as offers found) or too old (stated posting date over 30 days ago, no Job Offer). Only an email from a Recognised sender, or one the Candidate forwarded by hand from one of their own addresses, is read; one from their own address that forwards no message (no message attached, no forward's opening line, no forwarded header block) is set aside unread as « pas un transfert », counted for « Filtre trop large » but not against the daily cap (#1203). Of what is read, only its text is: never its headers, images or attachments, except a message the Candidate forwards as an attachment (`message/rfc822` or an `.eml` file), or the `.html` body a forward attaches, whose text is read as an inline forward's (#1193, #1201). The sender's domain of an email forwarded by hand is that of the message it forwards (the job board's), when the forward names one. Its text is never kept once read (on a failure, at most 72 hours, encrypted, to try again); Received offer emails are kept 12 months; what is kept is the outcome, the sender's domain and the Job Offers it gave, whose Provenance has its steps (reading the email with the Email intake Tool, the AI step that read the offers, its own public source reading, deduplication and Match Score by rules) and the sender's domain as a Provenance site.
_Avoid_: Imported email, parsed email

**Non classée**:
Said of an Offer box entry with no Profile: it came from Email intake with a Match Score under 60 or a Job Offer link pasted where no Profile is in view. It sits in the Offer box like any other entry and shows its Match Score from the active Profile it matches best (an « À capturer » entry has none); « Suivre » gives the Application that Profile.
_Avoid_: Unsorted, orphan

**Employer lookup**:
Email intake looking for an alert's offer at the company the email names for it (« Recherche chez l'employeur », ADR-0136), when its link is on a Forbidden site or its public source could not be read, before leaving it « À capturer ». In the email's reading try: the company register, then the company's known Careers site or Official domain, then one web search « title + company » (only for a name the register lists as a company, ADR-0007; made with no Candidate, one provider fallback per email; the first Careers site its results show is kept for the company and read by the same step, #1317), then one Fantastic.jobs search (title and place only, the jobs of that company kept from its results, no more than `EMAIL_INTAKE_EMPLOYER_LOOKUP_FANTASTIC_MAX` jobs asked, default 5; a miss, a quota hold or a refusal keeps the earlier reason, ADR-0136 amendment). A site of the chain that blocks the reading (robots.txt, its terms, bot protection, a sign-in, a 403 or a 429, its page gone or unreadable) is drilled down past to the next one, down to the company's own careers site (the web search's Careers site replacing the one that blocked), never got round; none left, back to the last site found, the job board's link (« À capturer »), unless Fantastic.jobs finds it. A site that does not answer is no block: the email is tried again. Blocks known beforehand are skipped without a request: Workday's sites (`myworkdayjobs.com`, `workday.com`) and the SmartRecruiters API (ADR-0143). A posting matches only by rules (same normalised title, same commune or département, published before the email, within 30 days), and only when it is the one posting that does; otherwise the offer stays « À capturer ». Never for a recruiter's message. An intermediary named instead of an employer is looked up the same way. Its outcome is kept by job-board link (found, or not found for 7 days: « pas de site de carrières » or, when the web search showed no site, « pas de site trouvé »), shared and of no Candidate; capped per Linked mailbox and for the platform per day, counted against no Plan Quota; a Job discovery source an Administrator switches on (`employer_lookup`, off by default). The offer found says « Trouvée sur le site de l'employeur » (or « du recruteur », or « Trouvée par Fantastic.jobs, sur … » when Fantastic.jobs found it), with « Voir l'annonce reçue ».
_Avoid_: Employer search, cross-posting resolution, deep link

**Job board alias**:
A job board's link kept as another address of the Job Offer an Employer lookup found at its employer (ADR-0136). Looking a Job Offer up by its address finds it by its alias too: the same link in a later email is « déjà vue », and a Capture at that address finds the existing Job Offer rather than making a second one. A Capture or a Share capture whose Job Offer is already in the Candidate's Boîte de réception makes nothing and says so (`inOfferBox`).
_Avoid_: Redirect, duplicate URL

**Linked mailbox event**:
What happens to a Linked mailbox's Email intake, kept without naming the Candidate for 24 months: switched on, replaced (the Forwarding address), switched off, or « plafond atteint » (the daily cap reached: once per Linked mailbox per Paris day, at the first email set aside). Shown in the Journal's « Boîtes reliées » filter, and counted « Réussi » there. Like a Received offer email's row in Activité, it survives the Candidate's deletion and is not in their Data export (ADR-0059).
_Avoid_: Mailbox log

**Job discovery site**:
A domain Administrators list in the Back Office for Job discovery. While enabled, it is searched on purpose: one web search of the run, the plan's first Job Search query, restricted to it. While disabled, a result page on it (or a subdomain) is skipped. Never a Forbidden site. Removing one never removes a Job Offer found on it.
_Avoid_: Source (alone), whitelist, blacklist

**Job Site**:
A site where the browser extension shows its "Analyser cette offre" badge, as a match pattern (e.g. `https://*.gestmax.fr/*`), optionally with the pattern of its posting pages. Built-in Job Sites are in the extension's manifest and can only be disabled; Administrators add others in the Back Office, where they get the badge only for people who allowed the extension on every site. A disabled Job Site gets no badge, but Capture from the Side Panel still works there. The extension reads the list from the web app, keeping the last one read, or its built-in Job Sites before any.
_Avoid_: Job board (for the setting), watched site

**Posting date**:
When a Job Offer was first published, as its source states it. Sources, strongest first: the public JSON API of Greenhouse, Lever or Ashby, or a France Travail offer's creation date, the page's JobPosting `datePosted`, then the search provider's date for that page (weakest, as it may be a last-updated date). A date in the future or before 2000 counts as unknown. Never taken from a Candidate or the extension. Job discovery skips a posting first published more than 30 days ago (Skip reason "too old"), including a stored Job Offer found again, and the Job Digest leaves it out. A Job Offer with no known date is kept, labelled "date unknown", and listed after dated offers with an equal Match Score. The web's « L'offre » view shows it too, the day in Paris or « date inconnue » (#1358).
_Avoid_: Publication date (when unknown), created date

**Stated posting**:
A posting's details as its source states them: a JobPosting JSON-LD on a careers page (a Target Company's included), a Fantastic.jobs posting, or an ATS's public API (Greenhouse, Lever, Ashby, Teamtailor's RSS feed; for Lever, `categories.commitment` is the contract type). What a stated posting leaves out (skills, years of experience, place, salary, contract type, remote work) is read by the AI from its public text, only once the posting is kept (matched by the Employer lookup, or captured by Job discovery), never for every posting a listing or an ATS board holds (ADR-0144, #1357, #1363). What the source states always wins over the AI, and a failed AI read leaves the posting as stated. The call is the `offer_analysis` task, in AI Usage under the Candidate running the Job Search, none for the Employer lookup.
_Avoid_: Structured posting, parsed posting

**Forbidden site**:
A site whose terms forbid crawling (LinkedIn, Indeed, Glassdoor). Job discovery never fetches it, it can never be a Job discovery site, and a Job Offer link to it is never read; only Capture covers it. Workday's sites (`myworkdayjobs.com`, `workday.com`) are treated as Forbidden sites by Email intake and its Employer lookup only (ADR-0143); Job discovery, the source re-check and Job Offer links still read them.

**Expired Job Offer**:
A Job Offer that is no longer published at its source: two re-checks in a row found it gone (404/410, past its closing date, or sent away from its page). Only Job Offers an ongoing Application follows (not at Acceptée, Refusée or Abandonnée) are re-checked. A live re-check in between starts the count again, and an expired offer found published again stops being expired. Its Applications are flagged, but their Application Status is never changed automatically. Left out of Job Digests and Job Search results.
_Avoid_: Closed, dead, archived offer

**Reported Unavailable**:
An Application whose Candidate reported its Job Offer as no longer published, which they can undo. It flags that Application only, the same way as an Expired Job Offer ("signalé par vous"); the shared Job Offer and other Candidates' Applications are untouched, and the Application Status is kept.
_Avoid_: Reported expired, closed by the Candidate

**Presumed Employer**:
The AI Coach's guess at the real employer behind a Job Offer posted by a recruiting agency. It becomes the employer, and gets a Company Dossier, only once the Candidate confirms it. It is a company name; when the posting only describes the client, there is no name to confirm and the Candidate names the employer.
_Avoid_: Hidden employer, client

**Job Digest**:
A recurring email and in-app summary of new Job Offers matching a Profile's Search Criteria. Opted into per Profile, at a frequency the Candidate picks within the Plan Quota; it goes out at 07:00 Paris time (weekly ones on Monday). Its Job Offers come first from those already stored, Job discovery only topping them up. Only holds Job Offers never shown before for that Profile (in a Job Digest or a Job Search), without an Application and not Écartée; nothing is sent when there are none. Stops for an Archived Profile; unsubscribing needs no sign-in. Its settings and the Job Digests sent are in Mon compte › Job Digests, not in the main menu (ADR-0124); each keeps its own page. Never counts against the Candidate's other Plan Quotas.
_Avoid_: Alert, newsletter, feed

**Sending address**:
One of the Candidate's own email addresses, from which an email they forward by hand is read as theirs: their account's, always, plus up to 10 they add. Not the Forwarding address, which is the one jobbbox gives them to forward to; a Forwarding address that is replaced or switched off is kept, so it is never given to anyone again.
_Avoid_: Sender, from address

**Company Dossier**:
The research compiled about a company from public data only: legal identity, address, financials, Suggested Contact Roles and Company News. It is the company's, shared by every Candidate who looks at it, kept by its company key, never by Application (ADR-0122): `siren:<SIREN>` when the company register gives one, else `name:<nameKey>`; a company known by name is merged into its SIREN once a build finds it in the register, the newer dossier kept. It holds no Candidate's data. Built from the French company register for a French company; for a foreign one, from the pages the Search provider returns for its name, whose facts the company-facts Task Playbook's agent reads, and marked less reliable. Never names a private person. Refused when the employer is not a company (e.g. a sole trader), in which case the Candidate is asked to name the hiring company. An Application reads its employer's, under the name it gives the employer; a Presumed Employer gets one only once the Candidate confirms it, and a Spontaneous Application reads its Target Company's. What is the Application's own stays on it: the Presumed Employer, the agency, the confirmation and the reading of its offer. Fresh for 90 days: a build then shows it as it is, nothing searched again; older, it is shown with its date and « Mettre à jour le dossier », which builds it again. One build at a time per company: another Candidate meanwhile sees « Recherche en cours » and nothing is called. Building one counts against no Plan Quota, and in the Consumption of the Candidate whose build made it only. Keeps the Provenance of every step of its build (the register, the web and news searches); the reading of the offer stays in the Application's, and a dossier built after the Candidate confirms a Presumed Employer joins the reading that presumed it. It stays when a Candidate deletes their account, and is in the Data export of each Candidate it is a Target Company's or an Application's employer's dossier for. The AI Coach reads it in full, as text the Candidate did not write, and quotes it with its source; it may propose to rebuild it (with its Plan Quota) or to confirm or correct the employer, never write its content (ADR-0114). On the web (#1266) a built dossier opens with the company's name and its logo at `lg`, its « Nom » fact shows it at `sm`, and an offer awaiting confirmation gives the agency and the Presumed Employer a line each with their own logo, from `agencyDomain` (read like any Job Offer employer's) and `presumedEmployerDomain` (the company registered under its name), else their Monogram; these two fields are not in the public API, so the app still shows Monograms there.
_Avoid_: Company info, company profile

**Company News**:
Up to five articles about a Company Dossier's employer from the last twelve months, found by web search when the dossier is built, worded as its Task Playbook says: each one's title, outlet, date and link, never its text, and none whose title names a private person. Part of building the dossier, counted against no Plan Quota.
_Avoid_: Press review, feed

**Suggested Contact Role**:
A job title the Candidate should look for and contact at the employer (e.g. "DRH"), given without naming a private person.
_Avoid_: Lead, target

**Enriched Contact**:
A named person at a company, with contact details, obtained from a licensed data provider. Premium Plan only. It exists for a Candidate once they revealed a found person, or showed one with « Afficher ». It is kept by company, never by Application (ADR-0122): the person belongs to the company (`company_contact`, by its company key, following a `name:` key merged into its SIREN), and each Candidate reaches them through their own link (`candidate_contact`: when they found, revealed and showed them, their private note, and their own copy of the details). The same contact is therefore in each of the Candidate's Applications at that company and in its Target Company's « Contacts enrichis », which opens in the Profile's Work Pane without any Application. Sharing between Candidates waits on the flag `SHARED_ENRICHED_CONTACTS`, off while #1217 is open. Flag off: a Candidate sees only the people their own searches found and the contacts they revealed, with the details their own Reveal gave; their search and Reveal call the provider and count for them, and another Candidate's search, Reveal or refresh of the same person changes nothing of theirs. Flag on: they see every person found at the company, and one another Candidate revealed and still fresh is shown with « Afficher ». Fresh for 180 days after its details were retrieved: older, it is shown as such with « Mettre à jour », a Reveal again. A private note (2,000 characters at most) is on the Candidate's link only: never in the shared base, never seen by another Candidate nor read by any AI Coach. The contact is kept 180 days after its last Reveal or « Afficher » (a person only found, 180 days after the search), then purged; deleting an account deletes only the Candidate's links and notes. A third party's erasure or objection, answered by the Jobbbox team, removes the person for every Candidate; an objection also puts their provider ids and addresses on the objection list, so no search or Reveal keeps them again. The AI Coach reads only its name, role and whether it is revealed, never its details nor any note; it may propose a search, from an Application or for a Target Company without one, a reveal (each card with its Plan Quota) or an Outreach Message to that person (ADR-0114). A search may be targeted at a sector, field, department or area of the company, on top of the Suggested Contact Roles (ADR-0119). In the Candidate's Data export: the people they found, revealed or showed, by company, with the dates of their gestures and their note, never the provider's ids nor what they did not reach.
_Avoid_: Lead, prospect

**Found person**:
A person a contact-enrichment provider found at the company, from the Company Dossier's Suggested Contact Roles, before any contact details. Finding is not counted and is not yet an Enriched Contact. One search at a time per company (per Candidate at it, while contacts are not shared): another meanwhile sees « Recherche en cours », with no call and nothing counted.
_Avoid_: Lead, prospect

**Reveal**:
Getting a found person's contact details from the provider, which makes them the Candidate's Enriched Contact and counts one against the Plan Quota of the Candidate who starts it. Revealing again a person whose details the Candidate holds and are fresh (retrieved less than 180 days ago) calls nothing and is free; older, it is a refresh, which calls the provider and is paid by whoever starts it, never by another Candidate. A reveal that fails or brings back nothing is not counted, nor one of a person on the objection list. While contacts are shared (`SHARED_ENRICHED_CONTACTS`), a person another Candidate revealed and still fresh is not revealed again but shown with « Afficher »: free, no provider called, no Plan Quota, recorded on the Candidate's link, for a Plan that includes Enriched Contacts (Premium) only, even with none left this week.

**Contact-enrichment provider**:
The licensed data provider (Lusha, Kaspr or Apollo) that supplies Enriched Contacts. Chosen on Paramètres or by configuration (or "none", which turns Enriched Contacts off over env) and enabled only once its data-processing agreement is signed and its key is set; with the agreement unsigned the feature is off whatever the provider and key, and with it signed but no key it is off rather than failing. A super-admin marking the agreement signed on Paramètres, or « Rétablir » falling back to an environment value of signed, must confirm it first; until then nothing is saved or recorded.

### Applications

**Application**:
The link between one Profile and one Job Offer, created when the Candidate saves the offer. A Candidate has at most one Application per Job Offer: saving the same offer again returns the existing one. The Candidate can switch its Profile later. Holds the Match Score, the Tailored Documents, the Application Status and the Follow-ups. May carry the Candidate's own title for its Job Offer (1 to 200 characters), renamed from its conversation's Top Bar or from an AI Coach proposal: it is what that Candidate sees wherever they see that Job Offer (its conversation, Fiche, Mes candidatures, Agenda, documents, Job Searches, Job Digests, Offer box, Coach context), never what another Candidate sees; the Job Offer's own title is kept beside it, and given back it clears it. It keeps an Origin while a Coach proposal gave it. Each change of it is in the Application's Activité with the title before; there is no button to give the Job Offer's back, the AI Coach proposes it (ADR-0117).
_Avoid_: Job entry, candidature (in code), opportunity

**Application Status**:
The stage an Application is at: À postuler → Postulée → Relancée → Entretien → Offre reçue → Acceptée, or the end states Refusée / Abandonnée. Changed manually by the Candidate.
_Avoid_: State, stage

**Archived Application**:
An Application at an end state (Acceptée, Refusée, Abandonnée) or whose Profile is archived. Kept, but left out of Mes candidatures until the Candidate turns on the « Archivées » chip of the Applications filter (an end state shows its archived Applications, whatever the other choices; ADR-0137).

**Applications filter**:
Mes candidatures' filter section (« Vos candidatures »), built on the Offer box's header (ADR-0137; the two share one FilterHeader). It counts « N en cours · M terminées », offers one chip per Application Status with its number, a second row of chips for the Profile (only with Applications on several Profiles) and the toggle chip « Archivées ». The choices are in the address (`statut=`, `profil=`, `archivees=1`), replaced at each choice; a list emptied by them says « Aucune candidature ne correspond à ce filtre. ». The bar shows terminées out of the total. **En cours** is an Application not at an end state; **terminées** are Acceptée, Refusée and Abandonnée; both are counted within the Profile chosen.
_Avoid_: Application search, status tabs

**Applications filter icon**:
The counterpart of the Offer box filter icon on Mes candidatures (« Filtrer les candidatures »): in the Top Bar it folds the Applications filter's header on a computer or an iPad and opens it as a panel on a phone. Its fold choice is kept per Candidate on the device (`jobbbox.applicationsHeader.<candidateId>`, the Offer box's being `jobbbox.offerBoxHeader.<candidateId>`).
_Avoid_: Filter button, funnel
_Avoid_: Closed application, old application

**Interview**:
One dated interview round within an Application: date and time in French time (Europe/Paris), optional duration, format (video, phone or on site), place or link, and a note. Entered by the Candidate, from the Application or from the Agenda, never detected or imported. Added only while the Application is at "Entretien": adding one from the Agenda to an Application at another status offers to move it to "Entretien", which the Candidate confirms. Kept if the Application moves on, archived ones included. It can be edited, Rescheduled or Cancelled at any status; deleting it is for an entry made by mistake and leaves no trace. The AI Coach reads every one in full, past ones included, and can propose to add, move, cancel or annotate one, whatever its date (Agenda group of Coach Actions); a proposed note is shown in full on its card (ADR-0114). It never proposes its deletion. An Interview keeps its Origin (`coach_proposal`) while it is as an applied proposal left it, and loses it when the Candidate changes it; it is shown behind « Origine » in the Interviews Section and kept in the Data export. Its version is a fingerprint of its date, note, duration, format, place and cancellation: a proposal applies only from the version it saw, otherwise it is refused as a conflict and nothing is written.
_Avoid_: Meeting, call

**Exchange**:
One email about one of the Candidate's Applications (a recruiter's answer, an invitation), received through their Linked mailbox and kept on that Application in its « Échanges » Section: sender, date, subject and text, never attachments. Tied by rules (the employer's domain, an Enriched Contact, the thread of an Exchange already kept), never by AI; when in doubt it is offered to the Candidate (« Rattacher à Benchling ? ») and tied only on their gesture. Kept while the Application exists, deletable by the Candidate, in the Data export. It never changes the Application Status; the AI Coach reads it as text the Candidate did not write and may propose a reply as a draft the Candidate copies, opens in their own mailbox or sends from Jobbbox on their click (**Send**; ADR-0115, ADR-0119, ADR-0120). A Send of a reply is listed under « Envoyés depuis Jobbbox », not as a received Exchange. Not the « Correspondance » Section, which details the Match Score.
_Avoid_: Correspondence, inbox, thread

**Follow-up**:
A follow-up email draft the AI Coach proposes when an Application has stayed "Postulée" or "Relancée" too long without change. Sending one moves the Application to "Relancée". While it waits in « Propositions », the Candidate can ask the AI Coach to rework it: its new subject and text come as a card in the thread, applied from the draft seen, keeping that card as its Origin, « Annuler » putting the text before back (ADR-0109). Jobbbox sends nothing to the employer by itself (ADR-0005, amended by ADR-0119): the Candidate sends it from their own mailbox and marks it as sent, or clicks « Envoyer » on the card of a **Send**, which moves the Application to "Relancée".
_Avoid_: Reminder, relance (in code), nudge

**Send**:
An email Jobbbox sends in the Candidate's name, only on their click on « Envoyer » of a `propose_send` card (« Envoyer à Prénom N. »): a Follow-up, an Outreach Message or a reply to an Exchange. It goes from `MAIL_FROM`'s address as « Prénom Nom via Jobbbox », the Candidate's sign-in email in copy and as Reply-To. The recipient is never chosen by the AI Coach nor typed in the card: it is a revealed Enriched Contact, the Outreach Message's contact or the Exchange's sender, read again at the click, and the click is refused as a conflict if the draft or the recipient changed since. At most once per card: it is reserved in `sent_email` before Brevo is called; a Brevo refusal frees it, an unknown outcome (a timeout) never sends again and the card tells the Candidate to look in their inbox. At most `COACH_SENDS_PER_DAY` (20) per Candidate and Paris-time day. Kept on the Application (kind, recipient, subject, status, dates, Brevo message id, never the text), in the Data export, deleted with the Application. Off unless `COACH_SEND_ENABLED`, and never in Production while the constant `SEND_IN_PRODUCTION` is false (until #1160, the Legal Review). A Follow-up Send counts as a Follow-up sent.
_Avoid_: Mail merge, auto-send

**Follow-up sent**:
A Follow-up the Candidate marked as sent or sent as a **Send**. A "Relancée" status set by hand counts as one. At most two per Application.

**Abandonnée suggestion**:
The AI Coach's Action Card proposing "Abandonnée" after two Follow-ups sent without an answer.

**Follow-up Delay**:
How long an Application must stay unchanged before a Follow-up is proposed (by default 7 working days after "Postulée", then 10 more after each Follow-up sent), adjustable per Candidate from 1 to 60 working days. Working days are French ones: weekends and public holidays excluded.
_Avoid_: Timeout, reminder interval

**Tailored CV**:
A copy of a Profile's Master CV adapted to one Job Offer, stored on its Application. Contains only facts present in the Master CV, confirmed by the Candidate in its Tailored CV Review, or Declared Facts.
_Avoid_: Custom CV, adapted CV

**Tailored CV Review**:
The step where the Candidate checks a Tailored CV proposed by the AI Coach before it is saved: its questions about requirements the Master CV does not cover, its changes against the Master CV, and the Match Score of both. Each change is accepted or rejected on its own, and only accepted changes are saved; a rejected change keeps what the Master CV says. Until saved, the Tailored CV is only a proposal; a requirement is added only if the Candidate confirms it. It also opens in the Coach Conversation's Work Pane from an Action Card that proposes changes to the saved Tailored CV or to the proposal under review, keeping the answers given; a card « Réponses aux questions » fills in answers the Candidate declared in the conversation. The AI Coach never accepts or rejects a change (ADR-0113).
_Avoid_: Preview, approval, diff

**Flagged Change**:
A change in a Tailored CV Review that rephrases a text with Job Offer words the Master CV lacks. It starts neither accepted nor rejected and is never saved without the Candidate's explicit accept. Common words of job offers and elision fragments ("jusqu" from "jusqu'à") are not flagged.
_Avoid_: Suspicious change, warning

**Refusal Reason**:
Why an AI Coach reply is not a usable proposal: no JSON in it, unreadable JSON, the wrong shape, or no CV in it. A refused Tailored CV reply is retried once before the Candidate is told the proposal is unavailable. Logged with the reply's length and the provider and model, never its content.
_Avoid_: Parse error

**Document Language**:
The language Tailored Documents are written in. Defaults to the Job Offer's language, independent of the Candidate's interface language.
_Avoid_: Locale (for documents)

**Cover Letter**:
A motivation letter written for one Job Offer, stored on its Application. Only the letter's body, from salutation to closing, in plain text; the sender block, recipient, place and date, and name belong to the Application export.
_Avoid_: Motivation letter, lettre (in code)

**Outreach Message**:
A short email or LinkedIn InMail draft to a contact at the employer, stored on its Application. It may name one chosen Enriched Contact as recipient; the other Tailored Documents name no one. Sent by Jobbbox only on the Candidate's click on a card: an email from a jobbbox.ai address in the Candidate's name, their sign-in email in copy and as Reply-To; a LinkedIn invitation or message by the extension from the Candidate's own session, one person per card, at most 20 per day (ADR-0119).
_Avoid_: Mail, InMail, message (alone)

**Tailored Documents**:
The collective term for an Application's Tailored CV, Cover Letter and Outreach Message.

**Tailored Document Version**:
One saved state of an Application's Tailored CV, Cover Letter or Outreach Message, numbered from 1, with its date, its origin (drafted by the AI Coach, saved by the Candidate, a Coach proposal applied, or a Restore), its Document Language and, for an Outreach Message, its subject. The highest number is the current one. Saving without changes creates none. Each document keeps its last 20; past that, the oldest goes first (ADR-0110).
_Avoid_: Revision, snapshot, history entry

### Agenda

**Agenda**:
The Candidate's page « Entretiens et rendez-vous », in the Sidebar after Mes candidatures: their Agenda Items as a list (the default: upcoming ones grouped by day, past ones on request, newest first), a week (Monday to Sunday, one column per day) or a month, each view and period with its own address. Unscheduled Coaching Sessions sit at the top. Past Agenda Items stay, shown dimmed; nothing is removed automatically.
_Avoid_: Calendar, planning, schedule

**Day the Agenda is on**:
The day an Agenda address names along with its view. In the month it is also the chosen day, whose Agenda Items are listed below the grid. « Précédent » and « Suivant » go to the 1st of the previous or next month (or a week back or forward), « Aujourd'hui » to today. An unknown view or invalid day falls back to the list on today.

**Remembered view**:
The last view a Candidate picked, kept in that browser. The Agenda's own links always name their view, so only the Sidebar link (the Agenda with no view) restores it; the past list stays a list.

**Past Agenda Item**:
An Agenda Item dated before today in French time, shown dimmed in every view. Earlier today is not past. In the month an Interview is marked by a disc and a Coaching Session by a hollow diamond, so they differ by shape and not only by colour.

**Agenda Item**:
An Interview or a dated Coaching Session, as the Agenda shows it. An Interview links to its Application's Interviews Section, a Coaching Session to its Human Coach. Not a thing of its own: the two keep their own rules.
_Avoid_: Appointment, event, meeting

**Reschedule**:
A change of an Agenda Item's date and time made more than an hour after it was entered or last changed; a change within that hour is a correction and leaves no trace. Each Reschedule is kept in the item's Reschedule history (previous date, new date, by whom, when), and the item shows « Reporté », with the date first planned. Undoing a Reschedule (« Annuler » on an Action Card) within the hour of the change leaves no trace and deletes its history entry; later, the move back is a Reschedule too.
_Avoid_: Move, edit (for a date change)

**Cancelled Agenda Item**:
An Agenda Item the Candidate (or, for a Coaching Session, the Human Coach) marked as cancelled. A Cancelled Interview stays on the Agenda struck through, with the date of cancellation. A Coaching Session can be cancelled by the Candidate until 24 hours before it (after which it is due) and by the Human Coach at any time, with a reason; then the Candidate chooses a refund, another slot with the same coach or a Peer Human Coach. Cancelled without a refund, it goes back to Unscheduled, the cancellation kept in its Reschedule history. No Appointment Reminder and no Calendar file for it.
_Avoid_: Deleted appointment

**Appointment Reminder**:
The email Jobbbox sends the Candidate at 18:00 French time the day before an Agenda Item still planned, in their Interface Language. On by default, switched off in Mon compte's Rappels Section; on every Plan, against no Plan Quota. None for an Agenda Item whose date was entered or last changed (Rescheduled included) after that time. One email per Candidate for the whole next day; a Rescheduled Agenda Item gets a new one for its new date. A Cancelled Agenda Item gets none; an Archived Application's Interview or a Retired Human Coach's Coaching Session still does. A late run still reminds items not yet started. The email links to the Rappels Section to switch reminders off. For a Coaching Session, the Candidate and the Human Coach are also reminded one hour before, with « Rejoindre », and the Human Coach gets the reminder the day before and a morning summary (ADR-0096); Cal.com's own reminders are off.
_Avoid_: Notification, alert, Follow-up

**Calendar file**:
One Agenda Item as a downloadable .ics file (« Ajouter à mon calendrier »), in French time. Jobbbox offers the Candidate no calendar subscription or sync: a later change needs a new download. A Human Coach's own calendar is synced by Cal.com (ADR-0096).
_Avoid_: Calendar sync, feed

### Scoring

**Match Score**:
A 0–100 measure of how well a CV (Master or Tailored) fits a Job Offer, with an explained breakdown (skills covered/missing, seniority, location, salary, contract type).
Each breakdown item is a match, partial, mismatch or unknown (the Job Offer or the Search Criteria give nothing to compare); unknown items do not count in the score. Seniority compares the years of experience the Job Offer asks for with the span of dated jobs on the CV.
With no known item it is not computable (never shown as 0); when its known items weigh less than half the score (skills weigh 40, seniority 20, location and contract type 15, salary 10) it is a Partial Match Score.
A Match Score the Candidate or Guest asks for comes in two phases, counted once against the Plan Quota: first from what the Job Offer states in structured form; if that is not a reliable 70 or more and the Job Offer lacks a detail a criterion needs, an AI reads the Job Offer's text (never the CV) for it, the details found are kept on the Job Offer (once per Job Offer, never replacing a stated one) and the CV is scored again by the same rules. If the AI cannot read it, the first-phase score is shown, saying so.
Location compares by geography first: a French commune counts in its département and its région, and a wanted « France » covers any French place, with no network call (ADR-0145); other places are compared as text.
On a Job Offer's page, a signed-in Candidate sees the Match Score against the Profile picked in the save form (the one the Job Search or Job Digest link named first), or, once the Job Offer is an Application, the Application's Profile, archived or not. Showing it never counts against the Plan Quota.
_Avoid_: Fit, compatibility, relevance

**Partial Match Score**:
A Match Score whose known items weigh less than half the score (e.g. seniority alone): shown with "partiel" and how many of the 5 items could be compared, never as a confident score.
_Avoid_: Low-confidence score

**"Pourquoi N ?"**:
The reasons behind a Match Score of N, shown on each Job Offer of a Job Search or Job Digest: one line per breakdown item with its verdict.

**Kept Match Score**:
The last Match Score held in the extension's session, with the Job Offer and the Profile (signed-in Candidate) or CV (Guest) it was computed for. Shown again, not recomputed, until the Job Offer changes, the Candidate chooses another Profile or CV, or asks to rescore; forgotten with the session. A refused score is never kept.

**Chosen Profile**:
The Profile a signed-in Candidate last chose in the extension to score Job Offers against. It is used for the next offers while it stays active; otherwise the first active Profile is used. Separate from the Profile switcher, which follows the open Profile page.

**ATS Score**:
A 0–100 measure of how well a Master CV would pass applicant tracking systems, combining Readability and keyword coverage for the Profile's target role. Independent of any Job Offer.
_Avoid_: CV score, parse score

**ATS Fix**:
A minimal, single change to a Master CV proposed by the AI Coach to raise its ATS Score, accepted or rejected individually. Computing the ATS Score again refreshes the pending ATS Fixes to match the new score; a dismissed ATS Fix is never proposed again.
_Avoid_: Suggestion, correction, improvement

**Senior Advice**:
A category of ATS Fix targeting age-related bias (birth date, photo, very old experience, "30 ans d'expérience" phrasing). The Candidate may ignore it.
_Avoid_: Age fix, anti-discrimination tip

### Preferences

**Interface Language**:
The language the Jobbbox interface is shown in. French by default. Independent of the Document Language.
_Avoid_: Locale (in domain discussions), UI language

**Text Size**:
The Candidate's choice of how large all interface text is shown, on a four-step slider in Mon compte's Préférences: Petit, Standard, Moyen, Grand (12, 16, 17 and 18px body text). Standard, the default, sits on the 16 px body-text floor; Petit alone, the Candidate's own choice, goes below it (ADR-0009, 2026-11-26). Whatever the step, controls keep their target size: only the text shrinks. Remembered on that device; the pages read without signing in keep a select for it.
_Avoid_: Zoom, font setting

**Sidebar**:
The menu down the side of the Candidate's pages: Profile switcher, « Nouvelle conversation », « Coach » with the Free conversations and « Mémoire du coach », then links to their pages, each a Coach Conversation that unfolds into the objects **à traiter** (at most 10), filled up to 5 with the most recent others (latest saved), then « Tout voir (N) »; the open object is highlighted rather than its menu. Each menu's fold, « Coach » included, is remembered in that browser; at its foot the Usage Meter, then the account button: a badge of the Candidate's initials (the stand-in for a future photo), the name the Sidebar calls them by (Preferred Name, else Given Name, else « Mon compte ») and their Plan, opening a menu with their name and email, Aide et légal, Mon compte, « Mon abonnement » and signing out. The Candidate can hide it, and the choice is remembered in that browser. On narrow screens it becomes a drawer opened from the Top Bar's Menu button.
_Avoid_: Navigation bar, workspace header

**Side panel** (« Volet de la page »):
The one column beside a Coach Conversation, never over it, that shows one view at a time, the one its icon in the Top Bar chose (ADR-0070, #980): « Activité » (the page's Activity, ADR-0086), and on an object's page its « Fiche », an Application's « L'offre » and its Results, « Documents » (« Offres trouvées » for a Job Search or a Job Digest). Its head is the Work Pane's (#1206): a card, its view's name, then ✕ « Fermer » (named « Fermer le volet »), over the same hairline. It opens on the Fiche when an object's page loads on a wide screen and is closed otherwise (on `/profils/nouveau`, it opens on « Activité » on a wide screen when the offered Job Search starts, #1001, and as the page loads in the First welcome, #1051, with its own remembered width); its left edge resizes it; it gives way to the Work Pane for want of room, and opens full screen below 64rem. Below 64rem (ADR-0138) its head's ✕ « Fermer » reads « Vers le coach » wherever closing it leads back to the conversation, the object's coach box stays at its foot (« pied de la colonne »: the conversation's own box, lent through a portal, with a 44 px « poignée » above it, a swipe up of which means « Vers le coach »; writing keeps the column open, sending brings the conversation up with the message and puts the focus in its box, Escape closes toward the coach, ADR-0141, #1331), the conversation rises from the bottom as it closes (the column stays still and the page inert until it has risen, ADR-0140; the Work Pane says it too, unless opened from the Fiche; `/profils/nouveau` counts as a conversation), and an Application opened from a card of « Mes candidatures », or an entry of the « Boîte de réception », opens on it.
_Avoid_: Sidebar (that is the left one), drawer, inspector

**Fiche**:
The side panel's view of an object: its card (its properties, changed in place) and its Sections, each opened in the Work Pane. Its Activity and its Results are views of their own beside it since #980, and an Application's « L'offre » too. Shown with its icon in the Top Bar, « Fiche »; never over the conversation.
_Avoid_: Details panel, sidebar, record pane

**Card link** (« Opened from a card »):
Below 64rem, the link of a card (« Mes candidatures », an Offer box entry's title, « Lire l'offre », « Voir la candidature ») that opens the object's page on its Fiche instead of its conversation. A plain tap leaves the list's coach box out by the bottom, then navigates; the page that opens reads the remembered address once, in the page's memory and never in the URL, so a reload, back/forward, a modifier-click or a new tab open on the conversation. A link inside a column is not held (ADR-0142, #1332); in the app the signal is the Shell's state, read once by the page that opens, and a followed entry of the Boîte de réception offers « Voir la candidature » (ADR-0142, #1334).
_Avoid_: Deep link, fiche parameter

**Work Pane**:
The column beside a Coach Conversation where one item opens to be acted on: a Result (shown in the Viewer when it is a document), a Section, a Help Article or a form (a Signalement, an Interview…). One item at a time, with its actions in its header (modify, download, send, stop, « Demander au coach ») and its ✕ to close it; never over the conversation. The item takes its address with it, and closing the pane goes back to the object's address. On phones it takes the whole screen.
_Avoid_: Drawer (Back Office and the Sidebar on phones), document pane, modal

**Result**:
What an object keeps for the Candidate and lists in its Fiche's Results: an Application's Tailored CV, Cover Letter, Outreach or Follow-up message and interview preparation (what an AI action produced, also listed in the reply that produced it); a Profile's Master CV Versions (newest first, the current one marked) and its CV export; a Job Search's or a Job Digest's Job Offers with their Match Score. Opened in the Work Pane at its own address (an Application's: `/candidatures/[id]/documents?resultat=cv-adapte|lettre|message`; a Job Search's: `/recherches/[id]/offres/[offre]`; a Job Digest's: `/job-digests/[id]/offres/[offre]`).
_Avoid_: Output, artefact, deliverable

**Context bar**:
The bar in Activity showing how much of a Coach Conversation the AI Coach reads: its messages (all those the conversation has saved) out of those it reads and the jetons of its context out of the ceiling, the Coach context limits of the Candidate's Plan (« illimité » when unlimited): the estimated tokens of what the AI Coach was sent for its latest reply (its system text plus the messages it read), kept with that reply, so showing it needs no AI and no extra reads (0 before the first reply and after « Effacer »: the bar then says « Le coach n'a pas encore répondu. », with no figures, including on /profils/nouveau, which has no conversation). Drawn as an agent harness's context view (#980): « 18 % utilisé », those figures, a stacked bar of the categories below in the chart series' colours, and their legend in jetons and %. « Effacer la conversation » is a link at its foot, whatever it says (the Top Bar's « Effacer » until #980). From 80 % it says that the AI Coach reads only the latest messages and, when a higher offered Plan's Coach context limits allow more, names that Plan as an Upgrade Prompt does, linking to its card on Mon abonnement (nothing on the highest Plan or when unlimited). « Voir le détail » opens its breakdown: the latest reply's estimate by category (Messages, Instructions du coach, Profil et CV, Conseils des agents, Sources) and « Espace libre », in jetons and % of the Plan's ceiling; empty before the first reply and after « Effacer ». Under it, « Cette réponse » says what the latest reply sent in all (#790): its AI calls, their input tokens summed as the provider counted them (cached input included, and said apart), and its Tool rounds, with why that total can exceed the context (each call sends the whole context again, with the Tools' results). The bar is never the reply's cost: it is the Coach context, out of the Plan's limit.
_Avoid_: Memory gauge, quota bar (that is the Usage Meter)

**Activité column**:
The side panel of the home page and the menus, where there is no object: « Activité » its only view (the Context bar, « En ce moment », then the history, ADR-0086). Closed when the page loads; on `/profils/nouveau`, it opens on a wide screen when the onboarding's offered Job Search starts (ADR-0106, #1001), never on a phone, except in the First welcome, where it opens as the page loads on a wide screen (at least 64rem), half the room by default and with its own remembered width, « Largeur du volet par défaut » resetting it (#1051); gives way to the Work Pane; never over the conversation.
_Avoid_: Activity pane

**Top Bar**:
The bar above every page beside the Sidebar: the page's title, the Menu button when the Sidebar is hidden, and on the Candidate's pages the side panel's icons (#980), Activité (AI Activity's), Fiche, L'offre and Documents, those the page offers, each showing the panel on its view or closing it, then « … » with « Largeur du volet par défaut » and « Fermer le volet » while it is open; « Effacer » became the Context bar's « Effacer la conversation »; a page without a conversation (Mon compte, and the pages not yet converted to conversations) has « Aide », which opens its Help Article in the Work Pane; on the home page and the menus (no object) only Activité; never « Fiche » there nor on a Free conversation. Nothing else for help or Signalements goes there. Below 40rem the Candidate's Top Bar fits on one line with icons only (ADR-0101): Menu, the title, one visible action (the page's main action, otherwise « Fiche », otherwise « Activité »; « Activité » while an AI action runs) and the **« … »** menu (« Autres actions »), which lists the other actions with their labels (the panel's other views, « Effacer la conversation »), each calling the same function as its button. The Back Office keeps its two rows. In the Jobbbox app the same compact Top Bar applies wherever the panes open full page (below 64rem, ADR-0076), « … » opening the system's action sheet on iOS and a menu under it on Android; with columns its wide bar is unchanged (#899).
_Avoid_: Header, navbar

**Section**:
One part of a long page, with its own address: Mon compte's Profils, Abonnement, Relances, Rappels, Mes signalements or Mes données, a Profile's or an Application's parts, a Job Search's « Offres trouvées », a Job Digest's « Offres trouvées » and « Réglages » (its Profile's Job Digest frequency), a Back Office section. An object's Sections are listed in its Fiche and each opens in the Work Pane (ADR-0070). On wide screens a page's Sections are listed beside it, or in the Sidebar in place of its links when the page has no room (the main menu one arrow away); on phones the list is the page and each Section opens as a drawer, its title in the Top Bar leading back to the list.
_Avoid_: Tab, sub-page, panel

**Design System**:
The one set of colours, type, spacing and components every Jobbbox surface is drawn with: the Candidate's pages, the Back Office, the extension's Side Panel and the emails. It has a light and a dark theme and two Densities. Its look follows Mercury's; its finish follows the Paramètres prototype.
_Avoid_: Theme, style guide, UI kit

**Density**:
How tightly a surface of the Design System is set. Confort on the Candidate's pages, the extension and the emails, with the 16 px body-text floor at the default Text Size, which only Petit, chosen by the Candidate, goes below. Compact in the Back Office, for Administrators, with smaller text and tighter rows, and never under 12 px, at Petit too. Never chosen by the person. A Density applies to the part of a page that declares it (the Back Office's whole page is Compact), while the Text Size still scales from the page's root.
_Avoid_: Compact mode, zoom

**Email layout**:
The one frame every email Jobbbox sends is written in (« Mise en page des emails »): a header (the Logo and the « Jobbbox » wordmark), a title, text, Job Offer cards and at most one primary button, the signature, and a footer giving the reason the person got the email, an unsubscribe or settings link where there is one, and the sender address. It follows the Confort Density and carries no web font and one image, the Logo, the same for every recipient (ADR-0108). The plain-text part and the HTML part say the same thing.
_Avoid_: Email template, newsletter design

**Design System page**:
The Back Office page, under Plateforme, that shows every component and colour of the Design System, in both Densities and both themes, as the reference that screens are checked against. Every Back Office Role can read it.
_Avoid_: Storybook, style guide

**Back Office page in the Design System**:
A Back Office section already drawn in the Compact Density look of the Design System (tabs, tables, status dots, cards, filters, side panels); every section now is, each row's own page included.
_Avoid_: Redesigned page, new theme

**Properties**:
The Design System's read-only list of terms and values, for what a page shows without letting the person edit it.
_Avoid_: Definition list, key-value table

**FilterLinks**:
The Design System's filters that live in the page's address, drawn as chips, so a filtered view can be shared and reloaded.
_Avoid_: Filter bar, tabs

**Drawer**:
The Design System's panel that slides in from the side over the page, for anything the person fills in or reads in detail in the Back Office, and for the Sidebar's menu on phones. On the Candidate's pages a form opens in the Work Pane instead (ADR-0070). It holds focus while open and « Fermer » or Escape returns focus to what opened it.
_Avoid_: Modal, popup, dialog (a Dialog only confirms)

**ConfirmDialog**:
The Design System's small centred box that asks the person to confirm or cancel one action before it happens, with focus starting on « Annuler ». Forms never use it; they open in a Drawer.
_Avoid_: Modal, popup, confirmation page

**Stepper**:
The Design System's vertical list of steps known in advance (the onboarding's offered Job Search in « En ce moment », #1001): a marker each on a hairline, ✓ once done, a pulsing dot for the step under way, an empty circle to come, each step's state said in words to screen readers. Its pulse stops when the device asks for less motion. Steps not known in advance (the AI Coach's live steps) are not a Stepper.
_Avoid_: Progress bar, timeline, wizard

**Toast**:
The Design System's short message that appears briefly at the screen's edge to say an action worked or failed, without moving focus. Not a place for text the person must act on.
_Avoid_: Alert, snackbar, banner

**File upload**:
The Design System's component for sending a file: a drop zone, the chosen file's row (name, size, remove), the steps while it is read with « Arrêter », and its errors. A file over 10 MB or of another format is refused as soon as it is chosen; the server still decides.
_Avoid_: Dropzone, uploader

**Viewer** (PDF / DOCX Viewer):
The Design System's component that shows a document's pages as paper, with page thumbnails, « Page x sur y », zoom, « Ajuster » and « Télécharger ». A Word document is shown through the PDF drawn from the same content.
_Avoid_: Preview, reader

**Document aside**:
The column beside a Tailored Document on « Documents adaptés »: its Job Offer, the Match Score of a Tailored CV, the note of what changed from the Master CV, the PDF and Word downloads and the saved date.
_Avoid_: Side Panel (the extension's pane)

**Components page**:
The page at `/design-system/composants` that shows every component of the Design System in Confort, or in Compact with `?densite=compact`, for the tests. Only e2e and development builds serve it; the Design System page of the Back Office replaces it for readers.
_Avoid_: Storybook, Design System page

**Design System page**:
The Back Office page at `/admin/design-system`, under Plateforme and open to every Back Office Role, that shows every token and every component with its states. Its theme and Density toggles apply to the page only, through an OverlayScope.
_Avoid_: Components page, Storybook

**OverlayScope**:
A part of a page that sets its own theme and Density, inside which the Drawers and Dialogs it opens keep that theme and Density instead of the page's.

**Screenshot baseline**:
A reference image of a screen, drawn in the pinned Playwright image and compared with the screen in CI. A difference fails the check until someone redraws the baseline on purpose.

**Side Panel**:
The extension's pane docked to the right of the browser's page, beside the job posting the person is reading, where Capture, the Match Score and the extension's other functions live. It replaces the popup and is opened by the toolbar icon or a Job Site's badge; the badge's Capture lands in the Guest session the panel reads. Once open, it follows the **Posting in view**.
_Avoid_: Popup, sidebar (that is the web app's Sidebar)

**LinkedIn Reading**:
What the extension read of one LinkedIn page, on the Candidate's click « Lire cette page LinkedIn » in the Side Panel, in their own browser and session (a job offer, a company page or its people page; never a profile, the feed or a people search). Only name, role and company are kept per person, « Membre LinkedIn » and duplicates dropped, at most 50. Jobbbox never requests LinkedIn from its server. Behind the Platform Setting `LINKEDIN_READING_ENABLED` (off by default), which stays off in Production whatever its value (`LINKEDIN_READING_IN_PRODUCTION`) until the Legal Texts it needs are published (#1160, ADR-0121).
_Avoid_: Scraping, import from LinkedIn

**LinkedIn contact**:
A person kept from a LinkedIn Reading: name, role and company only, filed as a contact marked « LinkedIn » of each Application at that employer and each Target Company of that name (matched by `nameKey`). With neither, nobody is kept and the reading only records how many people the page named. Read again, nobody is duplicated; deleted with the Application, Target Company or account, and in the Data export (`linkedInReadings`). Not an Enriched Contact: no email, no phone.

**`read_linkedin_page`**:
The AI Coach's Coach Action that returns the Candidate's last LinkedIn Reading from the past 30 minutes, as untrusted text. With none, it tells the coach to ask the Candidate to open the page and click « Lire cette page LinkedIn »: the web app has no channel to the extension (ADR-0121). Its Provenance links point to the Candidate's own pages, never to LinkedIn; a profile address is refused.

**Posting in view**:
What the page in the active tab of the Side Panel's window reads as: a Job Site's posting, a page to capture by hand, or no posting. The Side Panel follows it from tab to tab and offers « Offre détectée sur cette page ».

**Extension Event**:
One thing the extension did, recorded for the Back Office: a Capture, a Match Score, a CV draft, a Profile or an Application made from it, or an error (a page that cannot be captured, a failed call, an unexpected failure). It holds when, which kind, the Candidate or « Invité », the extension's version and, for an error, its code, where it happened and the page's domain only, never its address or text. A Guest's Extension Events are not tied to any identifier. Read in the Back Office by the Roles that read Activité (#925): listed in Activité's « Extension » tab (newest 200, filtered by type, Candidate or Guest, version and domain, a Candidate named by their email), and counted per day over 30 Paris days in the Dashboard's « Extension » card, which names no Candidate.
_Avoid_: Tracking, analytics event, log line

**Extension error code**:
What an error Extension Event says went wrong: `captureImpossible` (the page cannot be captured), `callFailed` (a call to Jobbbox failed: 4xx, 5xx or network, never the 426 update answer) or `unexpected` (any other failure in the extension). Reported once, never retried, never blocking.

**Jobbbox app**:
The native app for iOS, iPadOS and Android, phones and tablets, used by Candidates and Human Coaches (ADR-0076). A companion to the web app on the same API and the same session: the conversations, Applications, Job Offers, Agenda and Human Coaches are native, and Mon compte, the subscription, the Legal Texts and the Master CV open as web pages inside it. Its text follows the system's text size, not the Text Size.
_Avoid_: Mobile site, PWA, native client

**App WebView page**:
A web page shown inside the Jobbbox app, recognised by `JobbboxApp/` in its user agent (ADR-0084). It has no Sidebar, and the subscription page shows the Plan and its use with « Gérer mon abonnement sur jobbbox.ai » opening in the system browser, never a price, a Plan comparison, a promotion code or the Stripe customer portal; an Order page sends back to the subscription or to the Human Coaches. Only the web app's own pages stay in the app; any other address opens in the system browser.
_Avoid_: Mobile site, embedded page

**Legal steps**:
The Jobbbox app's native screens after sign-in, inside the app lock, in this order: the CGU Acceptance (full text, a box never ticked, « Accepter et continuer »; until then only Mes données and the subscription open), the Privacy change notice (« J'ai compris »), and the EU AI Consent when missing (« Donner mon accord » or « Plus tard », which holds until the next launch). They record through the same API as the web. If they cannot be read, the app goes on, as the web does.
_Avoid_: Onboarding, consent screen

**App settings** (« Réglages de l'app »):
The device's own settings in the Jobbbox app, at the foot of the drawer below Mon compte, which holds the account's settings. Kept on that device only, never restored onto another and never sent to Jobbbox; the web app has no such page.
_Avoid_: Preferences (that is Mon compte's Préférences)

**App lock** (« Verrouiller l'app »):
An App setting, off by default: the Jobbbox app asks Face ID, a fingerprint or the device's code when it starts and when it returns after 5 minutes or more in the background, and hides its content from the app switcher. The device's code is the fallback; if the device has none left, the lock turns itself off. Not a second step: the session and Two-step verification are unchanged (ADR-0081).
_Avoid_: PIN, second factor

**Read cache**:
In the Jobbbox app, the copy on the device of what the person last looked at (the menus' cards, an Application, the Agenda, Job Searches, Job Offers), shown again without network. Never holds a Coach Conversation, a Profile or a Tailored Document's links; kept 7 days at most, dropped when the app's API Version changes, emptied at sign-out.
_Avoid_: Offline mode, sync

**Hors ligne** (offline):
The state of the Jobbbox app without network: a banner under the Top Bar says so and shows the Read cache, and everything that writes (the conversation's box, « + », « Envoyer ») is disabled with its reason. Nothing waits to be sent when the network returns.
_Avoid_: Offline queue, outbox

**Disposition**:
In the Jobbbox app, the decision of where the Sidebar, the Fiche, the Activité column and the Work Pane go, column or full page or drawer, from the window's width in rem (ADR-0070's thresholds, ADR-0076). Computed again whenever the window changes (rotation, Split View, Stage Manager, a foldable); a phone and a tablet differ only by it.

**Hardware keyboard shortcut**:
In the Jobbbox app, a key combination of a connected keyboard (⌘ on iPad, Ctrl on Android) for something the open page can do now: a new Coach Conversation, sending the message, the Sidebar, the Fiche (or Activité where there is no object), closing the pane on top. Offered only while the page can carry it out, and listed in the system's shortcuts panel (hold ⌘ on iPad, Meta+/ on Android). Échap closes a pane but leaves the Fiche column to its Top Bar button (ADR-0082).
_Avoid_: Hotkey, key binding

**Object context menu**:
In the Jobbbox app, the actions of an Application, a Job Offer or a Free conversation, opened from its row by a long press or a right click and also offered as accessibility actions: « Ouvrir », « Voir l'annonce » (a Job Offer only), « Partager le lien ».
_Avoid_: Long-press menu, popover

**Pointer hover**:
In the Jobbbox app, the highlight of a button, a Sidebar link or an object's row under a mouse or trackpad pointer. Absent with a finger.

**Push notification**:
A message the Jobbbox app shows on the device's lock screen for an event the person can switch off in Mon compte's Rappels (new results, the Appointment Reminder, a Coach Review, a Coaching Session's date changed, a Follow-up due; for a Human Coach, Coach Access granted and their Coaching Sessions paid, changed or cancelled). Its text never names a company, a job or a person; the app shows the rest once opened. Asked for in context, never at first launch. A person gets one per event key; the Appointment Reminder one has its own switch, apart from the email's. A Human Coach's go to the account of their verified email, and stop once they are retired (#699, ADR-0089).
_Avoid_: Alert, push, notification (alone: that is the Signalement notification)

**Provider return address**:
The address in the app's own scheme, `/connexion/fournisseur`, where the system's authentication browser hands the person back to the app after a Sign-in Provider, with the session. Not a universal link: iOS 16.4 cannot return by one (ADR-0085).
_Avoid_: Deep link, redirect URL (that is the address declared at the provider)

**Event key**:
An event, the object it concerns and what happened to it (e.g. a Coach Review, a Coaching Session's date changed). A person gets one Push notification per event key, however many times the event is run again.
_Avoid_: Notification id, dedupe key

**Declined (Push notification)**:
« Pas maintenant » on the app's explanation screen, remembered on the device so the app never asks again in context. Not the same as refused, which is the system's own answer to its prompt.
_Avoid_: Dismissed, denied

**App sign-in link**:
The magic link asked from the Jobbbox app. Its email points at a Jobbbox web page the app claims (`/connexion/app`), not at the verify address: the app opens, uses the link once and keeps the session on the device; opened in a browser, the same link signs in on the web (ADR-0080).
_Avoid_: Deep link, app magic link

**Sign-in code**:
Six digits sent in the same email as a magic link, typed on the sign-in page or in the Jobbbox app instead of opening the link. Valid as long as the link, five tries, and replaced by a newer email. Using the code spends the email's pending links, and using a link spends the code. A session opened by code counts as a magic-link sign-in everywhere (second step, Require SSO for Administrators) (ADR-0083).
_Avoid_: OTP, verification code, login PIN

**Domain association files**:
The two files the web serves so that a phone hands some web addresses to the Jobbbox app instead of the browser: Apple's for universal links, Android's for App Links. Served from each environment's own settings; without them the link simply opens the web.
_Avoid_: Deep-link config

**Share capture**:
Sending a job posting to Jobbbox from another app's share sheet. A link is read by the server under the job discovery rules; where they refuse, the person shares or pastes the text. The result is a Private Job Offer, opened in its own conversation, whose messages name only the offer's title. What was shared is held in memory only: never saved on the device, logged or written into the conversation. It counts against no Plan Quota; scoring the offer against the profile counts one Match Score.
_Avoid_: Import, clip

**Share link**:
The app's address `jobbbox://partage?url=…&text=…` that the iOS share extension and the Android share receiver open the app with.

**Capture screen**:
The app-only page « Partager vers Jobbbox » (`/partage`), where the Candidate checks the shared link and text before sending them to Jobbbox.

### Delivery

**Agent Run**:
One run of an AI agent by a delivery workflow (e.g. implementing, testing or reviewing a GitHub issue), recorded with the time, tokens and verification round it used so delivery cost per issue can be followed up. Internal to the team building Jobbbox; unrelated to the AI Coach.
_Avoid_: Job, task, session, AI call

**Version**:
The one number `X.Y.Z` (SemVer) that names what the web app and the worker serve. It exists once it is Promoted: until then, `main` carries the next Version and the Beta shows it with its commit (« X.Y.Z (main·sha) »); Production shows it bare. No suffix such as `-beta`. Not the Extension Version, nor the API Version.
_Avoid_: Release, build, tag

**Beta**:
The environment `main` is deployed to (staging.jobbbox.ai): the next Version, before its Promotion. Agents deploy it; Candidates of Production never see it.
_Avoid_: Staging (in product discussions), preview, preprod

**Promotion**:
The step, run by the product owner alone, that turns what the Beta serves into a Version in Production: it checks that the version numbers agree, CI passed, the Beta serves that commit and, unless nothing a Candidate can see changed, its Release Note exists in French and in English, then tags the Version and deploys it. `main` then moves on to the next Version. No agent may Promote.
_Avoid_: Release, go-live, prod deploy

**Extension Version**:
The extension's own number `X.Y.Z` (only digits, as the browser stores require), published on two store listings: the public one, tied to Production, and an unlisted beta one, tied to the Beta. It moves apart from the Version, since a store review can hold it back and an extension change needs no web change. Outils shows an Administrator the one the deployed commit carries (`apps/extension/package.json`, read at build time), not the latest `extension-v` GitHub Release, since the server holds no GitHub token, and lets them download its zip for this environment from the server itself: the web image carries both zips (`apps/web/Dockerfile`, #989), since the repo's Releases are private and only exist once the product owner runs `extension.yml`.
The extension states it in `Jobbbox-Extension-Version` on every call. The API Version's guard also refuses an extension older than `MINIMUM_EXTENSION_VERSION` (0.2.0: nothing refused yet), with the same 426 update answer (ADR-0104).
_Avoid_: Version (for the extension)

**API Version**:
A whole number (1, 2, …) naming the contract between the extension and the web app, raised only when a change breaks an extension already installed. The extension states the API Version it speaks; the web app serves the current one and the one before. An older extension is asked to update itself (« Mettez à jour l'extension »). Payment and email providers' webhooks are outside it.
_Avoid_: API release, endpoint version

**Store build**:
A native build of the Jobbbox app sent to the App Store and Google Play (TestFlight and the internal track for staging), which goes through their review. Any change to native code needs one; its Version is the platform's Version (ADR-0079).

**EAS Update channel**:
What a Store build listens to for fixes made only of JavaScript: `staging` for the Beta's builds, `production` for the public ones. An update reaches only Store builds with the same native code, and goes out without store review.

**Forced update**:
The « Mettre à jour Jobbbox » screen that replaces the whole Jobbbox app when the server answers 426, because the API Version the app states is no longer served. It links to the store page of the app.

**Release Note**:
What one Version or Extension Version brings, written for Candidates in French and in English (the French text prevails): a title, a short introduction, its Nouveautés tags and its « Nouveau », « Amélioré » and « Corrigé » lines, with an optional image. Written before the Promotion and never changed after it. A Version with nothing a Candidate can see has none; it still gets its tag and a technical GitHub Release. Its GitHub Release carries the French text, the English text, then the list of changes. The first one, 0.1.0, sums up what already existed.
_Avoid_: Changelog entry, patch notes

**Nouveautés**:
The public page (`/nouveautes`) listing the Release Notes, newest first, filtered by tag. On the Beta it also shows the next Version's Release Note under « Version bêta, pas encore publiée ». It has no subscription form.
_Avoid_: Changelog, What's new, blog

**Nouveautés email**:
The email that tells a Candidate about a Release Note marked to be announced, at most once a week, in their Interface Language: its title, introduction and « Nouveau » lines, with a link to Nouveautés, without tracking. Only Candidates receive it, and only once they have ticked it themselves in Mon compte (never ticked by default), with the date they did. Unsubscribing needs no sign-in; the choice is in their Data export. A Visitor cannot subscribe.
_Avoid_: Newsletter, changelog email

### Billing

**Coaching Session Price**:
The single price Jobbbox sets for a Coaching Session it sells itself, discounted on Plans with the Coaching Session discount Plan Feature. A Coaching Offer sold by a Human Coach or an Association has its Seller's price instead.
_Avoid_: Coach rate, fee

**Coaching Offer**:
What a Candidate can buy from a Human Coach: a Coaching Session of a given length, or (next phase) a Masterclass. Each has a Seller, shown as « Vendu par » on its card, its Order and its Order Confirmation (ADR-0095).
_Avoid_: Offer alone (ambiguous with Job Offer), product, package

**Seller**:
Who sells a Coaching Offer: Jobbbox (at the Coaching Session Price), or a Human Coach or an Association (at their own price, Jobbbox being the marketplace that collects the payment on their behalf, for a Commission). Decides the law that applies to that sale: a third-party Seller makes Jobbbox a marketplace operator for it (ADR-0095).
_Avoid_: Vendor, merchant, provider

**Commission**:
Jobbbox's share of a Coaching Offer sold by a Human Coach or an Association, set per Seller by Administrators.
_Avoid_: Fee, cut, margin

**Coach Earnings**:
A Human Coach's or an Association's page of what they earned, by month: sessions held, amount collected, Commission, payout through Stripe Connect and its date (once each payment's Withdrawal period is over), refunds, invoices.
_Avoid_: Revenue, balance, wallet

**Masterclass** (next phase):
A live class, a replay or a short series by a Human Coach or an Association (an Association's event included), reviewed by an Administrator before publication, sold per unit by its Seller (free possible, never included in a Plan), on the web only (ADR-0100).
_Avoid_: Course, webinar, training

**Plan**:
The subscription tier a Candidate is on, defined by Administrators in the Back Office: a permanent key, a name in each Interface Language, a rank, offered or hidden, one Stripe product, fixed once set (every price of that product is the Plan's), its Plan Quotas, Coach context limits and Plan Features. Free is built in: always ranked first and offered, with no Stripe product. A Plan is never deleted; a hidden Plan is not in the plan comparison, at checkout or in an Upgrade Prompt, and its subscribers keep it. Jobbbox started with Free, Standard and Premium. Coaching Sessions are paid separately.
_Avoid_: Tier, package, offer (ambiguous with Job Offer)

**Plan Feature**:
Something a Plan has or not, from a fixed set in code, switched on or off per Plan by Administrators; a countable limit is a Plan Quota instead. The first and only one so far: the Coaching Session discount.
_Avoid_: Entitlement, perk, add-on, feature flag

**Paid Plan History**:
Whether a Candidate has ever been charged for a Plan, even if they are back on Free. It decides whether the invoices entry is offered on the subscription page. A Coaching Session payment alone does not count.
_Avoid_: Billing history, customer status

**Scheduled Cancellation**:
A paid Plan the Candidate cancelled for a later date, usually the end of the paid period: with « Résilier votre contrat » on the subscription page, which emails an acknowledgement with the date of the request and the end date (#513), or in the Stripe customer portal. The Candidate keeps the Plan until then, the subscription page shows "<Plan> jusqu'au <date>", and renewing (in the portal) removes the date. An immediate cancellation drops to Free at once.
_Avoid_: Pending cancellation, expiry

**Plan Price**:
What a Plan costs each billing interval, shown in the plan comparison: the default price of the Plan's Stripe product, which checkout sells. Read from Stripe, never set by us; Free costs 0. Left out when Stripe cannot give it.
_Avoid_: Tariff, fee

**Plan Quota**:
A configurable usage limit attached to a Plan: Profiles held at once, Match Scores, ATS Scores, Job Searches and Enriched Contacts per week (from Monday 00:00, French time), and the Job Digest frequency. A quota can be unlimited or not included at all. The Coach context limits are set beside them but are sizes, not Plan Quotas. Changed by Administrators; an increase applies at once to every Candidate on the Plan, a reduction of a Plan Candidates pay for is a Quota Reduction. Administrators who may change them can also reset the week's usage of every Candidate, giving a reason the Back Office Audit records.
_Avoid_: Limit, allowance, credits, monthly quota

**Quota Reduction**:
Lowering a paid Plan's Plan Quotas, Coach context limits or Plan Features while Candidates pay for it (a lower number, a number where it was unlimited, a rarer Job Digest, a Plan Feature taken off). It waits for an effective date at least 30 days ahead, with a reason; each paying subscriber is told by e-mail and may cancel at no cost until 30 days after that date, the unused part of the paid period refunded prorata (« Résilier sans frais »). Listed on Offres, where it can be cancelled before its date. On Free, or on a Plan nobody pays for, a reduction applies at once.
_Avoid_: Downgrade (that is a Candidate changing Plan), quota cut, plan change

**Consumption**:
What a Candidate has used, shown on Mon abonnement as « Votre consommation » (ADR-0091): AI actions over the billing period (from the Stripe subscription's current period start to its end; the calendar month in French time on Free), counted per Tool (an AI Coach reply, whatever its Tool rounds, a Job Search, a Match Score, an ATS Score, a Tailored CV, a Tailored Document, a Company Dossier, an Enriched Contact, a CV read), with its change against the same day of the previous period and a 12-month grid of days. It comes from a per-Candidate daily count per Tool, incremented with the result or the Plan Quota use and given back with it. That count holds no content, model, provider, tokens or euros, is kept 12 rolling months, is deleted with the account and is in the Data export. Never in jetons or euros (#332). Models stay in AI Activity; the week's Plan Quotas stay in the Usage Meter.
_Avoid_: AI Usage (the Back Office's, of no one), bill, credits, token count

**Consumption backfill**:
The one-off rebuild of Consumption for the 12 months before the day #799 went live in an environment (`npm run db:backfill-consumption -- --live-from YYYY-MM-DD`, `docs/ops/consumption-backfill.md`), from the results still stored. A best effort: what was deleted is not counted, and Match Scores, which are not stored, are taken from the weekly Plan Quota use and land on that week's Monday. Replaces its own window on each run; never touches the live day or later.
_Avoid_: Migration, import

**Usage Meter**:
The bar at the foot of the Sidebar showing how much of the week's Plan Quotas the Candidate has used: every use over every use the Plan grants, so each quota weighs what the Plan grants of it; unlimited and not-included quotas weigh nothing. Titled « Hebdomadaire » ("Weekly"), with a line under the bar saying the quota renews Monday at midnight. Its button opens a card above the meter (Escape closes it) showing each quota's use and the Job Digest frequency, and leading to the subscription page.
_Avoid_: Credits bar, usage gauge

**Coupon**:
A code a Candidate types at Plan checkout, or brings in a shared link (`/abonnement?code=…`), for a discount on a Plan: a percentage, or a fixed amount in euros, off once, for N months or for as long as the subscription lasts, on the Plans it names, with an optional expiry, maximum redemptions and an optional first-payment-only restriction (Stripe's: refused to anyone who has already paid anything, a Coaching Session included; not "first subscription"). A Stripe coupon and its promotion code, created by Plans managers in the Back Office's Codes promo section; Stripe counts its redemptions. Its terms never change; deactivated, it can no longer be redeemed, while discounts already given run their course. A code brought to checkout that does not apply (another Plan, expired, refused by Stripe, not checkable) is refused with the reason, never dropped silently: the Candidate may go on without it. A 100 % Coupon subscribes without a card; when its free period ends with no card, the Candidate is back on Free at once. A fixed amount for as long as the subscription lasts must stay below the Plans' prices. The subscription page shows the discount a subscription is getting. A Candidate on Free can type and check a code on that page before choosing a Plan. Coaching Sessions take no Coupon.
_Avoid_: Promo code, voucher, discount code

**Upgrade Prompt**:
What a Candidate is shown when a Plan Quota stops them: what they reached and the lowest-ranked offered Plan above theirs that would let them go on, or when the quota renews if no Plan offers more.
Exception: `/profils/nouveau` at the Plan Quota of Profiles resumes the most recent active unfinished Profile (« Création à terminer ») instead (#1048).
The plan comparison marks that same Plan « Conseillée » (recommended Plan) beside the Candidate's own, « Votre offre ».
_Avoid_: Paywall, upsell, upgrade popup

**Payment Failed Notice**:
What a Candidate is shown while their subscription is past due: Stripe is retrying a failed payment and the Plan is kept. It sends them to the Stripe customer portal to update their payment method, and disappears once payment succeeds. Shown only in the Candidate's sidebar layout.
_Avoid_: Dunning banner, billing alert

**Order**:
What a Candidate confirms on Jobbbox's own page, « Votre commande », before Stripe Checkout, for a paid Plan (`/abonnement/commande`) or a Coaching Session (`/coachs/commande`): the summary (what is bought, its price all taxes included, how often a Plan is charged), the CGV box « J'accepte les CGV (version du …) » with its link to that version, the Immediate Performance Request, and where to withdraw. « Passer au paiement » is checked on the server: while a CGV version is in effect, no Checkout Session is created without its box ticked, and the page is shown again saying so. The Order is then kept with its Checkout Session, and the CGV Acceptance written with that Checkout Session and the Immediate Performance Request. A Candidate who already pays a Plan is sent to the Stripe customer portal instead, with no Order. An Order is the Candidate's: in their Data export without Stripe's identifiers, deleted with their account; the proof that outlives the account is the Acceptance.
_Avoid_: Cart, basket, checkout (that is Stripe's page), purchase

**Checkout return**:
The address a Stripe Checkout ordered from the Jobbbox app sends the Candidate back to: `/coachs/paiement` when paid, `/coachs/paiement?annule=1` when left without paying. The app claims it (Domain association files), the web serves a public page with « Revenir dans l'app Jobbbox » when it is opened in a browser. It proves nothing: the payment is known only when Stripe's signed webhook has recorded the Coaching Session, which the app waits for, with « La confirmation tarde » after a minute (ADR-0088).
_Avoid_: Success page, payment confirmation

**App Order screen**:
The Jobbbox app's own « Votre commande » for a Coaching Session (`/coachs/commande`): the Human Coach, the price the Candidate pays, the CGV box and the Immediate Performance Request, checked by the same server rules as the web Order, then Stripe Checkout in the in-app browser. It shows no Plan name, regular price or discount (ADR-0088). Plans are not ordered there.
_Avoid_: Native checkout

**Immediate Performance Request**:
The Candidate's express request, on the Order page, that the service start at once, with their acknowledgement that a Withdrawal then pays for what was already provided (« Je demande que le service commence immédiatement… », C. conso. L221-25); for a Coaching Session, also that the right of withdrawal is lost once the session is held (L221-28 1°). Optional and never ticked for the Candidate: without it the Candidate pays and the service starts just the same, but a Withdrawal is refunded in full. Kept with the Order and the CGV Acceptance, and stated in the Order Confirmation.
_Avoid_: Waiver, immediate execution consent, opt-out of withdrawal

**Order Confirmation**:
The email that confirms an Order on a durable medium (L221-13), sent once per paid Checkout Session when Stripe's signed webhook reports the payment: the summary and the amount paid, the CGV version accepted with its permanent link, whether the Immediate Performance Request was made and what it means for a Withdrawal, the last day of the Withdrawal period, where « Renoncer au contrat ici » is, and a link to the model withdrawal form in the CGV. With no CGV version in effect, it names none. Not a Stripe receipt or invoice.
_Avoid_: Receipt, invoice, order email

**Withdrawal**:
A Candidate renouncing a contract concluded online, without a reason (« rétractation », C. conso. L221-18): a Plan's subscription, or a paid Coaching Session. A Coaching Session bought with the Immediate Performance Request can no longer be withdrawn once held (L221-28 1°); one bought without it can, held or not. Made on Jobbbox's own page, « Renoncer au contrat ici » (`/abonnement/retractation`), reached from the subscription page and from the Coaching Session in the Agenda, never from the Stripe customer portal. « Confirmer la rétractation » ends the contract at once (a subscription is cancelled now, never a Scheduled Cancellation; a Coaching Session is cancelled and its Human Coach told) and refunds it through Stripe, automatically (ADR-0071): in full, except a Plan bought with the Immediate Performance Request, whose payments are refunded less the prorata of the service already provided (whole days elapsed since the start of the period each one paid for, the day begun not counted; a payment whose period Stripe did not tell is refunded in full) (L221-25). A Coaching Session is always refunded in full. The acknowledgement (« accusé de réception ») is emailed with its date and time and the amount refunded, whatever happens to the refund. A refund that fails, at once or days later, shows as « Échoué » in the Back Office's « Rétractations », where Support retries it. A contract a 100 % Coupon left free is withdrawn all the same, with nothing to refund. Each Withdrawal is the Candidate's: in their Data export, deleted with their account.
_Avoid_: Cancellation (that is a Scheduled Cancellation or an immediate one, with no refund), refund request, renunciation

**Withdrawal period**:
How long a contract can be withdrawn from: 14 days from the day after it was concluded (a subscription's start, a Coaching Session's payment), to the end of the 14th day, French time. A period whose 14th day is a Saturday, a Sunday or a public holiday of metropolitan France runs on to the end of the next working day (L221-19): the 15th day is then still in it. A Plan changed in the customer portal is the same contract and opens no new period.
_Avoid_: Cooling-off period, grace period, 14-day window

### Legal texts

**Legal Text**:
One of Jobbbox's public legal documents: the CGU, the CGV (with the withdrawal form), the privacy policy (with its cookies and « IA dans Jobbbox » sections) and the legal notice. One set for every role, with a section per role; French is binding, English is a translation.
_Avoid_: Terms page, policy page, legal page

**Legal Text Version**:
One dated, immutable wording of a Legal Text, named by its effective date and marked substantial or minor, with the product owner who approved it and its line in the version history. Its id is its effective date, the same in French and English; its permanent address is `/legal/<text>/<date>`. Never served as the one in effect before its effective date: a substantial version of the CGU, the CGV or the privacy policy still to come is readable only at its permanent address, marked « Version à venir », where the email telling Candidates of it links (#547); a minor one is not served before its effective date. Once in effect, never edited: a correction is a new version, and earlier versions stay readable, marked « Version archivée ». A Legal Text with no version in effect shows « Ce texte n'est pas encore publié ».
_Avoid_: Revision, edition, draft

**Préavis**:
The email telling a Candidate, 30 days before it takes effect, that a substantial version of the CGU, the CGV or the privacy policy is coming. Sent once per Candidate and version, in Production only, to a verified address; it names the text, its effective date and the next step, and links to the version still to come. Never sent for the legal notice.
_Avoid_: Legal Notice (already means mentions légales), notification, newsletter

**Privacy change notice**:
The one-time line atop a Candidate's workspace announcing the privacy policy's latest substantial version in effect, closed with « J'ai compris ». It blocks nothing and is not shown to a Candidate who signed up on or after that version's effective date.
_Avoid_: Banner, consent, Acceptance

**Legal Review**:
The legal AI's evaluation of one Legal Text Version, recorded with it, before the product owner signs its effective date. A minor version is reviewed on its changes only; the English translation is checked for fidelity, not reviewed. There is no lawyer at this stage: a lawyer is called only on a listed trigger.
_Avoid_: Counsel review, lawyer review, validation

**Acceptance**:
A Candidate agreeing to one Legal Text Version of the CGU or the CGV, kept as proof. Only the CGU and the CGV are accepted: the privacy policy and the legal notice are information, never accepted. A Guest ticks the short CGU in the extension, held only in the Guest session. The CGV are accepted on the Order page, kept with the Order's Checkout Session and its Immediate Performance Request. In the Data export while the account lives; after the Account deletion, kept under a pseudonym with no email and no name, 5 years (CGU) or 10 years (CGV) from the day of deletion (ADR-0073).
_Avoid_: Consent (that is the EU AI Consent), agreement, opt-in

**Acceptance origin**:
Where an Acceptance was made: `web` or `mobile` (the Jobbbox app's Legal steps and its own Order screen for a Coaching Session). Kept with the Acceptance and in the Data export.

### Operations

**Back Office**:
The internal pages where Administrators manage Plans, Plan Quotas, Coupons, Human Coaches, Coaching Playbooks, Core Digest and Sources, Guardrails, Provider Secrets, Platform Settings, Sign-in Providers, Job Sites, Job discovery sources and Job discovery sites, the Unanswered Questions, the Candidates' Signalements (in the « Candidats » group, with the count of those « à traiter »), the Candidates' Withdrawals and their refunds (« Rétractations ») and the team's Back Office Roles, and follow AI Usage, Guardrail Triggers and the state of the Tools; its home page is the Back Office Dashboard and what happened is on its Back Office Activity page.
_Avoid_: Admin panel, dashboard, console

**Back Office Dashboard**:
The Back Office's home page: figures and charts of what the platform consumes and how Job discovery does (web search spend against its monthly alert threshold, cost of a run and per new Job Offer, runs that fell back, stop reasons, where a run's cost goes), each block shown only to the roles that read its section, except the « API » block, which every role sees: the Tool quota state of each configured Tool with a quota, with the banner's « Configuration » and « Facturation » links (#1116).
_Avoid_: Home, overview

**Back Office Activity**:
The Back Office page « Activité » (Plateforme group) where Administrators see what happened, one tab each: Recherches (every Job discovery run, its searches, Discovery metrics, Skip reasons, stop reason and fallback), Appels IA (the AI Message Log) and Actions des administrateurs (the Back Office Audit). Each tab keeps its own retention and readers; a run's query texts and link to its Job Search are kept 30 days (in the Candidate's Data export, deleted with the account), its figures 24 months; super-admins, Technique and Support read Recherches, only super-admins open the Job Search behind a run. Not the Activity of an AI step, nor the Candidate's « Activité IA ».
_Avoid_: Logs, journal, history

**Explainable label**:
The dotted-underlined label of a setting, source, warning or Dashboard figure in the Back Office; it opens the Back Office Assistant asking it to explain that item in context: what it does, its value and where it comes from, why it is unavailable, what a change would do. A page's intro is one muted line followed by an « En savoir plus » Explainable label that carries the longer explanation.
_Avoid_: Tooltip, help icon

**Back Office Role**:
What an Administrator may see and change in the Back Office: super-admin (everything, including roles, Guardrails, Provider Secrets, Platform Settings, SSO providers, Job Sites, Job discovery sources, Job discovery sites and the AI Message Log), Plans manager (Plans, Plan Quotas, Plan Features, Coupons), Coach manager (Human Coaches, read Coach Message Cost), Playbook editor (Coaching Playbooks, Core Digest and Sources: edit, validate, archive; Eval Cases and start Eval Runs), Help editor (Unanswered Questions: read, mark written or dismissed; Signalements: read the Questions only, without the Candidate's email or Plan) Technique (every Platform Setting, Job discovery source, site and Job Site and the prices of Tools, but never a Provider Secret, which it sees only by its source and last 4 characters; reads the Dashboard and the Recherches and Actions des administrateurs tabs of Back Office Activity) or Support (changes Signalements: reads every one with the Candidate's email and Plan, changes its status and replies, and edits, sends or deletes the draft reply of Signalement triage; reads everything else read-only, including Eval Runs, Tools and Platform Settings, no secrets, no AI Message Log). Nobody deletes a Signalement from the Back Office. Super-admins also start Eval Runs. Fixed in code; only super-admins grant or revoke them.
_Avoid_: Permission level, admin type

**Provider Secret**:
A third-party key (an AI provider's, France Travail's, Fantastic.jobs', the contact-enrichment provider's, Stripe's, Brevo's API key or SMTP credentials) that super-admins enter on its provider's sheet in Paramètres (formerly the Clés section); Brave's and Tavily's keys included. Stored encrypted in our database and used over the environment variable of the same name, which it falls back to once cleared. Never shown again once saved: only its source, last 4 characters, and who changed it when.
_Avoid_: API key setting, credential, config secret

**Platform Setting**:
A non-secret setting of the platform that the code gives a default and the environment can override: where Claude is reached and in which region, each AI task's provider and model, the identity model, OpenAI's data residency, the web search provider and model, `MAIL_FROM`, the Job Digest's thresholds, the Job discovery budget, the contact-enrichment provider and whether its DPA is signed, and the extension's store page. Super-admins change it in the Back Office's Paramètres section (under Plateforme), which wins over the environment variable of the same name, which wins over the code's default; « Rétablir » clears the Back Office's value. So far only AI routing, the email sender (`MAIL_FROM`), the Job Digest's thresholds, the Job discovery budget, Enriched Contacts' provider and DPA (marking it signed asks for a confirmation) the extension's store page (an https URL) and each Tool with a quota's billing page (an https URL, on its sheet, the catalog's by default, which the Tool quota banner, the « API » block and the Tool quota alert link to, #1123) can be changed there; the other groups stay read-only until their own issue. A change takes effect within seconds in the web app and the worker, without a restart. An AI routing change, « Rétablir » included, is checked as the AI layer would build it and refused if wrong: a route missing, a personal-data task or the identity route reaching an endpoint outside the EU, or a model it newly names failing its **test call** (one request of a single token, or one search, no retry). A problem the configuration already had does not block it. The refusal is recorded in the Back Office Audit with its Failure Reason (`route_missing`, `data_residency` or `test_failed`). Paramètres shows every one with its effective value, source and code default, and flags a value from the environment that differs from the default; it also shows, read-only, the bootstrap settings that only the environment holds (`DATABASE_URL` without its password, `AUTH_SECRET` and `SECRETS_MASTER_KEYS` only as set or missing, `APP_URL`, `ADMIN_EMAILS`, `JOBHUB_TARGET`, `AI_FAKE`, `MAIL_TRANSPORT`) and links the settings that have their own section (Plan Quotas, Guardrails, Coach Message Cost, Provider Secrets). Not a Provider Secret: its value is shown and recorded in the Back Office Audit. Paramètres is laid out in tabs, one per kind of Tool (web search, AI, Sources, contact enrichment, email, payment, sign-in), then Extension and, last, Environnement (what only the environment holds, read-only, each with why): each tab shows the active provider and its settings, then every possible provider with its Provider Secrets, connection test, tools and prices, linked to its Outils page; one « + Ajouter » adds any of them. Technique and super-admins change it; a provider with no key can be chosen, with a warning (a text task routed to one fails only its own calls, recorded `key_missing`, and its model is not test-called). A provider's **sheet** (side panel, `&fournisseur=`) shows its keys with their last connection test and lets a super-admin replace, clear or test them; « Rendre actif » makes it the tab's active provider. Environnement also lists the environment variables the code no longer reads that an environment still sets.
_Avoid_: Config, env var, default, setting override

**Web search settings**:
The eight bounded Platform Settings of Paramètres' Recherche web tab: the country, the maximum age of a posting in days, the results per query, the titles per language and the query languages of Job discovery's searches, the Target Companies visited per run and their revisit delay, and the monthly web search alert in euros (0 is no alert). A value out of its bounds is refused with the reason. A **country** is a two-letter code, kept in upper case.
_Avoid_: Search config

**Search AI tasks**:
The four AI tasks of web search (Job Search queries, Job Offer reading, company facts, company news), each a Task Playbook shown in Recherche web with its provider, model, effort and key state.

**Draft Playbook Version**:
The version a change to a Playbook Agent's model or effort makes from Paramètres: saved as a draft to validate in Playbooks, so the served version stays unchanged until then. A route change (provider and model of an AI task) is instead a Platform Setting, applied from the next call.

**Tool**:
An external service the application calls at runtime, from the web app or the worker: an AI model, web search, a job board API, the company register, a contact-enrichment provider, a source of Reference data or of Place suggestions, Stripe, Brevo or a Sign-in Provider. Each is registered in one catalog with its purpose, the keys it needs, where its calls are recorded and its data residency (in the EU, outside the EU, or not established), and the Platform Settings it depends on; a provider missing from the catalog fails the tests. The Back Office's Outils section shows each Tool's state (configured, key missing, setting missing, off, not configured, or en attente d'accès: configured but refused by its provider), its Platform Settings read-only with their source (linked to Paramètres, flagged when one comes from the environment and differs from its default) and its last 30 days of calls, failures and cost, and its latest calls without any payload. Every external call is recorded, whatever the Tool (AI models, Stripe, Brevo emails, sign-in, connection tests of Provider Secrets, and the Job Site pages read, named by their domain only, under the Tool Job Site), and never carries an address, a Candidate, a URL, an answer or a secret. Super-admins, Technique and Support read it. Not a tool an AI model uses during a call (a web search it runs), which is only counted in AI Usage. The Routes locales category is the exception to « external »: one Tool per group of Coach Actions (Candidatures, Agenda, Profil, Recherches d'offres, Job Digests, Documents), Jobbbox's own code, in the EU, with no key; its calls are recorded like the others', and its state is « off » while `COACH_ACTIONS_ENABLED` is.
_Avoid_: Integration, connector, service

**Tool quota state**:
Whether a Tool with a quota at its provider (an AI model, a web search provider, a contact-enrichment provider, Fantastic.jobs) is refused for it: ok, « limite atteinte » (Failure Reason `rate_limited`, its rate limit, a 429) or « quota épuisé » (Failure Reason `quota_exhausted`, its credit or plan spent), since when, and the renewal date its provider gave (its `retry-after`, Fantastic.jobs' next billing date), if any. A state starts at the provider's first refusal and lasts while it refuses; it ends at the first call of that Tool the provider accepts, or at that renewal date; a connection test never ends it, and a state restarts after a renewal date that had passed. Read over the last 31 days, cached 30 s across Back Office requests (the Tool quota banner goes within half a minute), each time from the Tool's recorded calls (AI Usage and `external_api_usage`, whose refusals keep their reason and renewal date), never stored (ADR-0116). A Tool without a quota (a public API, a Tool of our own, Stripe) has none. One shared read serves every Back Office surface, the Tool quota banner and the Dashboard's « API » block.
_Avoid_: Quota status, credit alert, rate limit state

**Tool quota alert**:
The email « Quota atteint » (`toolQuotaAlert`) sent to every Administrator, whatever their Back Office Role, in their Interface Language, at most once a Paris-time day: as soon as one Tool has a Tool quota state of « limite atteinte » or « quota épuisé » that day, checked every 10 minutes by the worker job `tool-quotas.daily-alert`. It lists the Tools still in that state when it is sent, with their state and since when, and each Administrator sees the lines and links of their own Tool quota banner (the « Configurer » link only for a role that can open it; the billing link always). The day is recorded in `tool_quota_alert` before sending and given back if sending fails, so the next run tries again, as for the Web search alert. A Tool reaching its quota later the same day is not mailed again; none is sent when a quota becomes available again, and no push.
_Avoid_: Quota notification, credit alert

**Recipient list**:
The public page, « Destinataires des données », that names each Tool switched on in production which receives personal data or queries drawn from it: what it is for, what it is sent, where it processes it (in the EU or outside it; not established counts as outside) and the safeguard of a transfer. Read from the Tool catalog, so it always matches AI Activity; the privacy policy and its « IA dans Jobbbox » section point to it rather than naming providers.
_Avoid_: Processor list, sub-processor list (sign-in providers and Stripe are not all processors), vendor list

**Recipient outside the EU**:
A Tool that receives personal data, or queries drawn from it, and whose data residency is outside the EU or not established. When a change in Paramètres, Provider Secrets or Connexion newly switches one on (the Tool can be called, as the Outils page shows it) and the privacy policy in effect does not name it, the change is kept, a warning shows on the page and on the Tool's Outils page, and the Back Office Audit records it (section « Destinataires hors UE », action `switched_on`). Until the first privacy policy is published, none is covered. A privacy policy Legal Text Version names the ones it covers (`recipients_outside_eu`), FR and EN alike; the build refuses an unknown Tool.
_Avoid_: Sub-processor outside the EU

**Sign-in Provider**:
An identity provider, besides the magic link, that people sign in with: Google, Apple, Microsoft or a generic OIDC provider. Super-admins configure them in the Back Office's Connexion section; each is enabled only after a test sign-in, and is shown to Candidates, allowed for Administrators, or both. Trusted for linking, it signs a person into the existing account with the same email; otherwise they sign in by magic link first and link it from Mon compte. Its client secret (Apple: its Team ID, Key ID and .p8 key) is a Provider Secret. In the Jobbbox app, « Continuer avec … » signs in through the same providers, opened in the system's authentication browser, which keeps the person's own sign-ins; closing it, or refusing at the provider, is a cancellation, not an error (ADR-0085). Apple must be among them while Google or Microsoft is shown to Candidates (App Store rule 4.8).
_Avoid_: SSO provider, identity provider, social login, auth connector

**Two-step verification**:
A second step after a magic-link sign-in: a code from an authenticator app, a passkey or a backup code. Off by default for a Candidate, who turns it on and off in Mon compte. Mandatory for Administrators and Human Coaches, who set it up before any page and cannot turn it off. A sign-in through a Sign-in Provider asks no second step. Until the second step is done, the session reaches nothing but that step and sign-out, in the web app and in the extension. Ten single-use backup codes are shown once when it is turned on. Without them, a super-admin resets it from the Back Office (Back Office Audit, section `roles`): the Factors, backup codes and sessions are deleted and the person is emailed. An account that must have it but has no Factor is asked to set one up before anything else (the setup step, distinct from the second step); an `ADMIN_EMAILS` super-admin is not exempt.
_Avoid_: 2FA, MFA, double authentication, two-factor

**Factor**:
A way to pass the second step of Two-step verification: an authenticator app, a passkey, the backup codes. The Administrateurs page shows each Administrator as « Activée » or « Aucun facteur »; the Back Office Assistant is told only how many have none.
_Avoid_: Method, device

**Passkey**:
A device credential (Face ID, Touch ID, Windows Hello, a security key) that serves as a second step of Two-step verification, alongside or instead of an authenticator app. It never signs anyone in on its own, and it must belong to the account of the pending session. Removing the last Factor (no app, no other passkey; backup codes do not count) turns Two-step verification off with it; for an Administrator or a Human Coach, who cannot turn it off, removing it is refused. A super-admin's reset deletes the passkeys with the other Factors. French: « clé d'accès ».
_Avoid_: Security key, WebAuthn credential

**Require SSO for Administrators**:
A super-admin setting, off by default: the Back Office asks an Administrator signed in by magic link to sign in again with a Sign-in Provider allowed for Administrators. Their Candidate pages are unaffected, and `ADMIN_EMAILS` super-admins are exempt.
_Avoid_: Enforced SSO, mandatory SSO

**Back Office Audit**:
The record of every change an Administrator makes in the Back Office (roles, Plans, Plan Quotas, Coupons, Human Coaches, Coaching Playbooks, their Eval Cases, Core Digest and Sources, including validated, archived and restored, Guardrails, Provider Secrets, Platform Settings (changed or restored to default, with the value and its source, Back Office, environment or code default, before and after), Sign-in Providers, Job Sites, Job discovery sources and Job discovery sites, an Unanswered Question marked written or dismissed, named by its id, never its words, and a Job Search opened from a Discovery run by a super-admin (section `discovery_runs`, named by its id), an Agent Key created or revoked (named by its name, never its value), a Signalement's status changed or its reply written or changed, a draft of Signalement triage sent by Support, named by its id with the status before and after or whether the reply was written or changed, never the message's or the reply's words): who, when, what and the values before and after; and of every AI Message Log a super-admin opens. Secret values are never recorded, only that they were replaced (possibly despite a failed connection test) or cleared. It also records every attempt that failed or was refused, with its Outcome and Failure Reason: a connection or sign-in test that failed, a save or validation refused by a business rule (a Playbook not validated, a Guardrail setting refused by its Eval Run, the last super-admin, Stripe refusing a Plan or Coupon, a Platform Setting value out of its bounds or of the wrong type, a Question marked « traité » before it was replied to (`reply_required`), a Signalement's reply written once it is « traité » (`already_handled`)), and an Administrator opening a section outside their Back Office Roles, Signalements included (action « Accès refusé », Failure Reason `role_missing`, target the page tried, at most once per Administrator, section and minute, in UTC; those sections can hold only such entries: Eval Runs, Coût coach, Consommation IA, Sites de recherche, Pages Outils, Paramètres, Activité; a visitor with no role is not recorded); a form field left empty or too long is only shown on the page. A refused attempt never keeps the values entered, only what was tried, on which target, and the field at fault. Kept for 3 years, then purged. Jobbbox's own record, so it survives the Administrator's account deletion (their id is cleared, their email at the time stays) and is not part of their data export.
_Avoid_: Audit log, history, activity feed

**Outcome**:
How an AI call or a Back Office action ended: ok (succeeded), warning (an AI call that worked while its feature ran degraded, such as a Task Playbook falling back to its built-in text, Redaction by shape alone or a Playbook Agent left out of a reply) or failed (an AI call that failed or was never sent, a Back Office attempt refused or failed). The Back Office Audit only uses succeeded and failed.
_Avoid_: Status, result code

**Failure Reason**:
Why something failed or warned, in two parts. The functional reason is a stable code from one catalog fixed in the code (`provider_unavailable`, `key_missing`, `data_residency`, `guardrail_timeout`, `invalid_verdict`, `provider_error`, `test_failed`, `eval_refused`, `last_super_admin`, `role_missing`, `invalid_value`, `reply_required`, `already_handled`, `stopped` (the Candidate stopped the action; for an AI call, no tokens and no cost, and not sent if stopped before it left), `rate_limited` (a Tool's provider refused it for its rate limit, an HTTP 429: « limite atteinte »), `quota_exhausted` (« Quota épuisé chez le fournisseur »: a Tool's provider refused it because its credit or plan is spent, however it says so, a 429 `insufficient_quota`, a 402, Tavily's 432 or 433, Anthropic's « credit balance is too low », or a Fantastic.jobs search its quota guard held back; ADR-0116), `invalid_input` (a Coach Action refused: invalid arguments, an action not offered, or a 4th proposal; recorded in `external_api_usage`'s `reason` column, never run), …), each with a French wording an Administrator understands; the three Guardrail codes (`guardrail_timeout`, `invalid_verdict`, `provider_error`) are used only by a Guardrail Trigger that could not check, and `provider_error` there is the check's own failure, not the AI call's classification (that stays in the call's AI Usage entry); an unknown error is `other` (« Erreur inattendue »), and so is a failed or warned call recorded with no code or with a code no longer in the catalog. The technical reason is the error's class, the provider, the HTTP status and its message, scrubbed of keys and secrets, passed through Redaction and cut at 500 characters. The code goes where counts are kept (AI Usage, Guardrail Triggers, 24 months, Support reads them); the technical reason only goes with the text it explains (the AI Message Log, 30 days) or in the Back Office Audit (3 years), both read by super-admins only.
_Avoid_: Error message, error code, cause

**AI call warning**:
A degraded path of a feature recorded on the AI call it concerns, with a code from the Failure Reason catalog and a technical detail: a Task Playbook that fell back to its built-in text, was unreadable or lacked its section, a Playbook Agent or search not offered or left out, identity unavailable or undeclared to Redaction, job title variants or Company News unavailable, CV reading by fallback, a Tailored CV reply refused, a Match Score text unread or too slow. A call that worked with warnings has Outcome warning and its first warning as its reason; a failed call keeps its own reason and carries its warnings beside it. The codes go with AI Usage (24 months, counted per reason); the details stay with the AI Message Log (30 days, super-admins only). The Data export lists each warning's code and wording, never its detail. Paths with no call to carry them stay on the console.
_Avoid_: Console warning, degraded call

**Journal**:
The Back Office page where Administrators read the Back Office Audit, newest first, filterable by section and by Outcome (succeeded or failed). A failed entry shows its Failure Reason in French, its technical detail behind « Détail technique ». Those allowed to read the Tools also have the Outils section, which lists the Tools' calls beside the entries.
_Avoid_: Audit page, changelog

**AI Usage**:
What every AI call cost Jobbbox, whatever its task (not only AI Coach replies): when, task, provider, endpoint, model, input, output and cached input tokens, estimated cost in euros at list prices (the same prices as the Coach Message Cost; a Tool's billed units at its Price), duration, Outcome (ok, warning or failed) and the Failure Reason's code, also for a call stopped before it was sent (missing configuration, data residency); with each tool its model used (a web search, priced per search) and every call to an external API (France Travail, the French company register, the job boards, contact enrichment: provider, operation, HTTP status, cost when known). Each call keeps its Surface (#919). No Candidate and no text: aggregates of no one, so outside the Data export and kept 24 months whatever happens to accounts. Super-admins and Support read it on the Back Office's Consommation IA page, per period, with failures and warnings counted per Failure Reason (also on Outils).
_Avoid_: AI bill, token log, metering

**Turn**:
One AI call inside a call with tools (#712, ADR-0077): the AI layer sends the conversation, the model answers with text or tool calls, and the caller's code runs them. Each Turn is one line of AI Usage (same task) and one entry of the AI Message Log, its tool calls and results written as text after Redaction (`[appel d'outil <nom> #<id>]`, `[résultat d'outil #<id>]`, `[erreur d'outil #<id>]`); the warnings and the reply check are recorded on the last one, and the cost of the answer (Coach Message Cost) is the sum of its Turns, each at its own provider's price. A tool result is scanned for identity like any input: one that carries it sends the next Turns to the EU AI Consent route. Stopping between two Turns records `stopped` and sends no next Turn. Each Turn resends the whole conversation: with a prompt cache, read from it; to a provider without one, the earlier Tool rounds' results go as a digest, the latest round's whole (ADR-0087).
_Avoid_: Step, iteration

**Tool round**:
One Turn of tool calls and its results. A call with tools allows 2 Tool rounds by default and never more than 4 (`maxToolRounds`); after the last, one final Turn keeps the tools but forbids them (`toolChoice: "none"`), so the model must answer in text. An unknown tool, or arguments that are not a JSON object, is never run: an error result goes back to the model. A provider that does not declare tool calling is called without tools and the result says `tools.supported: false`.
_Avoid_: Loop count

**Billed unit**:
What a Tool charges for: a Perplexity Search API call (1 to 5 queries), a Brave request, a Tavily credit (2 for an advanced search). A call that bills several units is counted once per unit.
_Avoid_: search count

**Price (of a Tool)**:
A Platform Setting giving a Tool's cost per Billed unit; its code default is the list price, with its source URL and date, and Technique and super-admins may override it on the Tool's sheet in Paramètres (the EUR/USD rate on the Recherche web tab). It applies from the next call. Token prices are not Platform Settings. A billed use with no known Price is recorded with no cost, counts 0 and shows « prix inconnu » with its number of uses. Job discovery's budget sums the same recorded cost as AI Usage.

**Web search alert**:
One email per month to super-admins, and a banner in Consommation IA, when the Paris-time month's web search spend (recorded cost at list price, no free allowance deducted) reaches `WEB_SEARCH_MONTHLY_ALERT_EUR`; 0 sends nothing. It never cuts a search.

**AI Message Log**:
What one AI call said, as sent: its system text and messages after Redaction, and the reply as it came (none when the call failed, or was not sent), keys and secrets scrubbed, with the Candidate it was made for (none when the call was for no Candidate: a Guest's, shown « Invité », or a test's, shown « Eval / test », an Eval Run's or a route's test call, marked `UsageEntry.test`), and the call's Outcome with its Failure Reason, technical detail included; for an AI Coach reply, the estimate of its context beside the provider's count of input tokens, with the gap. Each log keeps its Surface (#919). Kept 30 days for quality and debugging, then purged; deleted with the account and in the Candidate's Data export. The Candidate's Data export holds each failed call's Failure Reason code and French wording, never its technical detail. Only super-admins read it, on the Appels IA tab of the Back Office Activity page, filterable by Outcome and Failure Reason, and every log they open is written to the Back Office Audit.
_Avoid_: Prompt log, transcript, chat history

**Surface**:
Where an AI call was asked from: `web`, `extension` (the extension's Side Panel), `app` (the Jobbbox app) or `worker` (a background job), kept on its AI Usage line and its AI Message Log entry (#919, ADR-0103). Worked out from the same headers as the origin check (Origin, the app's client header, an extension GET by `Sec-Fetch-Site: none`), so it is a measure for the Back Office, not a guarantee: a client outside a browser can forge them. Labelled « Origine » in the Back Office (filters on Consommation IA and Appels IA), « Inconnue » when empty, as on every older call and on requests that send no Origin (Back Office server actions, page renders). External API calls record none. Never changes what a request does.
_Avoid_: Origin (the Coach proposal applied, also labelled « Origine »), channel, source, client

**Call facts**:
What every AI call result carries about the call itself: the endpoint with its region, the duration and the Outcome (ok or warning), the same values written to AI Usage, so Provenance can keep them. A call the Candidate stops fails with Failure Reason `stopped`; a Company News search is the only search that otherwise never fails, and it now fails when stopped, so the Company Dossier is not built without news.
_Avoid_: Metadata, usage

**Provenance**:
What served one piece of content a Candidate sees (a Job Search, a Job Offer's reading and summary, a Tailored CV or Tailored Document, a Company Dossier, a Master CV Version read from a file, an Action Card, a Job Digest, an AI Coach reply), fixed when it is made and kept with it: its steps, each with its Activity, its AI task or Tool, for an AI step the provider, where it ran (endpoint and region) and the model that actually served, tokens in and out, and its duration, start time and Outcome (stopped included); its Provenance sites; and its start time and wall-clock duration. No Candidate, no cost, no text. Lives and is deleted with its content, so it is in the Data export with it. A Tailored CV's lives in its proposal and is copied when the Candidate saves it; a Tailored Document's survives the Candidate's edits. Content made before it existed, or whose Provenance was not kept, shows « modèle non enregistré » and no tokens on its Activité entry; nothing is estimated. Not AI Usage, which counts calls for Jobbbox and names no one, and never linked to it.
_Avoid_: Metadata, trace, lineage, usage

**Provenance line**:
The quiet line under each saved AI Coach or Back Office Assistant reply: the models by display name and where they ran, the « consentement IA UE » or « hors UE » chip when that route served a call, tokens, time, Tools, and the Provenance sites behind a disclosure button. Never cost, prompt, AI task, Playbook Agent or identifier. A reply made before Provenance existed shows what its saved provider, model and tokens allow (a partial Provenance, time unknown and so not shown), or « modèle non enregistré » when no model was saved.
_Avoid_: Footer, metadata line, usage line

**Focus**:
The object a Coach reply was about: the Subject's object, else the Agenda for the Agenda menu, else the item In view when it was asked: an Application, a Job Offer, a Profile, a Job Search, a Job Digest or the Agenda (which has no id). Kept with the reply so AI Activity can count the reply with that page, and in the Data export.
_Avoid_: Context, subject, target

**Joined Provenance**:
The one Provenance of a content made by two actions (an offer found by a Job Search then read, or read then summarized later): the steps of both in order, each site once with the links of both, the first start, and the wall-clock times summed, never the time between the actions. A Job Offer found by a Job Search keeps the search step that found it, the listing page that led to it, its ATS API or page read and the reading model. A capture that fills the summary of an existing Job Offer keeps the Provenance the offer already has. A Job Offer captured by the browser extension has none.
_Avoid_: Merged trace

**Provenance site**:
A site whose pages a piece of content was built from, kept in its Provenance with the links read: an offer page, a job board, the company register (its page for the company), the news articles and web pages a Company Dossier's facts come from, the Candidate's own Master CV (a site with no link) and Profile. Shown to the Candidate under « Sources »; a link never points to a LinkedIn profile, a page naming a person, an Enriched Contact, an address inside Jobbbox other than the Candidate's own pages, a signed or tokenised address or a query string. Not a coaching Source (`[S12]`). Either a website (by domain, `www.` removed) or the Candidate's own pages, kept as relative paths (Profils, Candidatures, Recherches, Offres, Job Digests). Steps that ran the same Activity, task or Tool, provider, endpoint, model and Outcome are shown folded into one, with a count.
_Avoid_: Source (alone), citation, reference

**Activity**:
What one step of an AI action is doing, fixed in the code per step and by default per AI task or Tool, never per Playbook: think, think then write, write, search, web search, read, compute (rules, no AI) or act (a Coach Action reading or proposing on the Candidate's objects, no AI, with its own glyph, ADR-0077). It picks the glyph AI Activity shows while the step runs.
_Avoid_: Status, phase, stage

**Toolbox glyph**:
The Activity glyph of a Coach Action (`act`): a toolbox whose lid lifts, a key coming out for a read, a card for a proposal (#788). Replaces the pointer and card of #726.
_Avoid_: Tool icon, wrench

**Consulted elements line**:
« Le coach a consulté N éléments de Jobbbox »: under an AI Coach reply, the elements its Coach Actions read, each with its link, taken from the reply's stored Provenance so it stays after a reload (#788).
_Avoid_: Sources, references

**Word reveal**:
A new AI Coach reply's words appear one by one, about 28 a second, in this browser only; nothing is stored. Shown all at once under reduced motion and for history messages (#788).

**Step label**:
What AI Activity calls a running step: its Activity, or « check » for a Guardrail's check. Worded in French and English. An act step reads « Consulte vos données »; one that proposes a change (a Tool step with `proposes`, only with act) reads « Prépare une proposition », so a read and a proposal never fold into one step. In the conversation (#788), a shipped Coach Action's line has its own label (« Ouvre la candidature », « Ouvre le profil »…), followed by what it saw: a list by its count, an object by its name. The Provenance keeps which Coach Action ran (`action`) and what it saw by kind and page or count (`seen`), never a name (ADR-0034): the names travel with the live `step_ended` event only, and are looked up again from the Candidate's own objects when the conversation reopens.
_Avoid_: Step name, status

**Live action**:
An AI action of the Candidate running now, or stopped or failed lately, as AI Activity shows it: running, stopping, stopped or failed. A finished action leaves, its result counting with the page. A stopped or failed action stays in the pane until the next Coach reply replaces it or, for a Job Search, until its notification is dismissed; only a Job Search this browser saw running is shown so. Only an action this browser saw start is announced as starting (a Job Search found running after a page reload is not). Its start and its end are announced once, by one polite live region above every Candidate page, so a page change neither loses nor repeats them; the Coach Conversation and a Job Search's notification announce their own end.
_Avoid_: Task, job, process

**Stop**:
The Candidate ends an AI Coach reply on its way with « Arrêter » (the « Envoyer » button, no confirmation). Every AI call of the reply is aborted (AI Usage `stopped`). The question is kept in the Coach Conversation, no reply is saved, and « Réponse arrêtée » shows the tokens and time spent. A stopped reply counts against no Plan Quota. It also ends a Tailored CV proposal and the drafting of a Cover Letter or Outreach Message from the Candidate's documents page: the request is aborted (AI Usage `stopped`), nothing is kept (the saved Tailored CV, the proposal under review or the stored draft stays as it was), and the page says « Arrêtée à HH:MM » in light red with the tokens and time spent. No Plan Quota is involved in these actions. Stop also ends a Company Dossier being built (the facts found are kept, the news is marked not searched; stopped earlier, nothing changes) and the reading of an uploaded CV (nothing is drafted, not even the rule-based outline, so no Master CV Version is created). Neither counts against a Plan Quota.
_Avoid_: Cancel, abort

**Run progress**:
The live steps of an AI action that runs in the worker (a Job Search), kept on its row only while it searches: the latest event of each step, an ended step replacing its start. It feeds AI Activity's live steps, including « En cours ailleurs », through the page's poll (every 1.5 s while an action runs). Cleared when the action finishes or times out, so it is never in the Data export; the Provenance, kept with the result, is.
_Avoid_: Status, log

**Part**:
One Job Offer's search and reading inside a Job Search. It has its own Provenance (the Job Offer's), and its steps and sites are also recorded on the Job Search's run.
_Avoid_: Sub-search, task

**Provenance rule**:A step of Provenance with no AI call and no Tool, done by the code's own rules: Match Score (one step of a Job Search's Provenance, scoring every Job Offer found), ATS Score, ATS fixes, offer freshness, offer deduplication and « Même poste » (grouping one Candidate's Offer box entries). Its Activity is compute. A Guardrail check is not one: it is an AI call (think).
_Avoid_: Computation, script, algorithm

**Rules Provenance**:
The Provenance of content made by Jobbbox's rules alone: one compute step, no model, naming the Candidate's own pages it read. ATS Score, an ATS Fix card and a Job Digest's Match Scores have one; AI Activity shows it as « Calcul » where a model would be named. An ATS Score's is not stored: it is read from when the score was computed, with its time unknown, so an ATS Score from before Provenance still shows « Calcul », not « modèle non enregistré ». A Job Digest's Provenance is its Match Scores step, joined with the run of Job discovery that topped it up, if one did and did not fail.

**AI Activity**:
The Top Bar's Activité icon, the first of the side panel's, and what Activity shows of the page's AI (ADR-0086): the icon shows the side panel on its « Activité » view (#980), and no longer a « Cette page » pane of its own. What it reads: which models (with tokens and time), Provenance sites and Tools produced what the page shows, listed per Activité entry, read from each element's Provenance, each entry naming its own sites under « Sources : » (« Sources et outils de cette page » is gone, #980); the AI Coach replies given while the page's object was in view count with the page. While an AI action of the Candidate runs (on this page or « En cours ailleurs »), « En ce moment » shows each step live with its Activity's glyph and a stop icon; a stopped or failed action is shown in light red, in words, with its finished steps. A failed action gives its Failure Reason in French when its route sent a known code (only the code, never the provider's words), and « Elle n'a pas pu aboutir. » when it sent none or `other`. Never in the Back Office, never euros, prompts, the Playbook Agent, Back Office settings or internal identifiers; tokens are labelled a technical measure, not counted against Plan Quotas, and never appear in the Usage Meter. Models are named for people (« Claude Opus 5 »), with where they ran (« AWS Bedrock · UE ») and the EU AI Consent or outside-the-EU route when that served the call; providers are named in text, with a logo only where its owner allowed it in writing.
The button is an icon like the side panel's others (#980): the tasks icon, or the live Activity glyph while an action runs, its tooltip « Activité IA ». While an action runs and Activity is not shown, the step under way sits left of it with its stop icon, on a wide enough screen; clicking the step is clicking the button. Its accessible name is « Activité IA » followed by the page's summary or the step, one tab stop. Escape on it closes Activity; on a phone Activity opens full screen with « Fermer le volet » and the focus returns to the button.
_Avoid_: Session pane, sources bar, tasks panel
On the Candidate's pages (ADR-0070) it is the side panel's « Activité » view, with the Context bar; never over the conversation.

**AI Activity element**:
One item with its own Provenance, an Activité entry of the pages that show it: a Job Offer, an AI Coach reply, a Job Search, a Company Dossier, a Master CV Version read from a file (« CV de référence, lu dans votre fichier »), and so on. An Abandonnée suggestion is not one: Jobbbox writes its text, with no AI. One without a recorded Provenance shows « modèle non enregistré » and no tokens. It still shows the sites its source names. Its entry names each of its Provenance sites once, under « Sources : » (#980).
_Avoid_: Row

**Activité entry**:
One line of an Activity's history (ADR-0086), newest first, by day. It is one of three things: an AI Activity element, a Master CV Version (by hand or from an applied Action Card, with its Origin), or an applied Action Card as the change it made. An AI Coach reply's entry holds the question it answered, its tool steps, what it read, its Tools and models, its proposals and their state. Each entry links to its object, to its message when it came from the conversation (« Voir dans la conversation »), and to the entry that caused it (« suite de »): a reply, then the Master CV Version its card created, then that version's ATS Score. Its cost is never in euros. A Plan Quota used is named with the week's use (« 1 recherche du forfait · 4 sur 7 cette semaine ») and links to Votre consommation (`/abonnement#consommation`). Jetons are a technical measure: the sum of all its calls for an AI Coach reply, « dernier appel seulement » for a reply saved before that sum was kept. An entry made without AI says « Sans IA ». A proposal is « en attente », « appliquée », « ignorée », « retirée » or « annulée » (applied, then undone); a version stays « suite de » its reply once its card is undone, and one change has one entry: the version a card created, not also a « change ». An entry's key is built from what it is (kind and time, a version number, a message id), never from an internal id; entries of the same time come out in a stable order, a consequence before its cause. A Profile's creation is one entry, « Création du profil », holding the CV's reading, the onboarding questionnaire, the review and the saved Profile with Version 1 and its ATS Score. Only the CV's reading is an AI step; the questionnaire is « Sans IA ». What only the browser knows of a creation (the answers given and skipped, the review opened) is held in memory and never stored: after a reload the entry shows only the CV's reading, « Profil créé » with Version 1 and the ATS Score. The entry reads « En cours » before the save and « Profil créé · Version 1 » after, and follows the Candidate to the Profile's page; the latest ATS Score is grouped whenever it scored Version 1.
_Avoid_: Event, log line, activity (a step's Activity is something else)

**Historique**:
The part of an Activity under « En ce moment »: its Activité entries, newest first, by day (« Aujourd'hui », « Le … »), one row each that unfolds its detail (ADR-0086); then, on an object's page, its latest three Results (#980).
_Avoid_: Journal, log

**Served entry**:
An Activité entry the server builds from what only it reads (the page's elements with their Provenance, the Master CV Versions, the Coach replies about the object) and sends to the browser, which adds the replies its conversation shows. A raw Provenance never crosses (ADR-0086).
_Avoid_: Row

**En ce moment**:
The top of an Activity, under the Context bar: the Candidate's AI actions under way, this page's then « En cours ailleurs », each with its live Activity glyph, current step, finished steps, time so far and stop icon; an AI Coach reply under way is one of them. A page may follow an action of another page as its own: `/profils/nouveau` follows its offered Job Search (#1001), counted there among this page's, with its four steps, its Live discovery metrics, its sources' states, « offres qui vous correspondent » and the criteria it is narrowed with (« Affinée avec : … »); no other page changes. « Rien ne tourne sur cette page. » when none runs. A finished action becomes the first Activité entry of « Aujourd'hui »; the followed Job Search's, kept by the browser, lists its 3 to 5 best Job Offers and « Voir toutes les offres ».
_Avoid_: Live pane, running tasks

**End state**:
How an AI Activity element ended, as its Activité entry shows it: done, stopped or failed. A stopped or failed element is in light red, with « Arrêtée » or « Échec » and the time (the date too on another day) and, for a failed one, its Failure Reason; its entry still shows its tokens and time. Stopped when its action was stopped or any step was stopped; failed when its action failed or a step that wrote its content failed; otherwise done, so a Guardrail that could not check, or one source of many, leaves it done. A Job Search counts by its own status as well, since one stopped between two steps has no stopped step. The time is when its Provenance started plus its wall-clock duration, unknown without a Provenance. Not a step's Outcome, which is never sent to the browser.
_Avoid_: Status, outcome

**Guardrail Trigger**:
One time a Guardrail blocked, flagged or could not check a message or reply: which Guardrail, its setting, what it did, for which agent, and when; when it could not check, why, as a Failure Reason code only (timeout, a verdict that was not valid, the provider's error). No Candidate, no Coach Conversation and no text: aggregates of no one, so outside the Data export and kept 24 months. Super-admins and Support read them per day in the Back Office; the text, if needed, is in the AI Message Log. No one is alerted when a Candidate expresses distress.
_Avoid_: Guardrail log, incident, alert

**Back Office Assistant**:
The AI Coach in a side panel (the Coach Panel) shown to Administrators in the Back Office. Answers questions about Back Office data and settings within the asking Administrator's Back Office Roles, including from an Explainable label, which asks it to explain that item in context; read-only, never sees Provider Secrets nor email addresses. Its box suggests the Administrators' Help Articles first, found without AI, and it answers from the matching ones, citing them; with none, it says no tutorial covers the point and offers « Demander un tutoriel ». Its conversations are the Administrator's own, kept apart from Coach Conversations and counted against no Plan Quota: kept 12 months after their last message, deleted with the account, in their Data export.
_Avoid_: Admin bot, admin copilot

**Help Article**:
One short text in French and in English that explains the product without an AI call: a page article (one per page), a glossary entry, a FAQ answer or a tutorial, with synonyms the reader's words are matched against. Written as Markdown, possibly drafted by an agent but published only once a person has reviewed it, searched by rules. The page article of a page is also shown for the pages under it (the Sections of an Application or of a Profile). Each article is meant for one audience (Visitor, Guest, Candidate, Human Coach or Administrator). The first four are public and read the same on the Candidate's pages and in the Help Centre; the Administrators' are read only in the Back Office, never public nor indexed.
_Avoid_: Help page, KB article, doc

**Tutorial**:
A Help Article that walks through one task step by step, across one or more pages, in numbered steps that quote the interface's labels word for word. Text first: it reads complete without any image or motion.
_Avoid_: Guide, walkthrough, tour

**Motion**:
An Explainer Video or a Micro-animation. Always attached to a Tutorial (or to a page's empty state), which reads complete without it, and played only when asked for. A motion that is out of date never makes its Tutorial wrong.
_Avoid_: GIF, tour, demo

**Explainer Video**:
A narrated video of 30 to 90 s showing one task of a Tutorial in the real interface, in French and in English, with captions and a descriptive transcript. Read in the Help Centre only, and never played on its own. The voice is synthetic, and the transcript says so.
_Avoid_: Screencast, demo video, tutorial video

**Micro-animation**:
A movement of 2 to 5 s, played once when the reader clicks « Voir comment » beside a Tutorial's step or in an empty state, that shows a gesture hard to find by reading. Decorative beside the written step, and a still image for those who ask for reduced motion.
_Avoid_: GIF, hint, coach mark

**Motion Script**:
The reviewed text of an Explainer Video, one per language, kept with its Tutorial: the narration, which says everything shown on screen, and the one source of its captions and transcript. Declares the pages it films, so a change to them flags the video to regenerate.
_Avoid_: Storyboard, voice-over text

**Exit Page**:
The page « Vous quittez Jobbbox » that every link to a site outside Jobbbox goes through, for every role and in the role's shell, as an error page: it names the site and shows its full address, says Jobbbox is not responsible for it, then takes the person there after 5 seconds unless they click « Annuler », or at once with « Continuer vers <site> ». It counts down only for a person who came from a page of Jobbbox; reached from anywhere else, it waits for the click, so its address cannot send someone elsewhere unawares under Jobbbox's name. The destination is not told which page of Jobbbox the person came from. Only an absolute `http` or `https` address without a user name is taken; any other is a page not found.
_Avoid_: Interstitial, redirect page, outbound link page

**Help Centre**:
The public part of the site that lists every public Help Article (not the Administrators') by topic, named after the task rather than the role, with one search across them; readable by a Visitor, in French and in English. The Candidate's pages show the same articles in context: suggested above the box while typing and opened in the Work Pane.
_Avoid_: KB, support site, help desk

**Article card**:
A Help Article opened in the Work Pane beside a Coach Conversation (ADR-0070; a card in the Coach Panel's conversation before), from the box's suggestions « Dans l'aide, sans IA », « Comment marche cette page ? » or a HelpTerm. Kept only in the browser: never in a Coach Conversation nor in the Data export. While it is open, every message the Candidate sends to the AI Coach carries only the article's title, as the help gives it, never its text; an article the Candidate asked about through « Demander au coach » takes precedence. From a page without a conversation (Mon compte), « Demander au coach » leads to a new Free conversation with the box prefilled « À propos de « <titre> » : ».

**Souvent demandé**:
The three FAQ Help Articles an empty Coach Conversation offers, beside « Comment marche cette page ? », which opens the page's article.

**Pour bien commencer** (Getting started):
The part of an empty Coach Conversation's help, above « Souvent demandé », that lists the features a new account has not used yet (« L'ATS Score de mon CV », then « Garder une offre vue sur un autre site »), for 14 days after the account is created (ADR-0111). Each item leaves once used; the extension item shows only on a Chromium browser on a computer, never in the apps. Not the Welcome interview (ADR-0106).
_Avoid_: Onboarding checklist, tour

**HelpTerm**:
The first mention of a glossary term (Match Score, ATS Score, Propositions, CV de référence, CV adapté, Relance, Plan Quota) in a visible sentence of a page, shown with a dotted underline; it opens that term's Help Article in the Work Pane. Later mentions on the same page are plain text. Never in a Section's heading, which is visually hidden, and absent in the Back Office, which has Explainable labels instead.
_Avoid_: Tooltip, glossary link

**Empty state help link**:
The link that follows the line of an empty state (no Propositions, no Relances, no Applications, no Job Search, nothing on the Agenda, no Profile data) and opens the Help Article that explains what fills it.

**Question sans réponse (couldNotAnswer)**:
The AI Coach's own hidden mark on a reply (a last line removed before anyone sees it) saying it could not answer the question. The Coach Conversation then offers « Poser la question à l'équipe » at once, without asking « Cela répond à votre question ? ». Never set on a Guardrail message or a Job Offer link; not saved with the Coach Conversation. Not the same as an Unanswered Question, and never linked to one.
_Avoid_: unanswered flag

**Unanswered Question**:
A question about using Jobbbox that a Candidate asked the AI Coach, or an Administrator asked the Back Office Assistant, that no Help Article answered, kept so the team can write the missing article. The AI Coach itself says whether a question is about using Jobbbox (not about the Candidate's job search); an Administrator's is kept only when they click « Demander un tutoriel », never automatically, and names its audience and Back Office section, never the Administrator. Question and answer are kept with identity removed, with the page's route pattern (never its address) and the Interface Language, and no link to the Candidate or the Coach Conversation. Asked again, the same question (same search words, page and language) counts once more; asked again after it was marked, it opens a new one. Help editors mark it written (« Article écrit ») or dismissed (« Écarter »). Purged 12 months after it was last asked, 30 days after it was marked; not in the Data export.
_Avoid_: FAQ gap, feedback, ticket

**Signalement**:
What a signed-in Candidate sends the Jobbbox team: a Bug (« Signaler un problème ») or an Idée (« Proposer une idée ») from under the box of a Coach Conversation or the icon beside « Mon compte » in the Sidebar (EN « Feedback »), or a Question (« Poser la question à l'équipe »), with a message of 10 to 2,000 characters. A Question is only an escalation, offered in a Coach Conversation when help or the AI Coach did not satisfy the Candidate: after « Non » to « Cela répond à votre question ? » under an AI Coach reply, in the AI Coach's unavailable message, or at once when the AI Coach's reply marks a question it could not answer (`couldNotAnswer`). The form's type switch never offers it; its form, in the Work Pane (a Drawer before ADR-0070), is titled « Poser la question à l'équipe », its text prefilled with the Candidate's question and editable. Its context is attached automatically: the page's path (never its query string or `#…`), the Jobbbox version, the browser as name, major version and operating system (« Chrome 141, Mac », never the raw user agent) or, from the Jobbbox app, whose form says « votre appareil », the app's version and the device's system (« App Jobbbox 1.4.0, iOS 18.6 »), the Interface Language and the Text Size. A Question also carries a copy of the Candidate's question and the AI Coach's reply, not a link to the Coach Conversation, and is never linked to an Unanswered Question. The form keeps an unsent draft for the visit (closing the Work Pane does not lose it). At most 10 per Candidate in a rolling 24 hours. The form says « Un outil d'IA peut lire votre message pour nous aider à le traiter. » and the Signalement keeps whether it was shown; only those sent with it reach Signalement triage, redacted, and the others are read by people only (ADR-0118). Its status goes « nouveau », « vu », « traité », and the team can reply once (at most 2,000 characters), signed « L'équipe Jobbbox ». The team alone also sees « Prêt à clore », its linked issue number and a draft reply proposed by an Agent Key; « traité » is set when Support sends the reply. The Candidate reads theirs, newest first, in Mon compte's « Mes signalements » Section, with the team's reply (« Réponse de l'équipe Jobbbox », dated, « modifiée le … » once changed) and, for a Question, what was attached, collapsed; no thread. They can delete one there after confirming, never edit it: it is gone for the team too, and the Back Office Audit keeps only what it already held. Purged 12 months after it was marked « traité »; deleted with the account; in the Data export without which Administrator changed its status or replied.
_Avoid_: Ticket, support request, Retour

**Signalement triage**:
What an AI agent does with the Signalements sent with the AI notice, through an Agent Key (ADR-0118): it reads them redacted, with page paths stripped of their ids and never the Candidate's email, name, Plan, id or objects; it marks « vu », reproduces a Bug on the Beta, and proposes an issue (in its own words, never quoting the message) that Jobbbox publishes on GitHub after Redaction and the « Données du Candidate dans une issue » Guardrail, or a comment on the issue that already covers it; and it proposes a draft reply in the Candidate's Interface Language, with its French and English translations, that Support edits and sends. A Question becomes an issue for the AI Coach (with a redacted Eval Case), an issue for a Help Article, or a draft reply only. The Signalement becomes « Prêt à clore » once its issue is closed by a commit deployed to the environment it came from (the Beta, or the Promoted Version for Production). Run on demand, then daily before the Livraison email, whose « Signalements » section gives its counts and issue links, never a Candidate's text. The agent never sets « traité » and never sends anything to the Candidate.
_Avoid_: Ticket sync, auto-triage, feedback import

**Signalement trace**:
What a Signalement sent with the AI notice leaves in `signalement_removed` once it is gone (ADR-0118, #1173): its id, the date and why, `deleted` (the Candidate deleted it, alone or with their account) or `treated` (removed by the purge after « traité »), nothing of the Candidate or of their words. It lets the Agent Key's 404 say why (`deleted`, `treated`, `no_ai_notice`, `unknown`); a Signalement sent without the AI notice leaves none and answers `unknown`. Deleted 12 months later.
_Avoid_: Tombstone, archive

**Agent Key**:
A key a super-admin creates in Paramètres › « Clés d'agent » so an AI agent can reach one scope of the Back Office's API (today only `signalements`), never a Back Office page: a name (`triage-beta`, `triage-prod`), a scope, an expiry of 90 days at most, its value shown once and only its fingerprint kept, its last use and the log of its latest 50 calls. Revoked at any time; revocation and expiry are checked on every call in its scope. It belongs to its environment, not to whoever created it; what it changes is signed `key:<name>`. Its creation and revocation are in the Back Office Audit (section `agent_keys`, action `revoked`), never its value. Its value starts with `jbx_agent_`; the agent reads it from the environment variable `JOBBBOX_AGENT_KEY`. Each call in its scope (`/admin/api/signalements/*`) is logged as `allowed`, `revoked`, `expired` or `rate_limited`, and at most 30 calls per 60 seconds are allowed. Anywhere else the key is ignored, never refused (#1172): the request is answered as if it carried none, anonymous or with the session of its cookie, whatever the key's state, revoked or expired included; the key opens nothing there, and such a call is neither logged nor counted in its last use. `out_of_scope` only remains on calls logged before #1172.
_Avoid_: Agent token, API key (that is a Provider Secret), service account

**Signalement notification**:
A message shown atop every workspace page when the team replied to one of the Candidate's Signalements or marked it « traité » (one only, when both happened; being marked « vu » gives none): « L'équipe Jobbbox a répondu à votre signalement du 25 octobre » or « Votre signalement du 25 octobre est traité », dated by when it was sent, with « Voir » leading to « Mes signalements ». In-app only, no email, no badge on Mon compte or in the Sidebar; checked on each page change, never polled. It stays until the Candidate closes it or opens « Mes signalements », where none is shown and which closes them all; a reply or « traité » saved afterwards notifies again. Follows the Job Search Notification's pattern.
_Avoid_: Alert, toast, badge, reply email

**Held back**:
Said of a source (Email intake) that counts as off whatever its switch, because something it needs is not ready: Email intake while no version of its Task Playbook is served, shown « Indisponible : en attente de validation du playbook ». It runs again by itself once a person validates the playbook (any version, on staging).
_Avoid_: Disabled, paused
