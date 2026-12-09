import { spawnSync } from 'node:child_process';
import {
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { getConfigDir } from './config.mjs';
import {
  buildWorkspaceChildEnv,
  emitScriptError,
  resolveDashboardDir,
  resolveMonorepoRoot,
  resolveRuntimeRoot,
  resolveWebDir,
} from './runtime-script.mjs';
import { resolveActiveWorkspace } from './workspace.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const CLI_PACKAGE_JSON_PATH = resolve(__dirname, '..', 'package.json');

function readCliVersion() {
  try {
    return JSON.parse(readFileSync(CLI_PACKAGE_JSON_PATH, 'utf8')).version || '0.0.0';
  } catch {
    return '0.0.0';
  }
}

/**
 * Resolve the per-user directory where installed/built companion apps are cached.
 *
 * @param {NodeJS.ProcessEnv} [env]
 * @returns {string}
 */
export function getAppsCacheDir(env = process.env) {
  const override = env.CAREER_OPS_APPS_DIR?.trim();
  if (override) return resolve(override);
  return join(getConfigDir(env), 'apps');
}

function readInstallMeta(dir) {
  const metaPath = join(dir, '.install-meta.json');
  if (!existsSync(metaPath)) return null;
  try {
    return JSON.parse(readFileSync(metaPath, 'utf8'));
  } catch {
    return null;
  }
}

function writeInstallMeta(dir, meta) {
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, '.install-meta.json'), `${JSON.stringify(meta, null, 2)}\n`, 'utf8');
}

function isCacheVersionCurrent(dir, cliVersion) {
  const meta = readInstallMeta(dir);
  return !meta?.coreVersion || meta.coreVersion === cliVersion;
}

function isNextInstalled(webDir) {
  const pkgPath = join(webDir, 'package.json');
  if (!existsSync(pkgPath)) return false;
  try {
    createRequire(pkgPath).resolve('next/package.json');
    return true;
  } catch {
    return existsSync(join(webDir, 'node_modules', 'next', 'package.json'));
  }
}

/**
 * Resolve the web UI directory and whether its dependencies are ready to reuse.
 *
 * @param {string} runtimeRoot
 * @param {NodeJS.ProcessEnv} [env]
 */
export function resolveWebAppState(runtimeRoot, env = process.env) {
  const explicit = env.CAREER_OPS_WEB_DIR?.trim();
  const checkoutWeb = resolveWebDir(runtimeRoot, env);
  const cachedWeb = join(getAppsCacheDir(env), 'web');

  let webDir;
  let source;
  if (explicit) {
    webDir = resolve(explicit);
    source = 'env';
  } else if (existsSync(join(checkoutWeb, 'package.json'))) {
    webDir = checkoutWeb;
    source = 'runtime';
  } else {
    webDir = cachedWeb;
    source = 'cache';
  }

  const hasPackageJson = existsSync(join(webDir, 'package.json'));
  const hasNext = hasPackageJson && isNextInstalled(webDir);
  const cliVersion = readCliVersion();
  const versionMatches = source !== 'cache' || isCacheVersionCurrent(webDir, cliVersion);

  return {
    webDir,
    source,
    hasPackageJson,
    ready: hasPackageJson && hasNext && versionMatches,
  };
}

/**
 * Resolve the terminal dashboard binary path and whether it is ready to reuse.
 *
 * @param {string} runtimeRoot
 * @param {NodeJS.ProcessEnv} [env]
 */
export function resolveDashboardAppState(runtimeRoot, env = process.env) {
  const binName = process.platform === 'win32' ? 'career-dashboard.exe' : 'career-dashboard';
  const explicit = env.CAREER_OPS_DASHBOARD_BIN?.trim();
  const runtimeBin = join(resolveDashboardDir(runtimeRoot, env), binName);
  const cacheDir = join(getAppsCacheDir(env), 'dashboard');
  const cacheBin = join(cacheDir, binName);
  const cliVersion = readCliVersion();

  if (explicit) {
    const binPath = resolve(explicit);
    return {
      binaryPath: binPath,
      installTarget: binPath,
      source: 'env',
      ready: existsSync(binPath),
    };
  }

  if (existsSync(runtimeBin)) {
    return {
      binaryPath: runtimeBin,
      installTarget: cacheBin,
      source: 'runtime',
      ready: true,
    };
  }

  return {
    binaryPath: cacheBin,
    installTarget: cacheBin,
    source: 'cache',
    ready: existsSync(cacheBin) && isCacheVersionCurrent(cacheDir, cliVersion),
  };
}

function defaultInstallWeb({ webDir, runtimeRoot, env, json = false }) {
  const checkoutWeb = resolveWebDir(runtimeRoot, env);
  if (resolve(webDir) !== resolve(checkoutWeb)) {
    if (!existsSync(join(checkoutWeb, 'package.json'))) {
      throw new Error(`Web UI source files not found at ${checkoutWeb}.`);
    }
    mkdirSync(webDir, { recursive: true });
    cpSync(checkoutWeb, webDir, {
      recursive: true,
      filter: (src) => {
        const rel = relative(checkoutWeb, src);
        if (!rel) return true;
        const parts = rel.split(sep);
        return !parts.includes('node_modules') && !parts.includes('.next');
      },
    });
  }
  const npmCmd = process.platform === 'win32' ? 'npm.cmd' : 'npm';
  const subcommand = existsSync(join(webDir, 'package-lock.json')) ? 'ci' : 'install';
  const res = spawnSync(npmCmd, [subcommand], {
    cwd: webDir,
    env,
    stdio: json ? ['ignore', process.stderr, 'inherit'] : 'inherit',
  });
  if (res.error) {
    throw new Error(`Failed to run ${npmCmd} ${subcommand} in ${webDir}: ${res.error.message}`);
  }
  if (res.status !== 0) {
    throw new Error(`${npmCmd} ${subcommand} failed with exit code ${res.status ?? 1}.`);
  }
  writeInstallMeta(webDir, {
    app: 'web',
    coreVersion: readCliVersion(),
    installedAt: new Date().toISOString(),
  });
  return { webDir };
}

function defaultInstallDashboard({ installTarget, runtimeRoot, env, json = false }) {
  const dashboardSrcDir = resolveDashboardDir(runtimeRoot, env);
  if (!existsSync(join(dashboardSrcDir, 'go.mod'))) {
    throw new Error(`Dashboard source files not found at ${dashboardSrcDir}.`);
  }
  mkdirSync(dirname(installTarget), { recursive: true });
  const res = spawnSync('go', ['build', '-o', installTarget, '.'], {
    cwd: dashboardSrcDir,
    env,
    stdio: json ? ['ignore', process.stderr, 'inherit'] : 'inherit',
  });
  if (res.error) {
    if (res.error.code === 'ENOENT') {
      throw new Error('Go toolchain not found. Install Go from https://go.dev/dl/ and retry.');
    }
    throw new Error(`Dashboard build failed to start: ${res.error.message}`);
  }
  if (res.status !== 0) {
    throw new Error(`go build failed with exit code ${res.status ?? 1}.`);
  }
  writeInstallMeta(dirname(installTarget), {
    app: 'dashboard',
    coreVersion: readCliVersion(),
    binaryPath: installTarget,
    installedAt: new Date().toISOString(),
  });
  return { binaryPath: installTarget };
}

async function ensureAppInstalled({
  app,
  ready,
  installHint,
  promptMessage,
  flags,
  ctx,
  installFn,
}) {
  if (ready) {
    return { ok: true, installed: false, reused: true, details: {} };
  }

  let confirmed = Boolean(flags.install || flags.yes);
  if (!confirmed && ctx.promptFn) {
    const answer = (await ctx.promptFn(promptMessage)).trim().toLowerCase();
    confirmed = answer === '' || answer === 'y' || answer === 'yes';
  }

  if (!confirmed) {
    const msg = ctx.promptFn
      ? `${app} installation cancelled. Run "${installHint}" or pass "--install".`
      : `${app} is not installed. Re-run with "--install" (or "--yes"), or run: ${installHint}`;
    emitScriptError(ctx.stderr, msg, flags.json);
    return { ok: false, installed: false, reused: false, details: {} };
  }

  try {
    const details = (await installFn()) || {};
    return { ok: true, installed: true, reused: false, details };
  } catch (err) {
    emitScriptError(ctx.stderr, err.message, flags.json);
    return { ok: false, installed: false, reused: false, details: {} };
  }
}

function runInteractiveProcess(command, args, { cwd, env, json = false }) {
  const res = spawnSync(command, args, {
    cwd,
    env,
    stdio: json ? ['inherit', process.stderr, 'inherit'] : 'inherit',
  });
  if (res.error) {
    return {
      status: 1,
      stderr: res.error.message,
    };
  }
  return {
    status: typeof res.status === 'number' ? res.status : 1,
    stderr: '',
  };
}

async function launchWorkspaceApp({
  app,
  command,
  args,
  launchCwd,
  childEnv,
  flags,
  ctx,
  installOutcome,
  extraReceipt,
  exitLabel,
}) {
  const launcher = ctx.launchApp
    ? () => ctx.launchApp({
        app,
        command,
        args,
        cwd: launchCwd,
        env: childEnv,
      })
    : () => runInteractiveProcess(command, args, { cwd: launchCwd, env: childEnv, json: flags.json });

  const result = await launcher();
  const status = typeof result?.status === 'number' ? result.status : 1;

  if (status !== 0) {
    return emitScriptError(
      ctx.stderr,
      result?.stderr?.trim() || `${exitLabel} exited with status ${status}.`,
      flags.json,
    );
  }

  if (flags.json) {
    ctx.stdout.write(`${JSON.stringify({
      ok: true,
      app,
      installed: installOutcome.installed,
      reused: installOutcome.reused,
      ...extraReceipt,
      launch: {
        command,
        args,
        status,
      },
    }, null, 2)}\n`);
  }
  return 0;
}

/**
 * Format help text for `career-ops ui --help`.
 *
 * @returns {string}
 */
export function formatUiHelp() {
  return [
    'Usage:',
    '  career-ops ui [options]',
    '',
    'Options:',
    '  -w, --workspace <path>  Use a specific workspace for this run only',
    '      --port <num>        Port to listen on (default: 3000)',
    '      --host <addr>       Host interface to bind to (default: 127.0.0.1)',
    '      --no-open           Do not open the browser automatically',
    '      --install           Install matching web UI dependencies if missing',
    '  -y, --yes, --confirm    Accept installation prompts automatically',
    '      --json              Output launch receipt as JSON',
    '  -h, --help              Show this help message',
  ].join('\n');
}

/**
 * Format help text for `career-ops dashboard --help`.
 *
 * @returns {string}
 */
export function formatDashboardHelp() {
  return [
    'Usage:',
    '  career-ops dashboard [options]',
    '',
    'Options:',
    '  -w, --workspace <path>  Use a specific workspace for this run only',
    '      --lang <code>       UI language (en, tr)',
    '      --install           Build/install matching dashboard binary if missing',
    '  -y, --yes, --confirm    Accept installation prompts automatically',
    '      --json              Output launch receipt as JSON',
    '  -h, --help              Show this help message',
  ].join('\n');
}

/**
 * Execute `career-ops ui [options]`.
 */
export async function handleUi(_positionals, flags, ctx) {
  const { cwd, env, stderr } = ctx;

  if (flags.port !== null && flags.port !== undefined) {
    if (!/^\d+$/.test(String(flags.port)) || Number(flags.port) < 1 || Number(flags.port) > 65535) {
      return emitScriptError(stderr, `Invalid --port value: "${flags.port}". Must be 1..65535.`, flags.json);
    }
  }

  let runtimeRoot;
  try {
    runtimeRoot = resolveRuntimeRoot(env, 'path-resolver.mjs');
  } catch (err) {
    return emitScriptError(stderr, err.message, flags.json);
  }

  const monorepoRoot = resolveMonorepoRoot(runtimeRoot, env);
  const monorepoServer = join(monorepoRoot, 'scripts', 'ui-server.mjs');
  const serverScript = existsSync(monorepoServer)
    ? monorepoServer
    : join(runtimeRoot, 'scripts', 'ui-server.mjs');
  if (!existsSync(serverScript)) {
    return emitScriptError(stderr, `Web UI launcher not found: ${serverScript}`, flags.json);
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

  const webState = resolveWebAppState(runtimeRoot, env);
  const installOutcome = await ensureAppInstalled({
    app: 'Web UI',
    ready: webState.ready,
    installHint: `npm --prefix ${webState.webDir} ci`,
    promptMessage: `Web UI dependencies are missing in ${webState.webDir}. Install them now? [Y/n]: `,
    flags,
    ctx,
    installFn: () => (ctx.installApp
      ? ctx.installApp({ app: 'ui', webDir: webState.webDir, runtimeRoot, env })
      : defaultInstallWeb({ webDir: webState.webDir, runtimeRoot, env, json: Boolean(flags.json) })),
  });
  if (!installOutcome.ok) return 1;

  const targetWebDir = installOutcome.details.webDir || webState.webDir;
  const childEnv = {
    ...buildWorkspaceChildEnv(env, active),
    CAREER_OPS_CODE_ROOT: runtimeRoot,
    CAREER_OPS_RUNTIME_DIR: runtimeRoot,
    CAREER_OPS_WEB_DIR: targetWebDir,
  };

  const launchArgs = [serverScript];
  if (flags.port) launchArgs.push(`--port=${flags.port}`);
  if (flags.host) launchArgs.push(`--host=${flags.host}`);
  if (flags.noOpen) launchArgs.push('--no-open');

  return launchWorkspaceApp({
    app: 'ui',
    command: process.execPath,
    args: launchArgs,
    launchCwd: runtimeRoot,
    childEnv,
    flags,
    ctx,
    installOutcome,
    extraReceipt: {
      webDir: targetWebDir,
      codeRoot: runtimeRoot,
      workspace: active.workspace,
      resolved: active.resolved,
    },
    exitLabel: 'Web UI',
  });
}

/**
 * Execute `career-ops dashboard [options]`.
 */
export async function handleDashboard(_positionals, flags, ctx) {
  const { cwd, env, stderr } = ctx;

  let runtimeRoot;
  try {
    runtimeRoot = resolveRuntimeRoot(env, 'path-resolver.mjs');
  } catch (err) {
    return emitScriptError(stderr, err.message, flags.json);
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

  const dashState = resolveDashboardAppState(runtimeRoot, env);
  const installOutcome = await ensureAppInstalled({
    app: 'Terminal dashboard',
    ready: dashState.ready,
    installHint: 'node build-dashboard.mjs',
    promptMessage: `Terminal dashboard binary not found. Build and install it to ${dashState.installTarget}? [Y/n]: `,
    flags,
    ctx,
    installFn: () => (ctx.installApp
      ? ctx.installApp({
          app: 'dashboard',
          binaryPath: dashState.installTarget,
          runtimeRoot,
          env,
        })
      : defaultInstallDashboard({
          installTarget: dashState.installTarget,
          runtimeRoot,
          env,
          json: Boolean(flags.json),
        })),
  });
  if (!installOutcome.ok) return 1;

  const targetBinary = installOutcome.details.binaryPath || dashState.binaryPath;
  const childEnv = {
    ...buildWorkspaceChildEnv(env, active),
    CAREER_OPS_CODE_ROOT: runtimeRoot,
    CAREER_OPS_RUNTIME_DIR: runtimeRoot,
  };

  const launchArgs = ['--path', active.workspace.path];
  if (flags.lang) launchArgs.push('--lang', String(flags.lang));

  return launchWorkspaceApp({
    app: 'dashboard',
    command: targetBinary,
    args: launchArgs,
    launchCwd: active.workspace.path,
    childEnv,
    flags,
    ctx,
    installOutcome,
    extraReceipt: {
      binaryPath: targetBinary,
      codeRoot: runtimeRoot,
      workspace: active.workspace,
      resolved: active.resolved,
    },
    exitLabel: 'Terminal dashboard',
  });
}
