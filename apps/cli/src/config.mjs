import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';

/**
 * Resolve the per-user configuration directory outside the CLI runtime and workspace.
 *
 * @param {NodeJS.ProcessEnv} [env]
 * @returns {string}
 */
export function getConfigDir(env = process.env) {
  const override = env.CAREER_OPS_CONFIG_DIR?.trim();
  if (override) return resolve(override);
  const home = env.HOME?.trim() || env.USERPROFILE?.trim() || homedir();
  if (process.platform === 'win32') {
    const appData = env.APPDATA?.trim() || join(home, 'AppData', 'Roaming');
    return join(appData, 'career-ops');
  }
  const xdgConfig = env.XDG_CONFIG_HOME?.trim() || join(home, '.config');
  return join(xdgConfig, 'career-ops');
}

/**
 * @param {NodeJS.ProcessEnv} [env]
 * @returns {string}
 */
export function getConfigPath(env = process.env) {
  return join(getConfigDir(env), 'config.json');
}

function sanitizeAgentRecord(agent) {
  if (!agent || typeof agent !== 'object' || !agent.id) return null;
  return {
    id: String(agent.id),
    configuredAt: typeof agent.configuredAt === 'string'
      ? agent.configuredAt
      : new Date().toISOString(),
  };
}

function sanitizeWorkspaceRecord(ws) {
  if (!ws || typeof ws !== 'object' || !ws.path) return null;
  return {
    path: String(ws.path),
    source: String(ws.source || 'external'),
    resolutionBase: String(ws.resolutionBase || ws.path),
    configuredAt: typeof ws.configuredAt === 'string'
      ? ws.configuredAt
      : new Date().toISOString(),
  };
}

/**
 * Read the persisted CLI configuration, or return defaults when absent.
 *
 * @param {NodeJS.ProcessEnv} [env]
 * @returns {{
 *   version: number,
 *   defaultWorkspace: null | { path: string, source: string, resolutionBase: string, configuredAt: string },
 *   defaultAgent: null | { id: string, configuredAt: string },
 * }}
 */
export function readCliConfig(env = process.env) {
  const configPath = getConfigPath(env);
  if (!existsSync(configPath)) {
    return { version: 1, defaultWorkspace: null, defaultAgent: null };
  }
  let raw;
  try {
    raw = readFileSync(configPath, 'utf8');
  } catch (err) {
    throw new Error(`Unable to read CLI config at ${configPath}: ${err.message}`);
  }
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch (err) {
    throw new Error(`Invalid JSON in CLI config at ${configPath}: ${err.message}`);
  }
  return {
    version: typeof parsed.version === 'number' ? parsed.version : 1,
    defaultWorkspace: sanitizeWorkspaceRecord(parsed.defaultWorkspace),
    defaultAgent: sanitizeAgentRecord(parsed.defaultAgent),
  };
}

/**
 * Persist CLI configuration outside the runtime, preserving unspecified fields
 * and stripping any credential-like properties.
 *
 * @param {{
 *   version?: number,
 *   defaultWorkspace?: null | { path: string, source: string, resolutionBase: string, configuredAt: string },
 *   defaultAgent?: null | { id: string, configuredAt: string },
 * }} config
 * @param {NodeJS.ProcessEnv} [env]
 * @returns {string} Path to the written config file
 */
export function writeCliConfig(config, env = process.env) {
  const existing = readCliConfig(env);
  const dir = getConfigDir(env);
  const configPath = join(dir, 'config.json');
  mkdirSync(dir, { recursive: true });
  const payload = {
    version: config.version ?? existing.version ?? 1,
    defaultWorkspace: config.defaultWorkspace !== undefined
      ? sanitizeWorkspaceRecord(config.defaultWorkspace)
      : existing.defaultWorkspace,
    defaultAgent: config.defaultAgent !== undefined
      ? sanitizeAgentRecord(config.defaultAgent)
      : existing.defaultAgent,
  };
  writeFileSync(configPath, `${JSON.stringify(payload, null, 2)}\n`, 'utf8');
  return configPath;
}
