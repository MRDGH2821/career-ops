import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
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
import { describeSpawn, exitedNonZero } from './helpers/describe-spawn.mjs';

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

function spawnBin(args, { cwd, env }) {
  return spawnSync(process.execPath, [BIN_PATH, ...args], {
    cwd,
    env,
    encoding: 'utf8',
  });
}

test('career-ops analytics, calibration, reply-watch, lifecycle, privacy, and backup end-to-end', () => {
  const base = makeTempDir('co-analytics-e2e-');
  try {
    const env = cleanEnv(base);
    const ws = join(base, 'ws');
    const unrelatedCwd = join(base, 'unrelated');
    mkdirSync(unrelatedCwd, { recursive: true });

    const sourceCv = join(base, 'cv.md');
    writeFileSync(
      sourceCv,
      '# Ada Lovelace\nEmail: ada@example.com\n\n## Experience\n- Staff Platform Engineer at Analytical Corp\n',
      'utf8',
    );

    runBin(
      ['init', ws, '--yes', '--cv', sourceCv, '--name', 'Ada Lovelace', '--json'],
      { cwd: unrelatedCwd, env },
    );

    // Seed tracker with realistic rows for analytics, calibration, followup, closing-soon, close-stale, outcome
    const trackerPath = join(ws, 'data', 'applications.md');
    writeFileSync(
      trackerPath,
      [
        '# Applications Tracker',
        '',
        '| # | Date | Company | Role | Score | Status | PDF | Report | URL | Notes |',
        '|---|------|---------|------|-------|--------|-----|--------|-----|-------|',
        '| 1 | 2025-01-10 | Acme Corp | Staff Engineer | 4.6/5 | Applied | ✅ | [001](../reports/001-acme.md) | — | Applied 2025-01-10 |',
        '| 2 | 2026-12-01 | Beta Labs | Principal Engineer | 4.4/5 | Applied | ✅ | [002](../reports/002-beta.md) | — | closes 2026-12-20 |',
        '| 3 | 2026-11-15 | Gamma AI | Platform Lead | 4.2/5 | Interview | ✅ | [003](../reports/003-gamma.md) | — | Tech screen |',
        '| 4 | 2026-11-01 | Delta Inc | Backend Engineer | 3.5/5 | Rejected | ❌ | — | — | |',
        '| 5 | 2026-11-05 | Epsilon Co | SRE | 4.5/5 | Offer | ✅ | [005](../reports/005-epsilon.md) | — | |',
        '| 6 | 2026-11-08 | Zeta Corp | Staff SRE | 4.1/5 | Rejected | ❌ | — | — | |',
        '',
      ].join('\n'),
      'utf8',
    );

    mkdirSync(join(ws, 'reports'), { recursive: true });
    writeFileSync(
      join(ws, 'reports', '001-acme.md'),
      '# Acme Corp - Staff Engineer\n**Score:** 4.6/5\n## Job Description (archived verbatim)\nDistributed systems in Go and Kubernetes.\n',
      'utf8',
    );
    writeFileSync(
      join(ws, 'reports', '002-beta.md'),
      '# Beta Labs - Principal Engineer\n**Score:** 4.4/5\n## Job Description (archived verbatim)\nPlatform architecture and TypeScript.\n',
      'utf8',
    );
    writeFileSync(
      join(ws, 'reports', '003-gamma.md'),
      '# Gamma AI - Platform Lead\n**Score:** 4.2/5\n## Job Description (archived verbatim)\nKubernetes and Go infrastructure.\n',
      'utf8',
    );
    writeFileSync(
      join(ws, 'reports', '005-epsilon.md'),
      '# Epsilon Co - SRE\n**Score:** 4.5/5\n## Job Description (archived verbatim)\nReliability engineering.\n',
      'utf8',
    );

    // 1. patterns & calibrate
    const patternsRes = JSON.parse(runBin(['patterns', '--json'], { cwd: unrelatedCwd, env }));
    assert.equal(patternsRes.ok, true);
    assert.equal(patternsRes.command, 'patterns');
    assert.ok(patternsRes.data);

    const calibrateRes = JSON.parse(runBin(['calibrate', '--min-band-n', '1', '--json'], { cwd: unrelatedCwd, env }));
    assert.equal(calibrateRes.ok, true);
    assert.equal(calibrateRes.command, 'calibrate');
    assert.ok(calibrateRes.data.verdict);

    // 2. tracker stats, verify, closing-soon, reeval, close-stale (dry-run vs --confirm)
    const statsRes = JSON.parse(runBin(['tracker', 'stats', '--json'], { cwd: unrelatedCwd, env }));
    assert.equal(statsRes.ok, true);
    assert.equal(statsRes.action, 'stats');

    const verifyRes = spawnBin(['tracker', 'verify', '--no-hints'], { cwd: unrelatedCwd, env });
    assert.equal(verifyRes.status, 0, verifyRes.stderr);

    const closingRes = JSON.parse(
      runBin(['tracker', 'closing-soon', '--within', '30', '--today', '2026-12-09', '--json'], { cwd: unrelatedCwd, env }),
    );
    assert.equal(closingRes.ok, true);
    assert.equal(closingRes.action, 'closing-soon');

    const reevalRes = JSON.parse(runBin(['tracker', 'reeval', '--json'], { cwd: unrelatedCwd, env }));
    assert.equal(reevalRes.ok, true);
    assert.equal(reevalRes.action, 'reeval');

    const staleDry = JSON.parse(
      runBin(['tracker', 'close-stale', '--days', '90', '--today', '2026-12-09', '--json'], { cwd: unrelatedCwd, env }),
    );
    assert.equal(staleDry.ok, true);
    assert.equal(staleDry.data.metadata.confirm, false);
    assert.equal(staleDry.data.metadata.candidates, 1);

    const staleConfirm = JSON.parse(
      runBin(['tracker', 'close-stale', '--days', '90', '--today', '2026-12-09', '--confirm', '--json'], { cwd: unrelatedCwd, env }),
    );
    assert.equal(staleConfirm.ok, true);
    assert.equal(staleConfirm.data.metadata.confirm, true);
    assert.match(readFileSync(trackerPath, 'utf8'), /\| 1 \| 2025-01-10 \| Acme Corp \| Staff Engineer \| 4\.6\/5 \| Discarded \|/);
    assert.ok(existsSync(join(ws, 'data', 'status-log.tsv')), 'close-stale --confirm should append to status-log.tsv');

    // 3. tracker import (dry-run vs --confirm)
    const csvPath = join(base, 'import.csv');
    writeFileSync(csvPath, 'Company,Role,Applied Date,URL\nTheta AI,ML Engineer,2026-12-08,https://example.com/jobs/theta\n', 'utf8');
    const importDry = runBin(['tracker', 'import', csvPath], { cwd: unrelatedCwd, env });
    assert.match(importDry, /Theta AI/);
    assert.doesNotMatch(readFileSync(trackerPath, 'utf8'), /Theta AI/);

    runBin(['tracker', 'import', csvPath, '--confirm'], { cwd: unrelatedCwd, env });
    assert.match(readFileSync(trackerPath, 'utf8'), /Theta AI/);

    // 4. followup & followup seed
    const seedRes = JSON.parse(runBin(['followup', 'seed', '2', '--json'], { cwd: unrelatedCwd, env }));
    assert.equal(seedRes.ok, true);
    assert.ok(existsSync(join(ws, 'data', 'follow-ups.md')));

    const cadenceRes = JSON.parse(runBin(['followup', '--json'], { cwd: unrelatedCwd, env }));
    assert.equal(cadenceRes.ok, true);
    assert.equal(cadenceRes.action, 'cadence');

    // 5. reply-watch paste & invite-match
    const rawEmail = join(base, 'reply.txt');
    writeFileSync(rawEmail, 'From: recruiting@beta.example\nSubject: Interview invite - Principal Engineer\n\nHi Ada, we would love to schedule an interview for the Principal Engineer role at Beta Labs.\n', 'utf8');
    const pasteRes = JSON.parse(runBin(['reply-watch', 'paste', '--file', rawEmail, '--json'], { cwd: unrelatedCwd, env }));
    assert.equal(pasteRes.ok, true);
    assert.ok(existsSync(join(ws, 'data', 'reply-candidates.json')));

    const inviteRes = JSON.parse(runBin(['reply-watch', 'invite-match', '--file', rawEmail, '--json'], { cwd: unrelatedCwd, env }));
    assert.equal(inviteRes.ok, true);
    assert.equal(inviteRes.action, 'invite-match');

    // 6. outcome archival + locked atomic tracker/status-log update
    const outcomeRes = JSON.parse(
      runBin(['outcome', '3', 'offer_received', '--stage', 'Final Round', '--feedback', 'Strong systems depth', '--json'], { cwd: unrelatedCwd, env }),
    );
    assert.equal(outcomeRes.ok, true);
    assert.match(readFileSync(trackerPath, 'utf8'), /\| 3 \| 2026-11-15 \| Gamma AI \| Platform Lead \| 4\.2\/5 \| Offer \|/);
    const outcomeDir = outcomeRes.data?.archiveDir || outcomeRes.data?.outcomeDir;
    assert.ok(outcomeDir && existsSync(outcomeDir), 'outcome should create archive directory');

    // 7. retro unattended gate & retro check
    const retroUnattended = spawnBin(['retro', '--json'], { cwd: unrelatedCwd, env });
    assert.equal(retroUnattended.status, 1);
    assert.equal(JSON.parse(retroUnattended.stdout).needsConfirmation, true);

    const candFile = join(base, 'retro-candidates.json');
    writeFileSync(
      candFile,
      JSON.stringify({
        candidates: [
          {
            kind: 'output-pref',
            change: { op: 'add', text: 'Keep summaries concise.' },
            evidence: { source: 'user-message', quote: 'keep summaries concise please' },
          },
        ],
      }),
      'utf8',
    );
    const retroCheck = spawnBin(['retro', 'check', candFile, '--summary'], { cwd: unrelatedCwd, env });
    assert.equal(retroCheck.status, 0, retroCheck.stderr);

    // 8. regional eu-swe --dry-run
    const euSweRes = JSON.parse(
      runBin(['regional', 'eu-swe', '--agent', 'codex', '--dry-run', '--json'], { cwd: unrelatedCwd, env }),
    );
    assert.equal(euSweRes.ok, true);
    assert.equal(euSweRes.mode, 'regional/eu-swe');

    // 9. privacy status, scrub, restore
    writeFileSync(
      join(ws, 'config', 'privacy.yml'),
      'enabled: true\nvalues:\n  - label: EMAIL\n    value: ada@example.com\n',
      'utf8',
    );
    const privStatus = JSON.parse(runBin(['privacy', 'status', '--json'], { cwd: unrelatedCwd, env }));
    assert.equal(privStatus.ok, true);
    assert.equal(privStatus.guard.state, 'active');

    runBin(['privacy', 'scrub'], { cwd: unrelatedCwd, env });
    assert.doesNotMatch(readFileSync(join(ws, 'cv.md'), 'utf8'), /ada@example\.com/);

    runBin(['privacy', 'restore'], { cwd: unrelatedCwd, env });
    assert.match(readFileSync(join(ws, 'cv.md'), 'utf8'), /ada@example\.com/);

    // 10. backup + contact-sync safeguard
    const backupDest = join(base, 'backup-out');
    const backupDry = JSON.parse(runBin(['backup', '--dest', backupDest, '--dry-run', '--json'], { cwd: unrelatedCwd, env }));
    assert.equal(backupDry.ok, true);

    const syncedDest = join(base, 'iCloud Drive', 'career-ops-bak');
    const backupBlocked = spawnBin(['backup', '--dest', syncedDest, '--include-contacts', '--dry-run', '--json'], { cwd: unrelatedCwd, env });
    assert.ok(exitedNonZero(backupBlocked), describeSpawn(backupBlocked, 'backup should refuse --include-contacts on synced destination'));
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});
