import { existsSync, readdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { agentSearchDirs, findExecutable } from './agent.mjs';

function parseNodeVersion(versionStr) {
  const clean = String(versionStr || '').replace(/^v/, '');
  const [major = 0, minor = 0, patch = 0] = clean.split('.').map((n) => Number.parseInt(n, 10) || 0);
  return { major, minor, patch };
}

function meetsNodeFloor(versionStr) {
  const { major, minor } = parseNodeVersion(versionStr);
  if (major === 22) return minor >= 13;
  if (major === 23) return minor >= 4;
  return major >= 24;
}

function findPlaywrightBrowser(env = process.env) {
  const override = env.CAREER_OPS_TEST_CHROME_PATH?.trim() || env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH?.trim();
  if (override && existsSync(override)) {
    return override;
  }
  const home = env.HOME?.trim() || env.USERPROFILE?.trim() || homedir();
  const cacheCandidates = [
    env.PLAYWRIGHT_BROWSERS_PATH?.trim(),
    join(home, '.cache', 'ms-playwright'),
    join(home, 'Library', 'Caches', 'ms-playwright'),
    process.env.LOCALAPPDATA ? join(process.env.LOCALAPPDATA, 'ms-playwright') : null,
  ].filter(Boolean);

  for (const dir of cacheCandidates) {
    if (!existsSync(dir)) continue;
    try {
      const entries = readdirSync(dir);
      const chromium = entries.find((e) => e.startsWith('chromium'));
      if (chromium) return join(dir, chromium);
    } catch {
      // Ignore unreadable cache directory.
    }
  }
  return null;
}

/**
 * Check optional runtime dependencies without failing when optional tools are absent.
 *
 * @param {NodeJS.ProcessEnv} [env]
 */
export function checkOptionalDependencies(env = process.env) {
  const dirs = agentSearchDirs(env);
  const nodeVersion = process.version;
  const nodeOk = meetsNodeFloor(nodeVersion);
  const gitPath = findExecutable('git', dirs, env);
  const goPath = findExecutable('go', dirs, env);
  const playwrightPath = findPlaywrightBrowser(env);

  return [
    {
      id: 'node',
      name: 'Node.js',
      required: true,
      available: nodeOk,
      version: nodeVersion,
      path: process.execPath,
      purpose: 'Runs the career-ops CLI and workspace scripts (requires ^22.13.0 or >=23.4.0).',
      installHint: nodeOk ? null : 'Install Node.js >= 22.13.0 from https://nodejs.org',
    },
    {
      id: 'playwright',
      name: 'Playwright Chromium',
      required: false,
      available: Boolean(playwrightPath),
      path: playwrightPath,
      purpose: 'Optional: generates tailored CV PDFs and checks live job postings in a headless browser.',
      installHint: playwrightPath ? null : 'npx playwright install chromium',
    },
    {
      id: 'git',
      name: 'Git',
      required: false,
      available: Boolean(gitPath),
      path: gitPath,
      purpose: 'Optional: version-controls your career workspace history.',
      installHint: gitPath ? null : 'Install Git from https://git-scm.com if you want workspace version history.',
    },
    {
      id: 'go',
      name: 'Go toolchain',
      required: false,
      available: Boolean(goPath),
      path: goPath,
      purpose: 'Optional: needed only if building or running the terminal dashboard from source.',
      installHint: goPath ? null : 'Install Go from https://go.dev/dl/ if you want to build the TUI dashboard.',
    },
  ];
}
