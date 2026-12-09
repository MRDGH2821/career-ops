import { existsSync } from 'node:fs';
import { join } from 'node:path';
import {
  buildWorkspaceChildEnv,
  emitScriptError,
  emitScriptJsonFailure,
  resolveRuntimeRoot,
  runRuntimeScript,
} from './runtime-script.mjs';
import { resolveActiveWorkspace } from './workspace.mjs';

const SCAN_TARGETS = new Map([
  ['portals', { script: 'scan.mjs', nativeJson: true, description: 'Configured portals.yml companies and job boards' }],
  ['default', { script: 'scan.mjs', nativeJson: true, description: 'Alias for portals' }],
  ['full', { script: 'scan-ats-full.mjs', nativeJson: true, description: 'Full ATS directory sweep' }],
  ['ats-full', { script: 'scan-ats-full.mjs', nativeJson: true, description: 'Alias for full' }],
  ['hn', { script: 'scan-hn.mjs', nativeJson: false, description: 'Hacker News Who is Hiring scan' }],
  ['interamt', { script: 'scan-interamt.mjs', nativeJson: false, description: 'Interamt public-sector portal scan' }],
  ['dayforce', { script: 'scan-dayforce.mjs', nativeJson: false, description: 'Dayforce HCM board scan' }],
  ['topdev', { script: 'scan-topdev.mjs', nativeJson: false, description: 'TopDev board scan' }],
  ['seek', { script: 'scan-seek.mjs', nativeJson: false, description: 'SEEK AU/NZ board scan' }],
]);

const CANONICAL_TARGETS = ['portals', 'full', 'hn', 'interamt', 'dayforce', 'topdev', 'seek'];

function normalizeTargetName(rawTarget) {
  if (!rawTarget) return 'portals';
  if (rawTarget === 'default') return 'portals';
  if (rawTarget === 'ats-full') return 'full';
  return rawTarget;
}

function parseJsonReceipt(stdoutText) {
  const lines = String(stdoutText || '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  for (let i = lines.length - 1; i >= 0; i -= 1) {
    try {
      const parsed = JSON.parse(lines[i]);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed;
      }
    } catch {
      // Continue searching backwards in case earlier output was non-JSON.
    }
  }
  return null;
}

/**
 * Format help text for `career-ops scan --help`.
 *
 * @returns {string}
 */
export function formatScanHelp() {
  return [
    'Usage:',
    '  career-ops scan [target] [options]',
    '',
    'Targets:',
    '  portals (default)  Scan configured companies and boards in portals.yml',
    '  full               Full ATS directory sweep (scan-ats-full.mjs)',
    '  hn                 Hacker News Who is Hiring scan',
    '  interamt           Interamt public-sector portal scan',
    '  dayforce           Dayforce HCM board scan',
    '  topdev             TopDev board scan',
    '  seek               SEEK AU/NZ board scan',
    '',
    'Options:',
    '  -w, --workspace <path>       Use a specific workspace for this run only',
    '  -a, --agent <id>             Use openrouter (`--agent openrouter`) for OpenRouter scan',
    '      --dry-run                Preview without writing pipeline.md or scan-history.tsv',
    '      --company <name>         Scan a single company (portals)',
    '      --since <days>           Postings from the last N days',
    '      --posted-after <date>    Absolute lower bound on posting date (portals)',
    '      --posted-before <date>   Absolute upper bound on posting date (portals)',
    '      --verify                 Verify liveness before adding (portals)',
    '      --headed-fallback        Retry anti-bot challenges in headed browser (portals)',
    '      --throttle [ms]          Jittered delay between browser checks (portals)',
    '      --rediscover-404         Re-verify tracked URLs that 404/410 (portals)',
    '      --include-blacklisted    Include blacklisted matches annotated',
    '      --ats <list>             Subset of ATS sources (full)',
    '      --vendors <list>         Alias for --ats (full)',
    '      --skip-vendors <list>    Exclude ATS sources (full)',
    '      --seeds <list>           Seed sources (full)',
    '      --limit <n>              Max companies per ATS (full)',
    '      --liveness               Playwright-verify matches (full)',
    '      --resume                 Resume interrupted full sweep (full)',
    '      --resume-if-compatible   Resume full sweep when compatible (full)',
    '      --quiet                  Suppress footer (portals)',
    '      --json                   Output structured JSON',
    '  -h, --help                   Show this help message',
  ].join('\n');
}

/**
 * Execute `career-ops scan [target] [options]`.
 *
 * @param {string[]} positionals
 * @param {Record<string, any>} flags
 * @param {{
 *   cwd: string,
 *   env: NodeJS.ProcessEnv,
 *   stdout: { write: (s: string) => void },
 *   stderr: { write: (s: string) => void },
 *   scanArgs?: string[],
 *   runScan?: (opts: {
 *     target: string,
 *     scriptPath: string,
 *     args: string[],
 *     cwd: string,
 *     env: NodeJS.ProcessEnv,
 *   }) => Promise<{ status: number, stdout: string, stderr: string }>,
 * }} ctx
 * @returns {Promise<number>}
 */
export async function handleScan(positionals, flags, ctx) {
  const { cwd, env, stdout, stderr } = ctx;
  const rawTarget = positionals[1] ?? null;
  const targetSpec = rawTarget ? SCAN_TARGETS.get(rawTarget) : SCAN_TARGETS.get('portals');

  if (!targetSpec) {
    return emitScriptError(
      stderr,
      `Unknown scan target: "${rawTarget}". Expected one of: ${CANONICAL_TARGETS.join(', ')}.`,
      flags.json,
    );
  }

  const target = normalizeTargetName(rawTarget);
  const useOpenRouter = flags.agent === 'openrouter';

  if (useOpenRouter && target !== 'portals') {
    return emitScriptError(
      stderr,
      `OpenRouter scan only supports the default portals target (got "${target}").`,
      flags.json,
    );
  }

  let runtimeRoot;
  try {
    runtimeRoot = resolveRuntimeRoot(env, useOpenRouter ? 'openrouter-runner.mjs' : 'scan.mjs');
  } catch (err) {
    return emitScriptError(stderr, err.message, flags.json);
  }

  const scriptFile = useOpenRouter ? 'openrouter-runner.mjs' : targetSpec.script;
  const scriptPath = join(runtimeRoot, scriptFile);
  if (!existsSync(scriptPath)) {
    return emitScriptError(stderr, `Scan script not found: ${scriptPath}`, flags.json);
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

  const childEnv = buildWorkspaceChildEnv(env, active);
  const nativeJson = useOpenRouter ? false : targetSpec.nativeJson;
  const childArgs = useOpenRouter ? ['scan'] : [...(ctx.scanArgs ?? [])];
  if (flags.json && nativeJson && !childArgs.includes('--json')) {
    childArgs.push('--json');
  }

  const effectiveTarget = useOpenRouter ? 'openrouter' : target;
  const runner = ctx.runScan ?? runRuntimeScript;
  const result = await runner({
    target: effectiveTarget,
    scriptPath,
    args: childArgs,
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

  const resolvedPaths = {
    portals: active.resolved.portals,
    tracker: active.resolved.tracker,
    scanHistory: childEnv.CAREER_OPS_SCAN_HISTORY || join(active.workspace.path, 'data', 'scan-history.tsv'),
    pipeline: childEnv.CAREER_OPS_PIPELINE || join(active.workspace.path, 'data', 'pipeline.md'),
  };

  const workspaceInfo = {
    path: active.workspace.path,
    source: active.workspace.source,
  };

  if (nativeJson) {
    const receipt = parseJsonReceipt(stdoutText);
    if (receipt) {
      stdout.write(`${JSON.stringify({
        ok: exitCode === 0,
        target: effectiveTarget,
        exitCode,
        workspace: workspaceInfo,
        resolved: resolvedPaths,
        receipt,
      }, null, 2)}\n`);
      return exitCode;
    }

    const message = stderrText.trim() || stdoutText.trim() || `Scan failed with exit status ${exitCode}`;
    return emitScriptJsonFailure(stderr, {
      target: effectiveTarget,
      exitCode,
      error: message,
      workspace: workspaceInfo,
      resolved: resolvedPaths,
    });
  }

  if (exitCode === 0) {
    stdout.write(`${JSON.stringify({
      ok: true,
      target: effectiveTarget,
      exitCode: 0,
      workspace: workspaceInfo,
      resolved: resolvedPaths,
      output: stdoutText.trim(),
    }, null, 2)}\n`);
    return 0;
  }

  const message = stderrText.trim() || stdoutText.trim() || `Scan failed with exit status ${exitCode}`;
  return emitScriptJsonFailure(stderr, {
    target: effectiveTarget,
    exitCode,
    error: message,
    workspace: workspaceInfo,
    resolved: resolvedPaths,
  });
}
