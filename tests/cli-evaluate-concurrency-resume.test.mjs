import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(__dirname, '..');
const CLI_BIN = join(REPO_ROOT, 'apps', 'cli', 'bin', 'career-ops.mjs');

function makeTempDir(prefix) {
  return realpathSync(mkdtempSync(join(tmpdir(), prefix)));
}

function makeTempEnv(base) {
  const home = join(base, 'home');
  const binDir = join(base, 'bin');
  const configDir = join(base, 'cli-config');
  mkdirSync(home, { recursive: true });
  mkdirSync(binDir, { recursive: true });
  const env = {
    ...process.env,
    HOME: home,
    USERPROFILE: home,
    PATH: `${binDir}:${process.env.PATH || ''}`,
    CAREER_OPS_CONFIG_DIR: configDir,
    CLAUDE_CONFIG_DIR: join(home, '.claude'),
    NO_COLOR: '1',
  };
  delete env.CAREER_OPS_ROOT;
  delete env.CAREER_OPS_DATA_DIR;
  delete env.CAREER_OPS_TRACKER;
  delete env.CAREER_OPS_PROFILE;
  return {
    env,
    binDir,
  };
}

function createFakeClaudeBin(binDir) {
  const scriptPath = join(binDir, 'claude-agent.mjs');
  writeFileSync(
    scriptPath,
    `#!/usr/bin/env node
import { existsSync, readFileSync, unlinkSync } from 'node:fs';

const args = process.argv.slice(2);
const pIdx = args.indexOf('-p');
const prompt = pIdx >= 0 ? args[pIdx + 1] : '';

// Allow a test to simulate a one-shot failure via FAIL_ONCE_MARKER
const failMarker = process.env.FAKE_CLAUDE_FAIL_ONCE_FILE;
if (failMarker && existsSync(failMarker)) {
  unlinkSync(failMarker);
  process.stderr.write('simulated transient agent failure\\n');
  process.exitCode = 2;
} else {

const jdSection = prompt.split('## Job Posting Input')[1] || prompt;
const companyMatch = jdSection.match(/^Company:\\s*([^\\n]+)/im);
const roleMatch = jdSection.match(/^Role:\\s*([^\\n]+)/im);
const urlMatch = jdSection.match(/^URL:\\s*([^\\n]+)/im);
const company = (companyMatch?.[1] || 'Acme Corp').trim();
const role = (roleMatch?.[1] || 'Staff Engineer').trim();
const url = (urlMatch?.[1] || 'https://jobs.example/role/1').trim();

const cvPayload = {
  name: 'Ada Lovelace',
  headline: role,
  contact: { location: 'Remote' },
  summary: 'Backend systems engineer.',
  experience: [
    {
      company: 'Analytical Engine',
      role: 'Lead Mathematician',
      period: '2022 — Present',
      bullets: ['Built deterministic pipelines.'],
    },
  ],
  skills: [{ category: 'Core', items: ['Node.js', 'Systems'] }],
};

const report = [
  \`# Evaluation: \${role} @ \${company}\`,
  '',
  \`**Company:** \${company}\`,
  \`**Role:** \${role}\`,
  '**Score:** 4.4/5',
  '**Legitimacy:** High',
  \`**URL:** \${url}\`,
  '',
  '## A) Role Summary',
  \`Strong alignment with \${role} at \${company}.\`,
  '',
  '## B) CV Match',
  'Matches Node.js and distributed systems from cv.md.',
  '',
  '## C) Level & Scope',
  'Senior/Staff scope aligns with prior leadership.',
  '',
  '## D) Compensation & Market',
  'Within target range.',
  '',
  '## E) Personalization Plan',
  'Highlight deterministic pipelines.',
  '',
  '## F) Interview Prep',
  'Prepare architecture deep dive.',
  '',
  '## G) Posting Legitimacy',
  'Legitimacy: High.',
  '',
  '<!-- CV_PAYLOAD_JSON',
  JSON.stringify(cvPayload, null, 2),
  '-->',
].join('\\n');

process.stdout.write(report);
}
`,
    'utf8',
  );
  chmodSync(scriptPath, 0o755);

  const binPath = join(binDir, process.platform === 'win32' ? 'claude.cmd' : 'claude');
  if (process.platform === 'win32') {
    writeFileSync(binPath, `@echo off\r\n"${process.execPath}" "${scriptPath}" %*\r\n`, 'utf8');
  } else {
    writeFileSync(binPath, `#!/bin/sh\nexec "${process.execPath}" "${scriptPath}" "$@"\n`, 'utf8');
    chmodSync(binPath, 0o755);
  }
  return binPath;
}

function runCliProcess(args, { cwd, env }) {
  return new Promise((resolvePromise) => {
    const child = spawn(process.execPath, [CLI_BIN, ...args], {
      cwd,
      env,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk) => { stdout += chunk; });
    child.stderr.on('data', (chunk) => { stderr += chunk; });
    child.on('close', (code) => {
      resolvePromise({ code: code ?? 1, stdout, stderr });
    });
  });
}

async function initWorkspace(base, env) {
  const wsDir = join(base, 'ws');
  const cvPath = join(base, 'source-cv.md');
  writeFileSync(
    cvPath,
    [
      '# Ada Lovelace',
      '',
      'Staff Backend Engineer',
      '',
      '## Experience',
      '- Lead Mathematician at Analytical Engine',
      '',
      '## Skills',
      '- Node.js, Systems',
    ].join('\n'),
    'utf8',
  );

  const res = await runCliProcess(
    [
      'init',
      wsDir,
      '--yes',
      '--agent', 'claude',
      '--cv', cvPath,
      '--name', 'Ada Lovelace',
      '--target-roles', 'Staff Backend Engineer',
      '--location', 'Remote',
      '--json',
    ],
    { cwd: base, env },
  );
  assert.equal(res.code, 0, res.stderr);
  return wsDir;
}

describe('career-ops evaluate concurrency and safe resume e2e', () => {
  it('serializes concurrent evaluations using report-number reservation and tracker locks without collisions', async () => {
    const base = makeTempDir('co-e2e-concurrent-');
    try {
      const { env, binDir } = makeTempEnv(base);
      createFakeClaudeBin(binDir);
      const wsDir = await initWorkspace(base, env);

      const jobs = [
        { company: 'Acme Corp', role: 'Staff Backend Engineer', url: 'https://jobs.acme.example/1' },
        { company: 'Acme Corp', role: 'Principal Platform Engineer', url: 'https://jobs.acme.example/2' },
        { company: 'Beacon Labs', role: 'Distributed Systems Lead', url: 'https://jobs.beacon.example/3' },
      ];

      const results = await Promise.all(
        jobs.map((job) =>
          runCliProcess(
            [
              'evaluate',
              '--jd', `Company: ${job.company}\nRole: ${job.role}\nRequirements: Node.js`,
              '--url', job.url,
              '--no-pdf',
              '--json',
            ],
            { cwd: base, env },
          )),
      );

      const payloads = results.map((res, i) => {
        assert.equal(res.code, 0, `Job ${i} failed: ${res.stderr}`);
        return JSON.parse(res.stdout);
      });

      const reportNums = payloads.map((p) => p.artifacts.reportNum).sort();
      assert.deepEqual(reportNums, ['001', '002', '003']);

      const htmlPaths = new Set(payloads.map((p) => p.artifacts.htmlPath));
      assert.equal(htmlPaths.size, 3);
      for (const p of payloads) {
        assert.ok(existsSync(p.artifacts.reportPath));
        assert.ok(existsSync(p.artifacts.htmlPath));
      }

      // No leftover reservation sentinels
      const reportFiles = readdirSync(join(wsDir, 'reports'));
      assert.equal(reportFiles.filter((f) => f.includes('RESERVED')).length, 0);
      assert.equal(reportFiles.filter((f) => f.endsWith('.md')).length, 3);

      // All 3 rows landed in the tracker without loss or duplication
      const trackerText = readFileSync(join(wsDir, 'data', 'applications.md'), 'utf8');
      assert.equal(trackerText.split(/\r?\n/).filter((l) => l.includes('Acme Corp')).length, 2, `Tracker:\n${trackerText}`);
      assert.equal(trackerText.split(/\r?\n/).filter((l) => l.includes('Beacon Labs')).length, 1, `Tracker:\n${trackerText}`);
    } finally {
      rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    }
  });

  it('recovers an interrupted evaluation via --resume concurrently with another evaluation', async () => {
    const base = makeTempDir('co-e2e-resume-');
    try {
      const { env, binDir } = makeTempEnv(base);
      createFakeClaudeBin(binDir);
      const wsDir = await initWorkspace(base, env);

      const failOnceFile = join(base, 'fail-once.flag');
      writeFileSync(failOnceFile, '1', 'utf8');

      // Run 1 fails at agent step
      const failedRes = await runCliProcess(
        [
          'evaluate',
          '--jd', 'Company: Orbit Systems\nRole: Senior Runtime Engineer',
          '--url', 'https://jobs.orbit.example/10',
          '--no-pdf',
          '--json',
        ],
        {
          cwd: base,
          env: { ...env, FAKE_CLAUDE_FAIL_ONCE_FILE: failOnceFile },
        },
      );
      assert.equal(failedRes.code, 1);
      const failedPayload = JSON.parse(failedRes.stderr);
      assert.equal(failedPayload.ok, false);
      assert.equal(failedPayload.failedStep, 'agent');
      assert.ok(existsSync(failedPayload.statePath));

      // Resume Run 1 concurrently with a fresh Run 2
      const [resumedRes, freshRes] = await Promise.all([
        runCliProcess(['evaluate', '--resume', failedPayload.runId, '--no-pdf', '--json'], { cwd: base, env }),
        runCliProcess(
          [
            'evaluate',
            '--jd', 'Company: Nova Data\nRole: Staff Data Engineer',
            '--url', 'https://jobs.nova.example/20',
            '--no-pdf',
            '--json',
          ],
          { cwd: base, env },
        ),
      ]);

      assert.equal(resumedRes.code, 0, resumedRes.stderr);
      assert.equal(freshRes.code, 0, freshRes.stderr);

      const pResumed = JSON.parse(resumedRes.stdout);
      const pFresh = JSON.parse(freshRes.stdout);
      assert.equal(pResumed.resumedFrom, 'agent');
      assert.notEqual(pResumed.artifacts.reportNum, pFresh.artifacts.reportNum);

      const trackerText = readFileSync(join(wsDir, 'data', 'applications.md'), 'utf8');
      assert.equal(trackerText.split(/\r?\n/).filter((l) => l.includes('Orbit Systems')).length, 1, `Tracker:\n${trackerText}`);
      assert.equal(trackerText.split(/\r?\n/).filter((l) => l.includes('Nova Data')).length, 1, `Tracker:\n${trackerText}`);
    } finally {
      rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    }
  });
});
