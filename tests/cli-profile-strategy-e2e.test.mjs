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
  return spawnSync(process.execPath, [BIN_PATH, ...args], {
    cwd,
    env,
    encoding: 'utf8',
  });
}

test('career-ops profile and strategy commands work end-to-end against a synthetic workspace', () => {
  const base = makeTempDir('co-profile-strategy-e2e-');
  try {
    const env = cleanEnv(base);
    const ws = join(base, 'ws');
    const unrelatedCwd = join(base, 'unrelated');
    mkdirSync(unrelatedCwd, { recursive: true });

    const sourceCv = join(base, 'source-cv.md');
    writeFileSync(
      sourceCv,
      [
        '# Ada Lovelace',
        '',
        '## Experience',
        '### Analytical Engine — Lead Engineer (2022–Present)',
        '- Built compiler pipeline in Node.js and TypeScript',
        '',
        '## Projects',
        '',
        '## Skills',
        'Node.js, TypeScript, PostgreSQL',
        '',
      ].join('\n'),
      'utf8',
    );

    const initRes = runBin(
      ['init', ws, '--yes', '--cv', sourceCv, '--name', 'Ada Lovelace', '--json'],
      { cwd: unrelatedCwd, env },
    );
    assert.equal(initRes.status, 0, initRes.stderr);

    // 1. profile master import (preview only, must not write data/career-profile.yml)
    const masterRes = runBin(['profile', 'master', 'import', '--workspace', ws, '--json'], {
      cwd: unrelatedCwd,
      env,
    });
    assert.equal(masterRes.status, 0, masterRes.stderr);
    const masterJson = JSON.parse(masterRes.stdout);
    assert.equal(masterJson.ok, true);
    assert.match(masterJson.output, /Preview only/);
    assert.equal(existsSync(join(ws, 'data', 'career-profile.yml')), false);

    // 2. profile intake scan + confirm-before-write --commit
    mkdirSync(join(ws, 'documents', 'cv'), { recursive: true });
    writeFileSync(join(ws, 'documents', 'cv', 'notes.md'), '# Notes\n- Led distributed systems migration\n', 'utf8');

    const intakeScan = runBin(['profile', 'intake', '--workspace', ws, '--json'], {
      cwd: unrelatedCwd,
      env,
    });
    assert.equal(intakeScan.status, 0, intakeScan.stderr);
    const intakeJson = JSON.parse(intakeScan.stdout);
    assert.equal(intakeJson.ok, true);
    assert.ok(intakeJson.data.sources.some((s) => s.path === 'cv/notes.md' && s.status === 'new'));

    const intakeBlocked = runBin(['profile', 'intake', '--commit', '--all', '--workspace', ws, '--json'], {
      cwd: unrelatedCwd,
      env,
    });
    assert.equal(intakeBlocked.status, 1);
    assert.equal(JSON.parse(intakeBlocked.stdout).confirmationRequired, true);
    assert.equal(existsSync(join(ws, 'data', 'intake-state.json')), false);

    const intakeCommit = runBin(
      ['profile', 'intake', '--commit', '--all', '--confirm', '--workspace', ws, '--json'],
      { cwd: unrelatedCwd, env },
    );
    assert.equal(intakeCommit.status, 0, intakeCommit.stderr);
    assert.equal(existsSync(join(ws, 'data', 'intake-state.json')), true);

    // 3. profile add --payload confirm-before-write + idempotency
    const payloadFile = join(base, 'add-payload.json');
    writeFileSync(
      payloadFile,
      JSON.stringify({
        cv: {
          section: 'Projects',
          dedupKey: 'EngineSim',
          entry: '- **EngineSim** -- Analytical engine simulator in TypeScript',
        },
      }),
      'utf8',
    );

    const addBlocked = runBin(['profile', 'add', '--payload', payloadFile, '--workspace', ws, '--json'], {
      cwd: unrelatedCwd,
      env,
    });
    assert.equal(addBlocked.status, 1);
    assert.equal(JSON.parse(addBlocked.stdout).confirmationRequired, true);
    assert.doesNotMatch(readFileSync(join(ws, 'cv.md'), 'utf8'), /EngineSim/);

    const addConfirm = runBin(
      ['profile', 'add', '--payload', payloadFile, '--confirm', '--workspace', ws, '--json'],
      { cwd: unrelatedCwd, env },
    );
    assert.equal(addConfirm.status, 0, addConfirm.stderr);
    assert.equal(JSON.parse(addConfirm.stdout).data.cv.status, 'added');
    assert.match(readFileSync(join(ws, 'cv.md'), 'utf8'), /EngineSim/);

    const addDup = runBin(
      ['profile', 'add', '--payload', payloadFile, '--confirm', '--workspace', ws, '--json'],
      { cwd: unrelatedCwd, env },
    );
    assert.equal(addDup.status, 0, addDup.stderr);
    assert.equal(JSON.parse(addDup.stdout).data.cv.status, 'duplicate');

    // 4. profile expand freshness
    const freshnessRes = runBin(['profile', 'expand', 'freshness', '--workspace', ws, '--json'], {
      cwd: unrelatedCwd,
      env,
    });
    assert.equal(freshnessRes.status, 0, freshnessRes.stderr);
    const freshnessJson = JSON.parse(freshnessRes.stdout);
    assert.equal(freshnessJson.ok, true);
    assert.equal(freshnessJson.data.stale, false);

    // 5. upskill jd-gap & ideas --gaps-only
    const jdFile = join(base, 'jd.md');
    writeFileSync(jdFile, '## Requirements\n- Node.js\n- Kubernetes\n- Terraform\n', 'utf8');

    const jdGapRes = runBin(['upskill', 'jd-gap', jdFile, '--workspace', ws, '--json'], {
      cwd: unrelatedCwd,
      env,
    });
    assert.equal(jdGapRes.status, 0, jdGapRes.stderr);
    const jdGapJson = JSON.parse(jdGapRes.stdout);
    assert.equal(jdGapJson.ok, true);
    assert.ok(Array.isArray(jdGapJson.data.gap));

    const ideasRes = runBin(['ideas', '--gaps-only', '--jd-file', jdFile, '--workspace', ws, '--json'], {
      cwd: unrelatedCwd,
      env,
    });
    assert.equal(ideasRes.status, 0, ideasRes.stderr);
    const ideasJson = JSON.parse(ideasRes.stdout);
    assert.equal(ideasJson.ok, true);
    assert.equal(ideasJson.data.mode, 'targeted');

    // 6. manifesto --json & community-asks status --json
    const manifestoRes = runBin(['manifesto', '--json'], { cwd: unrelatedCwd, env });
    assert.equal(manifestoRes.status, 0, manifestoRes.stderr);
    assert.equal(JSON.parse(manifestoRes.stdout).ok, true);

    const asksRes = runBin(['community-asks', 'status', '--workspace', ws, '--json'], {
      cwd: unrelatedCwd,
      env,
    });
    assert.equal(asksRes.status, 0, asksRes.stderr);
    assert.equal(JSON.parse(asksRes.stdout).ok, true);
  } finally {
    rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }
});
