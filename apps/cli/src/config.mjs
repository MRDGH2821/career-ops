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

/**
 * Read the persisted CLI configuration, or return defaults when absent.
 *
 * @param {NodeJS.ProcessEnv} [env]
 * @returns {{ version: number, defaultWorkspace: null | { path: string, source: string, resolutionBase: string, configuredAt: string } }}
 */
export function readCliConfig(env = process.env) {
  const configPath = getConfigPath(env);
  if (!existsSync(configPath)) {
    return { version: 1, defaultWorkspace: null };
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
    defaultWorkspace: parsed.defaultWorkspace ?? null,
  };
}

/**
 * Persist CLI configuration outside the runtime.
 *
 * @param {{ version?: number, defaultWorkspace: null | { path: string, source: string, resolutionBase: string, configuredAt: string } }} config
 * @param {NodeJS.ProcessEnv} [env]
 * @returns {string} Path to the written config file
 */
export function writeCliConfig(config, env = process.env) {
  const dir = getConfigDir(env);
  const configPath = join(dir, 'config.json');
  mkdirSync(dir, { recursive: true });
  const payload = {
    version: config.version ?? 1,
    defaultWorkspace: config.defaultWorkspace ?? null,
  };
  writeFileSync(configPath, `${JSON.stringify(payload, null, 2)}\n`, 'utf8');
  return configPath;
}
