import { join } from 'node:path';
import {
  buildWorkspaceChildEnv,
  emitScriptError,
  emitScriptJsonFailure,
  resolveRuntimeRoot,
  runRuntimeScript,
} from './runtime-script.mjs';
import { resolveActiveWorkspace } from './workspace.mjs';

const PLUGIN_ACTIONS = new Set([
  'list',
  'available',
  'run',
  'skill',
  'enable',
  'trust',
  'add',
  'install',
  'remove',
  'new',
]);

/**
 * Format help text for `career-ops plugins --help`.
 *
 * @returns {string}
 */
export function formatPluginsHelp() {
  return [
    'Usage:',
    '  career-ops plugins <action> [args...] [options]',
    '',
    'Actions:',
    '  list (default)               List discovered plugins and their status in the active workspace',
    '  available                    List bundled reference plugins and approved community plugins',
    '  run <id> [hook] [args...]    Run a plugin hook against the active workspace',
    '  skill <id>                   Print a plugin\'s companion skill.md',
    '  enable <id> [--confirm]      Show capability card or enable + pin plugin in workspace',
    '  trust <id>                   Re-pin a local plugin after reviewing file changes',
    '  add <name|owner/repo>        Install a plugin into workspace plugins.local/ (alias: install)',
    '  remove <id>                  Uninstall a local plugin from the active workspace',
    '  new <name>                   Scaffold a new local plugin in workspace plugins.local/',
    '',
    'Options:',
    '  -w, --workspace <path>       Use a specific workspace for this run only',
    '      --dry-run                Preview `run` without writing pipeline or external state',
    '  -y, --yes, --confirm         Confirm `enable` or `add`',
    '      --sha <commit>           Pinned 40-hex commit when adding an unreviewed repo',
    '      --json                   Output structured JSON',
    '  -h, --help                   Show this help message',
  ].join('\n');
}

/**
 * Execute `career-ops plugins <action> [args...] [options]`.
 *
 * @param {string[]} positionals
 * @param {Record<string, any>} flags
 * @param {{
 *   cwd: string,
 *   env: NodeJS.ProcessEnv,
 *   stdout: { write: (s: string) => void },
 *   stderr: { write: (s: string) => void },
 *   runPluginScript?: (opts: {
 *     action: string,
 *     scriptPath: string,
 *     args: string[],
 *     cwd: string,
 *     env: NodeJS.ProcessEnv,
 *   }) => Promise<{ status: number, stdout: string, stderr: string }>,
 * }} ctx
 * @returns {Promise<number>}
 */
export async function handlePlugins(positionals, flags, ctx) {
  const { cwd, env, stdout, stderr } = ctx;
  const action = positionals[1] ?? 'list';

  if (!PLUGIN_ACTIONS.has(action)) {
    return emitScriptError(
      stderr,
      `Unknown plugins action: ${action}. Supported actions: ${[...PLUGIN_ACTIONS].join(', ')}`,
      flags.json,
    );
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
      'No active workspace configured. Run "career-ops init" or "career-ops open <path>" first, or pass --workspace <path>.',
      flags.json,
    );
  }

  let runtimeRoot;
  try {
    runtimeRoot = resolveRuntimeRoot(env, 'plugins.mjs');
  } catch (err) {
    return emitScriptError(stderr, err.message, flags.json);
  }

  const scriptPath = join(runtimeRoot, 'plugins.mjs');
  const scriptArgs = [action, ...positionals.slice(2)];

  if (action === 'run' && flags.dryRun) {
    scriptArgs.push('--dry-run');
  }
  if ((action === 'enable' || action === 'add' || action === 'install') && flags.yes) {
    scriptArgs.push('--confirm');
  }
  if ((action === 'add' || action === 'install') && flags.sha) {
    scriptArgs.push('--sha', flags.sha);
  }

  const childEnv = {
    ...buildWorkspaceChildEnv(env, active),
    CAREER_OPS_RUNTIME_DIR: runtimeRoot,
  };

  const runner = ctx.runPluginScript || runRuntimeScript;
  const res = await runner({
    action,
    scriptPath,
    args: scriptArgs,
    cwd: active.workspace.path,
    env: childEnv,
  });

  if (res.status !== 0) {
    const message = (res.stderr || res.stdout || `plugins ${action} failed`).trim();
    if (flags.json) {
      return emitScriptJsonFailure(stderr, {
        exitCode: res.status || 1,
        action,
        workspace: active.workspace,
        runtimeRoot,
        error: message,
        stdout: res.stdout,
        stderr: res.stderr,
      });
    }
    if (res.stdout) stdout.write(res.stdout);
    if (res.stderr) stderr.write(res.stderr);
    return res.status || 1;
  }

  if (flags.json) {
    stdout.write(`${JSON.stringify({
      ok: true,
      action,
      workspace: active.workspace,
      runtimeRoot,
      output: res.stdout.trimEnd(),
      ...(res.stderr.trim() ? { warnings: res.stderr.trimEnd() } : {}),
    }, null, 2)}\n`);
  } else {
    if (res.stdout) stdout.write(res.stdout);
    if (res.stderr) stderr.write(res.stderr);
  }

  return 0;
}
