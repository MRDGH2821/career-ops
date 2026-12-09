import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  emitScriptError,
  executeWorkspaceScript,
  resolveRuntimeRoot,
} from './runtime-script.mjs';
import { handleSkill } from './skill.mjs';
import { resolveActiveWorkspace } from './workspace.mjs';

/**
 * Format help text for `career-ops triage --help`.
 *
 * @returns {string}
 */
export function formatTriageHelp() {
  return [
    'Usage:',
    '  career-ops triage [url] [options]              Rapid first-pass score using modes/_brief.md',
    '  career-ops triage prescore <jd-file> [options] Zero-token heuristic pre-score (prescore.mjs)',
    '  career-ops triage guard [options]              Sanitize untrusted posting text (posting-guard.mjs)',
    '  career-ops triage rank [options]               Opt-in LLM relevance re-ranker (rank-pipeline.mjs)',
    '  career-ops triage discard-analytics [options]  Analyze discard log (discard-analytics.mjs)',
    '',
    'Options:',
    '  -w, --workspace <path>     Use a specific workspace for this run only',
    '  -a, --agent <id>           Use a specific coding agent for this run only',
    '      --url <url>            Job posting URL to triage',
    '      --jd <text>            Job description text to triage',
    '      --jd-file <path>       File containing job description text',
    '      --dry-run              Preview without invoking agent',
    '      --force                Run triage even if modes/_brief.md is missing',
    '      --json                 Output structured JSON',
    '  -h, --help                 Show this help message',
  ].join('\n');
}

function triageResolvedPaths(active, childEnv) {
  return {
    dataRoot: active.resolved.dataRoot,
    brief: join(active.workspace.path, 'modes', '_brief.md'),
    discardLog: childEnv.CAREER_OPS_DISCARD_LOG || join(active.workspace.path, 'data', 'discard.log'),
    pipeline: childEnv.CAREER_OPS_PIPELINE || join(active.workspace.path, 'data', 'pipeline.md'),
  };
}

/**
 * Execute `career-ops triage [action] [options]`.
 *
 * @param {string[]} positionals
 * @param {Record<string, any>} flags
 * @param {any} ctx
 * @returns {Promise<number>}
 */
export async function handleTriage(positionals, flags, ctx) {
  const { cwd, env, stderr } = ctx;
  const sub = positionals[1] ?? null;
  const passthrough = ctx.passthroughArgs ?? [];

  if (sub === 'prescore') {
    const args = [...positionals.slice(2), ...passthrough];
    const isSummary = args.includes('--summary');
    return executeWorkspaceScript({
      command: 'triage',
      action: 'prescore',
      scriptFile: 'prescore.mjs',
      args,
      flags,
      ctx,
      runner: ctx.runTriageScript,
      nativeJson: !isSummary,
      resolvedPaths: triageResolvedPaths,
    });
  }

  if (sub === 'guard') {
    const args = [...positionals.slice(2), ...passthrough];
    return executeWorkspaceScript({
      command: 'triage',
      action: 'guard',
      scriptFile: 'posting-guard.mjs',
      args,
      flags,
      ctx,
      runner: ctx.runTriageScript,
      nativeJson: true,
      appendJsonFlag: true,
      resolvedPaths: triageResolvedPaths,
    });
  }

  if (sub === 'rank') {
    const args = [...positionals.slice(2), ...passthrough];
    return executeWorkspaceScript({
      command: 'triage',
      action: 'rank',
      scriptFile: 'rank-pipeline.mjs',
      args,
      flags,
      ctx,
      runner: ctx.runTriageScript,
      nativeJson: false,
      resolvedPaths: triageResolvedPaths,
    });
  }

  if (sub === 'discard-analytics' || sub === 'analytics') {
    const args = [...positionals.slice(2), ...passthrough];
    return executeWorkspaceScript({
      command: 'triage',
      action: 'discard-analytics',
      scriptFile: 'discard-analytics.mjs',
      args,
      flags,
      ctx,
      runner: ctx.runTriageScript,
      nativeJson: false,
      resolvedPaths: triageResolvedPaths,
    });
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

  const briefPath = join(active.workspace.path, 'modes', '_brief.md');
  if (!existsSync(briefPath) && !flags.force) {
    return emitScriptError(
      stderr,
      `Triage requires ${briefPath}. Create it from modes/_brief.template.md (or run "career-ops evaluate" for full evaluation, or pass --force).`,
      flags.json,
    );
  }

  // Run deterministic posting-guard on inline or file-based JD text before passing to agent
  let nextFlags = flags;
  let rawJd = flags.jd || '';
  if (!rawJd && flags.jdFile) {
    const jdFilePath = resolve(cwd, flags.jdFile);
    if (!existsSync(jdFilePath)) {
      return emitScriptError(stderr, `JD file not found: ${jdFilePath}`, flags.json);
    }
    rawJd = readFileSync(jdFilePath, 'utf8');
  }
  if (rawJd) {
    try {
      const runtimeRoot = resolveRuntimeRoot(env, 'posting-guard.mjs');
      const { guard } = await import(pathToFileURL(join(runtimeRoot, 'posting-guard.mjs')).href);
      const guarded = guard(rawJd);
      nextFlags = { ...flags, jd: guarded.clean };
    } catch (err) {
      return emitScriptError(stderr, err.message, flags.json);
    }
  }

  const inputs = sub === 'run' ? positionals.slice(2) : positionals.slice(1);
  return handleSkill(['skill', 'run', 'triage', ...inputs], nextFlags, ctx);
}
