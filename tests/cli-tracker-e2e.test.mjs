import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import {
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

function cleanEnv(base) {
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
  };
  for (const key of Object.keys(env)) {
    if (key.toUpperCase().startsWith('CAREER_OPS_') && key !== 'CAREER_OPS_CONFIG_DIR') {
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

function spawnBinAsync(args, { cwd, env }) {
  return new Promise((resolvePromise) => {
    const child = spawn(process.execPath, [BIN_PATH, ...args], {
      cwd,
      env,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (d) => { stdout += d.toString(); });
    child.stderr.on('data', (d) => { stderr += d.toString(); });
    child.on('close', (code) => {
      resolvePromise({ code: code ?? 1, stdout, stderr });
    });
  });
}

test('career-ops tracker end-to-end across external workspace, synthetic legacy workspace, and concurrent writes', async () => {
  const base = makeTempDir('co-tracker-e2e-');
  try {
    const env = cleanEnv(base);
    const externalWs = join(base, 'ws-external');
    const legacyWs = join(base, 'ws-legacy');
    const unrelatedCwd = join(base, 'unrelated');
    mkdirSync(unrelatedCwd, { recursive: true });

    const sourceCv = join(base, 'cv.md');
    writeFileSync(sourceCv, '# Grace Hopper\n\n## Experience\n- Compiler Architect\n', 'utf8');

    // 1. Initialize external workspace via CLI
    runBin(
      ['init', externalWs, '--yes', '--cv', sourceCv, '--name', 'Grace Hopper', '--json'],
      { cwd: unrelatedCwd, env },
    );

    const externalTracker = join(externalWs, 'data', 'applications.md');
    writeFileSync(
      externalTracker,
      [
        '# Applications Tracker',
        '',
        '| # | Date | Company | Role | Score | Status | PDF | Report | Notes |',
        '|---|------|---------|------|-------|--------|-----|--------|-------|',
        '| 1 | 2026-12-01 | Acme Corp | Staff Engineer | 4.6/5 | Evaluated | ✅ | [001](../reports/001-acme.md) | initial |',
        '| 2 | 2026-12-02 | Beta Labs | Principal Engineer | 4.3/5 | Evaluated | ❌ | — | |',
        '| 3 | 2026-12-03 | Gamma AI | Platform Lead | 4.1/5 | Evaluated | ❌ | — | |',
        '',
      ].join('\n'),
      'utf8',
    );

    // 2. Query & find via CLI with --json
    const queryResult = JSON.parse(
      runBin(['tracker', 'query', '--min-score', '4.2', '--json'], { cwd: unrelatedCwd, env }),
    );
    assert.equal(queryResult.ok, true);
    assert.equal(queryResult.action, 'query');
    assert.equal(queryResult.count, 2);
    assert.equal(queryResult.resolved.tracker, externalTracker);

    const findResult = JSON.parse(
      runBin(['tracker', 'find', 'Acme', '--json'], { cwd: unrelatedCwd, env }),
    );
    assert.equal(findResult.ok, true);
    assert.equal(findResult.action, 'find');
    assert.equal(findResult.count, 1);
    assert.equal(findResult.data[0].company, 'Acme Corp');

    // 3. Status rules: reject non-canonical state without modifying tracker
    assert.throws(
      () => runBin(['tracker', 'set-status', '--row', '1', 'TotallyBogusState', '--json'], { cwd: unrelatedCwd, env }),
      (err) => err.status !== 0,
    );

    // 4. Safe concurrent writes on external workspace
    const concurrentResults = await Promise.all([
      spawnBinAsync(
        ['tracker', 'set-status', '--row', '1', 'Applied', '--note', 'sent portal', '--json'],
        { cwd: unrelatedCwd, env },
      ),
      spawnBinAsync(
        ['tracker', 'set-status', '--row', '2', 'Applied', '--note', 'referral', '--json'],
        { cwd: unrelatedCwd, env },
      ),
      spawnBinAsync(
        ['tracker', 'set-status', '--row', '3', 'SKIP', '--note', 'location mismatch', '--json'],
        { cwd: unrelatedCwd, env },
      ),
    ]);

    for (const res of concurrentResults) {
      assert.equal(res.code, 0, `Concurrent set-status failed: ${res.stderr} ${res.stdout}`);
      const parsed = JSON.parse(res.stdout);
      assert.equal(parsed.ok, true);
      assert.ok(parsed.data.newStatus);
    }

    const afterConcurrent = readFileSync(externalTracker, 'utf8');
    assert.match(afterConcurrent, /\| 1 \|.*\| Applied \|.*sent portal/);
    assert.match(afterConcurrent, /\| 2 \|.*\| Applied \|.*referral/);
    assert.match(afterConcurrent, /\| 3 \|.*\| SKIP \|.*location mismatch/);

    const ledgerPath = join(externalWs, 'data', 'status-log.tsv');
    assert.ok(existsSync(ledgerPath), 'status-log.tsv should be created beside tracker');
    const ledgerText = readFileSync(ledgerPath, 'utf8');
    assert.match(ledgerText, /^1\t/m);
    assert.match(ledgerText, /^2\t/m);
    assert.match(ledgerText, /^3\t/m);

    // 5. History & sync --check
    const historyResult = JSON.parse(
      runBin(['tracker', 'history', '1', '--json'], { cwd: unrelatedCwd, env }),
    );
    assert.equal(historyResult.ok, true);
    assert.match(historyResult.output, /Acme Corp/);
    assert.match(historyResult.output, /Applied/);

    const syncResult = JSON.parse(
      runBin(['tracker', 'sync', '--check', '--json'], { cwd: unrelatedCwd, env }),
    );
    assert.equal(syncResult.ok, true);

    // 6. Synthetic legacy workspace: flat applications.md + legacy status spellings
    mkdirSync(legacyWs, { recursive: true });
    writeFileSync(join(legacyWs, 'cv.md'), '# Legacy User\n', 'utf8');
    const legacyTracker = join(legacyWs, 'applications.md');
    writeFileSync(
      legacyTracker,
      [
        '| # | Date | Company | Role | Score | Status | PDF | Report | Notes |',
        '|---|------|---------|------|-------|--------|-----|--------|-------|',
        '| 1 | 2026-10-01 | LegacyOne | Backend Eng | 4.0/5 | **Applied** 2026-10-02 | ❌ | — | |',
        '| 2 | 2026-10-02 | LegacyTwo | Frontend Eng | 3.8/5 | Aplicada | ❌ | — | |',
        '| 3 | 2026-10-03 | LegacyThree | Infra Eng | 4.2/5 | CONDICIONAL | ❌ | — | |',
        '',
      ].join('\n'),
      'utf8',
    );

    // Normalize legacy statuses via one-run --workspace override
    const normResult = JSON.parse(
      runBin(['tracker', 'normalize', '--workspace', legacyWs, '--json'], { cwd: unrelatedCwd, env }),
    );
    assert.equal(normResult.ok, true);

    const legacyQuery = JSON.parse(
      runBin(['tracker', 'query', '--workspace', legacyWs, '--status', 'Applied', '--json'], {
        cwd: unrelatedCwd,
        env,
      }),
    );
    assert.equal(legacyQuery.ok, true);
    assert.equal(legacyQuery.resolved.tracker, legacyTracker);
    assert.equal(legacyQuery.count, 2);

    // Confirm remembered default workspace was NOT mutated by --workspace override
    const statusAfter = JSON.parse(runBin(['status', '--json'], { cwd: unrelatedCwd, env }));
    assert.equal(statusAfter.workspace.path, externalWs);
  } finally {
    rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }
});
