import {
  accessSync,
  constants,
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  statSync,
} from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { getConfigDir, readCliConfig } from './config.mjs';

const PLUGIN_COPY_SUBDIRS = ['cache', 'marketplaces', 'synced'];

const USER_LAYER_FILES = [
  'cv.md',
  'article-digest.md',
  'voice-dna.md',
  'portals.yml',
  'applications.md',
  '.career-ops-data',
];

const USER_LAYER_DIRS = [
  'config',
  'data',
  'reports',
  'documents',
  'jds',
  'output',
  'interview-prep',
  'writing-samples',
  '.career-ops-web',
];

const USER_LAYER_NESTED_FILES = [
  join('modes', '_profile.md'),
  join('modes', '_custom.md'),
  join('modes', '_brief.md'),
];

const USER_LAYER_NESTED_DIRS = [
  join('batch', 'tracker-additions'),
];

function getHome(env = process.env) {
  return env.HOME?.trim() || env.USERPROFILE?.trim() || homedir();
}

/**
 * Claude Code's plugins roots: CLAUDE_CODE_PLUGIN_CACHE_DIR when set, and
 * `plugins/` under CLAUDE_CONFIG_DIR (else ~/.claude).
 *
 * @param {NodeJS.ProcessEnv} [env]
 * @returns {string[]}
 */
export function claudePluginsRoots(env = process.env) {
  const roots = [];
  const cacheDir = env.CLAUDE_CODE_PLUGIN_CACHE_DIR?.trim();
  if (cacheDir) roots.push(resolve(cacheDir));
  const configDir = env.CLAUDE_CONFIG_DIR?.trim();
  roots.push(join(configDir ? resolve(configDir) : join(getHome(env), '.claude'), 'plugins'));
  return roots;
}

function realSpelling(targetPath) {
  try {
    return realpathSync(targetPath);
  } catch {
    // Walk up to nearest existing ancestor so non-existent paths under symlinks resolve accurately.
  }
  const missing = [];
  let current = resolve(targetPath);
  for (;;) {
    const parent = dirname(current);
    if (parent === current) return null;
    missing.unshift(basename(current));
    current = parent;
    try {
      return join(realpathSync(current), ...missing);
    } catch {
      // Keep walking up.
    }
  }
}

function spellings(targetPath) {
  const out = [resolve(targetPath)];
  const real = realSpelling(targetPath);
  if (real) out.push(real);
  return process.platform === 'win32' ? out.map((p) => p.toLowerCase()) : out;
}

function isWithin(child, parent) {
  const rel = relative(parent, child);
  return rel !== '' && rel !== '..' && !rel.startsWith(`..${sep}`) && !isAbsolute(rel);
}

/**
 * True when `dir` is inside a copy Claude Code keeps for an installed plugin.
 *
 * @param {string} dir
 * @param {NodeJS.ProcessEnv} [env]
 * @returns {boolean}
 */
export function isPluginInstallCopy(dir, env = process.env) {
  const candidates = spellings(dir);
  return claudePluginsRoots(env).some((root) => PLUGIN_COPY_SUBDIRS.some((sub) => {
    const parents = spellings(join(root, sub));
    return candidates.some((c) => parents.some((p) => isWithin(c, p)));
  }));
}

/**
 * Default user data root for a Claude Code plugin install: ~/career-ops-data.
 *
 * @param {NodeJS.ProcessEnv} [env]
 * @returns {string}
 */
export function pluginDefaultDataRoot(env = process.env) {
  return join(getHome(env), 'career-ops-data');
}

/**
 * Canonicalize a tracker path (absolute + realpath of nearest existing ancestor).
 *
 * @param {string} targetPath
 * @returns {string}
 */
export function canonicalizeTrackerPath(targetPath) {
  const absolutePath = resolve(targetPath);
  let existing = absolutePath;
  const missing = [];
  for (;;) {
    try {
      return join(realpathSync(existing), ...missing);
    } catch {
      const parent = dirname(existing);
      if (parent === existing) return absolutePath;
      missing.unshift(basename(existing));
      existing = parent;
    }
  }
}

function hasWorkspaceFiles(dir) {
  return (
    existsSync(join(dir, 'cv.md'))
    || existsSync(join(dir, 'config', 'profile.yml'))
    || existsSync(join(dir, 'data', 'applications.md'))
    || existsSync(join(dir, 'applications.md'))
    || existsSync(join(dir, '.career-ops-web'))
  );
}

function assertReadableDir(dirPath, label) {
  if (!existsSync(dirPath)) {
    throw new Error(`${label} does not exist: ${dirPath}`);
  }
  let st;
  try {
    st = statSync(dirPath);
  } catch (err) {
    throw new Error(`${label} is inaccessible (${err.code || err.message}): ${dirPath}`);
  }
  if (!st.isDirectory()) {
    throw new Error(`${label} is not a directory: ${dirPath}`);
  }
  try {
    accessSync(dirPath, constants.R_OK | constants.X_OK);
  } catch (err) {
    throw new Error(`${label} is inaccessible (${err.code || err.message}): ${dirPath}`);
  }
}

function readMarkerContent(dir) {
  const markerPath = join(dir, '.career-ops-data');
  if (!existsSync(markerPath)) return null;
  try {
    accessSync(markerPath, constants.R_OK);
    const content = readFileSync(markerPath, 'utf8').trim();
    return content || null;
  } catch (err) {
    throw new Error(`Marker file is inaccessible (${err.code || err.message}): ${markerPath}`);
  }
}

function resolveUserFiles(dataRoot, resolutionBase, cwd, env = process.env) {
  const trackerEnv = env.CAREER_OPS_TRACKER?.trim();
  const rawTracker = trackerEnv
    ? resolve(resolutionBase, trackerEnv)
    : existsSync(join(dataRoot, 'data', 'applications.md'))
      ? join(dataRoot, 'data', 'applications.md')
      : existsSync(join(dataRoot, 'applications.md'))
        ? join(dataRoot, 'applications.md')
        : join(dataRoot, 'data', 'applications.md');

  const profileEnv = env.CAREER_OPS_PROFILE?.trim();
  const profile = profileEnv
    ? resolve(cwd, profileEnv)
    : join(dataRoot, 'config', 'profile.yml');

  const portalsEnv = env.CAREER_OPS_PORTALS?.trim();
  const portals = portalsEnv
    ? resolve(resolutionBase, portalsEnv)
    : join(dataRoot, 'portals.yml');

  return {
    dataRoot,
    cv: join(dataRoot, 'cv.md'),
    profile,
    tracker: canonicalizeTrackerPath(rawTracker),
    portals,
    reportsDir: join(dataRoot, 'reports'),
    pluginsConfig: join(dataRoot, 'config', 'plugins.yml'),
    webStateDir: join(dataRoot, '.career-ops-web'),
  };
}

function findInaccessiblePaths(resolved) {
  const checks = [
    ['cv', resolved.cv, constants.R_OK],
    ['profile', resolved.profile, constants.R_OK],
    ['tracker', resolved.tracker, constants.R_OK],
    ['portals', resolved.portals, constants.R_OK],
    ['pluginsConfig', resolved.pluginsConfig, constants.R_OK],
    ['reportsDir', resolved.reportsDir, constants.R_OK | constants.X_OK],
    ['webStateDir', resolved.webStateDir, constants.R_OK | constants.X_OK],
  ];
  const problems = [];
  for (const [key, target, mode] of checks) {
    if (!existsSync(target)) continue;
    try {
      accessSync(target, mode);
    } catch (err) {
      problems.push({ key, path: target, reason: err.code || err.message });
    }
  }
  return problems;
}

function isSamePath(a, b) {
  const realA = realSpelling(a) ?? resolve(a);
  const realB = realSpelling(b) ?? resolve(b);
  return process.platform === 'win32'
    ? realA.toLowerCase() === realB.toLowerCase()
    : realA === realB;
}

/**
 * Inspect an existing workspace target (checkout-local, external, marker, or plugin data root),
 * resolve its user-layer paths using existing precedence rules, detect conflicts, and validate access.
 *
 * @param {string} targetPath
 * @param {string} cwd
 * @param {NodeJS.ProcessEnv} [env]
 */
export function inspectWorkspaceTarget(targetPath, cwd, env = process.env) {
  const candidateDir = resolve(cwd, targetPath);
  assertReadableDir(candidateDir, 'Workspace path');

  if (isPluginInstallCopy(candidateDir, env)) {
    throw new Error(
      `Refusing Claude Code plugin install copy (${candidateDir}). `
      + `Claude Code replaces this directory on updates. Use ${pluginDefaultDataRoot(env)} instead.`,
    );
  }

  const envName = env.CAREER_OPS_ROOT?.trim() ? 'CAREER_OPS_ROOT' : 'CAREER_OPS_DATA_DIR';
  const envVal = env.CAREER_OPS_ROOT?.trim() || env.CAREER_OPS_DATA_DIR?.trim() || null;
  const markerContent = readMarkerContent(candidateDir);

  const candidates = [];
  if (envVal) {
    candidates.push({
      source: 'env',
      origin: envName,
      path: resolve(candidateDir, envVal),
      resolutionBase: candidateDir,
    });
  }
  if (markerContent) {
    candidates.push({
      source: 'marker',
      origin: '.career-ops-data',
      path: resolve(candidateDir, markerContent),
      resolutionBase: candidateDir,
    });
  }
  const pluginDefault = pluginDefaultDataRoot(env);
  const localSource = isSamePath(candidateDir, pluginDefault) ? 'plugin' : 'checkout-local';
  if (hasWorkspaceFiles(candidateDir) || candidates.length === 0) {
    candidates.push({
      source: localSource,
      origin: candidateDir,
      path: candidateDir,
      resolutionBase: candidateDir,
    });
  }

  const winner = candidates[0];
  if (isPluginInstallCopy(winner.path, env)) {
    throw new Error(
      `${winner.origin} points inside a Claude Code plugin install (${winner.path}), `
      + `which Claude Code replaces on updates. Point it outside ~/.claude/plugins or use ${pluginDefault}.`,
    );
  }

  assertReadableDir(winner.path, `Resolved workspace (${winner.source})`);

  const conflicts = candidates
    .slice(1)
    .filter((c) => !isSamePath(c.path, winner.path) && (existsSync(c.path) || c.source === 'marker'))
    .map((c) => ({
      source: c.source,
      origin: c.origin,
      path: c.path,
      reason: `Overridden by ${winner.origin} (${winner.path})`,
    }));

  const resolved = resolveUserFiles(winner.path, winner.resolutionBase, cwd, env);
  const inaccessible = findInaccessiblePaths(resolved);
  if (inaccessible.length > 0) {
    const summary = inaccessible.map((p) => `${p.key}: ${p.path} (${p.reason})`).join('; ');
    throw new Error(`Inaccessible workspace files: ${summary}`);
  }

  return {
    workspace: {
      path: winner.path,
      source: winner.source,
      resolutionBase: winner.resolutionBase,
      exists: true,
      remembered: false,
    },
    resolved,
    conflicts,
  };
}

/**
 * Discover existing workspaces on this machine without touching real user data.
 *
 * @param {string} cwd
 * @param {NodeJS.ProcessEnv} [env]
 */
export function discoverWorkspaces(cwd, env = process.env) {
  const discovered = [];
  const seen = new Set();
  const warnings = [];

  function tryAdd(label, targetPath) {
    try {
      const inspection = inspectWorkspaceTarget(targetPath, cwd, env);
      const key = realSpelling(inspection.workspace.path) ?? inspection.workspace.path;
      if (seen.has(key)) return;
      seen.add(key);
      discovered.push({ label, ...inspection });
    } catch (err) {
      warnings.push({ label, path: targetPath, error: err.message });
    }
  }

  const envRoot = env.CAREER_OPS_ROOT?.trim() || env.CAREER_OPS_DATA_DIR?.trim();
  if (envRoot) {
    tryAdd('env', resolve(cwd, envRoot));
  }
  if (existsSync(join(cwd, '.career-ops-data')) || hasWorkspaceFiles(cwd)) {
    tryAdd('cwd', cwd);
  }
  const pluginData = pluginDefaultDataRoot(env);
  if (existsSync(pluginData)) {
    tryAdd('plugin', pluginData);
  }
  try {
    const cfg = readCliConfig(env);
    if (cfg.defaultWorkspace?.path && existsSync(cfg.defaultWorkspace.path)) {
      tryAdd('remembered', cfg.defaultWorkspace.path);
    }
  } catch (err) {
    warnings.push({ label: 'config', path: getConfigDir(env), error: err.message });
  }

  return { candidates: discovered, warnings };
}

/**
 * Resolve the active workspace for a command, honoring a one-run `--workspace` override,
 * environment/cwd detection, and finally the remembered default workspace.
 *
 * @param {string} cwd
 * @param {NodeJS.ProcessEnv} [env]
 * @param {string | null} [explicitOverride]
 */
export function resolveActiveWorkspace(cwd, env = process.env, explicitOverride = null) {
  if (explicitOverride) {
    const inspection = inspectWorkspaceTarget(explicitOverride, cwd, env);
    return {
      workspace: {
        ...inspection.workspace,
        source: 'override',
        remembered: false,
      },
      resolved: inspection.resolved,
      conflicts: inspection.conflicts,
    };
  }

  const envRoot = env.CAREER_OPS_ROOT?.trim() || env.CAREER_OPS_DATA_DIR?.trim();
  if (envRoot) {
    const inspection = inspectWorkspaceTarget(cwd, cwd, env);
    return inspection;
  }

  if (existsSync(join(cwd, '.career-ops-data')) || hasWorkspaceFiles(cwd)) {
    return inspectWorkspaceTarget(cwd, cwd, env);
  }

  const cfg = readCliConfig(env);
  if (cfg.defaultWorkspace?.path) {
    const saved = cfg.defaultWorkspace;
    assertReadableDir(saved.path, 'Remembered workspace');
    if (isPluginInstallCopy(saved.path, env)) {
      throw new Error(`Remembered workspace points inside a Claude Code plugin install: ${saved.path}`);
    }
    const resolutionBase = saved.resolutionBase || saved.path;
    const resolved = resolveUserFiles(saved.path, resolutionBase, cwd, env);
    const inaccessible = findInaccessiblePaths(resolved);
    if (inaccessible.length > 0) {
      const summary = inaccessible.map((p) => `${p.key}: ${p.path} (${p.reason})`).join('; ');
      throw new Error(`Inaccessible workspace files: ${summary}`);
    }
    return {
      workspace: {
        path: saved.path,
        source: saved.source || 'remembered',
        resolutionBase,
        exists: true,
        remembered: true,
      },
      resolved,
      conflicts: [],
    };
  }

  return {
    workspace: {
      path: null,
      source: 'none',
      resolutionBase: null,
      exists: false,
      remembered: false,
    },
    resolved: null,
    conflicts: [],
  };
}

function copyTree(srcDir, dstDir) {
  let count = 0;
  mkdirSync(dstDir, { recursive: true });
  for (const entry of readdirSync(srcDir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name === '.git') continue;
    const src = join(srcDir, entry.name);
    const dst = join(dstDir, entry.name);
    if (entry.isDirectory()) {
      count += copyTree(src, dst);
    } else if (entry.isFile()) {
      copyFileSync(src, dst);
      count += 1;
    }
  }
  return count;
}

/**
 * Create a byte-for-byte backup of user-owned files outside the workspace before connecting.
 *
 * @param {ReturnType<typeof inspectWorkspaceTarget>} inspection
 * @param {NodeJS.ProcessEnv} [env]
 */
export function backupWorkspace(inspection, env = process.env) {
  const dataRoot = inspection.workspace.path;
  const slug = basename(dataRoot).replace(/[^a-zA-Z0-9._-]+/g, '_') || 'workspace';
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const backupDir = join(getConfigDir(env), 'backups', `${slug}-${stamp}`);
  mkdirSync(backupDir, { recursive: true });

  let fileCount = 0;
  for (const rel of [...USER_LAYER_FILES, ...USER_LAYER_NESTED_FILES]) {
    const src = join(dataRoot, rel);
    if (!existsSync(src)) continue;
    const st = statSync(src);
    if (!st.isFile()) continue;
    const dst = join(backupDir, rel);
    mkdirSync(dirname(dst), { recursive: true });
    copyFileSync(src, dst);
    fileCount += 1;
  }

  for (const rel of [...USER_LAYER_DIRS, ...USER_LAYER_NESTED_DIRS]) {
    const src = join(dataRoot, rel);
    if (!existsSync(src)) continue;
    const st = statSync(src);
    if (!st.isDirectory()) continue;
    fileCount += copyTree(src, join(backupDir, rel));
  }

  // Back up any overridden files (tracker/profile/portals) that live outside dataRoot
  const externalOverrides = [
    ['tracker', inspection.resolved.tracker],
    ['profile', inspection.resolved.profile],
    ['portals', inspection.resolved.portals],
  ];
  for (const [key, filePath] of externalOverrides) {
    if (!filePath || !existsSync(filePath)) continue;
    if (isWithin(resolve(filePath), resolve(dataRoot))) continue;
    const dst = join(backupDir, '_overrides', `${key}-${basename(filePath)}`);
    mkdirSync(dirname(dst), { recursive: true });
    copyFileSync(filePath, dst);
    fileCount += 1;
  }

  return {
    created: true,
    path: backupDir,
    fileCount,
  };
}
