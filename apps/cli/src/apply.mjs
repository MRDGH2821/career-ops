import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { isAbsolute, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  checkAgentPermissions,
  resolveActiveAgent,
} from './agent.mjs';
import {
  buildWorkspaceChildEnv,
  emitScriptError,
  emitScriptJsonFailure,
  resolveRuntimeRoot,
  runRuntimeScript,
} from './runtime-script.mjs';
import {
  buildSkillPrompt,
  invokeSkillAgent,
  readProfileLanguage,
  resolveModeFile,
} from './skill.mjs';
import { resolveActiveWorkspace } from './workspace.mjs';

const APPLY_SUBCOMMANDS = new Set([
  'prepare',
  'init',
  'star',
  'precheck',
  'confirm-employer',
  'scope',
]);

function parseJsonValue(text) {
  const trimmed = String(text || '').trim();
  if (!trimmed) return null;
  try {
    return JSON.parse(trimmed);
  } catch {
    return null;
  }
}

async function loadApplyScope(runtimeRoot) {
  return import(pathToFileURL(join(runtimeRoot, 'apply-scope.mjs')).href);
}

function assertInsideAllowedRoots(applyScope, roots, candidate, label) {
  for (const root of roots) {
    try {
      return applyScope.resolveInsideProject(root, candidate);
    } catch {
      // try next root
    }
  }
  throw new Error(`Apply refused ${label} outside the workspace or runtime: ${candidate}`);
}

function parseBlacklistRows(blacklistText) {
  const rows = [];
  for (const line of String(blacklistText || '').split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed.startsWith('|')) continue;
    const cells = trimmed.split('|').slice(1, -1).map((c) => c.trim());
    if (cells.length < 1) continue;
    if (/^[-:\s]+$/.test(cells[0]) || /^(company|empresa|name)$/i.test(cells[0])) continue;
    if (!cells[0]) continue;
    rows.push({
      company: cells[0],
      since: cells[1] || '',
      reason: cells[2] || 'blacklisted',
      scope: (cells[3] || 'company').toLowerCase(),
    });
  }
  return rows;
}

function normalizeCompanyToken(value) {
  return String(value || '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

function checkBlacklistHit(blacklistText, { company, url }) {
  const rows = parseBlacklistRows(blacklistText);
  if (rows.length === 0) return null;

  let hostname = '';
  if (url) {
    try {
      hostname = new URL(url).hostname.toLowerCase().replace(/\.$/, '');
    } catch {
      hostname = '';
    }
  }

  const companyNorm = normalizeCompanyToken(company);
  for (const row of rows) {
    if (row.scope === 'domain') {
      const domain = row.company.toLowerCase().replace(/\.$/, '');
      if (hostname && (hostname === domain || hostname.endsWith(`.${domain}`))) {
        return row;
      }
      continue;
    }
    const rowNorm = normalizeCompanyToken(row.company);
    if (rowNorm && companyNorm && rowNorm === companyNorm) {
      return row;
    }
  }
  return null;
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

function extractReportMeta(reportPath) {
  if (!reportPath || !existsSync(reportPath)) return {};
  const text = readFileSync(reportPath, 'utf8');
  const company = text.match(/^\*\*Company:\*\*\s*(.+)$/m)?.[1]?.trim() || null;
  const role = text.match(/^\*\*Role:\*\*\s*(.+)$/m)?.[1]?.trim() || null;
  const url = text.match(/^\*\*URL:\*\*\s*(.+)$/m)?.[1]?.trim() || null;
  return { company, role, url };
}

/**
 * Format help text for `career-ops apply --help`.
 *
 * @returns {string}
 */
export function formatApplyHelp() {
  return [
    'Usage:',
    '  career-ops apply [report-or-url] [options]',
    '  career-ops apply <subcommand> [options]',
    '',
    'Subcommands:',
    '  prepare            Prepare ATS prefill summary (prepare-application.mjs)',
    '  init               Initialize application-scoped artifact dirs (application-artifacts.mjs)',
    '  star [question]    Match STAR+R stories from story-bank.md (match-star.mjs)',
    '  precheck           Check tracker for duplicate applications (precheck-duplicate.mjs)',
    '  confirm-employer   Verify aggregator posting on employer board (confirm-at-employer.mjs)',
    '  scope <cmd>        Inspect apply-scope roots, path safety, or browser launch options',
    '',
    'Options:',
    '  -w, --workspace <path>  Use a specific workspace for this run only',
    '  -a, --agent <id>        Coding agent (or "openrouter" for or:apply)',
    '      --report <num>      Evaluation report number or slug',
    '      --url <url>         Posting or application URL',
    '      --pdf <path>        Tailored CV PDF path inside output/',
    '      --cover <path>      Optional cover letter path inside workspace',
    '      --company <name>    Company name (for init/precheck/blacklist check)',
    '      --role <title>      Role title (for init)',
    '      --title <title>     Role title (for precheck)',
    '      --req <id>          Requisition ID (for precheck)',
    '      --jd <text>         JD text or path (for apply/star)',
    '      --jd-file <path>    JD file path inside workspace',
    '      --top <n>           Number of STAR matches to return (for star)',
    '      --list              List stories in story-bank.md (for star)',
    '      --input <file>      Posting JSON file (for confirm-employer)',
    '      --cv-version <n>    Tailored CV version number (for init)',
    '      --root <dir>        Output root override inside workspace (for init)',
    '      --force             Bypass blacklist confirmation gate',
    '      --dry-run           Build apply plan without invoking an agent',
    '      --json              Output structured JSON',
    '  -h, --help              Show this help message',
  ].join('\n');
}

async function runScriptSubcommand({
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
    return emitScriptError(stderr, `Apply script not found: ${scriptPath}`, flags.json);
  }

  const childEnv = {
    ...buildWorkspaceChildEnv(env, active),
    CAREER_OPS_RUNTIME_DIR: runtimeRoot,
  };
  const runner = ctx.runApplyScript ?? runRuntimeScript;
  const result = await runner({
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
        command: 'apply',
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
      command: 'apply',
      subcommand,
      exitCode: 0,
      workspace: workspaceInfo,
      output: stdoutText.trim(),
    }, null, 2)}\n`);
    return 0;
  }

  const message = stderrText.trim() || stdoutText.trim() || `apply ${subcommand} failed with exit status ${exitCode}`;
  return emitScriptJsonFailure(stderr, {
    command: 'apply',
    subcommand,
    exitCode,
    error: message,
    workspace: workspaceInfo,
  });
}

/**
 * Execute `career-ops apply [subcommand|target] [options]`.
 *
 * @param {string[]} positionals
 * @param {Record<string, any>} flags
 * @param {Record<string, any>} ctx
 * @returns {Promise<number>}
 */
export async function handleApply(positionals, flags, ctx) {
  const { cwd, env, stdout, stderr } = ctx;

  let runtimeRoot;
  try {
    runtimeRoot = resolveRuntimeRoot(env, 'apply-scope.mjs');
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

  const applyScope = await loadApplyScope(runtimeRoot);
  const allowedRoots = [runtimeRoot, active.workspace.path];
  const subcommand = APPLY_SUBCOMMANDS.has(positionals[1]) ? positionals[1] : null;

  try {
    if (flags.pdf) assertInsideAllowedRoots(applyScope, allowedRoots, flags.pdf, '--pdf');
    if (flags.cover) assertInsideAllowedRoots(applyScope, allowedRoots, flags.cover, '--cover');
    if (flags.jdFile) assertInsideAllowedRoots(applyScope, allowedRoots, flags.jdFile, '--jd-file');
    if (flags.input) assertInsideAllowedRoots(applyScope, allowedRoots, flags.input, '--input');
    if (flags.root) assertInsideAllowedRoots(applyScope, allowedRoots, flags.root, '--root');
  } catch (err) {
    return emitScriptError(stderr, err.message, flags.json);
  }

  if (subcommand === 'prepare') {
    if (!flags.url || !flags.pdf) {
      return emitScriptError(
        stderr,
        'Missing required flags for "apply prepare": --url <url> and --pdf <path> are required.',
        flags.json,
      );
    }
    const args = ['--url', flags.url, '--pdf', flags.pdf];
    if (flags.cover) args.push('--cover', flags.cover);
    return runScriptSubcommand({
      subcommand: 'prepare',
      scriptName: 'prepare-application.mjs',
      args,
      nativeJson: false,
      active,
      runtimeRoot,
      flags,
      ctx,
    });
  }

  if (subcommand === 'init') {
    const report = flags.report ?? flags.trackerReport;
    const company = flags.company;
    const role = flags.role ?? flags.trackerRole ?? flags.title;
    if (!report || !company || !role) {
      return emitScriptError(
        stderr,
        'Missing required flags for "apply init": --report <N>, --company <name>, and --role <title> are required.',
        flags.json,
      );
    }
    const args = ['--report', String(report), '--company', company, '--role', role, '--init'];
    if (flags.cvVersion) args.push('--version', String(flags.cvVersion));
    if (flags.root) args.push('--root', flags.root);
    return runScriptSubcommand({
      subcommand: 'init',
      scriptName: 'application-artifacts.mjs',
      args,
      nativeJson: true,
      active,
      runtimeRoot,
      flags,
      ctx,
    });
  }

  if (subcommand === 'star') {
    const questionParts = positionals.slice(2);
    const args = [...questionParts];
    if (flags.list) args.push('--list');
    if (flags.jdFile) {
      args.push('--jd', flags.jdFile);
    } else if (flags.jd) {
      try {
        assertInsideAllowedRoots(applyScope, allowedRoots, flags.jd, '--jd');
      } catch (err) {
        return emitScriptError(stderr, err.message, flags.json);
      }
      args.push('--jd', flags.jd);
    }
    if (flags.top) args.push('--top', String(flags.top));
    return runScriptSubcommand({
      subcommand: 'star',
      scriptName: 'match-star.mjs',
      args,
      nativeJson: false,
      active,
      runtimeRoot,
      flags,
      ctx,
    });
  }

  if (subcommand === 'precheck') {
    const company = flags.company;
    const title = flags.title ?? flags.role ?? flags.trackerRole;
    if (!company || !title) {
      return emitScriptError(
        stderr,
        'Missing required flags for "apply precheck": --company <name> and --title <role> are required.',
        flags.json,
      );
    }
    const args = ['--company', company, '--title', title];
    if (flags.req) args.push('--req', flags.req);
    if (flags.url) args.push('--url', flags.url);
    if (flags.json) args.push('--json');
    return runScriptSubcommand({
      subcommand: 'precheck',
      scriptName: 'precheck-duplicate.mjs',
      args,
      nativeJson: true,
      active,
      runtimeRoot,
      flags,
      ctx,
    });
  }

  if (subcommand === 'confirm-employer') {
    if (!flags.input) {
      return emitScriptError(
        stderr,
        'Missing required flag for "apply confirm-employer": --input <posting.json> is required.',
        flags.json,
      );
    }
    const args = ['--input', flags.input];
    if (flags.json) args.push('--json');
    return runScriptSubcommand({
      subcommand: 'confirm-employer',
      scriptName: 'confirm-at-employer.mjs',
      args,
      nativeJson: true,
      active,
      runtimeRoot,
      flags,
      ctx,
    });
  }

  if (subcommand === 'scope') {
    const scopeCmd = positionals[2] ?? 'root';
    const args = [scopeCmd];
    if (positionals[3]) args.push(positionals[3]);
    return runScriptSubcommand({
      subcommand: 'scope',
      scriptName: 'apply-scope.mjs',
      args,
      nativeJson: scopeCmd === 'launch-options',
      active,
      runtimeRoot,
      flags,
      ctx,
    });
  }

  // Default `career-ops apply [report-or-url]`
  const targetArg = positionals[1] ?? null;
  const reportRef = flags.report ?? flags.trackerReport ?? (targetArg && !/^https?:\/\//i.test(targetArg) ? targetArg : null);
  const urlRef = flags.url ?? (targetArg && /^https?:\/\//i.test(targetArg) ? targetArg : null);

  if (reportRef && (isAbsolute(reportRef) || /[\\/]/.test(reportRef))) {
    try {
      assertInsideAllowedRoots(applyScope, [active.workspace.path], reportRef, '--report');
    } catch (err) {
      return emitScriptError(stderr, err.message, flags.json);
    }
  }

  const reportPath = reportRef ? findReportInWorkspace(active.resolved.reportsDir, reportRef) : null;
  const reportMeta = extractReportMeta(reportPath);
  const targetCompany = flags.company || reportMeta.company || null;
  const targetUrl = urlRef || reportMeta.url || null;

  // Blacklist gate (unless --force)
  const blacklistPath = join(active.workspace.path, 'data', 'blacklist.md');
  if (!flags.force && existsSync(blacklistPath) && (targetCompany || targetUrl)) {
    const blacklistText = readFileSync(blacklistPath, 'utf8');
    const hit = checkBlacklistHit(blacklistText, { company: targetCompany, url: targetUrl });
    if (hit) {
      return emitScriptError(
        stderr,
        `needs_confirmation: blacklist "${hit.company}" (since ${hit.since || 'unknown'}): ${hit.reason}. Re-run with --force to override.`,
        flags.json,
      );
    }
  }

  // OpenRouter runner path (`or:apply`)
  if (flags.agent === 'openrouter') {
    if (!reportRef) {
      return emitScriptError(
        stderr,
        'Missing report number for "apply --agent openrouter". Usage: career-ops apply <report_no> --agent openrouter',
        flags.json,
      );
    }
    const scriptPath = join(runtimeRoot, 'openrouter-runner.mjs');
    if (!existsSync(scriptPath)) {
      return emitScriptError(stderr, `OpenRouter runner not found: ${scriptPath}`, flags.json);
    }
    const childEnv = {
      ...buildWorkspaceChildEnv(env, active),
      CAREER_OPS_RUNTIME_DIR: runtimeRoot,
    };
    const runner = ctx.runApplyScript ?? runRuntimeScript;
    const result = await runner({
      subcommand: 'or:apply',
      scriptPath,
      args: ['apply', String(reportRef)],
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

    if (exitCode !== 0) {
      return emitScriptJsonFailure(stderr, {
        command: 'apply',
        agent: 'openrouter',
        exitCode,
        error: stderrText.trim() || stdoutText.trim() || `OpenRouter apply failed with status ${exitCode}`,
        workspace: { path: active.workspace.path, source: active.workspace.source },
      });
    }

    stdout.write(`${JSON.stringify({
      ok: true,
      command: 'apply',
      mode: 'apply',
      agent: 'openrouter',
      draftOnly: true,
      stopBeforeSubmit: true,
      requiresHumanReview: true,
      reportRef,
      reportPath,
      workspace: { path: active.workspace.path, source: active.workspace.source },
      output: stdoutText.trim(),
    }, null, 2)}\n`);
    return 0;
  }

  // Coding-agent apply flow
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

  const permCheck = checkAgentPermissions(activeAgent.agentId, 'apply', env);
  if (!permCheck.sufficient) {
    return emitScriptError(stderr, permCheck.message, flags.json);
  }

  const skillEntrypoint = join(runtimeRoot, '.agents', 'skills', 'career-ops', 'SKILL.md');
  const modeFile = resolveModeFile(runtimeRoot, 'apply');
  const { outputLanguage, marketOverlays } = await readProfileLanguage(runtimeRoot, active.resolved.profile);

  const inputLines = [];
  if (reportRef) inputLines.push(`Report: ${reportRef}${reportPath ? ` (${reportPath})` : ''}`);
  if (targetCompany) inputLines.push(`Company: ${targetCompany}`);
  if (reportMeta.role || flags.role) inputLines.push(`Role: ${flags.role || reportMeta.role}`);
  if (targetUrl) inputLines.push(`URL: ${targetUrl}`);
  if (flags.pdf) inputLines.push(`PDF: ${flags.pdf}`);
  if (flags.cover) inputLines.push(`Cover: ${flags.cover}`);
  if (flags.jd) inputLines.push(`JD:\n${flags.jd}`);
  if (flags.jdFile) inputLines.push(`JD file: ${resolve(active.workspace.path, flags.jdFile)}`);
  inputLines.push(
    '',
    '## Mandatory Apply Gates',
    '- STOP before Submit, Send, or Apply. Never submit an application without the user reviewing it first.',
    '- Respect workspace boundaries: run `node apply-scope.mjs root` and read/write only inside those directories.',
    '- Browser safety: launch Playwright only with `node apply-scope.mjs launch-options`; never call `connectOverCDP` or read `DevToolsActivePort`.',
    '- Run preflight checks (`precheck-duplicate.mjs`, liveness, knock-out scan, immigration-status and prohibited-content warnings) before drafting answers.',
  );

  const prompt = buildSkillPrompt({
    runtimeRoot,
    workspacePath: active.workspace.path,
    skillEntrypoint,
    mode: 'apply',
    modeFile,
    outputLanguage,
    marketOverlays,
    inputText: inputLines.join('\n'),
  });

  if (flags.dryRun) {
    const payload = {
      ok: true,
      command: 'apply',
      mode: 'apply',
      dryRun: true,
      draftOnly: true,
      stopBeforeSubmit: true,
      requiresHumanReview: true,
      workspace: active.workspace,
      agent: activeAgent,
      reportPath,
      targetCompany,
      targetUrl,
      outputLanguage,
      marketOverlays,
      prompt,
    };
    if (flags.json) {
      stdout.write(`${JSON.stringify(payload, null, 2)}\n`);
    } else {
      stdout.write([
        `Apply dry-run (draft-only; stops before Submit/Send/Apply)`,
        `Workspace: ${active.workspace.path}`,
        `Agent: ${activeAgent.agentId}`,
        ...(reportPath ? [`Report: ${reportPath}`] : []),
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
      mode: 'apply',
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
      command: 'apply',
      mode: 'apply',
      dryRun: false,
      draftOnly: true,
      stopBeforeSubmit: true,
      requiresHumanReview: true,
      workspace: active.workspace,
      agent: activeAgent,
      reportPath,
      output: result.output,
    }, null, 2)}\n`);
  } else {
    stdout.write(`${result.output}\n`);
  }
  return 0;
}
