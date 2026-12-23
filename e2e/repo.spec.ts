import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { expect, test } from "@playwright/test";
import config from "../playwright.config";

const read = (file: string) => readFileSync(file, "utf8");

test.describe("monorepo tooling", () => {
  test("is an npm-workspaces monorepo with web, extension and shared packages", () => {
    const root = JSON.parse(read("package.json"));
    expect(root.workspaces).toEqual(expect.arrayContaining(["apps/*", "packages/*"]));
    const names = ["apps/web", "apps/extension", "packages/shared"].map((dir) => JSON.parse(read(`${dir}/package.json`)).name);
    expect(names).toEqual(["@jobhub/web", "@jobhub/extension", "@jobhub/shared"]);
    for (const app of ["apps/web", "apps/extension"]) {
      expect(JSON.parse(read(`${app}/package.json`)).dependencies).toHaveProperty("@jobhub/shared");
    }
  });

  test("CI runs lint, typecheck, tests and the e2e suite", () => {
    const ci = read(".github/workflows/ci.yml");
    for (const step of ["npm run lint", "npm run typecheck", "npm test", "npm run build", "npm run test:e2e"]) {
      expect(ci).toContain(`run: ${step}`);
    }
    expect(ci).toMatch(/pull_request/);
  });

  // Issue #559 (ADR-0063): one Version. CI fails when apps/web or apps/worker says another than the root package.json.
  test("CI checks the one Version, and the check fails when an app's package.json differs from the root's", () => {
    expect(read(".github/workflows/ci.yml")).toContain("run: npm run check:versions");
    const checkIn = (dir: string) => spawnSync("npm", ["run", "--silent", "check:versions", "--", dir], { encoding: "utf8" });
    expect(checkIn(".").status).toBe(0);

    const dir = mkdtempSync(path.join(os.tmpdir(), "e2e-versions-"));
    try {
      const write = (file: string, version: string) => {
        mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
        writeFileSync(path.join(dir, file), JSON.stringify({ version }));
      };
      write("package.json", "0.2.0");
      write("apps/web/package.json", "0.2.0");
      write("apps/worker/package.json", "0.1.0");
      const result = checkIn(dir);
      expect(result.status).toBe(1);
      expect(result.stderr).toContain("apps/worker/package.json is at 0.1.0, not the root package.json's 0.2.0");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  // Issue #133 (ADR-0018): complex widgets sit on unstyled Radix primitives, styled with our tokens.
  test("complex widgets use unstyled Radix primitives, with no Tailwind or shadcn (ADR-0018)", () => {
    const adr = read("docs/adr/0018-radix-primitives-for-complex-widgets-only.md");
    expect(adr).toMatch(/unstyled Radix/i);
    expect(adr).toMatch(/Tailwind/);
    expect(adr).toMatch(/shadcn/);
    expect(adr).toMatch(/ADR-0009/);

    const web = JSON.parse(read("apps/web/package.json"));
    const deps = { ...web.dependencies, ...web.devDependencies };
    expect(deps).toHaveProperty(["@radix-ui/react-dropdown-menu"]);
    // The sidebar's drawer below 64rem (#134) is a Radix dialog.
    expect(deps).toHaveProperty(["@radix-ui/react-dialog"]);
    expect(Object.keys(deps).filter((n) => /tailwind|shadcn/i.test(n))).toEqual([]);

    // The Profile switcher now sits in the sidebar layout (#134), which replaced the workspace header.
    expect(read("apps/web/src/components/SidebarLayout.tsx")).not.toContain("<details");
    // Its drawer lives in the shell the Candidate's and the Back Office's sidebars share (#204), and that
    // drawer is the design system's Drawer (#462), a Radix dialog.
    expect(read("apps/web/src/components/SidebarShell.tsx")).toContain('from "@/design/Drawer"');
    expect(read("apps/web/src/design/Drawer.tsx")).toContain("@radix-ui/react-dialog");
  });

  test("lint rejects a hard-coded user-facing string in the web app", () => {
    const dir = mkdtempSync(path.join("apps/web/src", "e2e-lint-"));
    try {
      const file = path.join(dir, "Hardcoded.tsx");
      writeFileSync(file, "export function Hardcoded() {\n  return <p>Bonjour tout le monde</p>;\n}\n");
      const result = spawnSync("npx", ["eslint", file], { encoding: "utf8" });
      expect(result.status).not.toBe(0);
      expect(result.stdout).toContain("i18next/no-literal-string");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("lint rejects a hard-coded user-facing string in the extension", () => {
    const dir = mkdtempSync(path.join("apps/extension/entrypoints", "e2e-lint-"));
    try {
      const file = path.join(dir, "Hardcoded.tsx");
      writeFileSync(file, "export function Hardcoded() {\n  return <p>Bonjour</p>;\n}\n");
      const result = spawnSync("npx", ["eslint", file], { encoding: "utf8" });
      expect(result.status).not.toBe(0);
      expect(result.stdout).toContain("i18next/no-literal-string");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  // Next.js runs one `next dev` per app directory and refuses a second ("Another next dev
  // server is already running"), so the specs that start it must never run at the same time:
  // all in one project, one spec at a time. Two projects run in parallel with each other (#71).
  test("the e2e specs that start `npm run dev` share one serial project", () => {
    const startsNextDev = readdirSync("e2e")
      .filter((file) => file.endsWith(".spec.ts"))
      .filter((file) => /\[\s*(?:"npm",\s*)?"run",\s*"dev"\s*\]/.test(read(path.join("e2e", file))));
    expect(startsNextDev.length).toBeGreaterThan(1);

    const projects = (config.projects ?? []).filter((project) =>
      startsNextDev.some((file) => (project.testMatch as RegExp).test(file)),
    );
    expect(projects.map((project) => project.name)).toHaveLength(1);
    for (const file of startsNextDev) expect(file).toMatch(projects[0].testMatch as RegExp);
    expect(projects[0].workers).toBe(1);
  });

  // `npm run build -w @jobhub/help` reads every Markdown file of packages/help and rewrites its generated modules. The
  // specs that run it also change those files for a while (the Legal Text fixtures of #546, a Help Article hidden by
  // #347's), so one spec's build fails on the other's files if they overlap: all in one project, one spec at a time.
  test("the e2e specs that rebuild @jobhub/help share one serial project", () => {
    const rebuildsHelp = readdirSync("e2e")
      .filter((file) => file.endsWith(".spec.ts"))
      .filter((file) => /"run",\s*"build",\s*"-w",\s*"@jobhub\/help"/.test(read(path.join("e2e", file))));
    expect(rebuildsHelp.length).toBeGreaterThan(1);

    const projects = (config.projects ?? []).filter((project) =>
      rebuildsHelp.some((file) => (project.testMatch as RegExp).test(file)),
    );
    expect(projects.map((project) => project.name)).toHaveLength(1);
    for (const file of rebuildsHelp) expect(file).toMatch(projects[0].testMatch as RegExp);
    expect(projects[0].workers).toBe(1);
  });

  // Each project lists its specs by name (playwright.config.ts), so a new spec no project names never runs, locally or in
  // CI, and nothing says so: e2e/offer-box-source-link.spec.ts was written for #1295 and ran nowhere.
  test("every e2e spec is run by a Playwright project", () => {
    const specsIn = (dir: string): string[] =>
      readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
        const file = path.join(dir, entry.name);
        if (entry.isDirectory()) return ["support", "public", "__screenshots__"].includes(entry.name) ? [] : specsIn(file);
        return /\.(spec|setup|teardown)\.ts$/.test(entry.name) ? [file] : [];
      });
    const patterns = (value: unknown) => (Array.isArray(value) ? value : value ? [value] : []) as RegExp[];
    const runs = (project: NonNullable<typeof config.projects>[number], file: string) =>
      patterns(project.testMatch).some((pattern) => pattern.test(file)) && !patterns(project.testIgnore).some((pattern) => pattern.test(file));
    const specs = specsIn(path.resolve("e2e"));
    expect(specs.map((file) => path.basename(file))).toContain("offer-box-source-link.spec.ts");

    // Known, and to be registered: once one is, it leaves this list (the last expectation fails until it does).
    const notYetRegistered: string[] = [];
    const unrun = specs.filter((file) => !(config.projects ?? []).some((project) => runs(project, file))).map((file) => path.relative("e2e", file));
    expect(unrun.filter((file) => !notYetRegistered.includes(file))).toEqual([]);
    expect(unrun).toEqual(notYetRegistered);
  });

  // Issue #560 (ADR-0063): Production runs only a Version the product owner Promoted; no agent may Promote.
  test("Production deploys only a tag on prod, and the repo's hook refuses the Promotion to an agent", () => {
    expect(read(".github/workflows/deploy.yml")).toContain("node scripts/deploy/check-production-ref.mjs");
    const deployFrom = (ref: string) =>
      spawnSync("node", ["scripts/deploy/check-production-ref.mjs"], { encoding: "utf8", env: { ...process.env, GITHUB_REF: ref, PROD_COMPARE: "identical" } });
    const fromMain = deployFrom("refs/heads/main");
    expect(fromMain.status).toBe(1);
    expect(fromMain.stdout).toContain("::error::Production deploys only a Version's tag vX.Y.Z");
    const version = JSON.parse(read("package.json")).version;
    expect(deployFrom(`refs/tags/v${version}`).status).toBe(0);

    expect(JSON.stringify(JSON.parse(read(".claude/settings.json")).hooks.PreToolUse)).toContain("scripts/hooks/no-promotion.mjs");
    const hook = (command: string) =>
      spawnSync("node", ["scripts/hooks/no-promotion.mjs"], { input: JSON.stringify({ tool_name: "Bash", tool_input: { command } }), encoding: "utf8" }).stdout;
    for (const command of ["npx tsx scripts/promote.ts", "git push origin HEAD:prod", `git push origin v${version}`, "gh workflow run deploy.yml -f target=production -f confirm=jobbbox.ai"])
      expect(JSON.parse(hook(command)).hookSpecificOutput.permissionDecision, command).toBe("deny");
    expect(hook("git push -u origin issue-560-promotion-prod")).toBe("");

    expect(read("docs/ops/promotion.md")).toMatch(/^# Promouvoir une Version/);
    expect(read("docs/ops/hosting.md")).toContain("docs/ops/promotion.md");
  });

  // Issue #561 (ADR-0063): the GitHub Release of a Version is published once its tag exists; a published note never changes.
  test("publier-releases publishes each tag's Release, and fails when a tagged Version's Release Note changed", () => {
    const workflow = read(".github/workflows/publier-releases.yml");
    for (const trigger of ['tags: ["v*"]', "packages/help/releases/fr/*.md", "packages/help/releases/en/*.md"]) expect(workflow).toContain(trigger);
    expect(workflow).toContain("run: npx tsx scripts/publish-releases.ts --dry-run");
    expect(workflow).toContain("run: npx tsx scripts/publish-releases.ts $DRY_RUN");
    expect(workflow).toContain("fetch-depth: 0");

    const repo = mkdtempSync(path.join(os.tmpdir(), "publier-releases-"));
    try {
      const git = (...args: string[]) => spawnSync("git", args, { cwd: repo, encoding: "utf8" });
      git("init", "-q", "-b", "main");
      for (const [key, value] of [["user.email", "e2e@example.com"], ["user.name", "e2e"], ["commit.gpgSign", "false"], ["tag.gpgSign", "false"]]) git("config", key, value);
      mkdirSync(path.join(repo, "packages/help/releases/fr"), { recursive: true });
      writeFileSync(path.join(repo, "packages/help/releases/fr/1.0.0.md"), "---\ntitle: Une\n---\nTexte\n");
      git("add", "-A");
      git("commit", "-q", "-m", "1.0.0");
      git("tag", "-a", "v1.0.0", "-m", "Version 1.0.0");
      writeFileSync(path.join(repo, "packages/help/releases/fr/1.0.0.md"), "---\ntitle: Une\n---\nTexte retouché\n");
      git("commit", "-q", "-am", "edit a published note");
      const run = spawnSync(path.resolve("node_modules/.bin/tsx"), [path.resolve("scripts/publish-releases.ts"), "--dry-run"], {
        cwd: repo,
        encoding: "utf8",
        env: { ...process.env, GITHUB_REPOSITORY: "fnconsult/jobhub" },
      });
      expect(run.status).toBe(1);
      expect(run.stdout).toContain("::error::packages/help/releases/fr/1.0.0.md a été modifiée après la Promotion de v1.0.0");
    } finally {
      rmSync(repo, { recursive: true, force: true });
    }
  });

  test("EU hosting target is documented (ADR-0007)", () => {
    const adr = read("docs/adr/0007-eu-hosting-provider-agnostic-ai.md");
    expect(adr).toMatch(/\bEU\b/);
    const hosting = read("docs/ops/hosting.md");
    expect(hosting).toContain("ADR-0007");
    expect(hosting).toMatch(/eu-west-3|eu-central-1|fr-par/);
    expect(hosting).not.toMatch(/\b(us|ap|sa)-(east|west|south|north|central|northeast|southeast)-\d\b/);
    expect(read("README.md")).toMatch(/hosting\.md|ADR-0007/);
  });
});

// Issue #121: the identity routing rule is a decision on record.
test.describe("ADR-0007 amendment: identity routing (issue #121)", () => {
  test("is committed, with the consent, the Mistral route, the declared identity and the safety net", () => {
    const adr = read(readdirSync("docs/adr").filter((f) => f.startsWith("0007")).map((f) => `docs/adr/${f}`)[0]!);
    const section = /## Amendment: [^\n]*(identity|EU AI consent)[^\n]*\n([\s\S]*?)(?=\n## |$)/i.exec(adr);
    expect(section, "an amendment about identity routing").not.toBeNull();
    const text = section![2]!;
    expect(text).toMatch(/EU AI consent/);
    expect(text).toMatch(/Mistral/);
    expect(text).toMatch(/containsIdentity/);
    expect(text).toMatch(/phone/i);
    expect(text).toMatch(/email/i);
    expect(text).toMatch(/log/i);
  });
});

// Issue #236: Sectors, Subsectors and Domains are Search Criteria, named in the glossary and on record in ADR-0025.
test.describe("Search Criteria's Sectors, Subsectors and Domains are documented (issue #236)", () => {
  const entry = (glossary: string, term: string) => new RegExp(`^\\*\\*${term}\\*\\*:\\n([^\\n]+)`, "m").exec(glossary)?.[1];

  test("the glossary defines them and the Reference data, and Search Criteria lists them", () => {
    const glossary = read("CONTEXT.md");
    expect(entry(glossary, "Search Criteria"), "the Search Criteria entry").toMatch(/Sectors, Subsectors and Domains/);
    expect(entry(glossary, "Sector"), "a Sector entry").toMatch(/NAF rév\. 2/);
    expect(entry(glossary, "Subsector"), "a Subsector entry").toMatch(/division/);
    expect(entry(glossary, "Domain"), "a Domain entry").toMatch(/ROME 4\.0 professional domain/);
    const reference = entry(glossary, "Reference data");
    expect(reference, "a Reference data entry").toMatch(/INSEE/);
    expect(reference).toMatch(/France Travail/);
    expect(reference).toMatch(/monthly/);
  });

  test("ADR-0025 has an addendum for them", () => {
    const adr = read("docs/adr/0025-search-criteria-take-several-values-one-is-enough.md");
    const addendum = /^Addendum \(#236\): (.+)$/m.exec(adr)?.[1];
    expect(addendum, "an addendum (#236)").toBeDefined();
    for (const term of ["Sectors", "Subsectors", "Domains", "NAF rév. 2", "ROME 4.0", "secteurActivite", "domaine", "Match Score", "ADR-0007"]) {
      expect(addendum).toContain(term);
    }
  });
});

// Issue #375: the Signalement icon in the Sidebar is an icon alone, an exception to ADR-0009's floor on record.
test.describe("ADR-0009 amendment: the Signalement icon (issue #375)", () => {
  test("is committed, named and tooltipped « Signalement », and never the only way in", () => {
    const adr = read("docs/adr/0009-accessibility-floor-for-senior-audience.md");
    const section = /## Amendment: [^\n]*Signalement[^\n]*\n([\s\S]*?)(?=\n## |$)/.exec(adr);
    expect(section, "an amendment about the Signalement icon").not.toBeNull();
    const text = section![1]!;
    expect(text).toMatch(/#375/);
    expect(text).toMatch(/icon alone/);
    expect(text).toMatch(/Mon compte/);
    expect(text).toMatch(/aria-label/);
    expect(text).toMatch(/tooltip/);
    expect(text).toContain("« Signalement »");
    expect(text).toMatch(/44 ?px/);
    expect(text).toMatch(/never the only way in/);
    expect(text).toContain("« Signaler un problème »");
    expect(text).toContain("« Proposer une idée »");
    expect(text).toMatch(/#345/);
    expect(text).toMatch(/Every other function still needs a visible label/);
  });
});

// Issue #512: the Order page's terms are in the glossary, and the Withdrawal entry says what the Immediate Performance
// Request changes: a Plan refunded at the prorata, a Coaching Session no longer withdrawable once held.
test.describe("The Order page's terms are in the glossary (issue #512)", () => {
  const entry = (glossary: string, term: string) => new RegExp(`^\\*\\*${term}\\*\\*:\\n([^\\n]+)`, "m").exec(glossary)?.[1];

  test("Order, Immediate Performance Request and Order Confirmation have entries", () => {
    const glossary = read("CONTEXT.md");
    expect(entry(glossary, "Order"), "an Order entry").toMatch(/before Stripe Checkout/);
    expect(entry(glossary, "Immediate Performance Request"), "an Immediate Performance Request entry").toMatch(/L221-25/);
    expect(entry(glossary, "Order Confirmation"), "an Order Confirmation entry").toMatch(/once per paid Checkout Session/);
  });

  test("the Withdrawal entry refunds the prorata and keeps a held Coaching Session bought without the request withdrawable", () => {
    const withdrawal = entry(read("CONTEXT.md"), "Withdrawal");
    expect(withdrawal, "the Withdrawal entry").toMatch(/prorata/);
    expect(withdrawal).toMatch(/L221-28 1°/);
    expect(withdrawal).not.toMatch(/not held yet/);
    expect(withdrawal).not.toMatch(/refunds everything paid for it in full/);
  });
});

// Issue #1218: the code, the privacy register and the Data export cited ADR-0122 while it was only a draft in a comment
// of #1216. A decision cited anywhere in the repository is one on record.
test.describe("Every ADR cited is committed", () => {
  test("each ADR-NNNN named in a tracked file has its file in docs/adr", () => {
    const committed = new Set(readdirSync("docs/adr").map((file) => /^(\d{4})-/.exec(file)?.[1]).filter(Boolean));
    const files = spawnSync("git", ["ls-files", "-z"], { encoding: "utf8" }).stdout.split("\0");
    const missing = new Map<string, string[]>();
    for (const file of files.filter((name) => /\.(ts|tsx|js|mjs|cjs|md|json|ya?ml|sql|css|sh)$/.test(name))) {
      for (const [, number] of read(file).matchAll(/\bADR-(\d{4})\b/g)) {
        if (!committed.has(number!)) missing.set(number!, [...(missing.get(number!) ?? []), file]);
      }
    }
    expect(Object.fromEntries(missing), "ADRs cited but not in docs/adr").toEqual({});
  });
});

// Issue #1218 (ADR-0122): the Company Dossier is the company's, shared by every Candidate; a Target Company's opens
// without any Application.
test.describe("The shared Company Dossier is documented (issue #1218)", () => {
  const entry = (glossary: string, term: string) => new RegExp(`^\\*\\*${term}\\*\\*:\\n([^\\n]+)`, "m").exec(glossary)?.[1];

  test("the glossary's Company Dossier is kept by company, shared, fresh for 90 days, built once at a time", () => {
    const dossier = entry(read("CONTEXT.md"), "Company Dossier");
    expect(dossier, "the Company Dossier entry").toMatch(/ADR-0122/);
    expect(dossier).toMatch(/shared by every Candidate/);
    expect(dossier).toContain("`siren:<SIREN>`");
    expect(dossier).toContain("`name:<nameKey>`");
    expect(dossier).toMatch(/merged into/);
    expect(dossier).toMatch(/90 days/);
    expect(dossier).toContain("« Mettre à jour le dossier »");
    expect(dossier).toContain("« Recherche en cours »");
    expect(dossier).not.toMatch(/Built only for a confirmed employer/);
  });

  test("the glossary's Target Company opens its dossier in the Profile's Work Pane, with no Application", () => {
    const target = entry(read("CONTEXT.md"), "Target Company");
    expect(target, "the Target Company entry").toMatch(/Work Pane/);
    expect(target).toMatch(/without creating or opening (an|any) Application/);
  });

  test("ADR-0122 is committed and amends ADR-0015", () => {
    const [file] = readdirSync("docs/adr").filter((name) => name.startsWith("0122-"));
    expect(file, "ADR-0122").toBeDefined();
    const adr = read(`docs/adr/${file}`);
    expect(adr).toMatch(/Amends ADR-0015/);
    for (const term of ["company_dossier_shared", "90 days", "« Recherche en cours »", "#1218", "#1219", "#1217"]) expect(adr).toContain(term);
    const [enriched] = readdirSync("docs/adr").filter((name) => name.startsWith("0015-"));
    expect(read(`docs/adr/${enriched}`)).toMatch(/## Amended by ADR-0122/);
  });
});

// Issue #1385: one job published on several sites is one card of a Candidate's Offer box. The term, the Offer box entry
// holding several Job Offers, the Provenance rule and the decision (an amendment to ADR-0013) are on record.
test.describe("« Même poste » is documented (issue #1385)", () => {
  const entry = (glossary: string, term: string) => new RegExp(`^\\*\\*${term}\\*\\*:\\n([^\\n]+)\\n?(_Avoid_: [^\\n]+)?`, "m").exec(glossary);

  test("the glossary defines « Même poste », avoiding doublon and duplicate", () => {
    const sameJob = entry(read("CONTEXT.md"), "Même poste");
    expect(sameJob, "a Même poste entry").not.toBeNull();
    const [, definition, avoid] = sameJob!;
    for (const term of ["employer", "title", "place", "contract type", "Provenance rule", "no AI", "ADR-0013", "ADR-0049"]) expect(definition).toContain(term);
    expect(definition).toMatch(/Job Offers stay apart/);
    expect(avoid, "its _Avoid_ line").toMatch(/Doublon/);
    expect(avoid).toMatch(/duplicate/);
  });

  test("an Offer box entry can hold several Job Offers, and « Même poste » is a Provenance rule", () => {
    const glossary = read("CONTEXT.md");
    const offerBoxEntry = entry(glossary, "Offer box entry")?.[1];
    expect(offerBoxEntry, "the Offer box entry entry").toMatch(/one entry can hold several Job Offers/);
    expect(offerBoxEntry).toContain("« Même poste »");
    expect(offerBoxEntry).toMatch(/best copy's Match Score/);
    expect(/^\*\*Provenance rule\*\*:(.+)$/m.exec(glossary)?.[1], "the Provenance rule entry").toContain("« Même poste »");
  });

  test("ADR-0013 is amended: « même poste » groups a Candidate's cards without merging the Job Offers", () => {
    const adr = read("docs/adr/0013-job-offers-deduplicated-and-scored-in-shared-package.md");
    const section = /(## Amendment: [^\n]*« même poste »[^\n]*\n[\s\S]*?)(?=\n## |$)/.exec(adr);
    expect(section, "an amendment about « même poste »").not.toBeNull();
    const text = section![1]!;
    for (const term of ["#1385", "never merges Job Offers", "ADR-0049", "offer_box_copy", "sameJob", "Email intake", "Job Digest", "same-job-cards-repair.md"]) expect(text).toContain(term);
  });
});
