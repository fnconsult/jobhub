import { spawnSync } from "node:child_process";
import { expect, test } from "@playwright/test";
import pg from "pg";

// Issue #2 / ADR-0004: `npm run db:migrate` lays Candidate accounts out so an
// Organisation layer can later sit above Candidates (a membership table
// pointing at `candidate`) without reshaping Candidate data.
const databaseUrl = new URL(process.env.E2E_DATABASE_URL!);
databaseUrl.pathname = `${databaseUrl.pathname}_migrate`;
const name = databaseUrl.pathname.slice(1);
const adminUrl = new URL(databaseUrl);
adminUrl.pathname = "/postgres";

async function admin(sql: string) {
  const client = new pg.Client({ connectionString: adminUrl.toString() });
  await client.connect();
  try {
    await client.query(sql);
  } finally {
    await client.end();
  }
}

function migrate() {
  return spawnSync("npm", ["run", "db:migrate"], {
    env: { ...process.env, DATABASE_URL: databaseUrl.toString() },
    encoding: "utf8",
  });
}

test.describe("Candidate accounts database (npm run db:migrate)", () => {
  test.beforeAll(async () => {
    await admin(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
    await admin(`CREATE DATABASE ${name}`);
  });
  test.afterAll(async () => {
    await admin(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
  });

  test("creates the Candidate account tables, can be re-run, and keeps every account hanging off `candidate`", async () => {
    const first = migrate();
    expect(first.status, first.stderr).toBe(0);
    expect(first.stdout).toContain("Candidate accounts are up to date");
    expect(first.stdout).toContain("Profiles are up to date");
    expect(first.stdout).toContain("Job Offers are up to date");
    expect(first.stdout).toContain("Applications are up to date");
    expect(first.stdout).toContain("Company Dossiers are up to date");
    expect(first.stdout).toContain("Cover Letters and Outreach Messages are up to date");
    expect(first.stdout).toContain("Action Cards are up to date");
    expect(first.stdout).toContain("ATS Scores are up to date");
    expect(first.stdout).toContain("Follow-ups are up to date");
    expect(first.stdout).toContain("Plans and Plan Quotas are up to date");
    expect(first.stdout).toContain("Job Searches are up to date");
    expect(first.stdout).toContain("Human Coaches, Coach Access and Coaching Sessions are up to date");
    expect(first.stdout).toContain("Push notifications' devices and switches are up to date");
    expect(first.stdout).toContain("Job Digests are up to date");
    expect(first.stdout).toContain("Coach Conversations are up to date");
    expect(first.stdout).toContain("Coach Memory is up to date");
    expect(first.stdout).toContain("Job Sites, Job discovery sources and Job discovery sites are up to date");
    expect(first.stdout).toContain("Back Office Audit is up to date");
    expect(first.stdout).toContain("Quota Reductions are up to date");
    expect(first.stdout).toContain("Back Office Roles are up to date");
    expect(first.stdout).toContain("Sign-in Providers are up to date");
    expect(first.stdout).toContain("Back Office Assistant conversations are up to date");
    expect(first.stdout).toContain("AI Usage is up to date");
    expect(first.stdout).toContain("Quota refusals recorded before #1114 are up to date");
    expect(first.stdout).toContain("Coaching Playbooks, the Core Digest, the Sources list and the task Playbooks are up to date");
    expect(first.stdout).toContain("Guardrails are up to date");
    expect(first.stdout).toContain("Eval Cases and Eval Runs are up to date");
    expect(first.stdout).toContain("Forwarding addresses are up to date");
    expect(first.stdout).toContain("The offers of Received offer emails are up to date");
    const again = migrate();
    expect(again.status, again.stderr).toBe(0);

    const db = new pg.Client({ connectionString: databaseUrl.toString() });
    await db.connect();
    try {
      const tables = await db.query(
        "SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' ORDER BY table_name",
      );
      // Plus the Agent Run log (issue #31) and the Job Offers (issue #9), which stand apart from Candidate data.
      expect(tables.rows.map((r) => r.table_name)).toEqual([
        "account",
        "action_card",
        "administrator_role", // issue #204: the Back Office Roles each Administrator holds
        "agent_key", // issue #1139: an Agent Key's name, scope, expiry and SHA-256 fingerprint; no Candidate
        "agent_key_call", // issue #1139: the latest calls of each Agent Key, no Candidate
        "ai_message_log", // issue #218: what each AI call said, kept 30 days
        "ai_tool_usage", // issue #218: the tools each AI call's model used
        "ai_usage", // issue #218: every AI call's tokens and cost, no Candidate
        "application",
        "application_title_change", // #1130: each change of the title a Candidate gave their Application
        "appointment_reminder", // issue #253: the Appointment Reminders sent, one per Agenda Item and date
        "appointment_reminder_setting", // issue #253: Appointment Reminders switched off or on in Mon compte
        "ats_score", // issue #8: the ATS Score last computed for each Profile
        "back_office_assistant_conversation", // issue #205: an Administrator's Back Office Assistant conversations
        "back_office_assistant_message", // issue #205: their messages
        "back_office_audit", // issue #203: every change made in the Back Office
        "candidate",
        "candidate_contact", // issue #1219 (ADR-0122): a Candidate's access to an Enriched Contact, its dates and their private note
        "candidate_plan", // issue #22: Plans and Plan Quotas
        "candidate_recognised_sender", // issue #448: the Recognised senders a Candidate added for themselves (#450), proposed with no name
        "candidate_switched_off_sender", // issue #450: the platform's Recognised senders a Candidate switched off for themselves
        "checkout_order", // issue #512: the Orders placed on the page before Stripe Checkout, with the Immediate Performance Request
        "coach_access", // issue #24: the Human Coaches each Candidate granted Coach Access to
        "coach_conversation", // issue #124: the Candidate's saved Coach Conversations
        "coach_memory_item", // issue #125: the Candidate's Coach Memory
        "coach_message", // issue #124: their messages
        "coach_proposals_display", // issue #717: « Propositions du coach » in Mon compte, card or form
        "coach_review", // issue #24: Coach Reviews of Tailored Documents
        "coach_welcome_closed", // the conversations' welcome panel the Candidate closed for good
        "coaching_playbook", // issue #225: the Coaching Playbooks, the Core Digest and the Sources list
        "coaching_session", // issue #24: Coaching Sessions paid through Stripe
        "coaching_session_reschedule", // issue #250: a Coaching Session's Reschedule history
        "company", // issue #1218 (ADR-0122): a company, shared by every Candidate, no Candidate; a name key merged into its SIREN's
        "company_careers_site", // issue #406: public careers sites / ATS found per company, shared, no Candidate
        "company_contact", // issue #1219 (ADR-0122): a person found or revealed at a company, shared, no Candidate
        "company_contact_search", // issue #1219: the search of a company's contacts running, one at a time
        "company_dossier", // issue #17; since #1218, what is the Application's own of it (its employer, the offer's reading)
        "company_dossier_build", // issue #1218: the build of a company's dossier running, one at a time
        "company_dossier_shared", // issue #1218 (ADR-0122): a company's Company Dossier, shared by every Candidate, no Candidate
        "consumption_backfill", // issue #800: the Consumption backfill's deploy date, recorded by its first run
        "consumption_day", // issue #799: the Candidate's daily count of uses per Tool, kept 12 months
        "contact_objection", // issue #1219: the people who objected (GDPR art. 21), never found or revealed again
        "discovery_run", // issue #404: the figures of a Job discovery run, with no Candidate
        "discovery_run_detail", // issue #404: what ties a run to its Candidate, kept 30 days
        "employer_lookup_day", // issue #1316 (ADR-0136): the Employer lookups made on a Paris day, per Linked mailbox (its Candidate's) and for the platform
        "employer_lookup_miss", // issue #1316 (ADR-0136): a job board's link an Employer lookup did not find, and why, no Candidate
        "entity_logo", // issue #1262 (ADR-0126): a logo per domain, no Candidate data
        "eu_ai_consent", // issue #121: the Candidate's dated EU AI consent
        "eval_case", // issue #231: a Coaching Playbook's Eval Cases, fictional, in each environment
        "eval_run", // issue #231: each Eval Run, with the text of the cases it played
        "exchange", // issue #1099: the Exchanges of an Application: recruiter emails kept after the email Guardrail, deleted with it
        "extension_event", // issue #924: each extension action and error, its Candidate kept 12 months (30 days without one)
        "extension_job_site", // issue #188: the extension's Job Sites, set in the Back Office
        "external_api_usage", // issue #218: every call to France Travail and contact enrichment, no payload
        "follow_up_delay", // issue #21: each Candidate's Follow-up Delays
        "follow_up_sent", // issue #21: the Follow-ups marked as sent
        "forwarding_address", // issue #441: the Candidate's Forwarding address, replaced or switched off ones kept with their dates
        "guardrail_message", // issue #228: the Guardrail messages, each version Human-validated apart
        "guardrail_setting", // issue #228: block or flag only, per Guardrail
        "guardrail_trigger", // issue #228: each block, flag or unavailable check, no Candidate, no text
        "human_coach", // issue #24: Human Coaches and their Cal.com booking links
        "identity_names_backfill", // issue #918: when the Candidates' names were worked out, once (one row)
        "interview",
        "interview_reschedule", // issue #250: an Interview's Reschedule history
        "job_board_alias", // issue #1316 (ADR-0136): a job board's link whose offer an Employer lookup found, gone with its Job Offer, no Candidate
        "job_digest", // issue #15: the Job Digests sent for each Profile
        "job_digest_subscription", // issue #15: opt-in per Profile
        "job_discovery_site", // issue #188: the sites Job discovery searches, set in the Back Office
        "job_discovery_source", // issue #188: the Job discovery sources, each enabled or not
        "job_offer",
        "job_search", // issue #14: on-demand AI Coach job search
        "legal_acceptance", // issue #510: the Acceptances of the CGU and CGV, kept by pseudonym after the Account deletion
        "legal_text_notice", // issue #547: the notice of a substantial Legal Text Version sent to each Candidate
        "linked_mailbox_event", // issue #449: the Journal's Linked mailbox events, no Candidate, kept 24 months
        "linkedin_contact", // issue #1164: a person the extension read on LinkedIn (name, role, company), on an Application or a Target Company
        "linkedin_reading", // issue #1164: a LinkedIn page the extension read on the Candidate's click
        "master_cv_version",
        "nouveautes_email_sent", // issue #566: the Nouveautés emails sent, one per Candidate and per Version
        "nouveautes_email_subscription", // issue #566: the Candidates who ticked the Nouveautés email, and when
        "offer_box_copy", // issue #1385: the other Job Offers « même poste » that joined an entry's card, deleted with the entry, the Candidate or the Job Offer
        "offer_box_entry", // issue #815: a row per Candidate and Job Offer that arrived (ADR-0090), deleted with either and with its Profile
        "passkey", // issue #664: a Candidate's passkeys (Better Auth's plugin), their public keys, as a second step
        "plan", // issue #206: the Plans Administrators define
        "plan_coach_context", // ADR-0078: a Plan's Coach context limits
        "plan_quota",
        "plan_quota_reduction", // issue #514: Quota Reductions, and the notice each paying subscriber is sent
        "plan_quota_reduction_notice",
        "platform_setting", // issue #298: Platform Settings set in the Back Office, over env
        "playbook_version", // issue #225: every Playbook Version, kept forever
        "privacy_change_seen", // issue #547: the Candidates who closed the one-time privacy policy notice
        "profile",
        "provider_api_access", // issue #400: what each France Travail API answered its latest connection test
        "provider_secret", // issue #208: Provider Secrets, encrypted
        "push_device", // issue #698: the devices the Jobbbox app registered for push notifications, each tied to its session
        "push_notification_failure", // issue #698: the push notifications that did not reach a device, no Candidate, no token
        "push_notification_sent", // issue #699: each push notification queued under its event's key, once per person
        "push_notification_setting", // issue #698: the push notification events a Candidate switched in Mon compte's Rappels
        "quota_usage",
        "received_email_activity", // issue #449: Activité › Emails reçus, one row per Received offer email, no Candidate, kept 24 months
        "received_offer_email", // issue #442: each email Email intake took, its outcome and sender's domain; its text encrypted, 72 hours at most
        "received_offer_email_offer", // issue #445: the offers each Received offer email gave (new, déjà vue, À capturer, too old)
        "recipient_list_change", // issue #338: when the Recipient list last changed, a fingerprint and a time; names no one
        "recognised_sender", // issue #442: the platform's Recognised senders; no Candidate data
        "reference_label", // issue #236: NAF sectors and subsectors, ROME domains, with their labels; no Candidate data
        "sending_address", // issue #441: the sending addresses a Candidate adds for manual forwards
        "sent_email", // issue #1162: the emails Jobbbox sent on the Candidate's click, from an Application
        "session",
        "sign_in_provider", // issue #209: Sign-in Providers configured in the Back Office
        "sign_in_setting", // issue #209: Require SSO for Administrators
        "signalement", // issue #374: the Candidate's Signalements (Bug / Idée / Question)
        "signalement_draft", // issue #1141: the draft reply an Agent Key proposed, fr and en, until Support sends or deletes it
        "signalement_issue", // issue #1141: the GitHub issues a Signalement is linked to, by number; no Candidate
        "signalement_removed", // issue #1173: a deleted or purged Signalement's id, when and why; no Candidate, no FK
        "tailored_cv", // issue #18: Tailored CV proposals and saved Tailored CVs
        "tailored_document", // issue #19: Cover Letters and Outreach Messages
        "tailored_document_version", // issue #1079: the versions of the Tailored CV, Cover Letter and Outreach Message
        "target_company", // issue #406: a Profile's Target Companies
        "target_company_refresh", // issue #406: what a Profile's La Bonne Boite companies were last fetched for
        "target_company_search", // issue #1214: each Profile's latest « Rechercher des entreprises », one at a time and one an hour
        "tool_quota_alert", // issue #1117: the day's « Quota atteint » email, once sent, and the Tools it listed; no Candidate
        "two_step_verification", // issue #663: a Candidate's Two-step verification, its key encrypted, its backup codes hashed
        "unanswered_question", // issue #344: the questions the AI Coach could not answer, no link to a Candidate
        "verification",
        "web_search_alert", // issue #403: the month's web search alert, once sent; no Candidate
        "withdrawal", // issue #511: each Withdrawal from a Plan or a Coaching Session
        "withdrawal_refund", // issue #511: its Stripe refunds, a failed one tried again
        "workflow_agent_run",

        "candidate_coaching_time_zone", // Human Coach epic #867
        "coach_association", // Human Coach epic #867
        "coach_association_activity", // Human Coach epic #867
        "coach_association_coach", // Human Coach epic #867
        "coach_association_invitation", // Human Coach epic #867
        "coach_association_manager", // Human Coach epic #867
        "coach_coaching_time_zone", // Human Coach epic #867
        "coach_contract_acceptance", // Human Coach epic #867
        "coach_contract_notice", // Human Coach epic #867
        "coach_enrolment", // Human Coach epic #867
        "coach_enrolment_rate_limit", // Human Coach epic #867
        "coach_meeting_contact", // Human Coach epic #867
        "coach_page_version", // Human Coach epic #867
        "coaching_cal_booking", // Human Coach epic #867
        "coaching_cal_cancellation", // Human Coach epic #867
        "coaching_cal_creation", // Human Coach epic #867
        "coaching_cal_delivery", // Human Coach epic #867
        "coaching_cal_erased_booking", // Human Coach epic #867
        "coaching_cal_erased_claim", // Human Coach epic #867
        "coaching_cal_event_type", // Human Coach epic #867
        "coaching_cal_legal_observation", // Human Coach epic #867
        "coaching_cal_notice", // Human Coach epic #867
        "coaching_cal_pending", // Human Coach epic #867
        "coaching_cancellation", // Human Coach epic #867
        "coaching_cancellation_delivery", // Human Coach epic #867
        "coaching_cancellation_event", // Human Coach epic #867
        "coaching_cancellation_notice", // Human Coach epic #867
        "coaching_connect_account", // Human Coach epic #867
        "coaching_connect_allocation", // Human Coach epic #867
        "coaching_connect_batch", // Human Coach epic #867
        "coaching_connect_earning", // Human Coach epic #867
        "coaching_connect_payment", // Human Coach epic #867
        "coaching_content_case", // Human Coach epic #867
        "coaching_content_report", // Human Coach epic #867
        "coaching_content_report_notice", // Human Coach epic #867
        "coaching_content_report_rate", // Human Coach epic #867
        "coaching_notice", // Human Coach epic #867
        "coaching_notice_channel", // Human Coach epic #867
        "coaching_notice_event", // Human Coach epic #867
        "coaching_notice_setting", // Human Coach epic #867
        "coaching_offer", // Human Coach epic #867
        "coaching_offer_quote", // Human Coach epic #867
        "coaching_seller", // Human Coach epic #867
        "coaching_service_refund", // Human Coach epic #867
        "coaching_service_refund_attempt", // Human Coach epic #867
        "coaching_service_refund_resource", // Human Coach epic #867
        "coaching_session_contact", // Human Coach epic #867
        "coaching_session_sale", // Human Coach epic #867
        "coaching_tax_copy", // Human Coach epic #867
        "coaching_tax_identity", // Human Coach epic #867
        "coaching_tax_report", // Human Coach epic #867
        "private_coach_note", // Human Coach epic #867
        "session_report", // Human Coach epic #867
        "shared_reading", // Human Coach epic #867
      ].sort());

      const candidateColumns = await db.query(
        "SELECT column_name FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'candidate'",
      );
      const columns = candidateColumns.rows.map((r) => r.column_name as string);
      expect(columns).toEqual(expect.arrayContaining(["id", "email", "interfaceLanguage"]));
      // No tenant column baked into Candidates: Organisations will link to them from above.
      expect(columns.filter((c) => /organi[sz]ation|tenant/i.test(c))).toEqual([]);

      const references = await db.query(`
        SELECT tc.table_name AS from_table, kcu.column_name AS from_column, ccu.table_name AS to_table
        FROM information_schema.table_constraints tc
        JOIN information_schema.key_column_usage kcu ON kcu.constraint_name = tc.constraint_name
        JOIN information_schema.constraint_column_usage ccu ON ccu.constraint_name = tc.constraint_name
        WHERE tc.constraint_type = 'FOREIGN KEY' AND tc.table_schema = 'public'
        ORDER BY from_table, from_column, to_table`);
      expect(references.rows).toEqual([
        { from_table: "account", from_column: "userId", to_table: "candidate" },
        { from_table: "action_card", from_column: "candidate_id", to_table: "candidate" },
        // A card in a Coach Conversation (issue #715) goes with its reply.
        { from_table: "action_card", from_column: "reply_seq", to_table: "coach_message" },
        // Back Office Roles (issue #204) go with their Administrator's account.
        { from_table: "administrator_role", from_column: "candidate_id", to_table: "candidate" },
        // issue #1139: an Agent Key's calls go with the key; neither names a Candidate.
        { from_table: "agent_key_call", from_column: "agent_key_id", to_table: "agent_key" },
        // issue #218: the AI Message Log goes with the Candidate's account and with its AI call; AI Usage names no Candidate.
        { from_table: "ai_message_log", from_column: "candidate_id", to_table: "candidate" },
        { from_table: "ai_message_log", from_column: "usage_id", to_table: "ai_usage" },
        { from_table: "ai_tool_usage", from_column: "usage_id", to_table: "ai_usage" },
        // Applications (issue #12) hang off the Candidate and their Profile; their Job Offers are kept (ADR-0010).
        { from_table: "application", from_column: "candidate_id", to_table: "candidate" },
        { from_table: "application", from_column: "job_offer_id", to_table: "job_offer" },
        { from_table: "application", from_column: "profile_id", to_table: "profile" },
        // #1130: each change of the title a Candidate gave their Application goes with it.
        { from_table: "application_title_change", from_column: "application_id", to_table: "application" },
        // Appointment Reminders (issue #253) go with their Candidate and their Interview or Coaching Session.
        { from_table: "appointment_reminder", from_column: "candidate_id", to_table: "candidate" },
        { from_table: "appointment_reminder", from_column: "coaching_session_id", to_table: "coaching_session" },
        { from_table: "appointment_reminder", from_column: "interview_id", to_table: "interview" },
        { from_table: "appointment_reminder_setting", from_column: "candidate_id", to_table: "candidate" },
        { from_table: "ats_score", from_column: "profile_id", to_table: "profile" },
        // issue #205: an Administrator's Back Office Assistant conversations, deleted with their account
        { from_table: "back_office_assistant_conversation", from_column: "candidate_id", to_table: "candidate" },
        { from_table: "back_office_assistant_message", from_column: "conversation_id", to_table: "back_office_assistant_conversation" },
        // The Back Office Audit (issue #203) outlives its Administrator: their id is set to null.
        { from_table: "back_office_audit", from_column: "candidate_id", to_table: "candidate" },
        { from_table: "candidate_plan", from_column: "candidate_id", to_table: "candidate" },
        { from_table: "candidate_plan", from_column: "plan", to_table: "plan_quota" },
        // Email intake (issue #448): the Recognised senders a Candidate added go with them.
        { from_table: "candidate_recognised_sender", from_column: "candidate_id", to_table: "candidate" },
        // Email intake (issue #450): a platform sender a Candidate switched off goes with them, and with the sender.
        { from_table: "candidate_switched_off_sender", from_column: "candidate_id", to_table: "candidate" },
        { from_table: "candidate_switched_off_sender", from_column: "value", to_table: "recognised_sender" },
        // Coach Access, Coach Reviews and Coaching Sessions (issue #24) go with their Candidate (and Application).
        // Orders (issue #512) go with their Candidate.
        { from_table: "checkout_order", from_column: "candidate_id", to_table: "candidate" },
        { from_table: "coach_access", from_column: "candidate_id", to_table: "candidate" },
        { from_table: "coach_access", from_column: "coach_id", to_table: "human_coach" },
        // Coach Conversations (issue #124) go with their Candidate, and the Profile they are attached to; their messages with them.
        // Their Subject (issue #600, ADR-0070): an Application, a Job Search or a Job Digest takes its conversation along.
        { from_table: "coach_conversation", from_column: "application_id", to_table: "application" },
        { from_table: "coach_conversation", from_column: "candidate_id", to_table: "candidate" },
        { from_table: "coach_conversation", from_column: "job_digest_id", to_table: "job_digest" },
        { from_table: "coach_conversation", from_column: "job_search_id", to_table: "job_search" },
        { from_table: "coach_conversation", from_column: "profile_id", to_table: "profile" },
        // Coach Memory (issue #125) goes with its Candidate.
        { from_table: "coach_memory_item", from_column: "candidate_id", to_table: "candidate" },
        { from_table: "coach_message", from_column: "conversation_id", to_table: "coach_conversation" },
        // A reply's Job Offer card points to its Job Offer (cleared if the offer is ever deleted).
        { from_table: "coach_message", from_column: "job_offer_id", to_table: "job_offer" },
        // « Propositions du coach » (issue #717) follows its Candidate.
        { from_table: "coach_proposals_display", from_column: "candidate_id", to_table: "candidate" },
        { from_table: "coach_review", from_column: "application_id", to_table: "application" },
        { from_table: "coach_review", from_column: "candidate_id", to_table: "candidate" },
        { from_table: "coach_review", from_column: "coach_id", to_table: "human_coach" },
        { from_table: "coach_welcome_closed", from_column: "candidate_id", to_table: "candidate" },
        { from_table: "coaching_session", from_column: "candidate_id", to_table: "candidate" },
        { from_table: "coaching_session", from_column: "coach_id", to_table: "human_coach" },
        // Reschedule histories (issue #250) go with their Interview or Coaching Session.
        { from_table: "coaching_session_reschedule", from_column: "coaching_session_id", to_table: "coaching_session" },
        // A company known by name merged into its SIREN's stays as its alias (issue #1218).
        { from_table: "company", from_column: "merged_into", to_table: "company" },
        // A Company Dossier (issue #17) goes with its Application; the shared one (issue #1218) with its company.
        { from_table: "company_dossier", from_column: "application_id", to_table: "application" },
        { from_table: "company_dossier_shared", from_column: "company_key", to_table: "company" },
        // A day of Consumption (issue #799) goes with its Candidate.
        { from_table: "consumption_day", from_column: "candidate_id", to_table: "candidate" },
        // A Discovery Run's detail (issue #404) goes with its run, its Candidate, Profile and Job Search.
        { from_table: "discovery_run_detail", from_column: "candidate_id", to_table: "candidate" },
        { from_table: "discovery_run_detail", from_column: "job_search_id", to_table: "job_search" },
        { from_table: "discovery_run_detail", from_column: "profile_id", to_table: "profile" },
        { from_table: "discovery_run_detail", from_column: "run_id", to_table: "discovery_run" },
        // Enriched Contacts (issue #23) are kept by company since issue #1219 (ADR-0122); a Candidate's link and note go with them.
        { from_table: "candidate_contact", from_column: "candidate_id", to_table: "candidate" },
        { from_table: "candidate_contact", from_column: "company_contact_id", to_table: "company_contact" },
        { from_table: "company_contact", from_column: "company_key", to_table: "company" },
        // Employer lookups (issue #1316, ADR-0136): a Linked mailbox's day count goes with its Candidate.
        { from_table: "employer_lookup_day", from_column: "candidate_id", to_table: "candidate" },
        // EU AI consent (issue #121) goes with its Candidate.
        { from_table: "eu_ai_consent", from_column: "candidate_id", to_table: "candidate" },
        // A Coaching Playbook's Eval Cases (issue #231) belong to it; no Candidate in them.
        { from_table: "eval_case", from_column: "playbook_id", to_table: "coaching_playbook" },
        // The Exchanges of an Application (issue #1099) go with it and with their Candidate.
        { from_table: "exchange", from_column: "application_id", to_table: "application" },
        { from_table: "exchange", from_column: "candidate_id", to_table: "candidate" },
        // The Extension Events (issue #924) follow their Candidate.
        { from_table: "extension_event", from_column: "candidate_id", to_table: "candidate" },
        // Follow-up Delays (issue #21) go with their Candidate, Follow-ups sent with their Application.
        { from_table: "follow_up_delay", from_column: "candidate_id", to_table: "candidate" },
        { from_table: "follow_up_sent", from_column: "application_id", to_table: "application" },
        // Email intake (issue #441): the Forwarding address goes with its Candidate.
        { from_table: "forwarding_address", from_column: "candidate_id", to_table: "candidate" },
        { from_table: "interview", from_column: "application_id", to_table: "application" },
        { from_table: "interview_reschedule", from_column: "interview_id", to_table: "interview" },
        // A Job board alias (issue #1316, ADR-0136) goes with the Job Offer it found.
        { from_table: "job_board_alias", from_column: "job_offer_id", to_table: "job_offer" },
        // Job Digests and their opt-ins (issue #15) go with their Profile (ADR-0010).
        { from_table: "job_digest", from_column: "candidate_id", to_table: "candidate" },
        { from_table: "job_digest", from_column: "profile_id", to_table: "profile" },
        { from_table: "job_digest_subscription", from_column: "candidate_id", to_table: "candidate" },
        { from_table: "job_digest_subscription", from_column: "profile_id", to_table: "profile" },
        // A Job Offer private to a Candidate (ADR-0049, #443) goes with them; a shared one names no one.
        { from_table: "job_offer", from_column: "private_to_candidate_id", to_table: "candidate" },
        // Job Searches (issue #14) hang off the Candidate and the Profile they search for.
        { from_table: "job_search", from_column: "candidate_id", to_table: "candidate" },
        { from_table: "job_search", from_column: "profile_id", to_table: "profile" },
        // LinkedIn Readings (issue #1164) go with their Candidate; a person read goes with the Reading, the Application or the Target Company.
        { from_table: "linkedin_contact", from_column: "application_id", to_table: "application" },
        { from_table: "linkedin_contact", from_column: "candidate_id", to_table: "candidate" },
        { from_table: "linkedin_contact", from_column: "reading_id", to_table: "linkedin_reading" },
        { from_table: "linkedin_contact", from_column: "target_company_id", to_table: "target_company" },
        { from_table: "linkedin_reading", from_column: "candidate_id", to_table: "candidate" },
        // Acceptances (issue #510) are Jobbbox's proof: the Account deletion sets the Candidate to null, the row stays.
        { from_table: "legal_acceptance", from_column: "candidate_id", to_table: "candidate" },
        // The Legal Text notices (issue #547) follow their Candidate.
        { from_table: "legal_text_notice", from_column: "candidate_id", to_table: "candidate" },
        { from_table: "master_cv_version", from_column: "profile_id", to_table: "profile" },
        // The Nouveautés email (issue #566) follows its Candidate.
        { from_table: "nouveautes_email_sent", from_column: "candidate_id", to_table: "candidate" },
        { from_table: "nouveautes_email_subscription", from_column: "candidate_id", to_table: "candidate" },
        // The copies (issue #1385) go with their entry, their Candidate and their Job Offer.
        { from_table: "offer_box_copy", from_column: "candidate_id", to_table: "candidate" },
        { from_table: "offer_box_copy", from_column: "entry_id", to_table: "offer_box_entry" },
        { from_table: "offer_box_copy", from_column: "job_offer_id", to_table: "job_offer" },
        // The Offer box (issue #815, ADR-0090): an entry goes with its Candidate, its Job Offer and its Profile.
        { from_table: "offer_box_entry", from_column: "candidate_id", to_table: "candidate" },
        { from_table: "offer_box_entry", from_column: "job_offer_id", to_table: "job_offer" },
        { from_table: "offer_box_entry", from_column: "profile_id", to_table: "profile" },
        // Passkeys (issue #664) go with their Candidate.
        { from_table: "passkey", from_column: "userId", to_table: "candidate" },
        // A Plan's quotas belong to a Plan (issue #206), never deleted.
        { from_table: "plan_coach_context", from_column: "plan", to_table: "plan" },
        { from_table: "plan_quota", from_column: "plan", to_table: "plan" },
        { from_table: "plan_quota_reduction", from_column: "plan", to_table: "plan" },
        { from_table: "plan_quota_reduction_notice", from_column: "candidate_id", to_table: "candidate" },
        { from_table: "plan_quota_reduction_notice", from_column: "reduction_id", to_table: "plan_quota_reduction" },
        // Playbook Versions (issue #225) belong to their Coaching Playbook, neither ever deleted; no Candidate is named.
        { from_table: "playbook_version", from_column: "playbook_id", to_table: "coaching_playbook" },
        // The one-time privacy policy notice (issue #547) follows its Candidate.
        { from_table: "privacy_change_seen", from_column: "candidate_id", to_table: "candidate" },
        { from_table: "profile", from_column: "candidate_id", to_table: "candidate" },
        // Push notifications (issue #698): a device goes with its account and with the session signed in on it; the
        // switches go with their Candidate; the failures name no one. The notifications queued go with their person (#699).
        { from_table: "push_device", from_column: "candidate_id", to_table: "candidate" },
        { from_table: "push_device", from_column: "session_id", to_table: "session" },
        { from_table: "push_notification_sent", from_column: "candidate_id", to_table: "candidate" },
        { from_table: "push_notification_setting", from_column: "candidate_id", to_table: "candidate" },
        { from_table: "quota_usage", from_column: "candidate_id", to_table: "candidate" },
        // Email intake (issue #442): the Received offer emails go with their Candidate; each points to its row of
        // Activité › Emails reçus (issue #449), which names no one and outlives them.
        { from_table: "received_offer_email", from_column: "activity_id", to_table: "received_email_activity" },
        { from_table: "received_offer_email", from_column: "candidate_id", to_table: "candidate" },
        // Email intake (issue #445): the offers an email gave go with it, its Candidate, its Job Offer and the Profile it went to.
        { from_table: "received_offer_email_offer", from_column: "candidate_id", to_table: "candidate" },
        { from_table: "received_offer_email_offer", from_column: "job_offer_id", to_table: "job_offer" },
        { from_table: "received_offer_email_offer", from_column: "profile_id", to_table: "profile" },
        { from_table: "received_offer_email_offer", from_column: "received_offer_email_id", to_table: "received_offer_email" },
        // Email intake (issue #441): the sending addresses go with their Candidate.
        { from_table: "sending_address", from_column: "candidate_id", to_table: "candidate" },
        // A Send (issue #1162) goes with its Candidate and its Application.
        { from_table: "sent_email", from_column: "application_id", to_table: "application" },
        { from_table: "sent_email", from_column: "candidate_id", to_table: "candidate" },
        { from_table: "session", from_column: "userId", to_table: "candidate" },
        // Signalements (issue #374) go with their Candidate.
        { from_table: "signalement", from_column: "candidate_id", to_table: "candidate" },
        // A Signalement's draft reply and its issue links (issue #1141) go with it.
        { from_table: "signalement_draft", from_column: "signalement_id", to_table: "signalement" },
        { from_table: "signalement_issue", from_column: "signalement_id", to_table: "signalement" },
        // A Tailored CV (issue #18) goes with its Application.
        { from_table: "tailored_cv", from_column: "application_id", to_table: "application" },
        { from_table: "tailored_document", from_column: "application_id", to_table: "application" },
        { from_table: "tailored_document_version", from_column: "application_id", to_table: "application" },
        // Target Companies (issue #406) go with their Candidate and their Profile.
        { from_table: "target_company", from_column: "candidate_id", to_table: "candidate" },
        { from_table: "target_company", from_column: "profile_id", to_table: "profile" },
        { from_table: "target_company_refresh", from_column: "profile_id", to_table: "profile" },
        { from_table: "target_company_search", from_column: "profile_id", to_table: "profile" },
        // Two-step verification (issue #663) goes with its Candidate.
        { from_table: "two_step_verification", from_column: "candidate_id", to_table: "candidate" },
        // A Withdrawal (issue #511) goes with its Candidate's account, and with the Coaching Session it withdrew from; its refunds with it.
        { from_table: "withdrawal", from_column: "candidate_id", to_table: "candidate" },
        { from_table: "withdrawal", from_column: "coaching_session_id", to_table: "coaching_session" },
        { from_table: "withdrawal_refund", from_column: "withdrawal_id", to_table: "withdrawal" },

        { from_table: "candidate_coaching_time_zone", from_column: "candidate_id", to_table: "candidate" },
        { from_table: "coach_association_activity", from_column: "actor_id", to_table: "candidate" },
        { from_table: "coach_association_activity", from_column: "association_id", to_table: "coach_association" },
        { from_table: "coach_association_coach", from_column: "association_id", to_table: "coach_association" },
        { from_table: "coach_association_coach", from_column: "coach_id", to_table: "human_coach" },
        { from_table: "coach_association_invitation", from_column: "association_id", to_table: "coach_association" },
        { from_table: "coach_association_invitation", from_column: "invited_by", to_table: "candidate" },
        { from_table: "coach_association_invitation", from_column: "recipient_id", to_table: "candidate" },
        { from_table: "coach_association_manager", from_column: "association_id", to_table: "coach_association" },
        { from_table: "coach_association_manager", from_column: "candidate_id", to_table: "candidate" },
        { from_table: "coach_coaching_time_zone", from_column: "coach_id", to_table: "human_coach" },
        { from_table: "coach_contract_acceptance", from_column: "candidate_id", to_table: "candidate" },
        { from_table: "coach_contract_notice", from_column: "candidate_id", to_table: "candidate" },
        { from_table: "coach_conversation", from_column: "coaching_session_id", to_table: "coaching_session" },
        { from_table: "coach_enrolment", from_column: "association_id", to_table: "coach_association" },
        { from_table: "coach_enrolment", from_column: "candidate_id", to_table: "candidate" },
        { from_table: "coach_enrolment", from_column: "human_coach_id", to_table: "human_coach" },
        { from_table: "coach_meeting_contact", from_column: "coach_id", to_table: "human_coach" },
        { from_table: "coach_page_version", from_column: "coach_id", to_table: "human_coach" },
        { from_table: "coach_page_version", from_column: "owner_id", to_table: "candidate" },
        { from_table: "coaching_cal_booking", from_column: "session_id", to_table: "coaching_session" },
        { from_table: "coaching_cal_cancellation", from_column: "session_id", to_table: "coaching_session" },
        { from_table: "coaching_cal_creation", from_column: "coach_id", to_table: "human_coach" },
        { from_table: "coaching_cal_delivery", from_column: "session_id", to_table: "coaching_session" },
        { from_table: "coaching_cal_event_type", from_column: "coach_id", to_table: "human_coach" },
        { from_table: "coaching_cal_notice", from_column: "session_id", to_table: "coaching_session" },
        { from_table: "coaching_cal_pending", from_column: "hash", to_table: "coaching_cal_delivery" },
        { from_table: "coaching_cancellation", from_column: "candidate_id", to_table: "candidate" },
        { from_table: "coaching_cancellation", from_column: "coach_id", to_table: "human_coach" },
        { from_table: "coaching_cancellation", from_column: "peer_coach_id", to_table: "human_coach" },
        { from_table: "coaching_cancellation", from_column: "refund_id", to_table: "coaching_service_refund" },
        { from_table: "coaching_cancellation", from_column: "session_id", to_table: "coaching_session" },
        { from_table: "coaching_cancellation_delivery", from_column: "cancellation_id", to_table: "coaching_cancellation" },
        { from_table: "coaching_cancellation_delivery", from_column: "recipient_id", to_table: "candidate" },
        { from_table: "coaching_cancellation_event", from_column: "cancellation_id", to_table: "coaching_cancellation" },
        { from_table: "coaching_cancellation_notice", from_column: "cancellation_id", to_table: "coaching_cancellation" },
        { from_table: "coaching_connect_account", from_column: "owner_id", to_table: "candidate" },
        { from_table: "coaching_connect_account", from_column: "seller_id", to_table: "coaching_seller" },
        { from_table: "coaching_connect_allocation", from_column: "batch_id", to_table: "coaching_connect_batch" },
        { from_table: "coaching_connect_allocation", from_column: "payment_id", to_table: "coaching_connect_earning" },
        { from_table: "coaching_connect_batch", from_column: "seller_id", to_table: "coaching_seller" },
        { from_table: "coaching_connect_earning", from_column: "payment_id", to_table: "coaching_connect_payment" },
        { from_table: "coaching_connect_payment", from_column: "candidate_id", to_table: "candidate" },
        { from_table: "coaching_connect_payment", from_column: "coach_id", to_table: "human_coach" },
        { from_table: "coaching_connect_payment", from_column: "quote_id", to_table: "coaching_offer_quote" },
        { from_table: "coaching_connect_payment", from_column: "recipient_id", to_table: "coaching_seller" },
        { from_table: "coaching_content_case", from_column: "coach_id", to_table: "human_coach" },
        { from_table: "coaching_content_report", from_column: "candidate_id", to_table: "candidate" },
        { from_table: "coaching_content_report", from_column: "coach_id", to_table: "human_coach" },
        { from_table: "coaching_content_report", from_column: "id", to_table: "coaching_content_case" },
        { from_table: "coaching_content_report_notice", from_column: "case_id", to_table: "coaching_content_case" },
        { from_table: "coaching_notice", from_column: "coach_id", to_table: "human_coach" },
        { from_table: "coaching_notice", from_column: "recipient_id", to_table: "candidate" },
        { from_table: "coaching_notice", from_column: "session_id", to_table: "coaching_session" },
        { from_table: "coaching_notice_channel", from_column: "notice_key", to_table: "coaching_notice" },
        { from_table: "coaching_notice_event", from_column: "session_id", to_table: "coaching_session" },
        { from_table: "coaching_notice_setting", from_column: "recipient_id", to_table: "candidate" },
        { from_table: "coaching_offer", from_column: "coach_id", to_table: "human_coach" },
        { from_table: "coaching_offer", from_column: "payout_seller_id", to_table: "coaching_seller" },
        { from_table: "coaching_offer", from_column: "seller_id", to_table: "coaching_seller" },
        { from_table: "coaching_offer_quote", from_column: "candidate_id", to_table: "candidate" },
        { from_table: "coaching_offer_quote", from_column: "coach_id", to_table: "human_coach" },
        { from_table: "coaching_seller", from_column: "association_id", to_table: "coach_association" },
        { from_table: "coaching_seller", from_column: "coach_id", to_table: "human_coach" },
        { from_table: "coaching_service_refund", from_column: "candidate_id", to_table: "candidate" },
        { from_table: "coaching_service_refund", from_column: "session_id", to_table: "coaching_session" },
        { from_table: "coaching_service_refund_attempt", from_column: "refund_id", to_table: "coaching_service_refund" },
        { from_table: "coaching_service_refund_resource", from_column: "refund_id", to_table: "coaching_service_refund" },
        { from_table: "coaching_session_contact", from_column: "session_id", to_table: "coaching_session" },
        { from_table: "coaching_session_sale", from_column: "session_id", to_table: "coaching_session" },
        { from_table: "coaching_tax_copy", from_column: "recipient_id", to_table: "candidate" },
        { from_table: "coaching_tax_copy", from_column: "report_id", to_table: "coaching_tax_report" },
        { from_table: "coaching_tax_copy", from_column: "seller_id", to_table: "coaching_seller" },
        { from_table: "coaching_tax_identity", from_column: "owner_id", to_table: "candidate" },
        { from_table: "coaching_tax_identity", from_column: "seller_id", to_table: "coaching_seller" },
        { from_table: "coaching_tax_report", from_column: "created_by", to_table: "candidate" },
        { from_table: "private_coach_note", from_column: "candidate_id", to_table: "candidate" },
        { from_table: "private_coach_note", from_column: "coach_id", to_table: "human_coach" },
        { from_table: "private_coach_note", from_column: "session_id", to_table: "coaching_session" },
        { from_table: "session_report", from_column: "candidate_id", to_table: "candidate" },
        { from_table: "session_report", from_column: "coach_id", to_table: "human_coach" },
        { from_table: "session_report", from_column: "session_id", to_table: "coaching_session" },
        { from_table: "shared_reading", from_column: "session_id", to_table: "coaching_session" },
      ].sort((a, b) => {
        const left = [a.from_table, a.from_column, a.to_table].join("\0");
        const right = [b.from_table, b.from_column, b.to_table].join("\0");
        return left < right ? -1 : left > right ? 1 : 0;
      }));
      // The Plans start with the quotas of issue #22, plus Job Searches (issue #14), counted per week (ADR-0032); re-running keeps them.
      const startingQuotas = [
        { plan: "free", profiles: 1, match_scores: 1, ats_scores: 1, enriched_contacts: 0, job_searches: 1, job_digest: "none" },
        { plan: "standard", profiles: 3, match_scores: null, ats_scores: null, enriched_contacts: 0, job_searches: 7, job_digest: "weekly" },
        { plan: "premium", profiles: null, match_scores: null, ats_scores: null, enriched_contacts: 5, job_searches: null, job_digest: "daily" },
      ];
      const quotas = () =>
        db.query("SELECT plan, profiles, match_scores, ats_scores, enriched_contacts, job_searches, job_digest FROM plan_quota ORDER BY profiles NULLS LAST");
      expect((await quotas()).rows).toEqual(startingQuotas);
      // Plan Quota usage is counted by the week (the Monday it starts on), not by the month.
      const usageColumns = async () =>
        (
          await db.query("SELECT column_name FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'quota_usage' ORDER BY column_name")
        ).rows.map((r) => r.column_name as string);
      expect(await usageColumns()).toEqual(["candidate_id", "quota", "used", "week"]);

      // A database from before weekly quotas: its `month` column becomes `week`, and the monthly starting
      // amounts become weekly ones; an amount an Administrator changed is kept as it is.
      await db.query("ALTER TABLE quota_usage RENAME COLUMN week TO month");
      await db.query("UPDATE plan_quota SET match_scores = 3, job_searches = 3 WHERE plan = 'free'");
      await db.query("UPDATE plan_quota SET job_searches = 30 WHERE plan = 'standard'");
      await db.query("UPDATE plan_quota SET enriched_contacts = 12 WHERE plan = 'premium'");
      const upgraded = migrate();
      expect(upgraded.status, upgraded.stderr).toBe(0);
      expect(await usageColumns()).toEqual(["candidate_id", "quota", "used", "week"]);
      expect((await quotas()).rows).toEqual(startingQuotas.map((row) => (row.plan === "premium" ? { ...row, enriched_contacts: 12 } : row)));
    } finally {
      await db.end();
    }
  });

  // Issue #600 / ADR-0070: Coach Conversations gain a Subject. The ones saved before are deleted, once, with their messages;
  // the Coach Memory is kept.
  test("deletes the Coach Conversations saved before Subjects, once, and keeps the Coach Memory (#600)", async () => {
    const db = new pg.Client({ connectionString: databaseUrl.toString() });
    await db.connect();
    try {
      const candidate = "migrate-subject";
      await db.query(`INSERT INTO candidate (id, name, email, "emailVerified", "interfaceLanguage") VALUES ($1, 'Marie', 'migrate-subject@example.fr', true, 'fr')`, [candidate]);
      await db.query(`INSERT INTO coach_memory_item (candidate_id, kind, text) VALUES ($1, 'goal', 'Devenir DAF à Lyon')`, [candidate]);
      const talk = async (title: string) => {
        const { rows } = await db.query(`INSERT INTO coach_conversation (candidate_id, title) VALUES ($1, $2) RETURNING id`, [candidate, title]);
        await db.query(`INSERT INTO coach_message (conversation_id, author, text) VALUES ($1, 'candidate', 'Bonjour')`, [rows[0].id]);
      };
      await talk("Avant");
      // The table as it was before: no Subject.
      await db.query("ALTER TABLE coach_conversation DROP COLUMN subject_kind CASCADE");

      const migrated = migrate();
      expect(migrated.status, migrated.stderr).toBe(0);
      expect((await db.query("SELECT count(*)::int AS n FROM coach_conversation")).rows).toEqual([{ n: 0 }]);
      expect((await db.query("SELECT count(*)::int AS n FROM coach_message")).rows).toEqual([{ n: 0 }]);
      expect((await db.query("SELECT text FROM coach_memory_item WHERE candidate_id = $1", [candidate])).rows).toEqual([{ text: "Devenir DAF à Lyon" }]);

      // Once: what is said afterwards stays, however often the migration runs again.
      await talk("Après");
      const again = migrate();
      expect(again.status, again.stderr).toBe(0);
      expect((await db.query("SELECT title FROM coach_conversation")).rows).toEqual([{ title: "Après" }]);
    } finally {
      await db.end();
    }
  });
});
