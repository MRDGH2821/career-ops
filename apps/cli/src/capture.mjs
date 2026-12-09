import { join } from 'node:path';
import { executeWorkspaceScript } from './runtime-script.mjs';

/**
 * Format help text for `career-ops capture --help`.
 *
 * @returns {string}
 */
export function formatCaptureHelp() {
  return [
    'Usage:',
    '  career-ops capture [options]               Capture a posting into data/pipeline.md & jds/',
    '  career-ops capture --server [options]      Start the localhost capture extension receiver',
    '  career-ops capture --archive [url|options] Archive a live posting or pipeline URLs as PDF',
    '',
    'Capture options:',
    '      --url <url>            Posting URL to capture (http/https)',
    '      --text-file <path>     Read JD text from file ("-" for stdin)',
    '      --company <name>       Override derived company name',
    '      --role <name>          Override derived role title',
    '      --title <text>         Page title used to derive company and role',
    '      --find <url>           Print existing capture stored for URL',
    '      --commit               Stage capture + data/pipeline.md and commit',
    '      --push                 With --commit, also push to remote',
    '',
    'Server options (--server):',
    '      --port <n>             Port to listen on (default: 7788)',
    '      --host <addr>          Interface to bind (default: 127.0.0.1)',
    '      --no-eval              Do not launch evaluations on capture',
    '',
    'Archive options (--archive):',
    '      --report <num>         Key archived PDF to a report/tracker number',
    '      --pipeline             Archive all pending (- [ ]) entries in data/pipeline.md',
    '      --dry-run              Preview archive filename without saving',
    '',
    'Common options:',
    '  -w, --workspace <path>     Use a specific workspace for this run only',
    '      --json                 Output structured JSON',
    '  -h, --help                 Show this help message',
  ].join('\n');
}

function captureResolvedPaths(active, childEnv) {
  return {
    dataRoot: active.resolved.dataRoot,
    pipeline: childEnv.CAREER_OPS_PIPELINE || join(active.workspace.path, 'data', 'pipeline.md'),
    jdsDir: join(active.workspace.path, 'jds'),
  };
}

/**
 * Execute `career-ops capture [options]`.
 *
 * @param {string[]} positionals
 * @param {Record<string, any>} flags
 * @param {any} ctx
 * @returns {Promise<number>}
 */
export async function handleCapture(positionals, flags, ctx) {
  const sub = positionals[1] ?? null;
  const extraPositionals = sub === 'server' || sub === 'archive' || sub === 'add'
    ? positionals.slice(2)
    : positionals.slice(1);
  const passthrough = ctx.passthroughArgs ?? [];

  if (flags.server || sub === 'server') {
    const args = [...extraPositionals, ...passthrough.filter((a) => a !== '--server')];
    return executeWorkspaceScript({
      command: 'capture',
      action: 'server',
      scriptFile: 'capture-server.mjs',
      args,
      flags,
      ctx,
      runner: ctx.runCaptureScript,
      nativeJson: false,
      resolvedPaths: captureResolvedPaths,
    });
  }

  if (flags.archive || sub === 'archive') {
    const args = [...extraPositionals, ...passthrough.filter((a) => a !== '--archive')];
    return executeWorkspaceScript({
      command: 'capture',
      action: 'archive',
      scriptFile: 'archive-posting.mjs',
      args,
      flags,
      ctx,
      runner: ctx.runCaptureScript,
      nativeJson: false,
      resolvedPaths: captureResolvedPaths,
    });
  }

  const args = [...extraPositionals, ...passthrough];
  return executeWorkspaceScript({
    command: 'capture',
    action: 'add',
    scriptFile: 'capture-jd.mjs',
    args,
    flags,
    ctx,
    runner: ctx.runCaptureScript,
    nativeJson: true,
    appendJsonFlag: true,
    resolvedPaths: captureResolvedPaths,
  });
}
