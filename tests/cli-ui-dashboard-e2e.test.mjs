import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { ROOT } from './helpers.mjs';

const BIN_PATH = resolve(ROOT, 'apps', 'cli', 'bin', 'career-ops.mjs');

function makeTempDir(prefix) {
  return realpathSync(mkdtempSync(join(tmpdir(), prefix)));
}

function cleanEnv(base, extra = {}) {
  const home = join(base, 'home');
  const configDir = join(base, 'cli-config');
  mkdirSync(home, { recursive: true });
  const env = {
    ...process.env,
    HOME: home,
    USERPROFILE: home,
    CAREER_OPS_CONFIG_DIR: configDir,
    CLAUDE_CONFIG_DIR: join(home, '.claude'),
    NO_COLOR: '1',
    ...extra,
  };
  for (const key of Object.keys(env)) {
    if (
      key.toUpperCase().startsWith('CAREER_OPS_')
      && key !== 'CAREER_OPS_CONFIG_DIR'
      && !(key in extra)
    ) {
      delete env[key];
    }
  }
  return env;
}

function runBin(args, { cwd, env }) {
  return execFileSync(process.execPath, [BIN_PATH, ...args], {
    cwd,
    env,
    encoding: 'utf8',
  });
}

function createFixtureWorkspace(base, env, unrelatedCwd) {
  const ws = join(base, 'ws-fixture');
  const sourceCv = join(base, 'cv.md');
  writeFileSync(sourceCv, '# Ada Lovelace\n\n## Experience\n- Distributed Systems Engineer\n', 'utf8');

  runBin(
    ['init', ws, '--yes', '--cv', sourceCv, '--name', 'Ada Lovelace', '--json'],
    { cwd: unrelatedCwd, env },
  );

  mkdirSync(join(ws, 'reports'), { recursive: true });
  writeFileSync(
    join(ws, 'reports', '001-acme.md'),
    '# Evaluation: Acme Corp - Staff Engineer\n\nScore: 4.5/5\n',
    'utf8',
  );
  writeFileSync(
    join(ws, 'data', 'applications.md'),
    [
      '# Applications Tracker',
      '',
      '| # | Date | Company | Role | Score | Status | PDF | Report | Notes |',
      '|---|------|---------|------|-------|--------|-----|--------|-------|',
      '| 1 | 2026-12-01 | Acme Corp | Staff Engineer | 4.5/5 | Evaluated | ✅ | [001](../reports/001-acme.md) | strong fit |',
      '| 2 | 2026-12-02 | LowFit Co | Junior Ops | 2.8/5 | Evaluated | ❌ | — | below 4.0 threshold |',
      '',
    ].join('\n'),
    'utf8',
  );
  return ws;
}

test('career-ops ui launches against fixture workspace, resolves core, and exercises read/write paths', () => {
  const base = makeTempDir('co-ui-e2e-');
  try {
    const unrelatedCwd = join(base, 'unrelated');
    mkdirSync(unrelatedCwd, { recursive: true });
    const env = cleanEnv(base);
    const ws = createFixtureWorkspace(base, env, unrelatedCwd);

    // Create a self-contained stub web/ directory outside the core checkout
    const externalWebDir = join(base, 'external-web');
    mkdirSync(join(externalWebDir, 'src', 'lib'), { recursive: true });
    mkdirSync(join(externalWebDir, 'node_modules', 'next', 'dist', 'bin'), { recursive: true });
    cpSync(join(ROOT, 'apps', 'web', 'server.mjs'), join(externalWebDir, 'server.mjs'));
    cpSync(join(ROOT, 'apps', 'web', 'src', 'lib'), join(externalWebDir, 'src', 'lib'), { recursive: true });
    writeFileSync(
      join(externalWebDir, 'package.json'),
      JSON.stringify({ name: '@career-ops/web', version: '0.19.0' }),
    );
    writeFileSync(
      join(externalWebDir, 'node_modules', 'next', 'package.json'),
      JSON.stringify({ name: 'next', version: '0.0.0-stub', bin: { next: './dist/bin/next.js' } }),
    );
    const capturedEnvPath = join(base, 'web-captured-env.json');
    writeFileSync(
      join(externalWebDir, 'node_modules', 'next', 'dist', 'bin', 'next.js'),
      `import { writeFileSync } from "node:fs";
writeFileSync(${JSON.stringify(capturedEnvPath)}, JSON.stringify({
  cwd: process.cwd(),
  CAREER_OPS_ROOT: process.env.CAREER_OPS_ROOT,
  CAREER_OPS_CODE_ROOT: process.env.CAREER_OPS_CODE_ROOT,
  CAREER_OPS_TRACKER: process.env.CAREER_OPS_TRACKER,
  argv: process.argv.slice(2),
}));
`,
    );

    const uiEnv = { ...env, CAREER_OPS_WEB_DIR: externalWebDir };
    const out = runBin(
      ['ui', '--port', '4567', '--no-open', '--json'],
      { cwd: unrelatedCwd, env: uiEnv },
    );
    const receipt = JSON.parse(out);
    assert.equal(receipt.ok, true);
    assert.equal(receipt.app, 'ui');
    assert.equal(receipt.reused, true);
    assert.equal(receipt.codeRoot, join(ROOT, 'packages', 'core'));
    assert.equal(receipt.workspace.path, ws);

    const captured = JSON.parse(readFileSync(capturedEnvPath, 'utf8'));
    assert.equal(captured.CAREER_OPS_ROOT, ws);
    assert.equal(captured.CAREER_OPS_CODE_ROOT, join(ROOT, 'packages', 'core'));
    assert.equal(captured.CAREER_OPS_TRACKER, join(ws, 'data', 'applications.md'));
    assert.ok(captured.argv.includes('4567'));

    // Representative read path: query fixture workspace via anchored tracker
    const queryOut = runBin(['tracker', 'query', '--json'], { cwd: unrelatedCwd, env });
    const queryReceipt = JSON.parse(queryOut);
    assert.equal(queryReceipt.count, 2);
    const acme = queryReceipt.data.find((row) => row.company === 'Acme Corp');
    const lowFit = queryReceipt.data.find((row) => row.company === 'LowFit Co');
    assert.ok(acme);
    assert.ok(lowFit);
    assert.equal(acme.score, '4.5/5');
    assert.equal(lowFit.score, '2.8/5');

    // Representative write path: update status under lock while preserving canonical review gates
    const statusOut = runBin(
      ['tracker', 'set-status', '1', 'Applied', '--note', 'reviewed by user', '--json'],
      { cwd: unrelatedCwd, env },
    );
    const statusReceipt = JSON.parse(statusOut);
    assert.equal(statusReceipt.ok, true);
    const trackerText = readFileSync(join(ws, 'data', 'applications.md'), 'utf8');
    assert.match(trackerText, /\| 1 \| .* \| Acme Corp \| .* \| Applied \|/);
    assert.match(trackerText, /reviewed by user/);

    // Invalid/non-canonical status is rejected without mutating the tracker
    assert.throws(() => {
      runBin(['tracker', 'set-status', '2', 'AutoSubmitted', '--json'], { cwd: unrelatedCwd, env });
    });
    const afterReject = readFileSync(join(ws, 'data', 'applications.md'), 'utf8');
    assert.match(afterReject, /\| 2 \| .* \| LowFit Co \| .* \| 2\.8\/5 \| Evaluated \|/);
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test('career-ops dashboard resolves installed core and selected workspace across runs', () => {
  const base = makeTempDir('co-dash-e2e-');
  try {
    const unrelatedCwd = join(base, 'unrelated');
    mkdirSync(unrelatedCwd, { recursive: true });
    const env = cleanEnv(base);
    const ws = createFixtureWorkspace(base, env, unrelatedCwd);

    const binName = process.platform === 'win32' ? 'career-dashboard.cmd' : 'career-dashboard';
    const externalBin = join(base, 'bin', binName);
    const capturedDashPath = join(base, 'dash-captured.json');
    mkdirSync(join(base, 'bin'), { recursive: true });

    if (process.platform === 'win32') {
      writeFileSync(externalBin, '@echo off\r\nexit /b 0\r\n', 'utf8');
    } else {
      writeFileSync(
        externalBin,
        `#!/usr/bin/env node
import { writeFileSync } from "node:fs";
writeFileSync(${JSON.stringify(capturedDashPath)}, JSON.stringify({
  cwd: process.cwd(),
  argv: process.argv.slice(2),
  CAREER_OPS_ROOT: process.env.CAREER_OPS_ROOT,
  CAREER_OPS_CODE_ROOT: process.env.CAREER_OPS_CODE_ROOT,
  CAREER_OPS_RUNTIME_DIR: process.env.CAREER_OPS_RUNTIME_DIR,
  CAREER_OPS_TRACKER: process.env.CAREER_OPS_TRACKER,
}));
`,
        { mode: 0o755 },
      );
    }

    const dashEnv = { ...env, CAREER_OPS_DASHBOARD_BIN: externalBin };
    const out = runBin(
      ['dashboard', '--lang', 'en', '--json'],
      { cwd: unrelatedCwd, env: dashEnv },
    );
    const receipt = JSON.parse(out);
    assert.equal(receipt.ok, true);
    assert.equal(receipt.app, 'dashboard');
    assert.equal(receipt.reused, true);
    assert.equal(receipt.codeRoot, join(ROOT, 'packages', 'core'));
    assert.equal(receipt.workspace.path, ws);
    assert.equal(existsSync(receipt.binaryPath), true);

    if (process.platform !== 'win32') {
      const captured = JSON.parse(readFileSync(capturedDashPath, 'utf8'));
      assert.equal(captured.cwd, ws);
      assert.deepEqual(captured.argv, ['--path', ws, '--lang', 'en']);
      assert.equal(captured.CAREER_OPS_ROOT, ws);
      assert.equal(captured.CAREER_OPS_CODE_ROOT, join(ROOT, 'packages', 'core'));
      assert.equal(captured.CAREER_OPS_RUNTIME_DIR, join(ROOT, 'packages', 'core'));
      assert.equal(captured.CAREER_OPS_TRACKER, join(ws, 'data', 'applications.md'));
    }
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});
