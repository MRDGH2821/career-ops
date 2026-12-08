import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const DEFAULT_RUNTIME_ROOT = resolve(__dirname, '..', '..', '..');

/**
 * Resolve the career-ops runtime checkout directory containing root scripts.
 *
 * @param {NodeJS.ProcessEnv} [env]
 * @param {string} [markerScript]
 * @returns {string}
 */
export function resolveRuntimeRoot(env = process.env, markerScript = 'scan.mjs') {
  const candidate = env.CAREER_OPS_RUNTIME_DIR?.trim()
    ? resolve(env.CAREER_OPS_RUNTIME_DIR.trim())
    : DEFAULT_RUNTIME_ROOT;
  if (!existsSync(join(candidate, markerScript))) {
    throw new Error(
      `career-ops runtime scripts not found at ${candidate}. Run from a career-ops checkout or set CAREER_OPS_RUNTIME_DIR.`,
    );
  }
  return candidate;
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
export function runRuntimeScript({ scriptPath, args, cwd, env }) {
  const res = spawnSync(process.execPath, [scriptPath, ...args], {
    cwd,
    env,
    encoding: 'utf8',
    maxBuffer: 32 * 1024 * 1024,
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
