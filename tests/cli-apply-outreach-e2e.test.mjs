import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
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

function runBin(args, { cwd, env }) {
  return spawnSync(process.execPath, [BIN_PATH, ...args], {
    cwd,
    env,
    encoding: 'utf8',
    timeout: 30_000,
  });
}

function makeWorkspace(base) {
  const ws = join(base, 'workspace');
  mkdirSync(join(ws, 'config'), { recursive: true });
  mkdirSync(join(ws, 'data'), { recursive: true });
  mkdirSync(join(ws, 'reports'), { recursive: true });
  mkdirSync(join(ws, 'output'), { recursive: true });
  mkdirSync(join(ws, 'interview-prep'), { recursive: true });
  mkdirSync(join(ws, 'jds'), { recursive: true });

  writeFileSync(join(ws, 'cv.md'), [
    '# Jane Doe',
    '',
    '## Summary',
    'Staff Backend Engineer with 8 years scaling distributed systems.',
    '',
    '## Experience',
    '- Led platform migration reducing latency by 40% across 12 services.',
  ].join('\n'));

  writeFileSync(join(ws, 'config', 'profile.yml'), [
    'language:',
    '  output: en',
    'candidate:',
    '  full_name: Jane Doe',
    '  email: jane@example.com',
    '  phone: "+1-555-0100"',
    '  linkedin: https://linkedin.com/in/janedoe',
  ].join('\n'));

  writeFileSync(join(ws, 'portals.yml'), [
    'tracked_companies:',
    '  - name: Acme Corp',
    '    url: https://boards.greenhouse.io/acmecorp',
  ].join('\n'));

  writeFileSync(join(ws, 'data', 'applications.md'), [
    '| # | Date | Company | Role | Status | Score | PDF | Report | Notes |',
    '|---|---|---|---|---|---|---|---|---|',
    '| 042 | 2026-12-01 | Acme Corp | Staff Engineer | Evaluated | 4.5/5 | — | [042](reports/042-acme-2026-12-01.md) | https://boards.greenhouse.io/acmecorp/jobs/12345 |',
    '| 043 | 2026-12-02 | Gambit Labs | Founding AI Lead (gambit) | Evaluated | 4.4/5 | — | [043](reports/043-gambit-labs-2026-12-02.md) | pitch ready |',
    '| 044 | 2026-12-03 | Applied Inc | Senior SRE | Applied | 4.2/5 | — | [044](reports/044-applied-inc-2026-12-03.md) | already sent |',
  ].join('\n'));

  writeFileSync(join(ws, 'reports', '042-acme-2026-12-01.md'), [
    '# Evaluation: Acme Corp — Staff Engineer',
    '',
    '**Company:** Acme Corp',
    '**Role:** Staff Engineer',
    '**URL:** https://boards.greenhouse.io/acmecorp/jobs/12345',
    '**Score:** 4.5/5',
  ].join('\n'));

  writeFileSync(join(ws, 'reports', '043-gambit-labs-2026-12-02.md'), [
    '# Gambit: Gambit Labs — Founding AI Lead',
    '',
    '**Mode:** gambit (speculative / create-a-role)',
    '**Conviction:** 4.4/5',
  ].join('\n'));

  writeFileSync(join(ws, 'output', 'cv-acme.pdf'), '%PDF-1.4\n% synthetic test pdf\n');

  writeFileSync(join(ws, 'interview-prep', 'story-bank.md'), [
    '### Latency Reduction',
    '**Theme:** Systems Performance',
    '**Tags:** distributed-systems, latency, leadership',
    '**Source:** Report #042',
    '**S (Situation):** API latency spiked under peak load.',
    '**T (Task):** Cut p99 latency without downtime.',
    '**A (Action):** Led platform migration across 12 services with zero-downtime rollout.',
    '**R (Result):** Reduced latency by 40% across 12 services.',
  ].join('\n'));

  writeFileSync(join(ws, 'data', 'contacts.tsv'), [
    '# name\tcompany\ttype\ttitle\tphone\temail\tlinkedin\ttracker\tnotes',
    'Alex Rivera\tAcme Corp\tinterviewer\tVP Engineering\t\talex@acme.example\t\t042\tinterviewed in Nov 2026',
  ].join('\n'));

  writeFileSync(join(ws, 'data', 'Connections.csv'), [
    'First Name,Last Name,URL,Email Address,Company,Position,Connected On',
    'Sam,Lee,https://linkedin.com/in/samlee,,Acme Corp,Staff Engineer,01 Jan 2024',
  ].join('\n'));

  return ws;
}

function makeCleanEnv(base, extra = {}) {
  const env = {
    ...process.env,
    CAREER_OPS_CONFIG_DIR: join(base, 'cli-cfg'),
    CAREER_OPS_RUNTIME_DIR: ROOT,
    NO_COLOR: '1',
    ...extra,
  };
  for (const key of Object.keys(env)) {
    if (
      key.toUpperCase().startsWith('CAREER_OPS_')
      && key !== 'CAREER_OPS_CONFIG_DIR'
      && key !== 'CAREER_OPS_RUNTIME_DIR'
    ) {
      delete env[key];
    }
  }
  return env;
}

test('e2e: exercises apply, outreach, and gambit deterministic scripts against a synthetic workspace', () => {
  const base = realpathSync(mkdtempSync(join(tmpdir(), 'co-e2e-apply-scripts-')));
  try {
    const ws = makeWorkspace(base);
    const unrelatedCwd = join(base, 'unrelated');
    mkdirSync(unrelatedCwd, { recursive: true });

    const env = makeCleanEnv(base);

    const openRes = runBin(['open', ws, '--yes', '--no-backup', '--json'], { cwd: unrelatedCwd, env });
    assert.equal(openRes.status, 0, openRes.stderr);

    // 1. apply prepare
    const prepRes = runBin(
      ['apply', 'prepare', '--url', 'https://boards.greenhouse.io/acmecorp/jobs/12345', '--pdf', 'output/cv-acme.pdf', '--json'],
      { cwd: unrelatedCwd, env },
    );
    assert.equal(prepRes.status, 0, prepRes.stderr);
    const prepJson = JSON.parse(prepRes.stdout);
    assert.equal(prepJson.ok, true);
    assert.match(prepJson.output, /Greenhouse/i);
    assert.match(prepJson.output, /Jane/);

    // 2. apply init
    const initRes = runBin(
      ['apply', 'init', '--report', '42', '--company', 'Acme Corp', '--role', 'Staff Engineer', '--json'],
      { cwd: unrelatedCwd, env },
    );
    assert.equal(initRes.status, 0, initRes.stderr);
    const initJson = JSON.parse(initRes.stdout);
    assert.equal(initJson.ok, true);
    assert.equal(existsSync(join(ws, 'output', '042-acme-corp-staff-engineer', 'jd')), true);

    // 3. apply star
    const starRes = runBin(
      ['apply', 'star', 'Tell me about leadership and latency', '--json'],
      { cwd: unrelatedCwd, env },
    );
    assert.equal(starRes.status, 0, starRes.stderr);
    const starJson = JSON.parse(starRes.stdout);
    assert.equal(starJson.ok, true);
    assert.match(starJson.output, /Latency Reduction/);

    // 4. apply precheck
    const precheckRes = runBin(
      ['apply', 'precheck', '--company', 'Acme Corp', '--title', 'Staff Engineer', '--json'],
      { cwd: unrelatedCwd, env },
    );
    assert.equal(precheckRes.status, 0, precheckRes.stderr);
    const precheckJson = JSON.parse(precheckRes.stdout);
    assert.equal(precheckJson.ok, true);
    assert.ok(Array.isArray(precheckJson.data.candidates));
    assert.ok(precheckJson.data.candidates.length >= 1);

    // 5. apply scope launch-options & path boundary check
    const scopeRes = runBin(['apply', 'scope', 'launch-options', '--json'], { cwd: unrelatedCwd, env });
    assert.equal(scopeRes.status, 0, scopeRes.stderr);
    const scopeJson = JSON.parse(scopeRes.stdout);
    assert.equal(scopeJson.ok, true);
    assert.equal(scopeJson.data.headless, false);

    const badPathRes = runBin(
      ['apply', 'prepare', '--url', 'https://boards.greenhouse.io/acmecorp/jobs/12345', '--pdf', '../../etc/passwd', '--json'],
      { cwd: unrelatedCwd, env },
    );
    assert.equal(badPathRes.status, 1);

    // 6. outreach lookup, contacts, and linkedin
    const lookupRes = runBin(['outreach', 'lookup', '--company', 'Acme Corp', '--json'], { cwd: unrelatedCwd, env });
    assert.equal(lookupRes.status, 0, lookupRes.stderr);
    const lookupJson = JSON.parse(lookupRes.stdout);
    assert.equal(lookupJson.data.total, 1);
    assert.equal(lookupJson.data.matches[0].name, 'Alex Rivera');

    const contactsRes = runBin(['outreach', 'contacts', '--json'], { cwd: unrelatedCwd, env });
    assert.equal(contactsRes.status, 0, contactsRes.stderr);
    const contactsJson = JSON.parse(contactsRes.stdout);
    assert.equal(contactsJson.data.total, 1);

    const liRes = runBin(['outreach', 'linkedin', '--company', 'Acme Corp', '--json'], { cwd: unrelatedCwd, env });
    assert.equal(liRes.status, 0, liRes.stderr);
    const liJson = JSON.parse(liRes.stdout);
    assert.equal(liJson.ok, true);
    assert.ok(liJson.data.totals.matchedConnections >= 1);

    // 7. gambit confirm-sent enforces Evaluated -> Speculative rule
    const sentRes = runBin(['gambit', 'confirm-sent', '--report', '43', '--json'], { cwd: unrelatedCwd, env });
    assert.equal(sentRes.status, 0, sentRes.stderr);
    const sentJson = JSON.parse(sentRes.stdout);
    assert.equal(sentJson.ok, true);
    assert.match(readFileSync(join(ws, 'data', 'applications.md'), 'utf8'), /043.*Speculative/);

    // Cannot promote a row that is not Evaluated (e.g. #044 is Applied)
    const badSentRes = runBin(['gambit', 'confirm-sent', '--report', '44', '--json'], { cwd: unrelatedCwd, env });
    assert.ok(exitedNonZero(badSentRes), describeSpawn(badSentRes, 'badSentRes should exit non-zero'));
  } finally {
    rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }
});

test('e2e: executes apply, email, proposal, outreach, and gambit with mock agent and ethical gates', () => {
  const base = realpathSync(mkdtempSync(join(tmpdir(), 'co-e2e-apply-agent-')));
  try {
    const ws = makeWorkspace(base);
    const unrelatedCwd = join(base, 'unrelated');
    const binDir = join(base, 'bin');
    mkdirSync(unrelatedCwd, { recursive: true });
    mkdirSync(binDir, { recursive: true });

    const probeFile = join(base, 'codex-probe.json');
    const fakeCodex = join(binDir, 'codex');
    writeFileSync(
      fakeCodex,
      [
        '#!/usr/bin/env node',
        'const fs = require("fs");',
        'const args = process.argv.slice(2);',
        'const outIdx = args.indexOf("--output-last-message");',
        'if (outIdx !== -1 && args[outIdx + 1]) {',
        '  fs.writeFileSync(args[outIdx + 1], "Draft generated safely");',
        '}',
        `fs.writeFileSync(${JSON.stringify(probeFile)}, JSON.stringify({`,
        '  cwd: process.cwd(),',
        '  root: process.env.CAREER_OPS_ROOT,',
        '  dataDir: process.env.CAREER_OPS_DATA_DIR,',
        '  runtimeDir: process.env.CAREER_OPS_RUNTIME_DIR,',
        '}));',
      ].join('\n'),
      { mode: 0o755 },
    );

    const env = makeCleanEnv(base, {
      PATH: `${binDir}:${process.env.PATH || ''}`,
    });

    assert.equal(runBin(['open', ws, '--yes', '--no-backup', '--json'], { cwd: unrelatedCwd, env }).status, 0);
    assert.equal(runBin(['agent', 'codex', '--yes', '--json'], { cwd: unrelatedCwd, env }).status, 0);

    for (const [args, check] of [
      [['apply', '42', '--json'], (j) => j.stopBeforeSubmit === true && j.draftOnly === true],
      [['email', '42', '--json'], (j) => j.draftOnly === true && j.neverSend === true],
      [['proposal', '42', '--json'], (j) => j.draftOnly === true && j.neverSubmit === true],
      [['outreach', 'Acme Corp', '--json'], (j) => j.warmLeads?.total === 1 && j.draftOnly === true],
      [['gambit', 'Gambit Labs', '--json'], (j) => j.thesisCheckpoint === true && j.initialTrackerStatus === 'Evaluated'],
    ]) {
      const res = runBin(args, { cwd: unrelatedCwd, env });
      assert.equal(res.status, 0, `${args.join(' ')} stderr: ${res.stderr}`);
      const parsed = JSON.parse(res.stdout);
      assert.equal(parsed.ok, true);
      assert.equal(parsed.output, 'Draft generated safely');
      assert.equal(check(parsed), true, `gate check failed for ${args.join(' ')}`);

      const probe = JSON.parse(readFileSync(probeFile, 'utf8'));
      assert.equal(probe.cwd, ws);
      assert.equal(probe.root, ws);
      assert.equal(probe.dataDir, ws);
      assert.equal(probe.runtimeDir, join(ROOT, 'packages', 'core'));
    }
  } finally {
    rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }
});
