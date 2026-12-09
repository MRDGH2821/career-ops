import { executeWorkspaceScript } from './runtime-script.mjs';

/**
 * Format help text for `career-ops extract --help`.
 *
 * @returns {string}
 */
export function formatExtractHelp() {
  return [
    'Usage:',
    '  career-ops extract <url> [options]',
    '',
    'Options:',
    '  -w, --workspace <path>     Use a specific workspace for this run only',
    '      --fetch                Use fetch-jd.mjs (ATS API first, then browser fallback)',
    '      --page-only            Skip ATS API and use page extraction only (with --fetch)',
    '      --mode <jd|listing>    Extraction mode for browser-extract.mjs (default: jd)',
    '      --max <n>              Max postings to return in listing mode (default: 200)',
    '      --max-chars <n>        Max characters in jd mode (default: 12000)',
    '      --timeout <ms>         Navigation timeout in ms (default: 15000)',
    '      --json                 Output structured JSON',
    '  -h, --help                 Show this help message',
  ].join('\n');
}

/**
 * Execute `career-ops extract <url> [options]`.
 *
 * @param {string[]} positionals
 * @param {Record<string, any>} flags
 * @param {any} ctx
 * @returns {Promise<number>}
 */
export async function handleExtract(positionals, flags, ctx) {
  const passthrough = (ctx.passthroughArgs ?? []).filter((a) => a !== '--fetch');
  const args = [...positionals.slice(1), ...passthrough];

  if (flags.fetch) {
    return executeWorkspaceScript({
      command: 'extract',
      action: 'fetch',
      scriptFile: 'fetch-jd.mjs',
      args,
      flags,
      ctx,
      runner: ctx.runExtractScript,
      nativeJson: false,
    });
  }

  return executeWorkspaceScript({
    command: 'extract',
    action: 'browser',
    scriptFile: 'browser-extract.mjs',
    args,
    flags,
    ctx,
    runner: ctx.runExtractScript,
    nativeJson: true,
  });
}
