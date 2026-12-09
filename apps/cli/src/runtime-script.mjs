import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { resolveActiveWorkspace } from './workspace.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const DEFAULT_MONOREPO_ROOT = resolve(__dirname, '..', '..', '..');
const DEFAULT_CORE_ROOT = join(DEFAULT_MONOREPO_ROOT, 'packages', 'core');

/**
 * Resolve the career-ops core runtime directory containing runtime scripts.
 *
 * @param {NodeJS.ProcessEnv} [env]
 * @param {string} [markerScript]
 * @returns {string}
 */
export function resolveRuntimeRoot(env = process.env, markerScript = 'scan.mjs') {
  const explicit = env.CAREER_OPS_RUNTIME_DIR?.trim();
  if (explicit) {
    const candidate = resolve(explicit);
    if (existsSync(join(candidate, markerScript))) {
      return candidate;
    }
    const monorepoCore = join(candidate, 'packages', 'core');
    if (existsSync(join(monorepoCore, markerScript))) {
      return monorepoCore;
    }
    throw new Error(
      `career-ops runtime scripts not found at ${candidate}. Run from a career-ops checkout or set CAREER_OPS_RUNTIME_DIR.`,
    );
  }
  if (existsSync(join(DEFAULT_CORE_ROOT, markerScript))) {
    return DEFAULT_CORE_ROOT;
  }
  if (existsSync(join(DEFAULT_MONOREPO_ROOT, markerScript))) {
    return DEFAULT_MONOREPO_ROOT;
  }
  throw new Error(
    `career-ops runtime scripts not found at ${DEFAULT_CORE_ROOT}. Run from a career-ops checkout or set CAREER_OPS_RUNTIME_DIR.`,
  );
}

/**
 * Resolve the monorepo root from a resolved core runtime root.
 * Falls back to `runtimeRoot` when running against a flat mock runtime directory.
 *
 * @param {string} runtimeRoot
 * @param {NodeJS.ProcessEnv} [env]
 * @returns {string}
 */
export function resolveMonorepoRoot(runtimeRoot, env = process.env) {
  const explicit = env.CAREER_OPS_MONOREPO_DIR?.trim();
  if (explicit) return resolve(explicit);
  if (basename(runtimeRoot) === 'core' && basename(dirname(runtimeRoot)) === 'packages') {
    return dirname(dirname(runtimeRoot));
  }
  return runtimeRoot;
}

/**
 * Resolve the directory containing the web UI app (`apps/web` or legacy `web`).
 *
 * @param {string} runtimeRoot
 * @param {NodeJS.ProcessEnv} [env]
 * @returns {string}
 */
export function resolveWebDir(runtimeRoot, env = process.env) {
  const mono = resolveMonorepoRoot(runtimeRoot, env);
  const monorepoWeb = join(mono, 'apps', 'web');
  if (existsSync(join(monorepoWeb, 'package.json'))) return monorepoWeb;
  return join(runtimeRoot, 'web');
}

/**
 * Resolve the directory containing the Go dashboard app (`apps/dashboard` or legacy `dashboard`).
 *
 * @param {string} runtimeRoot
 * @param {NodeJS.ProcessEnv} [env]
 * @returns {string}
 */
export function resolveDashboardDir(runtimeRoot, env = process.env) {
  const mono = resolveMonorepoRoot(runtimeRoot, env);
  const monorepoDashboard = join(mono, 'apps', 'dashboard');
  if (existsSync(join(monorepoDashboard, 'go.mod'))) return monorepoDashboard;
  return join(runtimeRoot, 'dashboard');
}

/**
 * Resolve the directory containing skill modes (`packages/skills/modes` or legacy `modes`).
 *
 * @param {string} runtimeRoot
 * @param {NodeJS.ProcessEnv} [env]
 * @returns {string}
 */
export function resolveModesDir(runtimeRoot, env = process.env) {
  const mono = resolveMonorepoRoot(runtimeRoot, env);
  const monorepoModes = join(mono, 'packages', 'skills', 'modes');
  if (existsSync(monorepoModes)) return monorepoModes;
  return join(runtimeRoot, 'modes');
}

/**
 * Resolve the career-ops SKILL.md entrypoint.
 *
 * @param {string} runtimeRoot
 * @param {NodeJS.ProcessEnv} [env]
 * @returns {string}
 */
export function resolveSkillEntrypoint(runtimeRoot, env = process.env) {
  const mono = resolveMonorepoRoot(runtimeRoot, env);
  const monoSkill = join(mono, '.agents', 'skills', 'career-ops', 'SKILL.md');
  if (existsSync(monoSkill)) return monoSkill;
  return join(runtimeRoot, '.agents', 'skills', 'career-ops', 'SKILL.md');
}

/**
 * Anchor workspace and resolved file environment variables for child runtime scripts.
 *
 * @param {NodeJS.ProcessEnv} env
 * @param {{ workspace: { path: string }, resolved: { tracker: string, portals: string, profile: string } }} active
 * @returns {NodeJS.ProcessEnv}
 */
export function buildWorkspaceChildEnv(env, active) {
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

/**
 * Execute a root career-ops Node script synchronously and capture stdout/stderr.
 *
 * @param {{ scriptPath: string, args: string[], cwd: string, env: NodeJS.ProcessEnv }} opts
 * @returns {{ status: number, stdout: string, stderr: string }}
 */
export function runRuntimeScript({ scriptPath, args, cwd, env, interactive = false }) {
  const res = spawnSync(process.execPath, [scriptPath, ...args], {
    cwd,
    env,
    encoding: 'utf8',
    maxBuffer: 32 * 1024 * 1024,
    ...(interactive ? { stdio: 'inherit' } : {}),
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

function parseJsonPayload(text) {
  const trimmed = String(text || '').trim();
  if (!trimmed) return null;
  try {
    return JSON.parse(trimmed);
  } catch {
    const lines = trimmed.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    for (let i = lines.length - 1; i >= 0; i -= 1) {
      try {
        return JSON.parse(lines[i]);
      } catch {
        // continue scanning backwards
      }
    }
    return null;
  }
}

/**
 * Execute a workspace-anchored runtime script and format text or JSON output.
 *
 * jsonMode:
 * - 'native-json': passes `--json` when flags.json is true; optionally passes `--summary` when !flags.json (if summaryFlagWhenText)
 * - 'json-default': passes `--summary` when !flags.json; parses JSON without passing `--json`
 * - 'text-only': never passes `--json`; wraps stdout in JSON when flags.json is true
 *
 * @param {{
 *   command: string,
 *   action?: string,
 *   scriptName: string,
 *   args?: string[],
 *   flags: Record<string, any>,
 *   ctx: Record<string, any>,
 *   jsonMode?: 'native-json' | 'json-default' | 'text-only',
 *   summaryFlagWhenText?: boolean,
 *   interactive?: boolean,
 *   runner?: Function,
 * }} opts
 * @returns {Promise<number>}
 */
export async function executeWorkspaceScript(opts) {
  if (opts && typeof opts.scriptFile === 'string' && opts.scriptFile.length > 0) {
    return executeWorkspaceScriptByFile(opts);
  }
  return executeWorkspaceScriptByName(opts);
}

async function executeWorkspaceScriptByName(opts) {
  const {
    command,
    action = null,
    scriptName,
    args = [],
    flags,
    ctx,
    jsonMode = 'text-only',
    summaryFlagWhenText = false,
    interactive = false,
    runner = ctx.runScript ?? runRuntimeScript,
  } = opts;
  const { cwd, env, stdout, stderr } = ctx;

  let runtimeRoot;
  try {
    runtimeRoot = resolveRuntimeRoot(env, scriptName);
  } catch (err) {
    return emitScriptError(stderr, err.message, flags.json);
  }

  const scriptPath = join(runtimeRoot, scriptName);
  if (!existsSync(scriptPath)) {
    return emitScriptError(stderr, `Runtime script not found: ${scriptPath}`, flags.json);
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

  const childEnv = {
    ...buildWorkspaceChildEnv(env, active),
    CAREER_OPS_RUNTIME_DIR: runtimeRoot,
  };

  const childArgs = [...args];
  if (jsonMode === 'native-json') {
    if (flags.json && !childArgs.includes('--json')) {
      childArgs.push('--json');
    } else if (!flags.json && summaryFlagWhenText && !childArgs.includes('--summary')) {
      childArgs.push('--summary');
    }
  } else if (jsonMode === 'json-default') {
    if (!flags.json && !childArgs.includes('--summary')) {
      childArgs.push('--summary');
    }
  }

  const result = await runner({
    command,
    action,
    scriptPath,
    args: childArgs,
    cwd: active.workspace.path,
    env: childEnv,
    interactive: Boolean(interactive && !flags.json),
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
    profile: active.resolved.profile,
  };

  if (jsonMode === 'native-json' || jsonMode === 'json-default') {
    const parsed = parseJsonPayload(stdoutText);
    if (parsed !== null) {
      if (exitCode === 0) {
        stdout.write(`${JSON.stringify({
          ok: true,
          command,
          ...(action ? { action } : {}),
          exitCode: 0,
          workspace: workspaceInfo,
          resolved: resolvedPaths,
          ...(Array.isArray(parsed) ? { count: parsed.length } : {}),
          data: parsed,
        }, null, 2)}\n`);
        return 0;
      }
      const message = (!Array.isArray(parsed) && parsed.error)
        || stderrText.trim()
        || `${command}${action ? ` ${action}` : ''} failed with exit status ${exitCode}`;
      return emitScriptJsonFailure(stderr, {
        command,
        ...(action ? { action } : {}),
        exitCode,
        error: message,
        workspace: workspaceInfo,
        resolved: resolvedPaths,
        data: parsed,
      });
    }
  }

  if (exitCode === 0) {
    stdout.write(`${JSON.stringify({
      ok: true,
      command,
      ...(action ? { action } : {}),
      exitCode: 0,
      workspace: workspaceInfo,
      resolved: resolvedPaths,
      output: stdoutText.trim(),
      ...(stderrText.trim() ? { warnings: stderrText.trim() } : {}),
    }, null, 2)}\n`);
    return 0;
  }

  const message = stderrText.trim()
    || stdoutText.trim()
    || `${command}${action ? ` ${action}` : ''} failed with exit status ${exitCode}`;
  return emitScriptJsonFailure(stderr, {
    command,
    ...(action ? { action } : {}),
    exitCode,
    error: message,
    workspace: workspaceInfo,
    resolved: resolvedPaths,
  });
}

/**
 * Emit a CLI error message in plain text or JSON format and return exit code 1.
 *
 * @param {{ write: (s: string) => void }} stderr
 * @param {string} message
 * @param {boolean} json
 * @returns {number}
 */
export function emitScriptError(stderr, message, json) {
  if (json) {
    stderr.write(`${JSON.stringify({ ok: false, error: message })}\n`);
  } else {
    stderr.write(`${message}\n`);
  }
  return 1;
}

/**
 * Emit a structured JSON failure payload on stderr and return its exit code.
 *
 * @param {{ write: (s: string) => void }} stderr
 * @param {Record<string, any> & { exitCode?: number }} payload
 * @returns {number}
 */
export function emitScriptJsonFailure(stderr, payload) {
  const { exitCode, ...rest } = payload;
  stderr.write(`${JSON.stringify({
    ok: false,
    exitCode,
    ...rest,
  }, null, 2)}\n`);
  return exitCode || 1;
}

/**
 * Parse JSON from stdout (full text or last JSON line).
 *
 * @param {string} text
 * @returns {any}
 */
export function parseScriptJson(text) {
  const trimmed = String(text || '').trim();
  if (!trimmed) return null;
  try {
    return JSON.parse(trimmed);
  } catch {
    const lines = trimmed.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    for (let i = lines.length - 1; i >= 0; i -= 1) {
      try {
        return JSON.parse(lines[i]);
      } catch {
        // continue
      }
    }
    return null;
  }
}

/**
 * Execute a workspace-anchored runtime script and format text or --json output.
 *
 * @param {{
 *   command: string,
 *   action: string,
 *   scriptFile: string,
 *   args: string[],
 *   flags: Record<string, any>,
 *   ctx: { cwd: string, env: NodeJS.ProcessEnv, stdout: { write: (s: string) => void }, stderr: { write: (s: string) => void } },
 *   runner?: (opts: { command: string, action: string, scriptPath: string, args: string[], cwd: string, env: NodeJS.ProcessEnv }) => Promise<{ status: number, stdout: string, stderr: string }> | { status: number, stdout: string, stderr: string },
 *   nativeJson?: boolean,
 *   appendJsonFlag?: boolean,
 *   resolvedPaths?: (active: any, childEnv: NodeJS.ProcessEnv) => Record<string, string>,
 * }} opts
 * @returns {Promise<number>}
 */
async function executeWorkspaceScriptByFile(opts) {
  const {
    command,
    action,
    scriptFile,
    args,
    flags,
    ctx,
    runner,
    nativeJson = false,
    appendJsonFlag = false,
    resolvedPaths,
  } = opts;
  const { cwd, env, stdout, stderr } = ctx;

  let runtimeRoot;
  try {
    runtimeRoot = resolveRuntimeRoot(env, scriptFile);
  } catch (err) {
    return emitScriptError(stderr, err.message, flags.json);
  }

  const scriptPath = join(runtimeRoot, scriptFile);
  if (!existsSync(scriptPath)) {
    return emitScriptError(stderr, `Script not found: ${scriptPath}`, flags.json);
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
  const childArgs = [...args];
  if (flags.json && appendJsonFlag && !childArgs.includes('--json')) {
    childArgs.push('--json');
  }

  const runFn = runner ?? runRuntimeScript;
  const result = await runFn({
    command,
    action,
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
  const resolved = resolvedPaths
    ? resolvedPaths(active, childEnv)
    : {
        dataRoot: active.resolved.dataRoot,
        tracker: active.resolved.tracker,
        portals: active.resolved.portals,
      };

  if (nativeJson) {
    const parsed = parseScriptJson(stdoutText);
    if (parsed !== null && exitCode === 0) {
      stdout.write(`${JSON.stringify({
        ok: true,
        command,
        action,
        exitCode: 0,
        workspace: workspaceInfo,
        resolved,
        data: parsed,
      }, null, 2)}\n`);
      return 0;
    }

    const message = (parsed && !Array.isArray(parsed) && parsed.error)
      || stderrText.trim()
      || stdoutText.trim()
      || `${command} ${action} failed with exit status ${exitCode}`;
    return emitScriptJsonFailure(stderr, {
      command,
      action,
      exitCode,
      error: message,
      workspace: workspaceInfo,
      resolved,
      ...(parsed !== null ? { data: parsed } : {}),
    });
  }

  if (exitCode === 0) {
    stdout.write(`${JSON.stringify({
      ok: true,
      command,
      action,
      exitCode: 0,
      workspace: workspaceInfo,
      resolved,
      output: stdoutText.trim(),
    }, null, 2)}\n`);
    return 0;
  }

  const message = stderrText.trim()
    || stdoutText.trim()
    || `${command} ${action} failed with exit status ${exitCode}`;
  return emitScriptJsonFailure(stderr, {
    command,
    action,
    exitCode,
    error: message,
    workspace: workspaceInfo,
    resolved,
  });
}
