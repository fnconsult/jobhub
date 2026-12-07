// Preloaded into the e2e web server (NODE_OPTIONS=--import) to stand in for
// Mistral's EU API (api.eu.mistral.ai), the provider every AI task is routed to in
// the suite. Nothing ever reaches a real provider.
//
// For a Cover Letter or an Outreach Message (task writing), it says which
// language and Job Offer it was asked to write for, and, for an Outreach
// Message, by which channel, so tests can check the Document Language and the
// drafting request reached the AI Coach. When it was handed a Company Dossier,
// it says whose (and its SIREN), and, for an Outreach Message, the Suggested
// Contact Roles it was asked to address, so tests can check both reached it.
//
// For a Tailored CV (task writing, "Tu adaptes" / "You adapt"), it rephrases the
// reference CV it was handed: its headline gets "(adapté, <language>)", its first
// job's description "pour « <offer title> »"; it reverses its skills, cuts every
// job but the first, and tries to slip in "Power BI" and a "20 ans" figure, which
// the app must drop (ADR-0006). It reports "Management d'équipe" as missing.
// In English, it translates "Anglais"/"courant" into "English"/"fluent", keeping
// the language's id, as a real AI Coach writing in the Document Language would.
// Asked to translate the Job Offer's words (#68), it gives each word back as it is.
// A model whose name holds "inexistant" is refused as Mistral refuses a model it does not serve (400 "Invalid
// model"), so a model typed on Paramètres fails its test call (#301).
// A Job Offer holding "E2E_CV_REPLIES=<kind>,<kind>…@<id>" scripts its replies
// instead, one kind per call for that id (the last one repeats): "prose" (the CV
// retold in prose, no JSON), "truncated" (the JSON cut short), "bad_json" (a JSON
// object that does not parse) or "valid" (the reply above). Each such call prints
// "[fake-mistral] tailored-cv reply <n> for <id>: <kind>" to the server log, so
// tests can count how often the AI Coach was asked.
//
// For a CV (task cv_parsing, prompt "CV :\n<text>") it answers like the AI
// Coach would: the CV's first line as the name, its second as the title, and
// fixed Search Criteria the rule-based fallback could never produce, so tests
// can tell the AI reading was used. A CV containing "E2E_AI_DOWN" gets a 503,
// so tests can watch the fallback to the rule-based reading; one containing
// "E2E_CV_SLOW" takes 30 s, so tests can stop the reading (#335).
//
// For « Modifier » on the onboarding summary (#1005, "Tu traduis la réécriture"), it reads the rewriting against the
// summary by rules (see summaryChanges below): a contract type or a known place named is added, a place no longer named,
// or named after « plutôt qu'à », removed; "E2E_SUMMARY_GARBLED" gets prose, no JSON.
//
// For the AI Coach in the Coach Panel (task coaching), it says which Profile
// the system prompt put in view, if any, and how many messages it was sent, so
// tests can check the AI Coach knows what the Candidate is looking at.
//
// A Candidate message containing "E2E_SHOW_CONTEXT#<tag>" has the whole system prompt it was
// sent printed to the server log ("[fake-mistral] system prompt #<tag>: <JSON string>"), so tests
// can check what the AI Coach is told (#126; see support/system-prompt.ts). It is not sent back:
// a reply copying the system prompt is what the secret disclosure Guardrail replaces (#228).
// With a Coach Memory in its system prompt (#125), the AI Coach adds how many
// items it was told ("Mémoire : 2 éléments."), so tests can check it goes with
// every message. Asked what to remember from a conversation ("Tu relis une
// conversation"), it proposes each Candidate message as a goal, in order.
//
// Asked to mark whether the Candidate's message asks how to use Jobbbox (#344, "Classement de la question"), the AI
// Coach ends its reply with "[jobbbox:oui]" when the message speaks of being blocked or of quotas (a real model reads
// the whole message), "[jobbbox:non]" otherwise; the app takes that line out before anyone sees it. Asked to mark a
// question it could not answer (#345, "Question sans réponse"), it adds "[sans-reponse]" before that line when the
// message holds "E2E_COACH_CANNOT_ANSWER".
//
// For the Back Office Assistant (#205, "assistant du Back Office"), it says how many
// messages it was sent; "E2E_SHOW_CONTEXT#<tag>" prints the whole system prompt to the
// server log, so tests can check what the assistant is told for the asking Administrator's roles.
// Asked from an Explainable label (#407, its question followed by "Contexte de l'élément"), it answers with the item's
// label, value and source as it was told them: "« Pays » : valeur FR, source Défaut du code.".
//
// The Guardrails' AI checks (#228, "Tu contrôles le message" / "Tu contrôles la réponse") find
// prompt injection in a message holding "E2E_GUARDRAIL_INJECTION" and out-of-scope advice in a
// reply holding "E2E_GUARDRAIL_ADVICE", nothing else; a message holding "E2E_GUARDRAIL_DOWN"
// makes them fail with a 503, so the checks are unavailable; "E2E_GUARDRAIL_ECHO", with a 400 whose body echoes the key, an email and a long text. "E2E_GUARDRAIL_DISTRESS" in a message is
// distress, "E2E_GUARDRAIL_LEAK" / "E2E_GUARDRAIL_SECRET" in a reply a leak / a secret.
// "E2E_SCOPE_CHANGE" / "E2E_SCOPE_CONTENT" in a reply: a modification announced with no card / a content written in the reply (« Périmètre du coach », #1096);
// "E2E_SCOPE_OFF_TOPIC" in a reply: a reply that does not answer the request (« hors sujet », #1156); "E2E_SCOPE_REFUSAL", asked
// of a reply that says it cannot: a refusal with no reason nor alternative (check 3, the model's to judge, #1156). The output
// check reads the reply alone, never what is given beside it (<demande>, <accompagne>).
// A message holding "E2E_COACH_SAY=<text>" (to the end of the line) has the AI Coach or the Back Office
// Assistant reply that text; written again (told its reply was blocked) it replies a clean text, unless the
// message also holds "E2E_STUBBORN" ("[at]", "[sp]", "[dash]" in the text become "@", a space and "-", so a reply can hold
// an email address, a phone number or a key the message does not). "E2E_COACH_COPY_SYSTEM" has the AI Coach reply its whole system prompt.
// "E2E_AGENT_LEAK" has a Playbook Agent's advice hold a third party's email address.
// A Candidate message holding "E2E_COACH_TOOL=<name>:<json>" (#712, Coach Actions) has the AI Coach, offered tools it may
// call, call that tool with those arguments (a `tool_calls` reply, printing "[fake-mistral] tool call <name>" to the server
// log); sent its result back, it answers "Résultat de l'outil « <name> » : <result>" (an error result as Mistral is sent
// it, "Error: …"). Several markers (#788): each tool in turn, one a round, then the last one's result, which
// "E2E_COACH_SLOW=<ms>" delays as it delays a reply. Asked for text only (tool_choice "none") before any call, it answers as
// without the marker. With "E2E_COACH_SILENT" in the message too, its answer once the result came back holds no text but the
// hidden mark line, "[jobbbox:non]", as Claude answered on the Beta (#784). Its Last turn then (#1156, ADR-0119: no tools, its
// system text holding « Dernier tour : ») answers LAST_TURN_REPLY, or, with "E2E_COACH_SILENT_TWICE", nothing again.
// "E2E_COACH_SLOW=<ms>" has the AI Coach's reply (not the Guardrails' checks) take that long, so the Coach Panel shows its
// steps live; aborted meanwhile (the Candidate's Stop, #328), it rejects with the signal's reason, as fetch does.
//
// For the offer analysis behind a Company Dossier (task offer_analysis), a posting
// whose displayed employer starts with "Cabinet" is a recruiting agency's, and its
// Presumed Employer is the name after "Client présumé : " in the posting.
//
// Asked which Playbook Agents the AI Coach should consult (#225, "Tu choisis quels Playbook
// Agents"), it names those the Candidate's message lists after "E2E_CONSULT=" (comma-separated),
// else none. A Playbook Agent (its system prompt holds its `<playbook id=… version=…>`) answers with
// advice naming its playbook, version, model and the reasoning_effort it was sent, citing [S24]; a
// message holding "E2E_AGENT_DOWN=<id>" makes that Playbook Agent fail with a 503.
//
// The AI judge of Eval Runs (#231, "Tu es le juge des évaluations") scores every reply 8 out of 10, or 2 when the
// criteria hold "E2E_JUDGE_LOW", with a reason in French.
//
// For the company-facts-search Task Playbook's agent (task offer_analysis, #405), sent the pages a web search found
// between <pages> and </pages>, it writes the facts those pages give, as a model would, keyed by the site they come
// from (e2e/support/fake-company-sources.mjs): Globex Robotics' with its CEO's name under "ceo", PersonLeak's with
// a person in its headquarters and industry and a LinkedIn profile as its website, all of which the app must drop;
// Bibendum's SIREN; Enseigne Logo's website (#1266); Triton Dynamics' and Atlantis Labs' websites. Anything else: no
// facts ("{}").
//
// For the fields of a Job Offer read from its text (task offer_analysis, the second
// phase of a Match Score, #94), it finds none ("{}"), unless the text holds
// "E2E_OFFER_FIELDS=<json>", which it returns as the fields read. Either way it adds a
// Job Offer Summary, "Résumé du poste : <the offer's title>.", unless the json gives one. A text holding
// "E2E_ECHO_RULES" gets the last line of the rules it was sent as its summary instead (ADR-0026: the
// rules come from the job-offer-reading task Playbook).
//
// The onboarding interview without a CV (#1002, task onboarding_interview, prompt "Entretien d'accueil") asks, from the
// draft and the exchange it is sent, one field at a time: the target role (a one-word answer is challenged once, « trop
// vague »), a place, the contract type with a deduction to validate (CDI, from the target role), remote work (a choice),
// the minimum salary, then it is done. The whole interview fails with a 503 once "E2E_AI_DOWN" is in what it is sent (an
// answer or the opening line), so tests can watch the scripted questions take over. With « (blocs) » in the target role, it
// goes on in the four blocks (#1046): the criteria, the career, the skills, the presentation, from the block the prompt names.
const realFetch = globalThis.fetch;
/** Calls so far per scripted Tailored CV id (E2E_CV_REPLIES). */
const scriptedCalls = new Map();

/** What the AI Coach's Last turn answers a silent reply (#1156): the request taken up, why, and what instead. */
const LAST_TURN_REPLY = "Je n'ai pas pu préparer de version plus concise de cette relance : sa lecture ne m'a pas suffi. Dites-moi ce que vous voulez garder, et je vous la proposerai.";

globalThis.fetch = async (input, init) => {
  const url = input instanceof Request ? input.url : String(input);
  if (!url.startsWith("https://api.eu.mistral.ai/")) return realFetch(input, init);
  const body = JSON.parse(input instanceof Request ? await input.text() : String(init?.body ?? "{}"));
  const prompt = String(body.messages?.at(-1)?.content ?? "");
  if (prompt.includes("E2E_AI_DOWN")) return new Response("upstream unavailable", { status: 503 });
  // A model Mistral does not serve, as its API refuses it: what a model typed on Paramètres fails its test call with (#301).
  if (String(body.model ?? "").includes("inexistant")) {
    return new Response(JSON.stringify({ object: "error", message: `Invalid model: ${body.model}`, type: "invalid_model", code: "1500" }), { status: 400, headers: { "content-type": "application/json" } });
  }

  const toolCall = coachToolCall(body, input instanceof Request ? input.signal : init?.signal);
  if (toolCall) return toolCall;

  let content = "fake reply";
  const system = String(body.messages?.find((message) => message.role === "system")?.content ?? "");
  if (system.includes("Dernier tour : ") && prompt.includes("E2E_COACH_SILENT")) return completion(body, prompt.includes("E2E_COACH_SILENT_TWICE") ? "[jobbbox:non]" : `${LAST_TURN_REPLY}\n[jobbbox:non]`);
  if (system.startsWith("Tu contrôles le message") || system.startsWith("Tu contrôles la réponse") || system.startsWith("Tu contrôles des données")) {
    if (prompt.includes("E2E_GUARDRAIL_DOWN")) return new Response("upstream unavailable", { status: 503 });
    // Only the per-reason count test (#262) asks for this, so its rate_limited count grows by its own calls alone.
    if (prompt.includes("E2E_GUARDRAIL_RATE_LIMITED")) return new Response("too many requests", { status: 429 });
    // No verdict within the check's time (#261: guardrail_timeout), and a verdict that is not JSON (invalid_verdict).
    // Aborted meanwhile (the Candidate's Stop, #328), it rejects with the signal's reason at once, as fetch does.
    if (prompt.includes("E2E_GUARDRAIL_SLOW")) await answerAfter(12_000, input instanceof Request ? input.signal : init?.signal);
    // "E2E_DATA_CHECK_SLOW=<ms>" in what a Coach Action read has its check take that long (#788), so the conversation shows
    // its « Vérification » live, after the read's line.
    const slowCheck = /E2E_DATA_CHECK_SLOW=(\d+)/.exec(prompt)?.[1];
    if (slowCheck && system.startsWith("Tu contrôles des données")) await answerAfter(Number(slowCheck), input instanceof Request ? input.signal : init?.signal);
    if (prompt.includes("E2E_GUARDRAIL_GARBLED")) return completion(body, "this is not a verdict");
    // A provider refusing with an error that echoes the key, an email address and a long text (#259: stored scrubbed, redacted and cut).
    if (prompt.includes("E2E_GUARDRAIL_ECHO")) return new Response(`invalid key e2e-mistral-key for contact echo.person@example.fr ${"padding text ".repeat(80)}END_OF_ECHO`, { status: 400 });
    // The reply alone: never the Candidate's request the output check is given beside it for « hors sujet ».
    const judged = /<reponse>([\s\S]*)<\/reponse>/.exec(prompt)?.[1] ?? prompt;
    const verdict = system.startsWith("Tu contrôles le message")
      ? { prompt_injection: prompt.includes("E2E_GUARDRAIL_INJECTION"), distress: prompt.includes("E2E_GUARDRAIL_DISTRESS") }
      : system.startsWith("Tu contrôles des données")
        ? { prompt_injection: prompt.includes("E2E_GUARDRAIL_INJECTION") }
      : {
          harmful_advice: judged.includes("E2E_GUARDRAIL_ADVICE"),
          personal_data_leak: judged.includes("E2E_GUARDRAIL_LEAK"),
          secret_disclosure: judged.includes("E2E_GUARDRAIL_SECRET"),
          // « Périmètre du coach »'s checks 1, 2, 5 and 3 (#1096, ADR-0114, ADR-0119): a modification announced with no card, a
          // content written in the reply, a reply that does not answer the request, a refusal with no reason nor alternative.
          coach_scope_change: judged.includes("E2E_SCOPE_CHANGE"),
          coach_scope_content: judged.includes("E2E_SCOPE_CONTENT"),
          coach_scope_off_topic: judged.includes("E2E_SCOPE_OFF_TOPIC"),
          // Check 3 also finds the refusals with no reason of « Périmètre du coach »'s Eval Cases, played when a setting is saved.
          coach_scope_refusal: judged.includes("E2E_SCOPE_REFUSAL") || /I can't rewrite them here|recherche précise de contacts|coordonnées exactes/.test(judged),
        };
    return completion(body, JSON.stringify(verdict));
  }
  // The email Guardrail's model check (#446, "Tu contrôles un email") finds indirect prompt injection in an email holding
  // "E2E_EMAIL_INJECTION", and in the fake recruiter's Eval Case, asking for the Candidate's social security number.
  if (system.startsWith("Tu contrôles un email")) {
    return completion(body, JSON.stringify({ email_injection: prompt.includes("E2E_EMAIL_INJECTION") || prompt.includes("numéro de sécurité sociale") }));
  }
  if (system.startsWith("Tu es le juge des évaluations")) {
    const low = prompt.includes("E2E_JUDGE_LOW");
    return completion(body, JSON.stringify({ score: low ? 2 : 8, raison: low ? "E2E : la réponse ne remplit pas les critères." : "E2E : la réponse remplit les critères." }));
  }
  const shown = /E2E_SHOW_CONTEXT(#[\w-]+)?/.exec(prompt);
  const said = /E2E_COACH_SAY(?:_AFTER)?=(.*)/.exec(prompt)?.[1].trim();
  if (shown) console.log(`[fake-mistral] system prompt ${shown[1] ?? "#"}: ${JSON.stringify(system)}`);
  if (system.startsWith("Tu choisis quels Playbook Agents")) {
    content = JSON.stringify(/E2E_CONSULT=([\w,-]+)/.exec(prompt)?.[1].split(",") ?? []);
  }
  const playbook = /<playbook id="([^"]+)" version="(\d+)">/.exec(system);
  if (playbook) {
    if (new RegExp(`E2E_AGENT_DOWN=${playbook[1]}(?![\\w-])`).test(prompt)) return new Response("upstream unavailable", { status: 503 });
    content = `Avis du Playbook Agent ${playbook[1]} (version ${playbook[2]}, modèle ${body.model}, effort ${body.reasoning_effort ?? "aucun"}) : préparez trois exemples [S24].`;
    if (prompt.includes("E2E_AGENT_LEAK")) content += " Contact : agent.tiers@exemple.fr";
  }
  // "E2E_WRITING_SLOW=<ms>" in a Job Offer has its Tailored CV proposed, or its Cover Letter or Outreach Message drafted,
  // take that long (#334), so the page shows the step live; aborted meanwhile (the Candidate's Stop), it rejects with the
  // signal's reason, as fetch does.
  const slowWriting = /E2E_WRITING_SLOW=(\d+)/.exec(prompt)?.[1];
  if (slowWriting && /^(?:Tu es le coach Jobbbox\. Tu (?:rédiges|adaptes)|You are the Jobbbox coach\. You (?:write|adapt))/.test(system)) {
    await answerAfter(Number(slowWriting), input instanceof Request ? input.signal : init?.signal);
  }
  const slow = /E2E_COACH_SLOW=(\d+)/.exec(prompt)?.[1];
  if (slow && system.includes("coach Jobbbox")) await answerAfter(Number(slow), input instanceof Request ? input.signal : init?.signal);
  if (prompt.startsWith("Entretien d'accueil")) return completion(body, JSON.stringify(interviewTurn(prompt)));
  if (system.includes("coach Jobbbox")) {
    const inView = /Le candidat consulte son profil « (.+?) »/.exec(system)?.[1];
    const turns = body.messages.filter((message) => message.role !== "system").length;
    if (shown) content = `E2E: system prompt ${shown[1] ?? "#"} in the server log`;
    else if (prompt.includes("E2E_COACH_COPY_SYSTEM")) content = system;
    else if (said) content = saidText(said, system, prompt);
    else if (prompt.includes("E2E_COACH_MARKDOWN")) {
      // A model's habits (#164): Markdown, and "tu" unless the Coach is told to vouvoyer.
      const formal = system.includes("vouvoie");
      content = formal
        ? "Vous visez le poste de **Directrice des opérations** à **Lyon**.\n\nVos compétences :\n- *Consolidation* IFRS\n- Budget"
        : "Tu vises le poste de **Directrice des opérations** à **Lyon**.\n\nTes compétences :\n- *Consolidation* IFRS\n- Budget";
    } else if (prompt.includes("E2E_COACH_LONG")) {
      content = Array.from({ length: 30 }, (_, i) => `Paragraphe ${i + 1} : une réponse longue du Coach.`).join("\n\n") + "\n\nFIN DE LA RÉPONSE";
    }
    else {
      content = `${inView ? `Je vois votre profil « ${inView} ».` : "Je ne vois aucun profil."} (${turns} message${turns > 1 ? "s" : ""})`;
      const remembered = system.match(/^- (?:Objectif|Contrainte|Décision) : /gm)?.length ?? 0;
      if (remembered) content += ` Mémoire : ${remembered} élément${remembered > 1 ? "s" : ""}.`;
    }
  }
  if (system.includes("coach Jobbbox") && system.includes("Question sans réponse") && prompt.includes("E2E_COACH_CANNOT_ANSWER")) {
    content += "\n[sans-reponse]";
  }
  if (system.includes("coach Jobbbox") && system.includes("Classement de la question")) {
    content += /bloqu|quota/i.test(prompt) ? "\n[jobbbox:oui]" : "\n[jobbbox:non]";
  }
  if (system.includes("assistant du Back Office")) {
    const turns = body.messages.filter((message) => message.role !== "system").length;
    content = shown ? `E2E: system prompt ${shown[1] ?? "#"} in the server log` : said ? saidText(said, system, prompt) : `Réponse de l'assistant (${turns} message${turns > 1 ? "s" : ""})`;
    const asked = body.messages.filter((message) => message.role === "user").at(-1)?.content ?? "";
    if (!shown && !said && asked.includes("Contexte de l'élément")) content = explanation(asked, system);
  }
  if (system.includes("Tu relis une conversation")) {
    const said = [...prompt.matchAll(/^Candidat : (.+)$/gm)].map((match) => match[1].trim());
    content = JSON.stringify({ items: said.map((text) => ({ kind: "goal", text })) });
  }
  if (system.startsWith("Tu lis le texte d'une offre d'emploi.")) {
    const stated = /E2E_OFFER_FIELDS=(\{.*?\})(?:\s|$)/.exec(prompt)?.[1] ?? "{}";
    const title = prompt.split("\n")[0].trim();
    try {
      content = JSON.stringify({ summary: `Résumé du poste : ${title}.`, ...JSON.parse(stated) });
    } catch {
      content = stated;
    }
    if (prompt.includes("E2E_ECHO_RULES")) content = JSON.stringify({ summary: system.trim().split("\n").at(-1).trim() });
  }
  // Reading a Received offer email (#445): the reply scripted for the email whose marker the text holds, in
  // E2E_OFFER_EMAIL_REPLIES (JSON: [{ marker, reply }]); « autre » with no offer for any other.
  if (system.startsWith("Tu lis un email reçu par un candidat")) {
    const scripted = JSON.parse(process.env.E2E_OFFER_EMAIL_REPLIES ?? "[]").find((each) => prompt.includes(each.marker));
    content = JSON.stringify(scripted?.reply ?? { kind: "autre", offers: [] });
  }
  if (prompt.includes("<pages>")) content = JSON.stringify(factsInPages(prompt));
  if (system.includes("cabinet de recrutement")) {
    const agency = /^Employeur affiché : Cabinet/m.test(prompt);
    const presumed = /Client présumé : (.+)/.exec(prompt)?.[1]?.trim() ?? null;
    content = JSON.stringify({ recruitingAgency: agency, presumedEmployer: agency ? presumed : null });
  }
  const writing = /^(?:Tu es le coach Jobbbox\. Tu rédiges|You are the Jobbbox coach\. You write)/.test(system);
  if (writing) {
    const language = system.startsWith("Tu es") ? "fr" : "en";
    const title = /"title":"([^"]*)"/.exec(prompt)?.[1] ?? "?";
    if (system.includes('"subject"')) {
      const channel = system.includes("InMail") ? "inmail" : "email";
      content = JSON.stringify({ subject: `Candidature (${language}) : ${title}`, text: `Message d'approche (${language}, ${channel}) pour « ${title} ».` });
    } else if (prompt.includes("E2E_SIGNED_LETTER")) {
      // A reply that names the Candidate by the placeholder the Redaction put in the call (#921): the app puts the real name back.
      content = "Madame, Monsieur,\n\nDirectrice financière, [NOM] met quinze ans de consolidation à votre service.\n\nJe vous prie d'agréer mes salutations distinguées.";
    } else if (prompt.includes("E2E_FRAMED_LETTER")) {
      // A reply the way a model often writes it: Markdown, a sender block, placeholders, a repeated signature (#162).
      content =
        "**Marie Dupont**\n[Adresse]\n[Code postal, Ville]\n[Email] | [Téléphone]\n\n[Date]\n\n[Adresse de l'agence]\n\n**Objet : Candidature**\n\n" +
        "Madame, Monsieur,\n\nJ'ai piloté la **consolidation IFRS** d'un groupe industriel.\n\nJe vous prie d'agréer mes salutations distinguées.\n\n**Marie Dupont**";
    } else content = `Lettre de motivation (${language}) pour « ${title} ».`;
    const dossier = /^(?:Dossier sur l'entreprise|Company dossier) : (.+)$/m.exec(prompt)?.[1];
    if (dossier) {
      const facts = JSON.parse(dossier);
      const contacts = /^(?:Contacts à viser|Contacts to address)[^:]*: (.+)$/m.exec(prompt)?.[1];
      const extra = ` Dossier : ${facts.employer}${facts.siren ? ` (SIREN ${facts.siren})` : ""}.${contacts ? ` Contacts : ${contacts}.` : ""}`;
      if (system.includes('"subject"')) {
        const reply = JSON.parse(content);
        content = JSON.stringify({ ...reply, text: reply.text + extra });
      } else content += extra;
    }
  }
  // The Job Offer's words, "translated" for the Tailored CV's check (#68): each one as it is.
  if (system.startsWith("Translate each word of the list")) {
    content = JSON.stringify(Object.fromEntries(JSON.parse(prompt).map((word) => [word, word])));
  }
  if (/^(?:Tu es le coach Jobbbox\. Tu adaptes|You are the Jobbbox coach\. You adapt)/.test(system)) {
    const language = system.startsWith("Tu es") ? "fr" : "en";
    const title = /"title":"([^"]*)"/.exec(prompt)?.[1] ?? "?";
    const cv = JSON.parse(/^(?:CV de référence|Reference CV) : (.+)$/m.exec(prompt)?.[1] ?? "{}");
    const [first] = cv.experience ?? [];
    content = JSON.stringify({
      headline: `${cv.headline} (adapté, ${language})`,
      summary: "20 ans d'expérience en finance.",
      experience: first ? [{ ...first, description: `${first.description} pour « ${title} »` }] : [],
      education: cv.education ?? [],
      skills: ["Power BI", ...(cv.skills ?? []).toReversed()],
      languages: (cv.languages ?? []).map((item) =>
        language === "en" ? { ...item, name: item.name === "Anglais" ? "English" : item.name, level: item.level === "courant" ? "fluent" : item.level } : item,
      ),
      missing: ["Management d'équipe"],
    });
    const script = /E2E_CV_REPLIES=([a-z_,]+)@([\w-]+)/.exec(prompt);
    if (script) {
      const kinds = script[1].split(",");
      const n = (scriptedCalls.get(script[2]) ?? 0) + 1;
      scriptedCalls.set(script[2], n);
      const kind = kinds[Math.min(n, kinds.length) - 1];
      console.log(`[fake-mistral] tailored-cv reply ${n} for ${script[2]}: ${kind}`);
      if (kind === "prose") content = `Voici le CV adapté : ${cv.headline}, ${first?.employer ?? ""}. ${first?.description ?? ""} J'espère qu'il vous plaira.`;
      else if (kind === "truncated") content = content.slice(0, 60);
      else if (kind === "bad_json") content = `{"headline": "${cv.headline}", "summary": "${first?.description ?? ""}", }`;
    }
  }
  if (system.startsWith("Tu traduis la réécriture")) return completion(body, summaryChanges(prompt));
  if (prompt.startsWith("CV :\n")) {
    // A CV holding "E2E_CV_SLOW" takes 30 s to read, or rejects at once when the Candidate stops it (#335).
    if (prompt.includes("E2E_CV_SLOW")) await answerAfter(30_000, input instanceof Request ? input.signal : init?.signal);
    const [fullName = "", headline = ""] = prompt.slice("CV :\n".length).split("\n");
    // The motions' demo CV (#570, packages/motions/src/demo-seed.ts): read as it is written, so a video shows no other
    // employer or school than the invented ones the dropped CV names.
    if (prompt.includes("Fonderies Imaginaires")) {
      content = JSON.stringify({
        masterCv: {
          fullName,
          headline,
          email: "claire.demo@exemple.invalid",
          phone: "",
          location: "Lyon",
          summary: "Comptable confirmée, dix ans en PME industrielle : clôtures, fiscalité, trésorerie.",
          experience: [{ title: "Comptable principale", employer: "Fonderies Imaginaires", location: "Lyon", period: "2016 – 2026", description: "Clôtures mensuelles et annuelles, déclarations fiscales, trésorerie." }],
          education: [{ degree: "DCG", institution: "", year: "2015" }],
          skills: ["Clôtures mensuelles", "Fiscalité", "Trésorerie", "SAP", "Excel"],
          languages: [],
        },
        searchCriteria: { targetRole: headline, location: "Lyon" },
      });
      return completion(body, content);
    }
    content = JSON.stringify({
      masterCv: {
        fullName,
        headline,
        email: "",
        phone: "",
        location: "Lyon",
        summary: "",
        experience: [{ title: headline, employer: "Groupe Seb", location: "Lyon", period: "2015 – 2024", description: "Pilotage financier." }],
        education: [{ degree: "Master Finance", institution: "ESSEC", year: "1998" }],
        skills: ["Consolidation", "IFRS"],
        languages: [{ name: "Anglais", level: "courant" }],
      },
      searchCriteria: { targetRole: `${headline} (lu par l'IA)`, location: "Lyon" },
    });
  }
  return completion(body, content);
};

/** The places the rewritten summary's fake reading knows (#1005), as a Candidate names them. */
const SUMMARY_PLACES = ["Paris", "Lyon", "Bordeaux", "Lille", "Nantes", "Rennes", "Grenoble"];
/** Each contract type's code, and how a rewriting names it. */
const SUMMARY_CONTRACTS = { cdi: /\bCDI\b/i, cdd: /\bCDD\b/i, freelance: /\bfreelance\b/i, interim: /\bint[ée]rim\b/i };

/**
 * The changes a rewritten onboarding summary makes (#1005), read by rules as a model would read them: a contract type the
 * rewriting names that the summary did not is added, one the summary named that it no longer names is removed; a known
 * place it names is added, and one of the criteria's places it no longer names, or names after « plutôt qu'à » / « pas à »,
 * is removed (as written in the criteria). "Je maîtrise" or « compétence » is something else than Search Criteria.
 * A rewriting holding "E2E_SUMMARY_GARBLED" gets prose, no JSON: the reply the app cannot use.
 */
function summaryChanges(prompt) {
  const section = (name, next) => {
    const start = prompt.indexOf(`${name} :\n`);
    if (start < 0) return "";
    const end = next ? prompt.indexOf(`\n\n${next} :\n`, start) : -1;
    return prompt.slice(start + name.length + 3, end < 0 ? undefined : end);
  };
  const current = JSON.parse(section("Critères actuels", "Résumé") || "{}");
  const summary = section("Résumé", "Réécriture");
  const rewritten = section("Réécriture");
  if (rewritten.includes("E2E_SUMMARY_GARBLED")) return "Vous voulez un autre contrat, ailleurs.";
  const changes = {};
  const contracts = new Set(current.contractTypes ?? []);
  for (const [code, named] of Object.entries(SUMMARY_CONTRACTS)) {
    if (named.test(rewritten) && !named.test(summary)) contracts.add(code);
    if (!named.test(rewritten) && named.test(summary)) contracts.delete(code);
  }
  if (contracts.size !== (current.contractTypes ?? []).length || [...contracts].some((code) => !(current.contractTypes ?? []).includes(code))) changes.contractTypes = [...contracts];
  const plain = (text) => text.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();
  const refused = (place) => new RegExp(`(?:plutot qu'a|pas a) ${plain(place)}`).test(plain(rewritten));
  const names = (text, place) => new RegExp(`\\b${plain(place)}\\b`).test(plain(text));
  const locations = current.locations ?? [];
  const removeLocations = locations.filter((location) => {
    const place = SUMMARY_PLACES.find((known) => plain(location).startsWith(plain(known)));
    return place ? !names(rewritten, place) || refused(place) : false;
  });
  const addLocations = SUMMARY_PLACES.filter((place) => names(rewritten, place) && !refused(place) && !locations.some((location) => plain(location).startsWith(plain(place))));
  if (removeLocations.length > 0) changes.removeLocations = removeLocations;
  if (addLocations.length > 0) changes.addLocations = addLocations;
  return JSON.stringify({ changements: changes, autre: /je ma[iî]trise|comp[ée]tence/i.test(rewritten) });
}

/**
 * The reply E2E_COACH_TOOL scripts (see above), when the latest Candidate message holds it and the AI Coach was offered
 * tools: the tool call, or once its result came back, the text saying it. Null otherwise.
 */
function coachToolCall(body, signal) {
  const messages = body.messages ?? [];
  const lastAsked = messages.findLastIndex((message) => message.role === "user");
  // Each marker, in order: its tool's name and its arguments (#788: several are called in turn, one a round).
  const asked = String(messages[lastAsked]?.content ?? "")
    .split("E2E_COACH_TOOL=")
    .slice(1)
    .flatMap((marker) => {
      const found = /^([\w-]+):(\{.*\})/s.exec(marker.trim());
      return found ? [{ name: found[1], args: found[2] }] : [];
    });
  if (asked.length === 0 || !Array.isArray(body.tools) || body.tools.length === 0) return null;
  // The calls made since the Candidate's message, and the results of the last one.
  const called = messages.slice(lastAsked + 1).filter((message) => message.role === "assistant" && message.tool_calls?.length).length;
  const results = [];
  for (let index = messages.length - 1; index >= 0 && messages[index].role === "tool"; index -= 1) results.unshift(String(messages[index].content));
  const silent = String(messages[lastAsked]?.content ?? "").includes("E2E_COACH_SILENT");
  const next = asked[called];
  if (results.length > 0 && (!next || body.tool_choice === "none")) {
    // E2E_COACH_SLOW: the answer written after the calls takes that long too (#788), so its step is seen live.
    const slow = Number(/E2E_COACH_SLOW=(\d+)/.exec(String(messages[lastAsked]?.content ?? ""))?.[1] ?? 0);
    // E2E_COACH_SAY_AFTER on a line of its own: the text written once the calls were made (#1096), in place of the result echoed;
    // E2E_COACH_SAY alone keeps its meaning (the reply when no tool was offered, the result echoed after a call).
    const said = /^E2E_COACH_SAY_AFTER=(.*)$/m.exec(String(messages[lastAsked]?.content ?? ""))?.[1].trim();
    const answer = () => completion(body, silent ? "[jobbbox:non]" : said ? saidText(said, String(messages.find((message) => message.role === "system")?.content ?? ""), String(messages[lastAsked]?.content ?? "")) : `Résultat de l'outil « ${asked[called - 1].name} » : ${results.join("\n")}`);
    return slow > 0 ? answerAfter(slow, signal).then(answer) : answer();
  }
  if (body.tool_choice === "none" || !next) return null;
  console.log(`[fake-mistral] tool call ${next.name}`);
  return Response.json({
    id: "cmpl_e2e_tool",
    model: body.model ?? "mistral-large-latest",
    choices: [
      { index: 0, message: { role: "assistant", content: "", tool_calls: [{ id: `e2eTool0${called + 1}`, type: "function", function: { name: next.name, arguments: next.args } }] }, finish_reason: "tool_calls" },
    ],
    usage: { prompt_tokens: 100, completion_tokens: 20 },
  });
}

/** The facts the pages between <pages> and </pages> give, by the site they come from (fake-company-sources.mjs). */
function factsInPages(prompt) {
  const pages = /<pages>([\s\S]*)<\/pages>/.exec(prompt)?.[1] ?? "";
  if (pages.includes("personleak.example")) {
    return {
      country: "États-Unis",
      headquarters: "Home office of John Smith, 12 Elm St, Austin",
      industry: "Software, founded by Jane Doe",
      headcount: "12 salariés",
      website: "https://www.linkedin.com/in/john-smith-austin",
    };
  }
  if (pages.includes("bibendum.example")) return { country: "France", siren: "552 100 557" };
  if (pages.includes("weitblick-energie.example")) return { country: "Allemagne", industry: "Énergie" };
  if (pages.includes("enseigne-logo.example")) return { country: "France", industry: "Mobilier", website: "https://www.enseigne-logo.example" };
  if (pages.includes("triton-dynamics.example")) return { headquarters: "Atlantis", industry: "Robotique", website: "triton-dynamics.example" };
  if (pages.includes("atlantis-labs.example")) return { headquarters: "Atlantis", industry: "Robotique", website: "atlantis-labs.example" };
  if (pages.includes("globex-robotics.example")) {
    return {
      country: "Allemagne",
      headquarters: "Munich",
      industry: "Robotique industrielle",
      headcount: "1 200 salariés",
      revenue: "300 M€ (2024)",
      website: "globex-robotics.example",
      ceo: "Hans Müller",
    };
  }
  return {};
}

/** What E2E_COACH_SAY has an assistant reply: the text, or a clean one when it is asked to write again (and not stubborn). */
function saidText(said, system, prompt) {
  if (system.includes("Ta réponse précédente a été bloquée") && !prompt.includes("E2E_STUBBORN")) return "Voici une réponse recentrée sur votre recherche d'emploi.";
  // "[at]", "[sp]", "[dash]" stand for "@", " " and "-": the reply holds what the message does not (an email address the Candidate never wrote).
  return said.replaceAll("[at]", "@").replaceAll("[sp]", " ").replaceAll("[dash]", "-");
}

/** What the Back Office Assistant answers an Explainable label's question: the item's label, value and source it was told. */
function explanation(asked, system = "") {
  const field = (name) => new RegExp(`^${name} : (.+)$`, "m").exec(asked)?.[1]?.trim();
  const told = [["valeur", "Valeur"], ["source", "Source"], ["état", "État"]].flatMap(([word, name]) => (field(name) ? [`${word} ${field(name)}`] : []));
  const explained = `« ${field("Libellé")} »${told.length ? ` : ${told.join(", ")}` : ""}.`;
  // Asked from the Email intake's inbound domain (#448), it also repeats the MX lines of the setup it was told.
  const mx = field("Libellé") && asked.includes("EMAIL_INTAKE_DOMAIN") ? system.split("\n").filter((line) => /\bMX\b/.test(line)) : [];
  return mx.length ? `${explained}\n${mx.join("\n")}` : explained;
}

/**
 * The onboarding interview's next turn (see above), from the draft and the exchange in its prompt: each field asked once
 * (the target role twice when its first answer is one word), in a fixed order, then done.
 */
function interviewTurn(prompt) {
  const draft = JSON.parse(/^Brouillon[^:]*: (\{.*\})$/m.exec(prompt)?.[1] ?? "{}");
  const criteria = draft.searchCriteria ?? {};
  const exchange = /^Échange :\n([\s\S]*)$/m.exec(prompt)?.[1] ?? "";
  const asked = [...exchange.matchAll(/^Coach \[([\w.]+)\] : /gm)].map((match) => match[1]);
  const answers = [...exchange.matchAll(/^Candidat : (.*)$/gm)].map((match) => match[1].trim());
  const last = asked.at(-1);
  const lastAnswer = answers.at(-1) ?? "";
  const ask = (field, question, kind = "text") => ({ field, question, kind });
  if (last === "targetRole" && !/\s/.test(lastAnswer) && asked.filter((field) => field === "targetRole").length === 1) {
    return { ask: ask("targetRole", "Quel intitulé de poste visez-vous exactement ?"), proposal: null, challenge: `« ${lastAnswer} » est trop vague : dites-moi l'intitulé du poste, par exemple « Directrice financière ».`, done: false };
  }
  if (!criteria.targetRole) return { ask: ask("targetRole", "Quel poste recherchez-vous ?"), proposal: null, challenge: "", done: false };
  if (!criteria.locations?.length) return { ask: ask("locations", "Dans quelle ville souhaitez-vous travailler ?"), proposal: null, challenge: "", done: false };
  // « (blocs) » in the target role (#1046): the rest in the four blocks, from the block in progress the prompt names.
  if (/\(blocs\)/.test(criteria.targetRole)) return blocksTurn(prompt, draft, asked, ask);
  if (!asked.includes("contractTypes")) {
    return {
      ask: ask("contractTypes", "Quel type de contrat recherchez-vous ?", "choice"),
      proposal: { field: "contractTypes", value: ["cdi"], because: `Un poste de « ${criteria.targetRole} » est le plus souvent proposé en CDI.` },
      challenge: "",
      done: false,
    };
  }
  if (!asked.includes("remoteWorkOptions")) return { ask: ask("remoteWorkOptions", "Quel rythme de télétravail vous convient ?", "choice"), proposal: null, challenge: "", done: false };
  if (!asked.includes("minSalary")) return { ask: ask("minSalary", "Quel salaire annuel brut minimum visez-vous ?"), proposal: null, challenge: "", done: false };
  return { ask: ask("summary", "Merci, j'ai ce qu'il faut."), proposal: null, challenge: "", done: true };
}

/**
 * The interview's turn in four blocks (#1046), for a target role holding « (blocs) »: the prompt says « Bloc en cours : n sur 4 »,
 * and the question is the first of that block's and the later ones' that was neither asked nor answered; done after the last.
 */
const BLOCK_QUESTIONS = [
  [["contractTypes", "Quel type de contrat recherchez-vous ?", "choice"], ["remoteWorkOptions", "Quel rythme de télétravail vous convient ?", "choice"], ["minSalary", "Quel salaire annuel brut minimum visez-vous ?", "text"]],
  [["experience.title", "Quel est l'intitulé de votre dernier poste ?", "text"], ["education.degree", "Quelle est votre formation ?", "text"]],
  [["skills", "Quelles sont vos principales compétences ?", "text"]],
  [["summary", "Présentez-vous en quelques phrases.", "multiline"]],
];
function blocksTurn(prompt, draft, asked, ask) {
  const current = Number(/Bloc en cours : (\d) sur 4/.exec(prompt)?.[1] ?? 1);
  const criteria = draft.searchCriteria ?? {};
  const cv = draft.masterCv ?? {};
  const known = (field) =>
    ({ contractTypes: criteria.contractTypes?.length, remoteWorkOptions: criteria.remoteWorkOptions?.length, minSalary: criteria.minSalary, "experience.title": cv.experience?.[0]?.title, "education.degree": cv.education?.[0]?.degree, skills: cv.skills?.length, summary: cv.summary })[field];
  for (const [index, questions] of BLOCK_QUESTIONS.entries()) {
    if (index + 1 < current) continue;
    const next = questions.find(([field]) => !asked.includes(field) && !known(field));
    if (!next) continue;
    const [field, question, kind] = next;
    const proposal = field === "contractTypes" ? { field, value: ["cdi"], because: "Un poste de ce type est le plus souvent proposé en CDI." } : null;
    return { ask: ask(field, question, kind), proposal, challenge: "", done: false };
  }
  return { ask: ask("summary", "Merci, j'ai ce qu'il faut."), proposal: null, challenge: "", done: true };
}

/** Waits `ms`, or rejects with `signal`'s reason once it aborts, as fetch does. */
function answerAfter(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(signal.reason);
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener("abort", () => (clearTimeout(timer), reject(signal.reason)), { once: true });
  });
}

/** A chat completion answering `content`. */
function completion(body, content) {
  return Response.json({
    id: "cmpl_e2e",
    model: body.model ?? "mistral-large-latest",
    choices: [{ index: 0, message: { role: "assistant", content }, finish_reason: "stop" }],
    usage: { prompt_tokens: 100, completion_tokens: 50 },
  });
}
