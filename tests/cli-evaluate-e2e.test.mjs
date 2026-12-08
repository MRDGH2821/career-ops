import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import {
  chmodSync,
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

function createFakeClaude(binDir, logFile) {
  const fullPath = join(binDir, 'claude');
  const script = [
    '#!/usr/bin/env node',
    "import { writeFileSync } from 'node:fs';",
    `const logFile = ${JSON.stringify(logFile)};`,
    'const args = process.argv.slice(2);',
    'writeFileSync(logFile, JSON.stringify({ args }), "utf8");',
    'const cvPayload = {',
    '  candidate: { name: "Ada Lovelace", title: "Staff Backend Engineer", location: "Remote" },',
    '  summary: "Distributed systems and backend infrastructure engineer.",',
    '  experience: [{',
    '    company: "Analytical Engine",',
    '    role: "Lead Mathematician",',
    '    period: "2022 — Present",',
    '    bullets: ["Designed deterministic compute pipelines."],',
    '  }],',
    '  skills: [{ category: "Core", items: ["Node.js", "Distributed Systems"] }],',
    '};',
    'const report = [',
    '  "# Evaluation: Staff Backend Engineer @ Acme Corp",',
    '  "",',
    '  "**Company:** Acme Corp",',
    '  "**Role:** Staff Backend Engineer",',
    '  "**Score:** 4.6/5",',
    '  "**Legitimacy:** High",',
    '  "**URL:** https://jobs.acme.example/roles/9001",',
    '  "",',
    '  "## A) Role Summary",',
    '  "Strong alignment with backend infrastructure requirements.",',
    '  "## B) CV Match",',
    '  "Matches Node.js and distributed systems experience from cv.md.",',
    '  "## C) Level & Scope",',
    '  "Staff-level technical leadership.",',
    '  "## D) Compensation & Market",',
    '  "Matches target range.",',
    '  "## E) Personalization Plan",',
    '  "Highlight deterministic compute pipelines.",',
    '  "## F) Interview Prep",',
    '  "Prepare system design walkthrough.",',
    '  "## G) Posting Legitimacy",',
    '  "Legitimacy: High.",',
    '].join("\\n");',
    'process.stdout.write(`${report}\\n\\n<!-- CV_PAYLOAD_JSON\\n${JSON.stringify(cvPayload, null, 2)}\\n-->\\n`);',
  ].join('\n');
  writeFileSync(fullPath, script, 'utf8');
  chmodSync(fullPath, 0o755);
  return fullPath;
}

test('career-ops evaluate end-to-end on synthetic workspace', () => {
  if (process.platform === 'win32') return;
  const base = makeTempDir('co-eval-e2e-');
  try {
    const home = join(base, 'home');
    const binDir = join(base, 'bin');
    const configDir = join(base, 'cli-config');
    const unrelatedCwd = join(base, 'unrelated');
    const wsDir = join(base, 'synthetic-ws');
    const agentLog = join(base, 'claude-invocation.json');

    mkdirSync(home, { recursive: true });
    mkdirSync(binDir, { recursive: true });
    mkdirSync(unrelatedCwd, { recursive: true });
    createFakeClaude(binDir, agentLog);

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

    const sourceCv = join(base, 'cv.md');
    writeFileSync(
      sourceCv,
      '# Ada Lovelace\n\n## Experience\n\n### Analytical Engine\n**Lead Mathematician**\n2022 — Present\n- Designed deterministic compute pipelines.\n',
      'utf8',
    );

    // 1. Initialize synthetic workspace
    execFileSync(
      process.execPath,
      [
        BIN_PATH,
        'init',
        wsDir,
        '--yes',
        '--agent',
        'claude',
        '--cv',
        sourceCv,
        '--name',
        'Ada Lovelace',
        '--target-roles',
        'Staff Backend Engineer',
        '--json',
      ],
      { cwd: unrelatedCwd, env, encoding: 'utf8' },
    );

    // 2. Write JD file and evaluate via CLI binary
    const jdFile = join(base, 'jd.txt');
    writeFileSync(
      jdFile,
      'Acme Corp — Staff Backend Engineer\nRemote\nBuild distributed Node.js systems.\n',
      'utf8',
    );

    const evalOut = execFileSync(
      process.execPath,
      [
        BIN_PATH,
        'evaluate',
        '--jd-file',
        jdFile,
        '--url',
        'https://jobs.acme.example/roles/9001',
        '--json',
      ],
      { cwd: unrelatedCwd, env, encoding: 'utf8' },
    );

    const result = JSON.parse(evalOut);
    assert.equal(result.ok, true);
    assert.equal(result.agent.id, 'claude');
    assert.equal(result.evaluation.company, 'Acme Corp');
    assert.equal(result.evaluation.score, '4.6/5');
    assert.equal(result.evaluation.decision, 'Apply');
    assert.equal(result.evaluation.lowFit, false);

    // Verify claude was invoked read-only (disallows Write, Bash) and without auto-approve flags
    const invoked = JSON.parse(readFileSync(agentLog, 'utf8'));
    assert.ok(invoked.args.includes('--disallowedTools'));
    const disallowedIdx = invoked.args.indexOf('--disallowedTools');
    assert.match(invoked.args[disallowedIdx + 1], /Write/);
    assert.match(invoked.args[disallowedIdx + 1], /Bash/);
    assert.ok(!invoked.args.includes('--dangerously-skip-permissions'));

    // Verify artifacts
    assert.ok(existsSync(result.artifacts.reportPath));
    const reportText = readFileSync(result.artifacts.reportPath, 'utf8');
    assert.match(reportText, /Job Description \(archived verbatim\)/i);
    assert.ok(existsSync(result.artifacts.htmlPath));
    const htmlText = readFileSync(result.artifacts.htmlPath, 'utf8');
    assert.match(htmlText, /Ada Lovelace/);

    const trackerText = readFileSync(result.artifacts.trackerPath, 'utf8');
    assert.match(trackerText, /Acme Corp/);
    assert.match(trackerText, /4\.6\/5/);

    // 3. Re-evaluating the same URL does not duplicate the tracker row
    execFileSync(
      process.execPath,
      [
        BIN_PATH,
        'evaluate',
        '--jd-file',
        jdFile,
        '--url',
        'https://jobs.acme.example/roles/9001',
        '--no-pdf',
        '--json',
      ],
      { cwd: unrelatedCwd, env, encoding: 'utf8' },
    );
    const trackerAfterRetry = readFileSync(result.artifacts.trackerPath, 'utf8');
    const acmeRows = trackerAfterRetry.split('\n').filter((line) => line.includes('Acme Corp'));
    assert.equal(acmeRows.length, 1);
  } finally {
    rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }
});
