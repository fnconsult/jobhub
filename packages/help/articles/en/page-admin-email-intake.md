---
kind: page
audience: administrator
topic: plateforme
title: Email intake
synonyms: [email intake, received emails, offer email, job alert, forwarding address, linked mailbox, recognised sender, proposed senders, unrecognised sender, not a forward, daily cap reached, set aside by a guardrail, mta, forward, employer lookup, found on, not found, found by web search, no site found, found by fantastic.jobs]
route: /admin/activite/emails-recus
---
Email intake turns into Job Offers the offer emails Candidates forward to their Forwarding address: job-board alerts, a careers site's alerts, a recruiter's message. Only emails from a Recognised sender are read, by an AI hosted in the EU, after the « Booby-trapped email content » Guardrail.

Activity's « Received emails » tab lists each offer email received: « Received », the « Sender's domain », the kind (« Alert », « Recruiter » or « Other »), the « Offers new / already stored », the « Guardrail » verdict and the outcome. That outcome can be « Offers found », « Unrecognised sender », « Not a forward » (an email from one of the Candidate's addresses that forwards no message, ignored unread), « Set aside by a Guardrail », « Daily cap reached », « Forwarding confirmation », « Awaiting reading », « Other » or « Failed ». Filter with « Outcome », « Kind » and « Period », then click « Show ». No Candidate name, email or id here, and nothing of the emails' content.

The « Employer lookup » column says, for each alert's offer looked for at its employer (when the source is enabled), how it went: « Found on » followed by the employer's site, « Found at the recruiter's, on » when the email named the recruiting firm, « Found by web search, on » (or « Found at the recruiter's by web search, on ») when a web search showed that site, « Found by Fantastic.jobs, on » (or « Found at the recruiter's by Fantastic.jobs, on ») when the last-resort Fantastic.jobs search found it, on the employer's ATS, or « Not found: » and why: « no company named », « not a company », « no site known » (no site known, and no web search possible), « no site found » (the web search showed no site of the company), « no posting », « several postings », « cap reached » or « unreachable on the last try ». When Fantastic.jobs shows no posting of the company, or its quota is spent, the reason of the step before stays. « (looked up before) » marks an answer from the lookup's memory, nothing read again. A register, a web search, Fantastic.jobs or a site that does not answer has the email tried again, as a posting that does not answer does; on the third try, the offer stays « To capture ».

The settings and the sender lists are in Paramètres, « Sources » tab, on the sheet of MTA Jobbbox (Haraka). « Recognised senders » lists the platform's, recognised by their domain, or by their full address when the domain sends for many companies. Each has a label; « Disable … » keeps it listed without reading it, « Remove … » takes it off. « Proposed senders » lists those Candidates added for themselves alone: how many Candidates, never which. Accepting one adds it for everyone.

Super-admins, Technique and Support read « Received emails ». Super-admins and Technique change the senders; each change is recorded in Administrator actions, section « Recognised senders (Email intake) ».
