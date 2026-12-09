import { existsSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import {
  checkAgentPermissions,
  resolveActiveAgent,
} from './agent.mjs';
import {
  buildWorkspaceChildEnv,
  emitScriptError,
  emitScriptJsonFailure,
  resolveRuntimeRoot,
  resolveSkillEntrypoint,
  runRuntimeScript,
} from './runtime-script.mjs';
import {
  buildSkillPrompt,
  invokeSkillAgent,
  readProfileLanguage,
  resolveModeFile,
} from './skill.mjs';
import { resolveActiveWorkspace } from './workspace.mjs';

const EMAIL_VARIANTS = new Set(['default', 'stuck', 'noshow']);
const OUTREACH_SUBCOMMANDS = new Set(['lookup', 'contacts', 'linkedin']);
const GAMBIT_SENT_SUBCOMMANDS = new Set(['confirm-sent', 'sent']);

function parseJsonValue(text) {
  const trimmed = String(text || '').trim();
  if (!trimmed) return null;
  try {
    return JSON.parse(trimmed);
  } catch {
    return null;
  }
}

function findReportInWorkspace(reportsDir, ref) {
  if (!ref || !existsSync(reportsDir)) return null;
  const trimmed = String(ref).trim();
  const entries = readdirSync(reportsDir).filter((f) => f.endsWith('.md')).sort();
  if (/^\d+$/.test(trimmed)) {
    const padded = trimmed.padStart(3, '0');
    const match = entries.find((f) => f.startsWith(`${padded}-`) || f === `${padded}.md`);
    return match ? join(reportsDir, match) : null;
  }
  const lower = trimmed.toLowerCase();
  const match = entries.find((f) => f.toLowerCase() === lower || f.toLowerCase().includes(lower));
  return match ? join(reportsDir, match) : null;
}

async function resolveWorkspaceAndAgent(flags, ctx, workflowName) {
  const { cwd, env, stderr } = ctx;

  let runtimeRoot;
  try {
    runtimeRoot = resolveRuntimeRoot(env, 'path-resolver.mjs');
  } catch (err) {
    emitScriptError(stderr, err.message, flags.json);
    return null;
  }

  let active;
  try {
    active = resolveActiveWorkspace(cwd, env, flags.workspace);
  } catch (err) {
    emitScriptError(stderr, err.message, flags.json);
    return null;
  }

  if (!active.workspace.exists) {
    emitScriptError(
      stderr,
      'No active workspace configured. Run "career-ops init <path>" or pass "--workspace <path>".',
      flags.json,
    );
    return null;
  }

  let activeAgent;
  try {
    activeAgent = resolveActiveAgent(env, flags.agent);
  } catch (err) {
    emitScriptError(stderr, err.message, flags.json);
    return null;
  }

  if (!activeAgent.agentId) {
    emitScriptError(
      stderr,
      'No coding agent configured. Run "career-ops agent <id>" or pass "--agent <id>".',
      flags.json,
    );
    return null;
  }

  const permCheck = checkAgentPermissions(activeAgent.agentId, workflowName, env);
  if (!permCheck.sufficient) {
    emitScriptError(stderr, permCheck.message, flags.json);
    return null;
  }

  return { runtimeRoot, active, activeAgent };
}

async function runAgentMode({
  mode,
  runtimeRoot,
  active,
  activeAgent,
  inputText,
  flags,
  ctx,
  extraMeta = {},
}) {
  const { env, stdout, stderr } = ctx;
  const skillEntrypoint = resolveSkillEntrypoint(runtimeRoot);
  const modeFile = resolveModeFile(runtimeRoot, mode);
  const { outputLanguage, marketOverlays } = await readProfileLanguage(runtimeRoot, active.resolved.profile);

  const prompt = buildSkillPrompt({
    runtimeRoot,
    workspacePath: active.workspace.path,
    skillEntrypoint,
    mode,
    modeFile,
    outputLanguage,
    marketOverlays,
    inputText,
  });

  if (flags.dryRun) {
    const payload = {
      ok: true,
      mode,
      dryRun: true,
      workspace: active.workspace,
      agent: activeAgent,
      outputLanguage,
      marketOverlays,
      ...extraMeta,
      prompt,
    };
    if (flags.json) {
      stdout.write(`${JSON.stringify(payload, null, 2)}\n`);
    } else {
      stdout.write([
        `${mode} dry-run`,
        `Workspace: ${active.workspace.path}`,
        `Agent: ${activeAgent.agentId}`,
        '',
        prompt,
      ].join('\n') + '\n');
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

  const childEnv = {
    ...buildWorkspaceChildEnv(env, active),
    CAREER_OPS_RUNTIME_DIR: runtimeRoot,
  };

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

  if (flags.json) {
    stdout.write(`${JSON.stringify({
      ok: true,
      mode,
      dryRun: false,
      workspace: active.workspace,
      agent: activeAgent,
      outputLanguage,
      marketOverlays,
      ...extraMeta,
      output: result.output,
    }, null, 2)}\n`);
  } else {
    stdout.write(`${result.output}\n`);
  }
  return 0;
}

async function runOutreachSubcommand({
  command,
  subcommand,
  scriptName,
  args,
  nativeJson,
  active,
  runtimeRoot,
  flags,
  ctx,
}) {
  const { env, stdout, stderr } = ctx;
  const scriptPath = join(runtimeRoot, scriptName);
  if (!existsSync(scriptPath)) {
    return emitScriptError(stderr, `Script not found: ${scriptPath}`, flags.json);
  }

  const childEnv = {
    ...buildWorkspaceChildEnv(env, active),
    CAREER_OPS_RUNTIME_DIR: runtimeRoot,
  };
  const runner = ctx.runOutreachScript ?? runRuntimeScript;
  const result = await runner({
    command,
    subcommand,
    scriptPath,
    args,
    cwd: active.workspace.path,
    env: childEnv,
  });

  const exitCode = typeof result.status === 'number' ? result.status : 1;
  const stdoutText = String(result.stdout || '');
  const stderrText = String(result.stderr || '');

  if (!flags.json) {
    if (stdoutText) stdout.write(stdoutText);
    if (stderrText) stderr.write(stderrText);
    return exitCode;
  }

  const workspaceInfo = {
    path: active.workspace.path,
    source: active.workspace.source,
  };

  if (nativeJson) {
    const parsed = parseJsonValue(stdoutText);
    if (exitCode === 0 && parsed !== null) {
      stdout.write(`${JSON.stringify({
        ok: true,
        command,
        subcommand,
        exitCode: 0,
        workspace: workspaceInfo,
        data: parsed,
      }, null, 2)}\n`);
      return 0;
    }
  }

  if (exitCode === 0) {
    stdout.write(`${JSON.stringify({
      ok: true,
      command,
      subcommand,
      exitCode: 0,
      workspace: workspaceInfo,
      output: stdoutText.trim(),
    }, null, 2)}\n`);
    return 0;
  }

  const message = stderrText.trim() || stdoutText.trim() || `${command} ${subcommand} failed with exit status ${exitCode}`;
  return emitScriptJsonFailure(stderr, {
    command,
    subcommand,
    exitCode,
    error: message,
    workspace: workspaceInfo,
  });
}

// ── Help Formatters ────────────────────────────────────────────────────

export function formatEmailHelp() {
  return [
    'Usage:',
    '  career-ops email [variant] [report-or-slug] [options]',
    '',
    'Variants:',
    '  default (omitted)       Formal application, follow-up, referral, or cold email',
    '  stuck                   Process-stuck recovery email (broken ATS/form/link)',
    '  noshow                  Confirmed-time no-show follow-up email',
    '',
    'Options:',
    '  -w, --workspace <path>  Use a specific workspace for this run only',
    '  -a, --agent <id>        Use a specific coding agent for this run only',
    '      --report <num>      Evaluation report number or slug',
    '      --company <name>    Company name',
    '      --role <title>      Role title',
    '      --jd <text>         Job description text',
    '      --jd-file <path>    File containing job description text',
    '      --dry-run           Build email draft plan without invoking an agent',
    '      --json              Output structured JSON',
    '  -h, --help              Show this help message',
  ].join('\n');
}

export function formatProposalHelp() {
  return [
    'Usage:',
    '  career-ops proposal [report-or-range] [options]',
    '',
    'Options:',
    '  -w, --workspace <path>  Use a specific workspace for this run only',
    '  -a, --agent <id>        Use a specific coding agent for this run only',
    '      --report <num>      Report number or range (e.g. 42 or 42-44)',
    '      --company <name>    Company or client name',
    '      --jd <text>         Job description text',
    '      --jd-file <path>    File containing job description text',
    '      --out-dir <dir>     Output directory for proposal markdown files',
    '      --dry-run           Build proposal draft plan without invoking an agent',
    '      --json              Output structured JSON',
    '  -h, --help              Show this help message',
  ].join('\n');
}

export function formatOutreachHelp() {
  return [
    'Usage:',
    '  career-ops outreach [company-or-report] [options]',
    '  career-ops outreach <subcommand> [options]',
    '',
    'Aliases:',
    '  contacto                Alias for outreach',
    '',
    'Subcommands:',
    '  lookup --company <name> Look up saved warm contacts (contact-lookup.mjs)',
    '  contacts                List or export saved contacts phonebook (contacts.mjs)',
    '  linkedin                Join LinkedIn Connections.csv with targets (linkedin-join.mjs)',
    '',
    'Options:',
    '  -w, --workspace <path>  Use a specific workspace for this run only',
    '  -a, --agent <id>        Use a specific coding agent for this run only',
    '      --company <name>    Target company name',
    '      --report <num>      Evaluation report number or slug',
    '      --greeting          Use ultra-short Greeting variant',
    '      --summary           Human-readable summary (for lookup/contacts/linkedin)',
    '      --vcf [path]        Export contacts as vCard 3.0 (for contacts)',
    '      --caller-id         Format vCard FN with company/type (for contacts)',
    '      --include-weak      Include weak company matches (for linkedin)',
    '      --tracker-only      Filter to tracker companies (for linkedin)',
    '      --portals-only      Filter to portals.yml companies (for linkedin)',
    '      --since <year>      Filter connections since year (for linkedin)',
    '      --tsv               Output contacts.tsv-shaped rows (for linkedin)',
    '      --csv <path>        Override Connections.csv path (for linkedin)',
    '      --dry-run           Build outreach plan without invoking an agent',
    '      --json              Output structured JSON',
    '  -h, --help              Show this help message',
  ].join('\n');
}

export function formatGambitHelp() {
  return [
    'Usage:',
    '  career-ops gambit <company-or-url> [options]',
    '  career-ops gambit confirm-sent --report <num> [options]',
    '',
    'Subcommands:',
    '  confirm-sent            Promote an Evaluated gambit row to Speculative after sending',
    '',
    'Options:',
    '  -w, --workspace <path>  Use a specific workspace for this run only',
    '  -a, --agent <id>        Use a specific coding agent for this run only',
    '      --company <name>    Target company name',
    '      --url <url>         Target company URL',
    '      --thesis <text>     Pre-selected role thesis (skips Step 3 checkpoint only when provided)',
    '      --report <num>      Report number (for confirm-sent)',
    '      --dry-run           Build gambit plan without invoking an agent',
    '      --json              Output structured JSON',
    '  -h, --help              Show this help message',
  ].join('\n');
}

// ── Command Handlers ───────────────────────────────────────────────────

export async function handleEmail(positionals, flags, ctx) {
  const resolved = await resolveWorkspaceAndAgent(flags, ctx, 'email');
  if (!resolved) return 1;
  const { runtimeRoot, active, activeAgent } = resolved;

  let variant = flags.variant || 'default';
  let targetArg = positionals[1] ?? null;
  if (targetArg && EMAIL_VARIANTS.has(targetArg)) {
    variant = targetArg;
    targetArg = positionals[2] ?? null;
  }

  const reportRef = flags.report ?? flags.trackerReport ?? targetArg;
  const reportPath = reportRef ? findReportInWorkspace(active.resolved.reportsDir, reportRef) : null;

  const lines = [
    `Variant: ${variant}`,
    ...(reportRef ? [`Report ref: ${reportRef}${reportPath ? ` (${reportPath})` : ''}`] : []),
    ...(flags.company ? [`Company: ${flags.company}`] : []),
    ...(flags.role ? [`Role: ${flags.role}`] : []),
    ...(flags.jd ? [`JD:\n${flags.jd}`] : []),
    ...(flags.jdFile ? [`JD file: ${resolve(active.workspace.path, flags.jdFile)}`] : []),
    '',
    '## Draft-Only Gate (MANDATORY)',
    '- Never submit. Never send email. Never click send. Draft only for candidate review.',
  ];

  return runAgentMode({
    mode: 'email',
    runtimeRoot,
    active,
    activeAgent,
    inputText: lines.join('\n'),
    flags,
    ctx,
    extraMeta: {
      variant,
      reportPath,
      draftOnly: true,
      neverSend: true,
      neverSubmit: true,
      requiresHumanReview: true,
    },
  });
}

export async function handleProposal(positionals, flags, ctx) {
  const resolved = await resolveWorkspaceAndAgent(flags, ctx, 'proposal');
  if (!resolved) return 1;
  const { runtimeRoot, active, activeAgent } = resolved;

  const reportRange = flags.report ?? flags.trackerReport ?? (positionals.slice(1).join(' ') || null);
  const lines = [
    ...(reportRange ? [`Report/Range: ${reportRange}`] : []),
    ...(flags.company ? [`Company: ${flags.company}`] : []),
    ...(flags.outDir ? [`Output directory override: ${flags.outDir}`] : []),
    ...(flags.jd ? [`JD:\n${flags.jd}`] : []),
    ...(flags.jdFile ? [`JD file: ${resolve(active.workspace.path, flags.jdFile)}`] : []),
    '',
    '## Draft-Only Gate (MANDATORY)',
    '- Never submit. Never click Apply, Send or Submit. Never paste a draft into a live form.',
    '- Write one markdown draft file per report; the candidate reviews the draft, fills in the rate, and sends personally.',
  ];

  return runAgentMode({
    mode: 'proposal',
    runtimeRoot,
    active,
    activeAgent,
    inputText: lines.join('\n'),
    flags,
    ctx,
    extraMeta: {
      reportRange,
      draftOnly: true,
      neverSubmit: true,
      requiresHumanReview: true,
    },
  });
}

export async function handleOutreach(positionals, flags, ctx) {
  const { cwd, env, stderr } = ctx;
  const subcommand = OUTREACH_SUBCOMMANDS.has(positionals[1]) ? positionals[1] : null;

  if (subcommand) {
    let runtimeRoot;
    try {
      runtimeRoot = resolveRuntimeRoot(env, 'contacts.mjs');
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
        'No active workspace configured. Run "career-ops init <path>" or pass "--workspace <path>".',
        flags.json,
      );
    }

    if (subcommand === 'lookup') {
      const company = flags.company ?? positionals[2] ?? null;
      if (!company) {
        return emitScriptError(stderr, 'Missing --company <name> for "outreach lookup".', flags.json);
      }
      const args = ['--company', company];
      if (flags.summary && !flags.json) args.push('--summary');
      return runOutreachSubcommand({
        command: 'outreach',
        subcommand: 'lookup',
        scriptName: 'contact-lookup.mjs',
        args,
        nativeJson: !flags.summary,
        active,
        runtimeRoot,
        flags,
        ctx,
      });
    }

    if (subcommand === 'contacts') {
      const args = [];
      if (flags.summary && !flags.json) args.push('--summary');
      if (flags.vcf) {
        args.push('--vcf');
        if (typeof flags.vcf === 'string') args.push(flags.vcf);
      }
      if (flags.callerId) args.push('--caller-id');
      return runOutreachSubcommand({
        command: 'outreach',
        subcommand: 'contacts',
        scriptName: 'contacts.mjs',
        args,
        nativeJson: !flags.summary && !flags.vcf,
        active,
        runtimeRoot,
        flags,
        ctx,
      });
    }

    if (subcommand === 'linkedin') {
      const args = [];
      if (flags.company) args.push('--company', flags.company);
      if (flags.summary && !flags.json) args.push('--summary');
      if (flags.includeWeak) args.push('--include-weak');
      if (flags.trackerOnly) args.push('--tracker-only');
      if (flags.portalsOnly) args.push('--portals-only');
      if (flags.since) args.push('--since', String(flags.since));
      if (flags.tsv) args.push('--tsv');
      if (flags.csvPath) args.push('--csv', flags.csvPath);
      return runOutreachSubcommand({
        command: 'outreach',
        subcommand: 'linkedin',
        scriptName: 'linkedin-join.mjs',
        args,
        nativeJson: !flags.summary && !flags.tsv,
        active,
        runtimeRoot,
        flags,
        ctx,
      });
    }
  }

  const resolved = await resolveWorkspaceAndAgent(flags, ctx, 'contacto');
  if (!resolved) return 1;
  const { runtimeRoot, active, activeAgent } = resolved;

  const targetArg = positionals[1] ?? null;
  const company = flags.company ?? (targetArg && !/^\d+$/.test(targetArg) ? targetArg : null);
  const reportRef = flags.report ?? flags.trackerReport ?? (targetArg && /^\d+$/.test(targetArg) ? targetArg : null);
  const variant = flags.greeting ? 'greeting' : 'linkedin-power-move';

  // Step 0 warm-lead pre-check via contact-lookup.mjs
  let warmLeads = null;
  if (company) {
    const lookupScript = join(runtimeRoot, 'contact-lookup.mjs');
    if (existsSync(lookupScript)) {
      const runner = ctx.runOutreachScript ?? runRuntimeScript;
      const lookupRes = await runner({
        command: 'outreach',
        subcommand: 'lookup',
        scriptPath: lookupScript,
        args: ['--company', company],
        cwd: active.workspace.path,
        env: {
          ...buildWorkspaceChildEnv(env, active),
          CAREER_OPS_RUNTIME_DIR: runtimeRoot,
        },
      });
      if (lookupRes.status === 0) {
        warmLeads = parseJsonValue(lookupRes.stdout);
      }
    }
  }

  const lines = [
    `Variant: ${variant}`,
    ...(company ? [`Company: ${company}`] : []),
    ...(reportRef ? [`Report ref: ${reportRef}`] : []),
  ];

  if (warmLeads && Array.isArray(warmLeads.matches) && warmLeads.matches.length > 0) {
    lines.push('', '## Saved Warm Leads (data/contacts.tsv)');
    for (const m of warmLeads.matches) {
      lines.push(`- ${m.name} (${m.title || 'unknown title'}, type: ${m.type || '—'}, tracker #${m.tracker || '—'})${m.notes ? ` — ${m.notes}` : ''}`);
    }
  }

  lines.push(
    '',
    '## Outreach Rules',
    '- Surface saved warm leads before running any cold WebSearch.',
    '- Respect the 3-WebSearch-call hard ceiling.',
    '- Draft-only: never send messages automatically.',
  );

  return runAgentMode({
    mode: 'contacto',
    runtimeRoot,
    active,
    activeAgent,
    inputText: lines.join('\n'),
    flags,
    ctx,
    extraMeta: {
      variant,
      company,
      warmLeads,
      draftOnly: true,
      requiresHumanReview: true,
    },
  });
}

export async function handleGambit(positionals, flags, ctx) {
  const { cwd, env, stderr } = ctx;
  const subcommand = GAMBIT_SENT_SUBCOMMANDS.has(positionals[1]) ? positionals[1] : null;

  if (subcommand) {
    let runtimeRoot;
    try {
      runtimeRoot = resolveRuntimeRoot(env, 'set-status.mjs');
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
        'No active workspace configured. Run "career-ops init <path>" or pass "--workspace <path>".',
        flags.json,
      );
    }

    const report = flags.report ?? flags.trackerReport ?? positionals[2] ?? null;
    if (!report) {
      return emitScriptError(
        stderr,
        'Missing --report <num> for "gambit confirm-sent". Usage: career-ops gambit confirm-sent --report <N>',
        flags.json,
      );
    }

    const args = ['--report', String(report), 'Speculative', '--expect-status', 'Evaluated'];
    if (flags.json) args.push('--json');

    return runOutreachSubcommand({
      command: 'gambit',
      subcommand: 'confirm-sent',
      scriptName: 'set-status.mjs',
      args,
      nativeJson: true,
      active,
      runtimeRoot,
      flags,
      ctx,
    });
  }

  const resolved = await resolveWorkspaceAndAgent(flags, ctx, 'gambit');
  if (!resolved) return 1;
  const { runtimeRoot, active, activeAgent } = resolved;

  const targetArg = positionals[1] ?? null;
  const company = flags.company ?? (targetArg && !/^https?:\/\//i.test(targetArg) ? targetArg : null);
  const url = flags.url ?? (targetArg && /^https?:\/\//i.test(targetArg) ? targetArg : null);

  if (!company && !url) {
    return emitScriptError(
      stderr,
      'Missing company name or URL. Usage: career-ops gambit <company-or-url>',
      flags.json,
    );
  }

  const thesisCheckpoint = !flags.thesis;
  const lines = [
    ...(company ? [`Target company: ${company}`] : []),
    ...(url ? [`Target URL: ${url}`] : []),
    ...(flags.thesis ? [`Selected thesis: ${flags.thesis}`] : []),
    '',
    '## Mandatory Gambit Gates',
    ...(thesisCheckpoint
      ? ['- Step 3 CHECKPOINT (mandatory): present 2-3 candidate role theses, then STOP and ask the candidate which to pursue before generating any CV, cover letter, or pitch documents.']
      : ['- Candidate selected thesis above; proceed to Step 3b+ and generate the pitch package.']),
    '- Tracker rule: record initial status as `Evaluated` (for send/hold) or `SKIP` (for skip) — NEVER write `Speculative` until the candidate confirms the pitch was sent via `career-ops gambit confirm-sent --report <N>`.',
  ];

  return runAgentMode({
    mode: 'gambit',
    runtimeRoot,
    active,
    activeAgent,
    inputText: lines.join('\n'),
    flags,
    ctx,
    extraMeta: {
      company,
      url,
      thesisCheckpoint,
      initialTrackerStatus: 'Evaluated',
      draftOnly: true,
      requiresHumanReview: true,
    },
  });
}
