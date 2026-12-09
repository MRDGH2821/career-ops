import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runCli } from '../src/cli.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(__dirname, '..', '..', '..');

function makeIo() {
  let out = '';
  let err = '';
  return {
    stdout: { write: (s) => { out += String(s); } },
    stderr: { write: (s) => { err += String(s); } },
    isTTY: false,
    getOut: () => out,
    getErr: () => err,
  };
}

function makeTempWorkspace(base, name = 'ws') {
  const ws = join(base, name);
  mkdirSync(join(ws, 'config'), { recursive: true });
  mkdirSync(join(ws, 'data'), { recursive: true });
  mkdirSync(join(ws, 'interview-prep', 'sessions'), { recursive: true });
  mkdirSync(join(ws, 'jds'), { recursive: true });
  writeFileSync(join(ws, 'cv.md'), '# Candidate\nReduced deployment time from 8 hours to 2 hours.\n');
  writeFileSync(
    join(ws, 'config', 'profile.yml'),
    'language:\n  output: en\n  modes_dir: modes/de\nlocation:\n  timezone: UTC\ncompensation:\n  currency: USD\n  target_range: "120000-150000"\n',
  );
  writeFileSync(
    join(ws, 'data', 'applications.md'),
    '| # | Date | Company | Role | Score | Status | PDF | Report | Notes |\n|---|---|---|---|---|---|---|---|---|\n',
  );
  writeFileSync(join(ws, 'portals.yml'), 'companies: []\n');
  return ws;
}

describe('career-ops interview, research, compare, and offer-prep', () => {
  it('supports --help for research, interview, compare, and offer-prep', async () => {
    for (const cmd of ['research', 'deep', 'interview', 'compare', 'ofertas', 'offer-prep']) {
      const io = makeIo();
      const code = await runCli([cmd, '--help'], { cwd: REPO_ROOT, env: process.env, ...io });
      assert.equal(code, 0, `${cmd} --help failed: ${io.getErr()}`);
      assert.match(io.getOut(), /Usage:/i);
    }
  });

  it('fails with actionable error when no workspace is configured', async () => {
    const base = mkdtempSync(join(tmpdir(), 'co-io-nows-'));
    try {
      const env = {
        ...process.env,
        CAREER_OPS_CONFIG_DIR: join(base, 'cfg'),
        CAREER_OPS_RUNTIME_DIR: REPO_ROOT,
      };
      delete env.CAREER_OPS_ROOT;
      delete env.CAREER_OPS_DATA_DIR;

      for (const argv of [
        ['research', 'Acme', '--dry-run', '--json'],
        ['interview', 'digest', '--json'],
        ['compare', '--dry-run', '--json'],
        ['offer-prep', 'salary-gap', '--json'],
      ]) {
        const io = makeIo();
        const code = await runCli(argv, { cwd: base, env, ...io });
        assert.equal(code, 1, `expected exit 1 for ${argv.join(' ')}`);
        const parsed = JSON.parse(io.getErr());
        assert.equal(parsed.ok, false);
        assert.match(parsed.error, /workspace/i);
      }
    } finally {
      rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    }
  });

  it('routes research and deep alias to deep mode with --dry-run and --json', async () => {
    const base = mkdtempSync(join(tmpdir(), 'co-io-research-'));
    try {
      const ws = makeTempWorkspace(base);
      const env = {
        ...process.env,
        CAREER_OPS_CONFIG_DIR: join(base, 'cfg'),
        CAREER_OPS_RUNTIME_DIR: REPO_ROOT,
      };
      for (const cmd of ['research', 'deep']) {
        const io = makeIo();
        const code = await runCli(
          [cmd, 'Acme Corp', '--role', 'Staff Engineer', '--workspace', ws, '--agent', 'codex', '--dry-run', '--json'],
          { cwd: base, env, ...io },
        );
        assert.equal(code, 0, io.getErr());
        const parsed = JSON.parse(io.getOut());
        assert.equal(parsed.ok, true);
        assert.equal(parsed.mode, 'deep');
        assert.equal(parsed.dryRun, true);
        assert.equal(parsed.workspace.path, ws);
        assert.match(parsed.prompt, /Acme Corp/);
        assert.match(parsed.prompt, /Staff Engineer/);
      }
    } finally {
      rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    }
  });

  it('routes research clarity to role-clarity.mjs with anchored workspace env', async () => {
    const base = mkdtempSync(join(tmpdir(), 'co-io-clarity-'));
    try {
      const ws = makeTempWorkspace(base);
      const jdPath = join(ws, 'jds', 'acme.md');
      writeFileSync(jdPath, '# Staff Engineer\nReports to VP Engineering.\n');
      const env = {
        ...process.env,
        CAREER_OPS_CONFIG_DIR: join(base, 'cfg'),
        CAREER_OPS_RUNTIME_DIR: REPO_ROOT,
      };
      const calls = [];
      const io = makeIo();
      const code = await runCli(
        ['research', 'clarity', 'jds/acme.md', '--workspace', ws, '--json'],
        {
          cwd: base,
          env,
          ...io,
          runInterviewScript: async (opts) => {
            calls.push(opts);
            return {
              status: 0,
              stdout: JSON.stringify({ missingCount: 1, askBeforeYouCommit: false }),
              stderr: '',
            };
          },
        },
      );
      assert.equal(code, 0, io.getErr());
      assert.equal(calls.length, 1);
      assert.ok(calls[0].scriptPath.endsWith('role-clarity.mjs'));
      assert.deepEqual(calls[0].args, ['jds/acme.md']);
      assert.equal(calls[0].env.CAREER_OPS_ROOT, ws);
      const parsed = JSON.parse(io.getOut());
      assert.equal(parsed.ok, true);
      assert.equal(parsed.subcommand, 'clarity');
      assert.equal(parsed.result.missingCount, 1);
    } finally {
      rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    }
  });

  it('routes interview deterministic subcommands (digest, ics, panelists, plan --ics, process-quality, provenance)', async () => {
    const base = mkdtempSync(join(tmpdir(), 'co-io-int-scripts-'));
    try {
      const ws = makeTempWorkspace(base);
      const env = {
        ...process.env,
        CAREER_OPS_CONFIG_DIR: join(base, 'cfg'),
        CAREER_OPS_RUNTIME_DIR: REPO_ROOT,
      };

      const cases = [
        {
          argv: ['interview', 'digest', '--from', '2026-07-01', '--to', '2026-07-07', '--workspace', ws, '--json'],
          script: 'weekly-digest.mjs',
          expectedArgs: ['--from', '2026-07-01', '--to', '2026-07-07'],
          subcommand: 'digest',
        },
        {
          argv: ['interview', 'ics', 'invite.ics', '--tz', 'America/Toronto', '--workspace', ws, '--json'],
          script: 'ics-interview.mjs',
          expectedArgs: ['invite.ics', '--tz', 'America/Toronto'],
          subcommand: 'ics',
        },
        {
          argv: ['interview', 'panelists', 'invite.txt', '--workspace', ws, '--json'],
          script: 'panelist-roles.mjs',
          expectedArgs: ['invite.txt'],
          subcommand: 'panelists',
        },
        {
          argv: ['interview', 'process-quality', '--min-threshold', '2', '--workspace', ws, '--json'],
          script: 'process-quality.mjs',
          expectedArgs: ['--min-threshold', '2'],
          subcommand: 'process-quality',
        },
        {
          argv: ['interview', 'provenance', '--workspace', ws, '--json'],
          script: 'story-provenance-check.mjs',
          expectedArgs: [],
          subcommand: 'provenance',
        },
      ];

      for (const tc of cases) {
        const calls = [];
        const io = makeIo();
        const code = await runCli(tc.argv, {
          cwd: base,
          env,
          ...io,
          runInterviewScript: async (opts) => {
            calls.push(opts);
            return { status: 0, stdout: JSON.stringify({ stub: tc.script }), stderr: '' };
          },
        });
        assert.equal(code, 0, `${tc.subcommand} failed: ${io.getErr()}`);
        assert.equal(calls.length, 1);
        assert.ok(calls[0].scriptPath.endsWith(tc.script));
        assert.deepEqual(calls[0].args, tc.expectedArgs);
        assert.equal(calls[0].env.CAREER_OPS_ROOT, ws);
        const parsed = JSON.parse(io.getOut());
        assert.equal(parsed.ok, true);
        assert.equal(parsed.subcommand, tc.subcommand);
        assert.equal(parsed.result.stub, tc.script);
      }

      // plan --ics routes to plan-ics.mjs
      const planCalls = [];
      const planIo = makeIo();
      const planCode = await runCli(
        ['interview', 'plan', '--ics', 'plan.json', '--tz', 'UTC', '--workspace', ws, '--json'],
        {
          cwd: base,
          env,
          ...planIo,
          runInterviewScript: async (opts) => {
            planCalls.push(opts);
            return { status: 0, stdout: 'BEGIN:VCALENDAR\r\nEND:VCALENDAR\r\n', stderr: '' };
          },
        },
      );
      assert.equal(planCode, 0, planIo.getErr());
      assert.equal(planCalls.length, 1);
      assert.ok(planCalls[0].scriptPath.endsWith('plan-ics.mjs'));
      assert.deepEqual(planCalls[0].args, ['plan.json', '--tz', 'UTC']);
      const planParsed = JSON.parse(planIo.getOut());
      assert.equal(planParsed.ok, true);
      assert.equal(planParsed.subcommand, 'plan-ics');
      assert.match(planParsed.ics, /BEGIN:VCALENDAR/);
    } finally {
      rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    }
  });

  it('runs story-provenance-check on interview prep/plan/practice and preserves user-owned interview-prep files', async () => {
    const base = mkdtempSync(join(tmpdir(), 'co-io-prov-'));
    try {
      const ws = makeTempWorkspace(base);
      const storyBankPath = join(ws, 'interview-prep', 'story-bank.md');
      const storyBankOriginal = [
        '# Story Bank',
        '',
        '### Cut deploy time',
        '**S:** Slow deploys',
        '**T:** Speed up CI',
        '**A (Action):** Parallelized test runners and cut deploy time from 8 hours to 2 hours, saving 40% cost.',
        '**R:** Shipped faster.',
        '**Provenance:** derived-unverified',
        '',
      ].join('\n');
      writeFileSync(storyBankPath, storyBankOriginal);

      const env = {
        ...process.env,
        CAREER_OPS_CONFIG_DIR: join(base, 'cfg'),
        CAREER_OPS_RUNTIME_DIR: REPO_ROOT,
      };

      for (const [sub, expectedMode] of [
        ['prep', 'interview-prep'],
        ['plan', 'interview/plan'],
        ['practice', 'interview/practice'],
        ['debrief', 'interview/debrief'],
        ['redflag', 'interview-redflag'],
      ]) {
        const io = makeIo();
        const code = await runCli(
          ['interview', sub, 'Acme Corp', '--workspace', ws, '--agent', 'codex', '--dry-run', '--json'],
          { cwd: base, env, ...io },
        );
        assert.equal(code, 0, `${sub} failed: ${io.getErr()}`);
        const parsed = JSON.parse(io.getOut());
        assert.equal(parsed.ok, true);
        assert.equal(parsed.mode, expectedMode);
        assert.equal(parsed.dryRun, true);
        if (sub === 'prep' || sub === 'plan' || sub === 'practice') {
          assert.ok(parsed.provenanceCheck, `${sub} should include provenanceCheck`);
          assert.match(parsed.prompt, /story-provenance-check|provenance/i);
        }
      }

      // User-owned story-bank.md must remain byte-for-byte untouched
      assert.equal(readFileSync(storyBankPath, 'utf8'), storyBankOriginal);
    } finally {
      rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    }
  });

  it('routes compare and ofertas alias to ofertas mode', async () => {
    const base = mkdtempSync(join(tmpdir(), 'co-io-compare-'));
    try {
      const ws = makeTempWorkspace(base);
      const env = {
        ...process.env,
        CAREER_OPS_CONFIG_DIR: join(base, 'cfg'),
        CAREER_OPS_RUNTIME_DIR: REPO_ROOT,
      };
      for (const cmd of ['compare', 'ofertas']) {
        const io = makeIo();
        const code = await runCli(
          [cmd, 'Offer A vs Offer B', '--workspace', ws, '--agent', 'codex', '--dry-run', '--json'],
          { cwd: base, env, ...io },
        );
        assert.equal(code, 0, io.getErr());
        const parsed = JSON.parse(io.getOut());
        assert.equal(parsed.ok, true);
        assert.equal(parsed.mode, 'ofertas');
        assert.match(parsed.prompt, /Offer A vs Offer B/);
      }
    } finally {
      rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    }
  });

  it('preserves offer-prep non-legal-advice framing and routes salary-gap / negotiation-roi', async () => {
    const base = mkdtempSync(join(tmpdir(), 'co-io-offer-'));
    try {
      const ws = makeTempWorkspace(base);
      const env = {
        ...process.env,
        CAREER_OPS_CONFIG_DIR: join(base, 'cfg'),
        CAREER_OPS_RUNTIME_DIR: REPO_ROOT,
      };

      // Dry-run offer-prep mode
      const io = makeIo();
      const code = await runCli(
        ['offer-prep', 'Acme offer letter', '--workspace', ws, '--agent', 'codex', '--dry-run', '--json'],
        { cwd: base, env, ...io },
      );
      assert.equal(code, 0, io.getErr());
      const parsed = JSON.parse(io.getOut());
      assert.equal(parsed.ok, true);
      assert.equal(parsed.mode, 'offer-prep');
      assert.equal(parsed.nonLegalAdvice, true);
      assert.match(parsed.disclaimer, /not legal advice/i);
      assert.match(parsed.prompt, /not legal advice/i);
      assert.match(parsed.prompt, /never outputs "safe to sign"/i);
      assert.match(parsed.prompt, /No online research/i);

      // salary-gap subcommand
      const sgCalls = [];
      const sgIo = makeIo();
      const sgCode = await runCli(
        ['offer-prep', 'salary-gap', '--stated-for', '12', '--workspace', ws, '--json'],
        {
          cwd: base,
          env,
          ...sgIo,
          runInterviewScript: async (opts) => {
            sgCalls.push(opts);
            return { status: 0, stdout: JSON.stringify({ trackerNum: 12, observations: [] }), stderr: '' };
          },
        },
      );
      assert.equal(sgCode, 0, sgIo.getErr());
      assert.ok(sgCalls[0].scriptPath.endsWith('salary-gap.mjs'));
      assert.deepEqual(sgCalls[0].args, ['--stated-for', '12']);

      // negotiation-roi subcommand
      const roiCalls = [];
      const roiIo = makeIo();
      const roiCode = await runCli(
        ['offer-prep', 'negotiation-roi', '--wage', '75', '--frequency', 'weekly', '--workspace', ws, '--json'],
        {
          cwd: base,
          env,
          ...roiIo,
          runInterviewScript: async (opts) => {
            roiCalls.push(opts);
            return { status: 0, stdout: JSON.stringify({ talkingPoints: [] }), stderr: '' };
          },
        },
      );
      assert.equal(roiCode, 0, roiIo.getErr());
      assert.ok(roiCalls[0].scriptPath.endsWith('negotiation-roi.mjs'));
      assert.deepEqual(roiCalls[0].args, ['--wage', '75', '--frequency', 'weekly']);
    } finally {
      rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    }
  });

  it('rejects unknown interview subcommands with exit code 1', async () => {
    const base = mkdtempSync(join(tmpdir(), 'co-io-badsub-'));
    try {
      const ws = makeTempWorkspace(base);
      const env = {
        ...process.env,
        CAREER_OPS_CONFIG_DIR: join(base, 'cfg'),
        CAREER_OPS_RUNTIME_DIR: REPO_ROOT,
      };
      const io = makeIo();
      const code = await runCli(['interview', 'nonexistent', '--workspace', ws, '--json'], { cwd: base, env, ...io });
      assert.equal(code, 1);
      const parsed = JSON.parse(io.getErr());
      assert.equal(parsed.ok, false);
      assert.match(parsed.error, /Unknown interview subcommand/i);
    } finally {
      rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    }
  });
});
