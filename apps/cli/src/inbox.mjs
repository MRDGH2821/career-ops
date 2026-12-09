import { join } from 'node:path';
import { emitScriptError, executeWorkspaceScript } from './runtime-script.mjs';
import { handleSkill } from './skill.mjs';

const INBOX_ACTIONS = new Set(['list', 'add', 'resolve', 'run']);

/**
 * Format help text for `career-ops inbox --help`.
 *
 * @returns {string}
 */
export function formatInboxHelp() {
  return [
    'Usage:',
    '  career-ops inbox [list] [--all]                    List pending (or all) inbox items',
    '  career-ops inbox add "<request>" [--supersede p]   Queue a request in data/agent-inbox.md',
    '  career-ops inbox resolve <n> [options]             Mark item N resolved with provenance',
    '  career-ops inbox run [options]                     Drain unchecked inbox items via agent',
    '',
    'Options:',
    '  -w, --workspace <path>     Use a specific workspace for this run only',
    '  -a, --agent <id>           Use a specific coding agent for `inbox run`',
    '      --all                  Include resolved items (with list)',
    '      --supersede <prefix>   Supersede matching pending items (with add)',
    '      --expect <substring>   Require item N to contain substring (with resolve)',
    '      --result <text>        Resolution summary text (with resolve)',
    '      --dry-run              Preview without invoking agent (with run)',
    '      --json                 Output structured JSON',
    '  -h, --help                 Show this help message',
  ].join('\n');
}

/**
 * Execute `career-ops inbox [action] [args] [options]` (alias `agent-inbox`).
 *
 * @param {string[]} positionals
 * @param {Record<string, any>} flags
 * @param {any} ctx
 * @returns {Promise<number>}
 */
export async function handleInbox(positionals, flags, ctx) {
  const action = positionals[1] ?? 'list';

  if (!INBOX_ACTIONS.has(action)) {
    return emitScriptError(
      ctx.stderr,
      `Unknown inbox action: "${action}". Expected one of: list, add, resolve, run.`,
      flags.json,
    );
  }

  if (action === 'run') {
    return handleSkill(['skill', 'run', 'agent-inbox', ...positionals.slice(2)], flags, ctx);
  }

  const args = [action, ...positionals.slice(2), ...(ctx.passthroughArgs ?? [])];
  return executeWorkspaceScript({
    command: 'inbox',
    action,
    scriptFile: 'agent-inbox.mjs',
    args,
    flags,
    ctx,
    runner: ctx.runInboxScript,
    nativeJson: false,
    resolvedPaths: (active, childEnv) => ({
      dataRoot: active.resolved.dataRoot,
      inbox: childEnv.CAREER_OPS_INBOX || join(active.workspace.path, 'data', 'agent-inbox.md'),
    }),
  });
}
