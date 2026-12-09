import { join } from 'node:path';
import { executeWorkspaceScript } from './runtime-script.mjs';

/**
 * Format help text for `career-ops liveness --help`.
 *
 * @returns {string}
 */
export function formatLivenessHelp() {
  return [
    'Usage:',
    '  career-ops liveness [urls...] [options]',
    '',
    'Options:',
    '  -w, --workspace <path>       Use a specific workspace for this run only',
    '      --file <path>            Read URLs from a file (one per line)',
    '      --pipeline               Check open Pending rows in data/pipeline.md',
    '      --tracker                Check postings from tracker rows',
    '      --status <list>          Filter tracker rows by status (with --tracker)',
    '      --discard-expired        Dry-run discarding expired rows',
    '      --apply                  Apply expired discards / pipeline closures',
    '      --throttle [ms]          Jittered delay between checks',
    '      --no-fallback            Skip Playwright fallback when ATS API is null',
    '      --no-record              Do not write to scan-history',
    '      --json                   Output structured JSON',
    '  -h, --help                   Show this help message',
  ].join('\n');
}

/**
 * Execute `career-ops liveness [urls...] [options]`.
 *
 * @param {string[]} positionals
 * @param {Record<string, any>} flags
 * @param {any} ctx
 * @returns {Promise<number>}
 */
export async function handleLiveness(positionals, flags, ctx) {
  const args = [...positionals.slice(1), ...(ctx.passthroughArgs ?? [])];
  return executeWorkspaceScript({
    command: 'liveness',
    action: 'check',
    scriptFile: 'check-liveness.mjs',
    args,
    flags,
    ctx,
    runner: ctx.runLivenessScript,
    nativeJson: false,
    resolvedPaths: (active, childEnv) => ({
      dataRoot: active.resolved.dataRoot,
      tracker: active.resolved.tracker,
      pipeline: childEnv.CAREER_OPS_PIPELINE || join(active.workspace.path, 'data', 'pipeline.md'),
      livenessLog: childEnv.CAREER_OPS_LIVENESS_LOG || join(active.workspace.path, 'data', 'liveness-checks.tsv'),
    }),
  });
}
