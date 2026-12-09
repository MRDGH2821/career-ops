import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  checkAgentPermissions,
  resolveActiveAgent,
} from './agent.mjs';
import {
  buildWorkspaceChildEnv,
  emitScriptError,
  emitScriptJsonFailure,
  resolveModesDir,
  resolveRuntimeRoot,
  resolveSkillEntrypoint,
  runRuntimeScript,
} from './runtime-script.mjs';
import { invokeSkillAgent, readProfileLanguage } from './skill.mjs';
import { resolveActiveWorkspace } from './workspace.mjs';

const OFFER_PREP_DISCLAIMER =
  'Structured reading companion only — not a contract reviewer, not legal advice, and not a substitute for an employment lawyer. Never outputs "safe to sign", "risky", severity ratings, scores, or verdicts.';

const INTERVIEW_SUBCOMMANDS = new Map([
  ['prep', { kind: 'mode', mode: 'interview-prep', permission: 'write', checkProvenance: true }],
  ['plan', { kind: 'plan', mode: 'interview/plan', permission: 'write', checkProvenance: true }],
  ['practice', { kind: 'mode', mode: 'interview/practice', permission: 'write', checkProvenance: true }],
  ['debrief', { kind: 'mode', mode: 'interview/debrief', permission: 'write', checkProvenance: false }],
  ['redflag', { kind: 'mode', mode: 'interview-redflag', permission: 'write', checkProvenance: false }],
  ['digest', { kind: 'script', script: 'weekly-digest.mjs', subcommand: 'digest' }],
  ['ics', { kind: 'script', script: 'ics-interview.mjs', subcommand: 'ics' }],
  ['panelists', { kind: 'script', script: 'panelist-roles.mjs', subcommand: 'panelists' }],
  ['process-quality', { kind: 'script', script: 'process-quality.mjs', subcommand: 'process-quality' }],
  ['friction', { kind: 'script', script: 'process-quality.mjs', subcommand: 'process-quality' }],
  ['provenance', { kind: 'script', script: 'story-provenance-check.mjs', subcommand: 'provenance' }],
  ['story-provenance', { kind: 'script', script: 'story-provenance-check.mjs', subcommand: 'provenance' }],
]);

const CANONICAL_INTERVIEW_SUBCOMMANDS = [
  'prep',
  'plan',
  'practice',
  'debrief',
  'redflag',
  'digest',
  'ics',
  'panelists',
  'process-quality',
  'provenance',
];

function parseJsonOutput(text) {
  const trimmed = String(text || '').trim();
  if (!trimmed) return null;
  try {
    return JSON.parse(trimmed);
  } catch {
    return null;
  }
}

function resolveModeFilePath(runtimeRoot, mode) {
  const filePath = join(resolveModesDir(runtimeRoot), `${mode}.md`);
  return existsSync(filePath) ? filePath : null;
}

function buildInputText(positionals, flags) {
  const parts = [...positionals];
  if (flags.company) parts.push(`Company: ${flags.company}`);
  if (flags.trackerRole) parts.push(`Role: ${flags.trackerRole}`);
  if (flags.url) parts.push(`URL: ${flags.url}`);
  if (flags.jd) parts.push(flags.jd);
  if (flags.jdFile && existsSync(flags.jdFile)) {
    try {
      parts.push(readFileSync(flags.jdFile, 'utf8'));
    } catch {
      parts.push(`JD file: ${flags.jdFile}`);
    }
  } else if (flags.jdFile) {
    parts.push(`JD file: ${flags.jdFile}`);
  }
  if (flags.file) parts.push(`File: ${flags.file}`);
  return parts.join('\n').trim();
}

async function runProvenanceCheckIfPresent({ runtimeRoot, workspacePath, env, runScript }) {
  const storyBankPath = join(workspacePath, 'interview-prep', 'story-bank.md');
  if (!existsSync(storyBankPath)) {
    return null;
  }
  const scriptPath = join(runtimeRoot, 'story-provenance-check.mjs');
  if (!existsSync(scriptPath)) {
    return null;
  }
  const res = await runScript({
    scriptPath,
    args: [],
    cwd: workspacePath,
    env,
  });
  const parsed = parseJsonOutput(res.stdout);
  if (res.status === 0 && parsed) {
    return { ok: true, ...parsed };
  }
  return {
    ok: res.status === 0,
    status: res.status,
    summary: (res.stderr || res.stdout || '').trim(),
  };
}

function buildModePrompt({
  runtimeRoot,
  workspacePath,
  mode,
  modeFile,
  outputLanguage,
  marketOverlays,
  inputText,
  provenanceCheck,
  extraRules = [],
}) {
  const skillEntrypoint = resolveSkillEntrypoint(runtimeRoot);
  const lines = [
    `Run career-ops mode "${mode}".`,
    '',
    '## Resolved Runtime & Workspace Roots',
    `- PROJECT_ROOT (shared runtime): ${runtimeRoot}`,
    `- DATA_ROOT (selected workspace): ${workspacePath}`,
    `- Skill router: ${skillEntrypoint}`,
    `- Contract: ${join(runtimeRoot, 'AGENTS.md')}`,
    ...(modeFile ? [`- Mode instructions: ${modeFile}`] : []),
    '',
    '## Output Language Directive',
    `Write all human-facing output in ${outputLanguage} regardless of the language of these instructions or the job description.`,
  ];

  if (marketOverlays.length > 0) {
    lines.push(`Market overlays configured (language.modes_dir): ${marketOverlays.join(', ')}`);
  }

  lines.push(
    '',
    '## Rules',
    '- Resolve User Layer files (cv.md, config/profile.yml, portals.yml, data/, reports/, interview-prep/) against DATA_ROOT.',
    '- Resolve System Layer files (AGENTS.md, modes/, scripts, templates/) against PROJECT_ROOT.',
    '- Follow Source-of-Truth, Untrusted External Content, and Ethical Use rules in AGENTS.md.',
    '- Preserve user-owned interview-prep/ files (story-bank.md, sessions/, question-bank.md, retracted-claims.md); never auto-edit story-bank.md figures without user confirmation.',
    ...extraRules,
  );

  if (provenanceCheck) {
    lines.push('', '## Story-Bank Provenance Check (story-provenance-check.mjs)');
    if (provenanceCheck.summary) {
      lines.push(`Summary: ${JSON.stringify(provenanceCheck.summary)}`);
    }
    lines.push(
      'Enforce AGENTS.md Source-of-Truth Boundary and Confirmation UX invariant: never restate `derived-unverified` or `user-cannot-confirm` figures as settled facts.',
    );
  }

  if (inputText) {
    lines.push('', '## Request Input', inputText);
  }

  return lines.join('\n');
}

async function executeAgentMode({
  command,
  subcommand = null,
  mode,
  permissionWorkflow,
  positionals,
  flags,
  ctx,
  checkProvenance = false,
  extraRules = [],
  extraMetadata = {},
}) {
  const { cwd, env, stdout, stderr } = ctx;

  let runtimeRoot;
  try {
    runtimeRoot = resolveRuntimeRoot(env, 'path-resolver.mjs');
  } catch (err) {
    return emitScriptError(stderr, err.message, flags.json);
  }

  let active;
  try {
    active = resolveActiveWorkspace(cwd, env, flags.workspace);
  } catch (err) {
    return emitScriptError(stderr, err.message, flags.json);
  }
  if (!active.workspace.exists) {
    return emitScriptError(
      stderr,
      'No active workspace configured. Run "career-ops init" or "career-ops open <path>" first, or pass --workspace <path>.',
      flags.json,
    );
  }

  let activeAgent;
  try {
    activeAgent = resolveActiveAgent(env, flags.agent);
  } catch (err) {
    return emitScriptError(stderr, err.message, flags.json);
  }
  if (!activeAgent.agentId) {
    return emitScriptError(
      stderr,
      'No coding agent configured. Run "career-ops agent <id>" or pass "--agent <id>".',
      flags.json,
    );
  }

  const permCheck = checkAgentPermissions(activeAgent.agentId, permissionWorkflow, env);
  if (!permCheck.sufficient) {
    return emitScriptError(stderr, permCheck.message, flags.json);
  }

  const childEnv = {
    ...buildWorkspaceChildEnv(env, active),
    CAREER_OPS_RUNTIME_DIR: runtimeRoot,
  };

  const runScript = ctx.runInterviewScript || runRuntimeScript;
  const provenanceCheck = checkProvenance
    ? await runProvenanceCheckIfPresent({
        runtimeRoot,
        workspacePath: active.workspace.path,
        env: childEnv,
        runScript,
      })
    : null;

  const modeFile = resolveModeFilePath(runtimeRoot, mode);
  const { outputLanguage, marketOverlays } = await readProfileLanguage(runtimeRoot, active.resolved.profile);
  const inputText = buildInputText(positionals, flags);

  const prompt = buildModePrompt({
    runtimeRoot,
    workspacePath: active.workspace.path,
    mode,
    modeFile,
    outputLanguage,
    marketOverlays,
    inputText,
    provenanceCheck,
    extraRules,
  });

  if (flags.dryRun) {
    const payload = {
      ok: true,
      command,
      ...(subcommand ? { subcommand } : {}),
      dryRun: true,
      mode,
      modeFile,
      runtimeRoot,
      workspace: active.workspace,
      agent: activeAgent,
      outputLanguage,
      marketOverlays,
      ...(provenanceCheck ? { provenanceCheck } : {}),
      ...extraMetadata,
      prompt,
    };
    if (flags.json) {
      stdout.write(`${JSON.stringify(payload, null, 2)}\n`);
    } else {
      const lines = [
        `${command}${subcommand ? ` ${subcommand}` : ''} dry-run (${mode})`,
        `Runtime: ${runtimeRoot}`,
        `Workspace: ${active.workspace.path}`,
        `Agent: ${activeAgent.agentId}`,
        `Output language: ${outputLanguage}`,
        ...(extraMetadata.disclaimer ? [`Notice: ${extraMetadata.disclaimer}`] : []),
        '',
        prompt,
      ];
      stdout.write(`${lines.join('\n')}\n`);
    }
    return 0;
  }

  if (!ctx.runSkillAgent && !activeAgent.installed) {
    return emitScriptError(
      stderr,
      `${activeAgent.name} (${activeAgent.id}) is not installed on PATH. Install it or choose another agent with "career-ops agent".`,
      flags.json,
    );
  }

  let result;
  try {
    const runner = ctx.runSkillAgent || invokeSkillAgent;
    result = await runner({
      agent: activeAgent,
      mode,
      prompt,
      workspacePath: active.workspace.path,
      runtimeRoot,
      env: childEnv,
    });
  } catch (err) {
    return emitScriptError(stderr, err.message, flags.json);
  }

  const payload = {
    ok: true,
    command,
    ...(subcommand ? { subcommand } : {}),
    dryRun: false,
    mode,
    modeFile,
    runtimeRoot,
    workspace: active.workspace,
    agent: activeAgent,
    outputLanguage,
    marketOverlays,
    ...(provenanceCheck ? { provenanceCheck } : {}),
    ...extraMetadata,
    output: result.output,
  };

  if (flags.json) {
    stdout.write(`${JSON.stringify(payload, null, 2)}\n`);
  } else {
    stdout.write(`${result.output}\n`);
  }
  return 0;
}

async function executeDeterministicScript({
  command,
  subcommand,
  scriptName,
  scriptArgs,
  flags,
  ctx,
  supportsSummary = true,
  rawOutputField = null,
}) {
  const { cwd, env, stdout, stderr } = ctx;

  let runtimeRoot;
  try {
    runtimeRoot = resolveRuntimeRoot(env, scriptName);
  } catch (err) {
    return emitScriptError(stderr, err.message, flags.json);
  }

  const scriptPath = join(runtimeRoot, scriptName);
  if (!existsSync(scriptPath)) {
    return emitScriptError(stderr, `Script not found: ${scriptPath}`, flags.json);
  }

  let active;
  try {
    active = resolveActiveWorkspace(cwd, env, flags.workspace);
  } catch (err) {
    return emitScriptError(stderr, err.message, flags.json);
  }
  if (!active.workspace.exists) {
    return emitScriptError(
      stderr,
      'No active workspace configured. Run "career-ops init" or "career-ops open <path>" first, or pass --workspace <path>.',
      flags.json,
    );
  }

  const childEnv = {
    ...buildWorkspaceChildEnv(env, active),
    CAREER_OPS_RUNTIME_DIR: runtimeRoot,
  };

  const finalArgs = [...scriptArgs];
  if (!flags.json && supportsSummary && !finalArgs.includes('--summary')) {
    finalArgs.push('--summary');
  }

  const runner = ctx.runInterviewScript || runRuntimeScript;
  const res = await runner({
    scriptPath,
    args: finalArgs,
    cwd: active.workspace.path,
    env: childEnv,
  });

  if (res.status !== 0) {
    if (flags.json) {
      return emitScriptJsonFailure(stderr, {
        exitCode: res.status,
        command,
        subcommand,
        script: scriptName,
        stderr: res.stderr.trim(),
        stdout: res.stdout.trim(),
      });
    }
    const errText = res.stderr || res.stdout || `${scriptName} exited with status ${res.status}\n`;
    stderr.write(errText.endsWith('\n') ? errText : `${errText}\n`);
    return res.status;
  }

  if (flags.json) {
    if (rawOutputField) {
      stdout.write(`${JSON.stringify({
        ok: true,
        command,
        subcommand,
        script: scriptName,
        workspace: active.workspace,
        ...(flags.out ? { out: flags.out } : {}),
        [rawOutputField]: res.stdout,
      }, null, 2)}\n`);
    } else {
      const parsed = parseJsonOutput(res.stdout);
      const payload = parsed !== null
        ? { ok: true, command, subcommand, script: scriptName, workspace: active.workspace, result: parsed }
        : { ok: true, command, subcommand, script: scriptName, workspace: active.workspace, output: res.stdout.trimEnd() };
      stdout.write(`${JSON.stringify(payload, null, 2)}\n`);
    }
  } else {
    if (res.stdout) {
      stdout.write(res.stdout.endsWith('\n') ? res.stdout : `${res.stdout}\n`);
    }
    if (res.stderr) {
      stderr.write(res.stderr.endsWith('\n') ? res.stderr : `${res.stderr}\n`);
    }
  }
  return 0;
}

export function formatResearchHelp() {
  return [
    'Usage:',
    '  career-ops research [company/role...] [options]',
    '  career-ops research clarity <jd-file> [options]',
    '  career-ops deep [company/role...] [options]',
    '',
    'Subcommands:',
    '  (default)             Run deep company research (deep mode)',
    '  clarity <jd-file>     Analyze JD role clarity and missing specifics (role-clarity.mjs)',
    '',
    'Options:',
    '  -w, --workspace <path>  Use a specific workspace for this run only',
    '  -a, --agent <id>        Use a specific coding agent for this run only',
    '      --company <name>    Target company name',
    '      --role <title>      Target role title',
    '      --url <url>         Optional job posting URL',
    '      --jd-file <path>    Path to a job description file',
    '      --dry-run           Preview the execution plan without invoking an agent',
    '      --json              Output structured JSON',
    '  -h, --help              Show this help message',
  ].join('\n');
}

export async function handleResearch(positionals, flags, ctx) {
  const sub = positionals[1] ?? null;
  if (sub === 'clarity') {
    const jdTarget = positionals[2] ?? flags.jdFile ?? flags.file ?? null;
    if (!jdTarget) {
      return emitScriptError(
        ctx.stderr,
        'Missing JD file path. Usage: career-ops research clarity <jd-file>',
        flags.json,
      );
    }
    return executeDeterministicScript({
      command: 'research',
      subcommand: 'clarity',
      scriptName: 'role-clarity.mjs',
      scriptArgs: [jdTarget],
      flags,
      ctx,
    });
  }

  return executeAgentMode({
    command: 'research',
    mode: 'deep',
    permissionWorkflow: 'research',
    positionals: positionals.slice(1),
    flags,
    ctx,
  });
}

export function formatInterviewHelp() {
  return [
    'Usage:',
    '  career-ops interview <subcommand> [args...] [options]',
    '',
    'Subcommands:',
    '  prep [company/role]        Company-specific interview intelligence (interview-prep)',
    '  plan [company/role]        Time-blocked prep plan (interview/plan)',
    '  plan --ics <plan.json>     Export prep time blocks to an .ics calendar file (plan-ics.mjs)',
    '  practice [company/role]    Mock interview practice session (interview/practice)',
    '  debrief [company/role]     Post-interview debrief and gap capture (interview/debrief)',
    '  redflag [company]          Analyze real-interview sessions for company red flags (interview-redflag)',
    '  digest                     Weekly interview session digest (weekly-digest.mjs)',
    '  ics <invite.ics>           Parse an interview .ics invite (ics-interview.mjs)',
    '  panelists <invite-file>    Classify panelists named in an invite (panelist-roles.mjs)',
    '  process-quality            Aggregate recruiting-process friction (process-quality.mjs)',
    '  provenance                 Check story-bank.md numeric provenance (story-provenance-check.mjs)',
    '',
    'Options:',
    '  -w, --workspace <path>     Use a specific workspace for this run only',
    '  -a, --agent <id>           Use a specific coding agent for this run only',
    '      --ics                  With "plan", generate an .ics calendar via plan-ics.mjs',
    '      --out <file.ics>       Output path for plan --ics',
    '      --tz <IANA>            Display/plan timezone (e.g. UTC, America/Toronto)',
    '      --from <YYYY-MM-DD>    Start date for digest',
    '      --to <YYYY-MM-DD>      End date for digest',
    '      --dir <path>           Override sessions dir for digest',
    '      --match <text>         Invite email text for ics',
    '      --table <path>         Custom panelist-roles.yml table',
    '      --min-threshold <n>    Minimum interviews per company for process-quality',
    '      --file <path>          Input file override',
    '      --dry-run              Preview agent mode plan without invoking an agent',
    '      --json                 Output structured JSON',
    '  -h, --help                 Show this help message',
  ].join('\n');
}

export async function handleInterview(positionals, flags, ctx) {
  const rawSub = positionals[1] ?? null;
  if (!rawSub) {
    return emitScriptError(
      ctx.stderr,
      `Missing interview subcommand. Expected one of: ${CANONICAL_INTERVIEW_SUBCOMMANDS.join(', ')}.`,
      flags.json,
    );
  }

  const spec = INTERVIEW_SUBCOMMANDS.get(rawSub);
  if (!spec) {
    return emitScriptError(
      ctx.stderr,
      `Unknown interview subcommand: "${rawSub}". Expected one of: ${CANONICAL_INTERVIEW_SUBCOMMANDS.join(', ')}.`,
      flags.json,
    );
  }

  const rest = positionals.slice(2);

  if (spec.kind === 'plan' && flags.ics) {
    const args = [];
    const input = rest[0] ?? flags.file ?? null;
    if (input) args.push(input);
    if (flags.out) args.push('--out', flags.out);
    if (flags.tz) args.push('--tz', flags.tz);
    return executeDeterministicScript({
      command: 'interview',
      subcommand: 'plan-ics',
      scriptName: 'plan-ics.mjs',
      scriptArgs: args,
      flags,
      ctx,
      supportsSummary: false,
      rawOutputField: 'ics',
    });
  }

  if (spec.kind === 'script') {
    const args = [];
    if (spec.subcommand === 'digest') {
      if (flags.from) args.push('--from', flags.from);
      if (flags.to) args.push('--to', flags.to);
      if (flags.dir) args.push('--dir', flags.dir);
    } else if (spec.subcommand === 'ics') {
      const input = rest[0] ?? flags.file ?? null;
      if (input) args.push(input);
      if (flags.tz) args.push('--tz', flags.tz);
      if (flags.match) args.push('--match', flags.match);
    } else if (spec.subcommand === 'panelists') {
      const input = rest[0] ?? flags.file ?? null;
      if (input) args.push(input);
      if (flags.table) args.push('--table', flags.table);
    } else if (spec.subcommand === 'process-quality') {
      if (flags.file) args.push('--file', flags.file);
      if (flags.minThreshold) args.push('--min-threshold', flags.minThreshold);
    } else if (spec.subcommand === 'provenance') {
      if (flags.storyBank) args.push('--story-bank', flags.storyBank);
      if (flags.cv) args.push('--cv', flags.cv);
    }

    return executeDeterministicScript({
      command: 'interview',
      subcommand: spec.subcommand,
      scriptName: spec.script,
      scriptArgs: args,
      flags,
      ctx,
    });
  }

  return executeAgentMode({
    command: 'interview',
    subcommand: rawSub,
    mode: spec.mode,
    permissionWorkflow: spec.permission,
    positionals: rest,
    flags,
    ctx,
    checkProvenance: spec.checkProvenance,
  });
}

export function formatCompareHelp() {
  return [
    'Usage:',
    '  career-ops compare [jobs/urls...] [options]',
    '  career-ops ofertas [jobs/urls...] [options]',
    '',
    'Options:',
    '  -w, --workspace <path>  Use a specific workspace for this run only',
    '  -a, --agent <id>        Use a specific coding agent for this run only',
    '      --url <url>         Optional job posting URL',
    '      --jd <text>         Optional job description text',
    '      --jd-file <path>    Path to a job description file',
    '      --dry-run           Preview the comparison plan without invoking an agent',
    '      --json              Output structured JSON',
    '  -h, --help              Show this help message',
  ].join('\n');
}

export async function handleCompare(positionals, flags, ctx) {
  return executeAgentMode({
    command: 'compare',
    mode: 'ofertas',
    permissionWorkflow: 'evaluate',
    positionals: positionals.slice(1),
    flags,
    ctx,
  });
}

export function formatOfferPrepHelp() {
  return [
    'Usage:',
    '  career-ops offer-prep [contract-or-reply...] [options]',
    '  career-ops offer-prep salary-gap [options]',
    '  career-ops offer-prep negotiation-roi [options]',
    '',
    `Note: ${OFFER_PREP_DISCLAIMER}`,
    '',
    'Subcommands:',
    '  (default)             Run offer-prep contract reading companion (offer-prep mode)',
    '  salary-gap            Analyze desired vs advertised vs actual compensation (salary-gap.mjs)',
    '  negotiation-roi       Generate verified story-bank ROI talking points (negotiation-roi.mjs)',
    '',
    'Options:',
    '  -w, --workspace <path>           Use a specific workspace for this run only',
    '  -a, --agent <id>                 Use a specific coding agent for this run only',
    '      --stated-for <tracker#>      Show prior stated compensation (salary-gap)',
    '      --relocation                 Compare relocation purchasing power (salary-gap)',
    '      --gross <amount>             Gross compensation for relocation check (salary-gap)',
    '      --posting-location <loc>     Posting location for relocation check (salary-gap)',
    '      --home-location <loc>        Home location override (salary-gap)',
    '      --currency <code>            Currency code (salary-gap)',
    '      --wage <amount>              Hourly wage basis for ROI calculation (negotiation-roi)',
    '      --frequency <freq>           Task frequency (daily|weekly|monthly) (negotiation-roi)',
    '      --occurrences <n>            Annual task occurrences (negotiation-roi)',
    '      --dry-run                    Preview the offer-prep plan without invoking an agent',
    '      --json                       Output structured JSON',
    '  -h, --help                       Show this help message',
  ].join('\n');
}

export async function handleOfferPrep(positionals, flags, ctx) {
  const sub = positionals[1] ?? null;

  if (sub === 'salary-gap') {
    const args = [];
    if (flags.statedFor) args.push('--stated-for', flags.statedFor);
    if (flags.relocation) args.push('--relocation');
    if (flags.gross) args.push('--gross', flags.gross);
    if (flags.postingLocation) args.push('--posting-location', flags.postingLocation);
    if (flags.postingLocationFile) args.push('--posting-location-file', flags.postingLocationFile);
    if (flags.homeLocation) args.push('--home-location', flags.homeLocation);
    if (flags.currency) args.push('--currency', flags.currency);
    return executeDeterministicScript({
      command: 'offer-prep',
      subcommand: 'salary-gap',
      scriptName: 'salary-gap.mjs',
      scriptArgs: args,
      flags,
      ctx,
    });
  }

  if (sub === 'negotiation-roi') {
    const args = [];
    if (flags.wage) args.push('--wage', flags.wage);
    if (flags.frequency) args.push('--frequency', flags.frequency);
    if (flags.occurrences) args.push('--occurrences', flags.occurrences);
    return executeDeterministicScript({
      command: 'offer-prep',
      subcommand: 'negotiation-roi',
      scriptName: 'negotiation-roi.mjs',
      scriptArgs: args,
      flags,
      ctx,
    });
  }

  return executeAgentMode({
    command: 'offer-prep',
    mode: 'offer-prep',
    permissionWorkflow: 'offer-prep',
    positionals: positionals.slice(1),
    flags,
    ctx,
    extraRules: [
      '- Posture: Structured reading companion only — not a contract reviewer, not legal advice, and not a substitute for an employment lawyer.',
      '- Hard guard: never outputs "safe to sign", "risky", or any verdict on the contract or any clause (no severity ratings, no traffic-light emoji, no scores).',
      '- Hard guard: No online research (must not call WebSearch, WebFetch, or visit any URL).',
      '- Hard guard: Never state law from memory; only templates/restrictive-covenants.yml is sanctioned for statutory facts.',
      '- Hard guard: Never headless/batch; requires an attending human.',
    ],
    extraMetadata: {
      nonLegalAdvice: true,
      disclaimer: OFFER_PREP_DISCLAIMER,
    },
  });
}
