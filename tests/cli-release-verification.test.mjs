import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runCli } from '../apps/cli/src/cli.mjs';
import {
  getWorkflowCoverageSummary,
  MARKET_MODE_SETS,
  MODE_INVENTORY,
  SCRIPT_INVENTORY,
  WORKFLOW_FAMILIES,
} from '../apps/cli/src/workflow-inventory.mjs';
import { NODE_ENGINES } from '../packages/core/lib/node-floor.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, '..');
const CLI_PKG_DIR = join(ROOT, 'apps', 'cli');
const NPM_CMD = process.platform === 'win32' ? 'npm.cmd' : 'npm';

function sha256(filePath) {
  return createHash('sha256').update(readFileSync(filePath)).digest('hex');
}

function createSyntheticWorkspace(wsRoot) {
  const files = {
    'cv.md': '# Synthetic Candidate\n\nSenior Platform Engineer.\n',
    'config/profile.yml': 'candidate:\n  full_name: Synthetic Candidate\nlanguage:\n  output: en\n',
    'config/cv-facts.json': '{"facts":["Built distributed systems"]}\n',
    'config/plugins.yml': 'enabled:\n  - sample-plugin\n',
    '.env': 'CAREER_OPS_TEST_SECRET=keep-me-byte-for-byte\n',
    'plugins.lock': '{"plugins":{"sample-plugin":{"version":"1.0.0"}}}\n',
    'plugins.local/sample-plugin/manifest.json': '{"id":"sample-plugin","version":"1.0.0"}\n',
    'data/applications.md': '| # | Date | Company | Role | Score | Status | PDF | Report | Notes |\n|---|---|---|---|---|---|---|---|---|\n| 1 | 2026-12-01 | Acme | Staff Eng | 4.5/5 | Evaluated | — | reports/001-acme.md | — |\n',
    'reports/001-acme.md': '# Acme — Staff Eng\n\nScore: 4.5/5\n',
    'output/acme-cv.pdf': '%PDF-1.4\n%synthetic-pdf-bytes\n',
    '.career-ops-web/runs/run-001.md': '# Web Run 001\n',
    '.career-ops-web/chats/chat-001.json': '{"messages":[{"role":"user","content":"hi"}]}\n',
    '.career-ops-web/cv-studio/draft.json': '{"title":"Draft CV"}\n',
    'portals.yml': 'companies:\n  - name: Acme\n    url: https://example.com/jobs\n',
  };
  for (const [rel, content] of Object.entries(files)) {
    const abs = join(wsRoot, rel);
    mkdirSync(dirname(abs), { recursive: true });
    writeFileSync(abs, content, 'utf8');
  }
  return files;
}

function snapshotWorkspaceFiles(wsRoot, relPaths) {
  const snap = {};
  for (const rel of relPaths) {
    const abs = join(wsRoot, rel);
    assert.ok(existsSync(abs), `expected user file to exist: ${rel}`);
    snap[rel] = sha256(abs);
  }
  return snap;
}

describe('Issue #16 release verification: install, update/rollback, cross-platform, workflow inventory, and npm metadata', () => {
  it('AC1 & AC2: tarball install, existing-workspace open, runtime replacement (update), and rollback preserve all user files byte-for-byte', () => {
    const base = realpathSync(mkdtempSync(join(tmpdir(), 'co-release-verify-')));
    try {
      const packV1Dir = join(base, 'pack-v1');
      const packV2Dir = join(base, 'pack-v2');
      const v2SourceDir = join(base, 'cli-v2-src');
      const installDir = join(base, 'install');
      const runDir = join(base, 'unrelated-cwd');
      const wsDir = join(base, 'existing-workspace');
      const isolatedHome = join(base, 'home');
      const isolatedConfig = join(base, 'cli-config');

      mkdirSync(packV1Dir, { recursive: true });
      mkdirSync(packV2Dir, { recursive: true });
      mkdirSync(installDir, { recursive: true });
      mkdirSync(runDir, { recursive: true });
      mkdirSync(isolatedHome, { recursive: true });

      const userFiles = createSyntheticWorkspace(wsDir);
      const trackedRelPaths = Object.keys(userFiles);
      const beforeSnapshot = snapshotWorkspaceFiles(wsDir, trackedRelPaths);

      // Pack v1 from apps/cli
      execFileSync(NPM_CMD, ['pack', '--pack-destination', packV1Dir], {
        cwd: CLI_PKG_DIR,
        encoding: 'utf8',
      });
      const v1Tgz = readdirSync(packV1Dir).find((f) => f.endsWith('.tgz'));
      assert.ok(v1Tgz, 'expected v1 tarball');
      const v1Tarball = join(packV1Dir, v1Tgz);

      // Pack v2 from a temp copy with bumped version
      cpSync(CLI_PKG_DIR, v2SourceDir, {
        recursive: true,
        filter: (src) => !src.includes('node_modules') && !src.includes(`${join('apps', 'cli', 'tests')}`),
      });
      const v1Pkg = JSON.parse(readFileSync(join(CLI_PKG_DIR, 'package.json'), 'utf8'));
      const v2Version = `${v1Pkg.version}-rc.99`;
      const v2Pkg = { ...v1Pkg, version: v2Version };
      writeFileSync(join(v2SourceDir, 'package.json'), JSON.stringify(v2Pkg, null, 2) + '\n', 'utf8');
      execFileSync(NPM_CMD, ['pack', '--pack-destination', packV2Dir], {
        cwd: v2SourceDir,
        encoding: 'utf8',
      });
      const v2Tgz = readdirSync(packV2Dir).find((f) => f.endsWith('.tgz'));
      assert.ok(v2Tgz, 'expected v2 tarball');
      const v2Tarball = join(packV2Dir, v2Tgz);

      // Install v1 into isolated prefix
      execFileSync(NPM_CMD, ['install', '--no-audit', '--no-fund', '--prefix', installDir, v1Tarball], {
        cwd: base,
        encoding: 'utf8',
      });

      const binPath = join(
        installDir,
        'node_modules',
        '.bin',
        process.platform === 'win32' ? 'career-ops.cmd' : 'career-ops',
      );
      assert.ok(existsSync(binPath), `expected installed binary at ${binPath}`);

      const env = {
        ...process.env,
        HOME: isolatedHome,
        USERPROFILE: isolatedHome,
        CAREER_OPS_CONFIG_DIR: isolatedConfig,
        CAREER_OPS_RUNTIME_DIR: ROOT,
        NO_COLOR: '1',
      };
      delete env.CAREER_OPS_ROOT;
      delete env.CAREER_OPS_DATA_DIR;

      // Open existing workspace with backup from unrelated cwd
      const openOut = execFileSync(binPath, ['open', wsDir, '--yes', '--backup', '--json'], {
        cwd: runDir,
        env,
        encoding: 'utf8',
      });
      const openJson = JSON.parse(openOut);
      assert.equal(openJson.ok, true);
      assert.equal(openJson.workspace.path, wsDir);
      assert.equal(openJson.backup.created, true);
      assert.deepEqual(snapshotWorkspaceFiles(wsDir, trackedRelPaths), beforeSnapshot);

      // Verify deps & tracker query from unrelated cwd on v1
      const depsJson = JSON.parse(execFileSync(binPath, ['deps', '--json'], { cwd: runDir, env, encoding: 'utf8' }));
      assert.equal(depsJson.ok, true);
      const trackerJson = JSON.parse(execFileSync(binPath, ['tracker', 'query', '--json'], { cwd: runDir, env, encoding: 'utf8' }));
      assert.equal(trackerJson.ok, true);

      // Runtime replacement (update to v2)
      execFileSync(NPM_CMD, ['install', '--no-audit', '--no-fund', '--prefix', installDir, v2Tarball], {
        cwd: base,
        encoding: 'utf8',
      });
      const v2Status = JSON.parse(execFileSync(binPath, ['status', '--json'], { cwd: runDir, env, encoding: 'utf8' }));
      assert.equal(v2Status.ok, true);
      assert.equal(v2Status.cli.version, v2Version);
      assert.equal(v2Status.workspace.path, wsDir);
      assert.deepEqual(
        snapshotWorkspaceFiles(wsDir, trackedRelPaths),
        beforeSnapshot,
        'all user-owned, web UI, and plugin files must remain byte-for-byte identical after runtime update',
      );

      // Runtime rollback (back to v1)
      execFileSync(NPM_CMD, ['install', '--no-audit', '--no-fund', '--prefix', installDir, v1Tarball], {
        cwd: base,
        encoding: 'utf8',
      });
      const v1RollbackStatus = JSON.parse(execFileSync(binPath, ['status', '--json'], { cwd: runDir, env, encoding: 'utf8' }));
      assert.equal(v1RollbackStatus.ok, true);
      assert.equal(v1RollbackStatus.cli.version, v1Pkg.version);
      assert.equal(v1RollbackStatus.workspace.path, wsDir);
      assert.deepEqual(
        snapshotWorkspaceFiles(wsDir, trackedRelPaths),
        beforeSnapshot,
        'all user-owned, web UI, and plugin files must remain byte-for-byte identical after runtime rollback',
      );
    } finally {
      rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    }
  });

  it('AC1: cross-platform CI matrix covers Linux, macOS, and Windows for workspace build/tests and CLI path hygiene', () => {
    const testYml = readFileSync(join(ROOT, '.github', 'workflows', 'test.yml'), 'utf8');
    for (const osRunner of ['ubuntu-latest', 'macos-latest', 'windows-latest']) {
      assert.ok(testYml.includes(`runs-on: ${osRunner}`), `test.yml must run on ${osRunner}`);
    }
    const buildMatches = testYml.match(/npm run build/g) ?? [];
    const wsTestMatches = testYml.match(/npm run test:workspaces/g) ?? [];
    assert.ok(buildMatches.length >= 3, 'test.yml must run npm run build across all 3 OS legs');
    assert.ok(wsTestMatches.length >= 3, 'test.yml must run npm run test:workspaces across all 3 OS legs');

    // Verify no hardcoded POSIX PATH separator ':' in apps/cli/src/
    const cliSrcDir = join(CLI_PKG_DIR, 'src');
    for (const file of readdirSync(cliSrcDir)) {
      if (!file.endsWith('.mjs')) continue;
      const src = readFileSync(join(cliSrcDir, file), 'utf8');
      assert.equal(
        /\.split\(\s*['"]:['"]\s*\)/.test(src),
        false,
        `apps/cli/src/${file} must use path.delimiter instead of hardcoded ':'`,
      );
    }
  });

  it('AC2: checkout-local update-system protects web UI, plugin state, .env, and user data across apply and rollback', () => {
    const updateSystem = readFileSync(join(ROOT, 'packages', 'core', 'update-system.mjs'), 'utf8');
    for (const protectedPath of [
      "'.career-ops-web/'",
      "'.env'",
      "'config/plugins.yml'",
      "'plugins.local/'",
      "'plugins.lock'",
    ]) {
      assert.ok(
        updateSystem.includes(protectedPath),
        `packages/core/update-system.mjs must protect ${protectedPath}`,
      );
    }
  });

  it('AC3: workflow inventory summary, interactive prompts, and scripted JSON error handling work consistently', async () => {
    const summary = getWorkflowCoverageSummary();
    assert.equal(summary.families, WORKFLOW_FAMILIES.length);
    assert.equal(summary.modes.total, MODE_INVENTORY.length);
    assert.equal(summary.scripts.total, SCRIPT_INVENTORY.length);
    assert.equal(summary.markets.total, MARKET_MODE_SETS.length);
    assert.ok(summary.modes.implemented >= 45, 'expected >= 45 implemented CLI modes');

    const inventoryDoc = readFileSync(join(ROOT, 'docs', 'WORKFLOW_INVENTORY.md'), 'utf8');
    assert.ok(inventoryDoc.includes('apps/cli/src/workflow-inventory.mjs'));

    // Scripted error handling returns non-zero and structured JSON
    const tempBase = realpathSync(mkdtempSync(join(tmpdir(), 'co-interactive-verify-')));
    try {
      const stdoutBuf = [];
      const stderrBuf = [];
      const badCode = await runCli(['unknown-release-cmd', '--json'], {
        cwd: tempBase,
        env: { ...process.env, CAREER_OPS_CONFIG_DIR: join(tempBase, 'cfg'), NO_COLOR: '1' },
        stdout: { write: (s) => stdoutBuf.push(s) },
        stderr: { write: (s) => stderrBuf.push(s) },
      });
      assert.equal(badCode, 1);
      const errJson = JSON.parse(stderrBuf.join(''));
      assert.equal(errJson.ok, false);

      // Interactive init via prompt callback creates workspace without flags
      const interactiveWs = join(tempBase, 'interactive-ws');
      const answers = [
        interactiveWs, // Workspace directory
        '',            // Agent selection (skip)
        '',            // Existing CV path (starter)
        'Interactive User',
        'Backend Engineer',
        'Remote',
        'y',           // Confirm create
      ];
      let idx = 0;
      const intStdout = [];
      const intStderr = [];
      const intCode = await runCli(['init'], {
        cwd: tempBase,
        env: { ...process.env, CAREER_OPS_CONFIG_DIR: join(tempBase, 'cfg2'), NO_COLOR: '1' },
        stdout: { write: (s) => intStdout.push(s) },
        stderr: { write: (s) => intStderr.push(s) },
        prompt: async () => answers[idx++] ?? '',
      });
      assert.equal(intCode, 0, intStderr.join(''));
      assert.ok(existsSync(join(interactiveWs, 'cv.md')));
      assert.ok(existsSync(join(interactiveWs, 'config', 'profile.yml')));
    } finally {
      rmSync(tempBase, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    }
  });

  it('AC4: package versions, engines, publishConfig, release-please config, and npm ownership docs are release-ready', () => {
    const rootPkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
    const cliPkg = JSON.parse(readFileSync(join(CLI_PKG_DIR, 'package.json'), 'utf8'));
    const corePkg = JSON.parse(readFileSync(join(ROOT, 'packages', 'core', 'package.json'), 'utf8'));
    const skillsPkg = JSON.parse(readFileSync(join(ROOT, 'packages', 'skills', 'package.json'), 'utf8'));
    const pluginsPkg = JSON.parse(readFileSync(join(ROOT, 'packages', 'plugins', 'package.json'), 'utf8'));
    const webPkg = JSON.parse(readFileSync(join(ROOT, 'apps', 'web', 'package.json'), 'utf8'));
    const rpConfig = JSON.parse(readFileSync(join(ROOT, 'release-please-config.json'), 'utf8'));
    const rpManifest = JSON.parse(readFileSync(join(ROOT, '.release-please-manifest.json'), 'utf8'));

    assert.equal(rootPkg.private, true);
    assert.equal(rootPkg.engines?.node, NODE_ENGINES);

    for (const [label, pkg] of [
      ['apps/cli', cliPkg],
      ['packages/core', corePkg],
      ['packages/skills', skillsPkg],
      ['packages/plugins', pluginsPkg],
    ]) {
      assert.equal(pkg.version, rootPkg.version, `${label} version must match root ${rootPkg.version}`);
      assert.equal(pkg.engines?.node, NODE_ENGINES, `${label} engines.node must match ${NODE_ENGINES}`);
    }

    assert.equal(webPkg.engines?.node, NODE_ENGINES, 'apps/web engines.node must match NODE_ENGINES');
    assert.equal(webPkg.version, rpManifest['apps/web'], 'apps/web version must match release-please manifest');
    assert.equal(rootPkg.version, rpManifest['.'], 'root version must match release-please manifest');
    assert.equal(rpConfig.packages['.']['package-name'], 'career-ops');

    // Verify apps/cli publish metadata
    assert.equal(cliPkg.name, 'career-ops');
    assert.notEqual(cliPkg.private, true, 'apps/cli must not be private');
    assert.equal(cliPkg.bin?.['career-ops'], './bin/career-ops.mjs');
    const binAbs = resolve(CLI_PKG_DIR, cliPkg.bin['career-ops']);
    assert.ok(existsSync(binAbs), 'apps/cli bin target must exist');
    if (process.platform !== 'win32') {
      assert.notEqual(statSync(binAbs).mode & 0o111, 0, 'apps/cli bin must be executable');
    }
    assert.ok(Array.isArray(cliPkg.files) && cliPkg.files.includes('bin/') && cliPkg.files.includes('src/') && cliPkg.files.includes('README.md'));
    for (const fileEntry of cliPkg.files) {
      assert.ok(existsSync(join(CLI_PKG_DIR, fileEntry)), `apps/cli files entry missing: ${fileEntry}`);
    }
    assert.equal(cliPkg.publishConfig?.access, 'public', 'apps/cli must declare publishConfig.access = "public"');

    // Verify npm ownership doc
    const ownershipDoc = readFileSync(join(ROOT, 'docs', 'NPM_PACKAGE_AVAILABILITY.md'), 'utf8');
    assert.ok(ownershipDoc.includes('career-ops'), 'NPM_PACKAGE_AVAILABILITY.md must document career-ops');
    assert.ok(ownershipDoc.includes('apps/cli/package.json'), 'NPM_PACKAGE_AVAILABILITY.md must document apps/cli/package.json');
  });
});
