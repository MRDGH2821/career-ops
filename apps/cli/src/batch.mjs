import { join } from 'node:path';
import { executeWorkspaceScript } from './runtime-script.mjs';
import { handleSkill } from './skill.mjs';

/**
 * Format help text for `career-ops batch --help`.
 *
 * @returns {string}
 */
export function formatBatchHelp() {
  return [
    'Usage:',
    '  career-ops batch [options]                     Run batch processing workflow via agent',
    '  career-ops batch discard-analytics [options]   Analyze batch discard log (discard-analytics.mjs)',
    '  career-ops batch reconcile [options]           Move batch-processed offers to Processed',
    '  career-ops batch reserve [--count <n>]         Reserve atomic report numbers (reserve-report-num.mjs)',
    '',
    'Options:',
    '  -w, --workspace <path>     Use a specific workspace for this run only',
    '  -a, --agent <id>           Use a specific coding agent for this run only',
    '      --dry-run              Preview without invoking agent or writing files',
    '      --log <path>           Path to discard.log (discard-analytics)',
    '      --reason <pattern>     Filter discard log by reason (discard-analytics)',
    '      --top <n>              Top N entries (discard-analytics)',
    '      --since <YYYY-MM-DD>   Filter discard log since date (discard-analytics)',
    '      --json                 Output structured JSON',
    '  -h, --help                 Show this help message',
  ].join('\n');
}

function batchResolvedPaths(active, childEnv) {
  return {
    dataRoot: active.resolved.dataRoot,
    tracker: active.resolved.tracker,
    pipeline: childEnv.CAREER_OPS_PIPELINE || join(active.workspace.path, 'data', 'pipeline.md'),
    reportsDir: active.resolved.reportsDir,
  };
}

/**
 * Execute `career-ops batch [action] [options]`.
 *
 * @param {string[]} positionals
 * @param {Record<string, any>} flags
 * @param {any} ctx
 * @returns {Promise<number>}
 */
export async function handleBatch(positionals, flags, ctx) {
  const sub = positionals[1] ?? null;
  const passthrough = ctx.passthroughArgs ?? [];

  if (sub === 'discard-analytics' || sub === 'analytics') {
    const args = [...positionals.slice(2), ...passthrough];
    return executeWorkspaceScript({
      command: 'batch',
      action: 'discard-analytics',
      scriptFile: 'discard-analytics.mjs',
      args,
      flags,
      ctx,
      runner: ctx.runBatchScript,
      nativeJson: false,
      resolvedPaths: batchResolvedPaths,
    });
  }

  if (sub === 'reconcile') {
    const args = [...positionals.slice(2), ...passthrough];
    return executeWorkspaceScript({
      command: 'batch',
      action: 'reconcile',
      scriptFile: 'reconcile-pipeline.mjs',
      args,
      flags,
      ctx,
      runner: ctx.runBatchScript,
      nativeJson: false,
      resolvedPaths: batchResolvedPaths,
    });
  }

  if (sub === 'reserve') {
    const args = [...positionals.slice(2), ...passthrough];
    return executeWorkspaceScript({
      command: 'batch',
      action: 'reserve',
      scriptFile: 'reserve-report-num.mjs',
      args,
      flags,
      ctx,
      runner: ctx.runBatchScript,
      nativeJson: false,
      resolvedPaths: batchResolvedPaths,
    });
  }

  const inputs = sub === 'run' ? positionals.slice(2) : positionals.slice(1);
  return handleSkill(['skill', 'run', 'batch', ...inputs], flags, ctx);
}
