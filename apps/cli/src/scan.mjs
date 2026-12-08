import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { resolveActiveWorkspace } from './workspace.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const DEFAULT_RUNTIME_ROOT = resolve(__dirname, '..', '..', '..');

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

function resolveRuntimeRoot(env = process.env) {
  const candidate = env.CAREER_OPS_RUNTIME_DIR?.trim()
    ? resolve(env.CAREER_OPS_RUNTIME_DIR.trim())
    : DEFAULT_RUNTIME_ROOT;
  if (!existsSync(join(candidate, 'scan.mjs'))) {
    throw new Error(
      `career-ops runtime scripts not found at ${candidate}. Run from a career-ops checkout or set CAREER_OPS_RUNTIME_DIR.`,
    );
  }
  return candidate;
}

function normalizeTargetName(rawTarget) {
  if (!rawTarget) return 'portals';
  if (rawTarget === 'default') return 'portals';
  if (rawTarget === 'ats-full') return 'full';
  return rawTarget;
}

function buildChildEnv(env, active) {
  const workspacePath = active.workspace.path;
  return {
    ...env,
    CAREER_OPS_DATA_DIR: workspacePath,
    CAREER_OPS_ROOT: workspacePath,
    CAREER_OPS_TRACKER: active.resolved.tracker,
    CAREER_OPS_PORTALS: active.resolved.portals,
    CAREER_OPS_PROFILE: active.resolved.profile,
  };
}

function defaultRunScan({ scriptPath, args, cwd, env }) {
  const res = spawnSync(process.execPath, [scriptPath, ...args], {
    cwd,
    env,
    encoding: 'utf8',
    maxBuffer: 32 * 1024 * 1024,
  });
  if (res.error) {
    return {
      status: 1,
      stdout: String(res.stdout || ''),
      stderr: String(res.stderr || '') || res.error.message,
    };
  }
  return {
    status: typeof res.status === 'number' ? res.status : 1,
    stdout: String(res.stdout || ''),
    stderr: String(res.stderr || ''),
  };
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

function emitJsonFailure(stderr, { target, exitCode, error, workspace, resolved }) {
  stderr.write(`${JSON.stringify({
    ok: false,
    target,
    exitCode,
    error,
    workspace,
    resolved,
  }, null, 2)}\n`);
  return exitCode || 1;
}

function emitScanError(stderr, message, json) {
  if (json) {
    stderr.write(`${JSON.stringify({ ok: false, error: message })}\n`);
  } else {
    stderr.write(`${message}\n`);
  }
  return 1;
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
    return emitScanError(
      stderr,
      `Unknown scan target: "${rawTarget}". Expected one of: ${CANONICAL_TARGETS.join(', ')}.`,
      flags.json,
    );
  }

  const target = normalizeTargetName(rawTarget);

  let runtimeRoot;
  try {
    runtimeRoot = resolveRuntimeRoot(env);
  } catch (err) {
    return emitScanError(stderr, err.message, flags.json);
  }

  const scriptPath = join(runtimeRoot, targetSpec.script);
  if (!existsSync(scriptPath)) {
    return emitScanError(stderr, `Scan script not found: ${scriptPath}`, flags.json);
  }

  let active;
  try {
    active = resolveActiveWorkspace(cwd, env, flags.workspace);
  } catch (err) {
    return emitScanError(stderr, err.message, flags.json);
  }

  if (!active.workspace.exists) {
    return emitScanError(
      stderr,
      'No active workspace configured. Run "career-ops init <path>" or pass "--workspace <path>".',
      flags.json,
    );
  }

  const childEnv = buildChildEnv(env, active);
  const childArgs = [...(ctx.scanArgs ?? [])];
  if (flags.json && targetSpec.nativeJson && !childArgs.includes('--json')) {
    childArgs.push('--json');
  }

  const runner = ctx.runScan ?? defaultRunScan;
  const result = await runner({
    target,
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

  if (targetSpec.nativeJson) {
    const receipt = parseJsonReceipt(stdoutText);
    if (receipt) {
      stdout.write(`${JSON.stringify({
        ok: exitCode === 0,
        target,
        exitCode,
        workspace: workspaceInfo,
        resolved: resolvedPaths,
        receipt,
      }, null, 2)}\n`);
      return exitCode;
    }

    const message = stderrText.trim() || stdoutText.trim() || `Scan failed with exit status ${exitCode}`;
    return emitJsonFailure(stderr, {
      target,
      exitCode,
      error: message,
      workspace: workspaceInfo,
      resolved: resolvedPaths,
    });
  }

  if (exitCode === 0) {
    stdout.write(`${JSON.stringify({
      ok: true,
      target,
      exitCode: 0,
      workspace: workspaceInfo,
      resolved: resolvedPaths,
      output: stdoutText.trim(),
    }, null, 2)}\n`);
    return 0;
  }

  const message = stderrText.trim() || stdoutText.trim() || `Scan failed with exit status ${exitCode}`;
  return emitJsonFailure(stderr, {
    target,
    exitCode,
    error: message,
    workspace: workspaceInfo,
    resolved: resolvedPaths,
  });
}
