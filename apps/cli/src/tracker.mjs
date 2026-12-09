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

const TRACKER_ACTIONS = new Map([
  ['list', { action: 'query', script: 'tracker.mjs', subcommand: 'query', nativeJson: true }],
  ['query', { action: 'query', script: 'tracker.mjs', subcommand: 'query', nativeJson: true }],
  ['find', { action: 'find', script: 'find.mjs', subcommand: null, nativeJson: true }],
  ['history', { action: 'history', script: 'tracker.mjs', subcommand: 'history', nativeJson: false }],
  ['sync', { action: 'sync', script: 'tracker.mjs', subcommand: 'sync', nativeJson: false }],
  ['set-status', { action: 'set-status', script: 'set-status.mjs', subcommand: null, nativeJson: true }],
  ['status', { action: 'set-status', script: 'set-status.mjs', subcommand: null, nativeJson: true }],
  ['update', { action: 'set-status', script: 'set-status.mjs', subcommand: null, nativeJson: true }],
  ['delete', { action: 'delete', script: 'tracker.mjs', subcommand: 'delete', nativeJson: false }],
  ['normalize', { action: 'normalize', script: 'normalize-statuses.mjs', subcommand: null, nativeJson: false }],
  ['dedup', { action: 'dedup', script: 'dedup-tracker.mjs', subcommand: null, nativeJson: false }],
  ['fix-links', { action: 'fix-links', script: 'fix-report-links.mjs', subcommand: null, nativeJson: false }],
  ['import', { action: 'import', script: 'import-tracker.mjs', subcommand: null, nativeJson: false, forwardConfirm: true }],
  ['closing-soon', { action: 'closing-soon', script: 'closing-soon.mjs', subcommand: null, nativeJson: true, summaryWhenText: true }],
  ['close-stale', { action: 'close-stale', script: 'close-stale.mjs', subcommand: null, nativeJson: true, summaryWhenText: true, forwardConfirm: true }],
  ['reeval', { action: 'reeval', script: 'reeval-candidates.mjs', subcommand: null, nativeJson: true, summaryWhenText: true }],
  ['verify', { action: 'verify', script: 'verify-pipeline.mjs', subcommand: null, nativeJson: false }],
  ['stats', { action: 'stats', script: 'stats.mjs', subcommand: null, nativeJson: false, jsonByDefault: true }],
  ['freshness', { action: 'freshness', script: 'check-table-freshness.mjs', subcommand: null, nativeJson: false, jsonByDefault: true }],
  ['jd-archive', { action: 'jd-archive', script: 'check-jd-archive.mjs', subcommand: null, nativeJson: false, jsonByDefault: true }],
  ['rejection-latency', { action: 'rejection-latency', script: 'rejection-latency.mjs', subcommand: null, nativeJson: false, jsonByDefault: true }],
  ['company-history', { action: 'company-history', script: 'company-history.mjs', subcommand: null, nativeJson: false, jsonByDefault: true }],
  ['interview-jd-terms', { action: 'interview-jd-terms', script: 'interview-jd-terms.mjs', subcommand: null, nativeJson: true }],
]);

const CANONICAL_ACTIONS = [
  'query',
  'find',
  'history',
  'sync',
  'set-status',
  'delete',
  'normalize',
  'dedup',
  'fix-links',
  'import',
  'closing-soon',
  'close-stale',
  'reeval',
  'verify',
  'stats',
  'freshness',
  'jd-archive',
  'rejection-latency',
  'company-history',
  'interview-jd-terms',
];

function parseJsonValue(text) {
  const trimmed = String(text || '').trim();
  if (!trimmed) return null;
  try {
    return JSON.parse(trimmed);
  } catch {
    return null;
  }
}

/**
 * Format help text for `career-ops tracker --help`.
 *
 * @returns {string}
 */
export function formatTrackerHelp() {
  return [
    'Usage:',
    '  career-ops tracker <action> [args] [options]',
    '',
    'Actions:',
    '  list | query [filters]             Query applications from the tracker (default)',
    '  find <query>                       Find applications by tracker#, report#, or company/role',
    '  history <id | --id N>              Show status transition history for an application',
    '  sync [--check]                     Rebuild or check the derived SQLite tracker index',
    '  set-status <selector> <state>      Update application status/notes safely under lock',
    '  delete --num <N> [--dry-run]       Remove an application row by tracker number',
    '  normalize [--dry-run]              Normalize non-canonical statuses in applications.md',
    '  dedup [--dry-run]                  Deduplicate matching company/role entries',
    '  fix-links [--dry-run]              Repair dead single-link Report cells to "—"',
    '  import <export.csv> [--confirm]    Import LinkedIn/ATS CSV rows into applications.md',
    '  closing-soon [--within N]          Surface tracked postings closing within N days',
    '  close-stale [--days N] [--confirm] Close long-silent Applied rows as Discarded',
    '  reeval [--status <list>]           Identify rows needing re-evaluation after profile edits',
    '  verify [--no-hints]                Verify tracker/report/pipeline integrity',
    '  stats [--prune]                    Compute pipeline & application statistics',
    '  freshness [--max-age-months N]     Check freshness of tracker/reference tables',
    '  jd-archive                         Verify archived JD snapshots for reports',
    '  rejection-latency [--threshold N]  Flag slow post-interview employer response times',
    '  company-history [--company <name>] Show per-company responsiveness & reposting cards',
    '  interview-jd-terms [--top N]       Extract recurring JD terms from interviewed roles',
    '',
    'Common options:',
    '  -w, --workspace <path>             Use a specific workspace for this run only',
    '      --json                         Output structured JSON',
    '      --dry-run                      Preview changes without writing',
    '  -h, --help                         Show this help message',
  ].join('\n');
}

/**
 * Execute `career-ops tracker [action] [args] [options]`.
 *
 * @param {string[]} positionals
 * @param {Record<string, any>} flags
 * @param {{
 *   cwd: string,
 *   env: NodeJS.ProcessEnv,
 *   stdout: { write: (s: string) => void },
 *   stderr: { write: (s: string) => void },
 *   trackerArgs?: string[],
 *   runTrackerScript?: (opts: {
 *     action: string,
 *     scriptPath: string,
 *     args: string[],
 *     cwd: string,
 *     env: NodeJS.ProcessEnv,
 *   }) => Promise<{ status: number, stdout: string, stderr: string }>,
 * }} ctx
 * @returns {Promise<number>}
 */
export async function handleTracker(positionals, flags, ctx) {
  const { cwd, env, stdout, stderr } = ctx;
  const rawAction = positionals[1] ?? 'list';
  const spec = TRACKER_ACTIONS.get(rawAction);

  if (!spec) {
    return emitScriptError(
      stderr,
      `Unknown tracker action: "${rawAction}". Expected one of: ${CANONICAL_ACTIONS.join(', ')}.`,
      flags.json,
    );
  }

  let runtimeRoot;
  try {
    runtimeRoot = resolveRuntimeRoot(env, 'tracker.mjs');
  } catch (err) {
    return emitScriptError(stderr, err.message, flags.json);
  }

  const scriptPath = join(runtimeRoot, spec.script);
  if (!existsSync(scriptPath)) {
    return emitScriptError(stderr, `Tracker script not found: ${scriptPath}`, flags.json);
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
  const extraPositionals = positionals.slice(2);
  const childArgs = [
    ...(spec.subcommand ? [spec.subcommand] : []),
    ...extraPositionals,
    ...(ctx.trackerArgs ?? []),
  ];

  if (spec.forwardConfirm && flags.yes && !childArgs.includes('--confirm')) {
    childArgs.push('--confirm');
  }

  if (spec.nativeJson) {
    if (flags.json && !childArgs.includes('--json')) {
      childArgs.push('--json');
    } else if (!flags.json && spec.summaryWhenText && !childArgs.includes('--summary')) {
      childArgs.push('--summary');
    }
  } else if (spec.jsonByDefault && !flags.json && !childArgs.includes('--summary')) {
    childArgs.push('--summary');
  }

  const runner = ctx.runTrackerScript ?? runRuntimeScript;
  const result = await runner({
    action: spec.action,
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

  const workspaceInfo = {
    path: active.workspace.path,
    source: active.workspace.source,
  };
  const resolvedPaths = {
    tracker: active.resolved.tracker,
    dataRoot: active.resolved.dataRoot,
    reportsDir: active.resolved.reportsDir,
  };

  if (spec.nativeJson || spec.jsonByDefault) {
    const parsed = parseJsonValue(stdoutText);
    if (exitCode === 0 && parsed !== null) {
      const payload = Array.isArray(parsed)
        ? {
            ok: true,
            action: spec.action,
            exitCode: 0,
            workspace: workspaceInfo,
            resolved: resolvedPaths,
            count: parsed.length,
            data: parsed,
          }
        : {
            ok: true,
            action: spec.action,
            exitCode: 0,
            workspace: workspaceInfo,
            resolved: resolvedPaths,
            data: parsed,
          };
      stdout.write(`${JSON.stringify(payload, null, 2)}\n`);
      return 0;
    }

    const emptyArrayMsg = Array.isArray(parsed) && parsed.length === 0
      ? 'No matching applications found.'
      : null;
    const message = (parsed && !Array.isArray(parsed) && parsed.error)
      || stderrText.trim()
      || emptyArrayMsg
      || stdoutText.trim()
      || `Tracker ${spec.action} failed with exit status ${exitCode}`;
    return emitScriptJsonFailure(stderr, {
      action: spec.action,
      exitCode,
      error: message,
      workspace: workspaceInfo,
      resolved: resolvedPaths,
      ...(parsed !== null ? { data: parsed } : {}),
    });
  }

  if (exitCode === 0) {
    stdout.write(`${JSON.stringify({
      ok: true,
      action: spec.action,
      exitCode: 0,
      workspace: workspaceInfo,
      resolved: resolvedPaths,
      output: stdoutText.trim(),
    }, null, 2)}\n`);
    return 0;
  }

  const message = stderrText.trim()
    || stdoutText.trim()
    || `Tracker ${spec.action} failed with exit status ${exitCode}`;
  return emitScriptJsonFailure(stderr, {
    action: spec.action,
    exitCode,
    error: message,
    workspace: workspaceInfo,
    resolved: resolvedPaths,
  });
}
