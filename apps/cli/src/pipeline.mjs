import { join } from 'node:path';
import { executeWorkspaceScript } from './runtime-script.mjs';
import { handleSkill } from './skill.mjs';

/**
 * Format help text for `career-ops pipeline --help`.
 *
 * @returns {string}
 */
export function formatPipelineHelp() {
  return [
    'Usage:',
    '  career-ops pipeline [inbox-file] [options]   Process pending URLs from data/pipeline.md',
    '  career-ops pipeline reconcile [options]      Move batch-processed offers to Processed',
    '  career-ops pipeline rank [options]           Opt-in LLM relevance re-ranker for Pending rows',
    '  career-ops pipeline liveness [options]       Check liveness of Pending pipeline entries',
    '  career-ops pipeline prescore <jd-file>       Zero-token heuristic pre-score gate',
    '  career-ops pipeline guard [options]          Run posting-guard untrusted-input sanitizer',
    '',
    'Options:',
    '  -w, --workspace <path>     Use a specific workspace for this run only',
    '  -a, --agent <id>           Coding agent (use `--agent openrouter` for OpenRouter runner)',
    '      --one                  Process only 1 pending entry (with --agent openrouter)',
    '      --dry-run              Preview changes without writing files or invoking agent',
    '      --state <path>         Path to batch-state.tsv (reconcile)',
    '      --pipeline <path>      Path to pipeline.md (reconcile)',
    '      --limit <n>            Max entries to rank (rank)',
    '      --url <url>            Target URL (rank/prescore)',
    '      --cli <name>           Force CLI for rank-pipeline',
    '      --model <name>         Model name for rank-pipeline',
    '      --json                 Output structured JSON',
    '  -h, --help                 Show this help message',
  ].join('\n');
}

function pipelineResolvedPaths(active, childEnv) {
  return {
    dataRoot: active.resolved.dataRoot,
    tracker: active.resolved.tracker,
    pipeline: childEnv.CAREER_OPS_PIPELINE || join(active.workspace.path, 'data', 'pipeline.md'),
  };
}

/**
 * Execute `career-ops pipeline [action] [options]`.
 *
 * @param {string[]} positionals
 * @param {Record<string, any>} flags
 * @param {any} ctx
 * @returns {Promise<number>}
 */
export async function handlePipeline(positionals, flags, ctx) {
  const sub = positionals[1] ?? null;
  const passthrough = ctx.passthroughArgs ?? [];

  if (sub === 'reconcile') {
    const args = [...positionals.slice(2), ...passthrough];
    return executeWorkspaceScript({
      command: 'pipeline',
      action: 'reconcile',
      scriptFile: 'reconcile-pipeline.mjs',
      args,
      flags,
      ctx,
      runner: ctx.runPipelineScript,
      nativeJson: false,
      resolvedPaths: pipelineResolvedPaths,
    });
  }

  if (sub === 'rank') {
    const args = [...positionals.slice(2), ...passthrough];
    return executeWorkspaceScript({
      command: 'pipeline',
      action: 'rank',
      scriptFile: 'rank-pipeline.mjs',
      args,
      flags,
      ctx,
      runner: ctx.runPipelineScript,
      nativeJson: false,
      resolvedPaths: pipelineResolvedPaths,
    });
  }

  if (sub === 'liveness') {
    const extra = [...positionals.slice(2), ...passthrough];
    const args = extra.includes('--pipeline') ? extra : ['--pipeline', ...extra];
    return executeWorkspaceScript({
      command: 'pipeline',
      action: 'liveness',
      scriptFile: 'check-liveness.mjs',
      args,
      flags,
      ctx,
      runner: ctx.runPipelineScript,
      nativeJson: false,
      resolvedPaths: pipelineResolvedPaths,
    });
  }

  if (sub === 'prescore') {
    const args = [...positionals.slice(2), ...passthrough];
    const isSummary = args.includes('--summary');
    return executeWorkspaceScript({
      command: 'pipeline',
      action: 'prescore',
      scriptFile: 'prescore.mjs',
      args,
      flags,
      ctx,
      runner: ctx.runPipelineScript,
      nativeJson: !isSummary,
      resolvedPaths: pipelineResolvedPaths,
    });
  }

  if (sub === 'guard') {
    const args = [...positionals.slice(2), ...passthrough];
    return executeWorkspaceScript({
      command: 'pipeline',
      action: 'guard',
      scriptFile: 'posting-guard.mjs',
      args,
      flags,
      ctx,
      runner: ctx.runPipelineScript,
      nativeJson: true,
      appendJsonFlag: true,
      resolvedPaths: pipelineResolvedPaths,
    });
  }

  if (flags.agent === 'openrouter') {
    const args = ['pipeline'];
    if (flags.one || passthrough.includes('--one') || passthrough.includes('-1')) {
      args.push('--one');
    }
    return executeWorkspaceScript({
      command: 'pipeline',
      action: 'openrouter',
      scriptFile: 'openrouter-runner.mjs',
      args,
      flags,
      ctx,
      runner: ctx.runPipelineScript,
      nativeJson: false,
      resolvedPaths: pipelineResolvedPaths,
    });
  }

  const inputs = sub === 'run' ? positionals.slice(2) : positionals.slice(1);
  return handleSkill(['skill', 'run', 'pipeline', ...inputs], flags, ctx);
}
