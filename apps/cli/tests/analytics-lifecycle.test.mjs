import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runCli } from '../src/cli.mjs';
import { createWorkspace } from '../src/init.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const RUNTIME_ROOT = resolve(__dirname, '..', '..', '..', 'packages', 'core');

function makeTempDir(prefix) {
  return realpathSync(mkdtempSync(join(tmpdir(), prefix)));
}

function makeEnv(base) {
  const home = join(base, 'home');
  mkdirSync(home, { recursive: true });
  return {
    HOME: home,
    USERPROFILE: home,
    CAREER_OPS_CONFIG_DIR: join(base, 'cli-config'),
    CAREER_OPS_RUNTIME_DIR: RUNTIME_ROOT,
    PATH: process.env.PATH || '',
  };
}

function makeCapture() {
  let out = '';
  let err = '';
  return {
    stdout: { write: (s) => { out += s; } },
    stderr: { write: (s) => { err += s; } },
    getOut: () => out,
    getErr: () => err,
  };
}

function setupWorkspace(base, env) {
  const wsPath = join(base, 'ws');
  const cvPath = join(base, 'source-cv.md');
  writeFileSync(cvPath, '# Ada Lovelace\n\n## Experience\n- Analytical Engine\n', 'utf8');
  createWorkspace({ targetPath: wsPath, cwd: base, cvPath, name: 'Ada Lovelace' }, env);
  return wsPath;
}

describe('career-ops analytics, calibration, reply-watch & lifecycle commands (#31)', () => {
  it('supports --help for every new top-level command', async () => {
    const base = makeTempDir('co-al-help-');
    try {
      const env = makeEnv(base);
      for (const cmd of ['patterns', 'calibrate', 'followup', 'reply-watch', 'outcome', 'retro', 'regional', 'privacy', 'backup']) {
        const io = makeCapture();
        const code = await runCli([cmd, '--help'], { cwd: base, env, stdout: io.stdout, stderr: io.stderr });
        assert.equal(code, 0, `${cmd} --help should exit 0`);
        assert.match(io.getOut(), /Usage:/);
      }
    } finally {
      rmSync(base, { recursive: true, force: true });
    }
  });

  it('routes patterns subcommands with json-default vs native-json handling', async () => {
    const base = makeTempDir('co-al-patterns-');
    try {
      const env = makeEnv(base);
      const wsPath = setupWorkspace(base, env);
      const calls = [];
      const io = makeCapture();

      const code1 = await runCli(
        ['patterns', '--workspace', wsPath, '--min-threshold', '3', '--json'],
        {
          cwd: base,
          env,
          stdout: io.stdout,
          stderr: io.stderr,
          runScript: async (opts) => {
            calls.push(opts);
            return { status: 0, stdout: JSON.stringify({ total: 10, submitted: 6 }), stderr: '' };
          },
        },
      );
      assert.equal(code1, 0);
      assert.equal(calls[0].scriptPath, join(RUNTIME_ROOT, 'analyze-patterns.mjs'));
      assert.ok(!calls[0].args.includes('--json'), 'analyze-patterns.mjs does not accept --json');
      assert.ok(calls[0].args.includes('--min-threshold'));
      const json1 = JSON.parse(io.getOut());
      assert.equal(json1.ok, true);
      assert.equal(json1.command, 'patterns');
      assert.equal(json1.data.submitted, 6);

      const io2 = makeCapture();
      const code2 = await runCli(
        ['patterns', 'jd-terms', '--workspace', wsPath, '--top', '15', '--json'],
        {
          cwd: base,
          env,
          stdout: io2.stdout,
          stderr: io2.stderr,
          runScript: async (opts) => {
            calls.push(opts);
            return { status: 0, stdout: JSON.stringify({ terms: ['kubernetes'] }), stderr: '' };
          },
        },
      );
      assert.equal(code2, 0);
      assert.equal(calls[1].scriptPath, join(RUNTIME_ROOT, 'interview-jd-terms.mjs'));
      assert.ok(calls[1].args.includes('--json'));
      assert.ok(calls[1].args.includes('--top'));
    } finally {
      rmSync(base, { recursive: true, force: true });
    }
  });

  it('routes calibrate and calibrate velocity with --workspace and --json', async () => {
    const base = makeTempDir('co-al-calibrate-');
    try {
      const env = makeEnv(base);
      const wsPath = setupWorkspace(base, env);
      const calls = [];
      const io = makeCapture();

      const code = await runCli(
        ['calibrate', '--workspace', wsPath, '--min-band-n', '3', '--json'],
        {
          cwd: base,
          env,
          stdout: io.stdout,
          stderr: io.stderr,
          runScript: async (opts) => {
            calls.push(opts);
            return { status: 0, stdout: JSON.stringify({ verdict: 'separating', bands: [] }), stderr: '' };
          },
        },
      );
      assert.equal(code, 0);
      assert.equal(calls[0].scriptPath, join(RUNTIME_ROOT, 'calibrate.mjs'));
      assert.deepEqual(calls[0].args, ['--min-band-n', '3', '--json']);
      const parsed = JSON.parse(io.getOut());
      assert.equal(parsed.data.verdict, 'separating');
    } finally {
      rmSync(base, { recursive: true, force: true });
    }
  });

  it('routes followup cadence and followup seed with flags', async () => {
    const base = makeTempDir('co-al-followup-');
    try {
      const env = makeEnv(base);
      const wsPath = setupWorkspace(base, env);
      const calls = [];

      const io1 = makeCapture();
      const code1 = await runCli(
        ['followup', '--workspace', wsPath, '--overdue-only'],
        {
          cwd: base,
          env,
          stdout: io1.stdout,
          stderr: io1.stderr,
          runScript: async (opts) => {
            calls.push(opts);
            return { status: 0, stdout: 'Overdue: 0\n', stderr: '' };
          },
        },
      );
      assert.equal(code1, 0);
      assert.equal(calls[0].scriptPath, join(RUNTIME_ROOT, 'followup-cadence.mjs'));
      assert.ok(calls[0].args.includes('--summary'));
      assert.ok(calls[0].args.includes('--overdue-only'));

      const io2 = makeCapture();
      const code2 = await runCli(
        ['followup', 'seed', '42', '--workspace', wsPath, '--date', '2026-12-01', '--dry-run', '--json'],
        {
          cwd: base,
          env,
          stdout: io2.stdout,
          stderr: io2.stderr,
          runScript: async (opts) => {
            calls.push(opts);
            return { status: 0, stdout: JSON.stringify({ seeded: 1, dryRun: true }), stderr: '' };
          },
        },
      );
      assert.equal(code2, 0);
      assert.equal(calls[1].scriptPath, join(RUNTIME_ROOT, 'followup-seed.mjs'));
      assert.deepEqual(calls[1].args, ['42', '--date', '2026-12-01', '--dry-run', '--json']);
      assert.equal(JSON.parse(io2.getOut()).data.seeded, 1);
    } finally {
      rmSync(base, { recursive: true, force: true });
    }
  });

  it('routes reply-watch review, paste, and invite-match', async () => {
    const base = makeTempDir('co-al-reply-');
    try {
      const env = makeEnv(base);
      const wsPath = setupWorkspace(base, env);
      const calls = [];

      const io1 = makeCapture();
      const code1 = await runCli(
        ['reply-watch', 'invite-match', '--workspace', wsPath, '--file', 'invite.txt', '--apply', '--id', '7', '--json'],
        {
          cwd: base,
          env,
          stdout: io1.stdout,
          stderr: io1.stderr,
          runScript: async (opts) => {
            calls.push(opts);
            return { status: 0, stdout: JSON.stringify({ matched: 7, applied: true }), stderr: '' };
          },
        },
      );
      assert.equal(code1, 0);
      assert.equal(calls[0].scriptPath, join(RUNTIME_ROOT, 'invite-match.mjs'));
      assert.ok(calls[0].args.includes('--apply'));
      assert.ok(calls[0].args.includes('--id'));
      assert.equal(JSON.parse(io1.getOut()).data.matched, 7);

      const io2 = makeCapture();
      const code2 = await runCli(
        ['reply-watch', 'paste', '--workspace', wsPath, '--file', 'email.txt', '--json'],
        {
          cwd: base,
          env,
          stdout: io2.stdout,
          stderr: io2.stderr,
          runScript: async (opts) => {
            calls.push(opts);
            return { status: 0, stdout: 'Appended candidate\n', stderr: '' };
          },
        },
      );
      assert.equal(code2, 0);
      assert.equal(calls[1].scriptPath, join(RUNTIME_ROOT, 'paste-reply.mjs'));
      assert.equal(JSON.parse(io2.getOut()).output, 'Appended candidate');
    } finally {
      rmSync(base, { recursive: true, force: true });
    }
  });

  it('routes outcome and outcome share, and rejects missing selector', async () => {
    const base = makeTempDir('co-al-outcome-');
    try {
      const env = makeEnv(base);
      const wsPath = setupWorkspace(base, env);

      const errIo = makeCapture();
      const errCode = await runCli(['outcome', '--workspace', wsPath, '--json'], { cwd: base, env, stdout: errIo.stdout, stderr: errIo.stderr });
      assert.equal(errCode, 1);
      assert.equal(JSON.parse(errIo.getErr()).ok, false);

      const calls = [];
      const io = makeCapture();
      const code = await runCli(
        ['outcome', '1', 'rejected', '--workspace', wsPath, '--stage', 'System Design', '--clean-output', '--dry-run', '--json'],
        {
          cwd: base,
          env,
          stdout: io.stdout,
          stderr: io.stderr,
          runScript: async (opts) => {
            calls.push(opts);
            return { status: 0, stdout: JSON.stringify({ dryRun: true, outcome: 'rejected' }), stderr: '' };
          },
        },
      );
      assert.equal(code, 0);
      assert.equal(calls[0].scriptPath, join(RUNTIME_ROOT, 'outcome.mjs'));
      assert.ok(calls[0].args.includes('--clean-output'));
      assert.ok(calls[0].args.includes('--dry-run'));
      assert.ok(calls[0].args.includes('--json'));
      assert.equal(JSON.parse(io.getOut()).data.outcome, 'rejected');
    } finally {
      rmSync(base, { recursive: true, force: true });
    }
  });

  it('enforces retro confirm-before-rule-edit in unattended runs and supports retro check/apply and regional eu-swe', async () => {
    const base = makeTempDir('co-al-retro-');
    try {
      const env = makeEnv(base);
      const wsPath = setupWorkspace(base, env);

      // Unattended retro must refuse without editing rules
      const io1 = makeCapture();
      const code1 = await runCli(['retro', '--workspace', wsPath, '--json'], { cwd: base, env, stdout: io1.stdout, stderr: io1.stderr, isTTY: false });
      assert.equal(code1, 1);
      const res1 = JSON.parse(io1.getOut());
      assert.equal(res1.needsConfirmation, true);
      assert.match(res1.message, /needs_confirmation: retro session review/);

      // retro check routes to learn.mjs check
      const calls = [];
      const io2 = makeCapture();
      const code2 = await runCli(
        ['retro', 'check', 'candidates.json', '--workspace', wsPath, '--summary', '--json'],
        {
          cwd: base,
          env,
          stdout: io2.stdout,
          stderr: io2.stderr,
          runScript: async (opts) => {
            calls.push(opts);
            return { status: 0, stdout: 'Pending: data/learning/pending/p1.json\n', stderr: '' };
          },
        },
      );
      assert.equal(code2, 0);
      assert.equal(calls[0].scriptPath, join(RUNTIME_ROOT, 'learn.mjs'));
      assert.deepEqual(calls[0].args, ['check', 'candidates.json', '--summary']);

      // regional eu-swe --dry-run builds skill execution plan
      const io3 = makeCapture();
      const code3 = await runCli(
        ['regional', 'eu-swe', '--workspace', wsPath, '--agent', 'codex', '--dry-run', '--json'],
        { cwd: base, env, stdout: io3.stdout, stderr: io3.stderr },
      );
      assert.equal(code3, 0);
      const res3 = JSON.parse(io3.getOut());
      assert.equal(res3.mode, 'regional/eu-swe');
      assert.match(res3.modeFile, /modes\/regional\/eu-swe\.md$/);
    } finally {
      rmSync(base, { recursive: true, force: true });
    }
  });

  it('routes privacy status/scrub/restore and backup with safeguards', async () => {
    const base = makeTempDir('co-al-privacy-');
    try {
      const env = makeEnv(base);
      const wsPath = setupWorkspace(base, env);
      const calls = [];

      const io1 = makeCapture();
      const code1 = await runCli(
        ['privacy', 'status', '--workspace', wsPath, '--json'],
        {
          cwd: base,
          env,
          stdout: io1.stdout,
          stderr: io1.stderr,
          runScript: async (opts) => {
            calls.push(opts);
            if (opts.scriptPath.endsWith('privacy-status.mjs')) {
              return { status: 0, stdout: JSON.stringify({ state: 'active', configuredCount: 2 }), stderr: '' };
            }
            return { status: 0, stdout: '[privacy] cv.md: no tokens detected\n', stderr: '' };
          },
        },
      );
      assert.equal(code1, 0);
      const priv = JSON.parse(io1.getOut());
      assert.equal(priv.ok, true);
      assert.equal(priv.guard.state, 'active');
      assert.match(priv.workspacePii.output, /no tokens detected/);

      const io2 = makeCapture();
      const code2 = await runCli(
        ['backup', '--workspace', wsPath, '--dest', join(base, 'bak'), '--include-contacts', '--dry-run', '--json'],
        {
          cwd: base,
          env,
          stdout: io2.stdout,
          stderr: io2.stderr,
          runScript: async (opts) => {
            calls.push(opts);
            return { status: 0, stdout: JSON.stringify({ dryRun: true, copied: 3 }), stderr: '' };
          },
        },
      );
      assert.equal(code2, 0);
      const bakCall = calls.find((c) => c.scriptPath.endsWith('backup.mjs'));
      assert.ok(bakCall);
      assert.ok(bakCall.args.includes('--include-contacts'));
      assert.ok(bakCall.args.includes('--dry-run'));
      assert.ok(bakCall.args.includes('--json'));
    } finally {
      rmSync(base, { recursive: true, force: true });
    }
  });

  it('routes new tracker lifecycle subcommands and forwards --confirm', async () => {
    const base = makeTempDir('co-al-tracker-');
    try {
      const env = makeEnv(base);
      const wsPath = setupWorkspace(base, env);
      const calls = [];

      const io1 = makeCapture();
      const code1 = await runCli(
        ['tracker', 'close-stale', '--workspace', wsPath, '--days', '45', '--confirm', '--json'],
        {
          cwd: base,
          env,
          stdout: io1.stdout,
          stderr: io1.stderr,
          runTrackerScript: async (opts) => {
            calls.push(opts);
            return { status: 0, stdout: JSON.stringify({ confirm: true, closed: 2 }), stderr: '' };
          },
        },
      );
      assert.equal(code1, 0);
      assert.equal(calls[0].scriptPath, join(RUNTIME_ROOT, 'close-stale.mjs'));
      assert.ok(calls[0].args.includes('--confirm'));
      assert.ok(calls[0].args.includes('--days'));
      assert.ok(calls[0].args.includes('--json'));

      const io2 = makeCapture();
      const code2 = await runCli(
        ['tracker', 'stats', '--workspace', wsPath, '--json'],
        {
          cwd: base,
          env,
          stdout: io2.stdout,
          stderr: io2.stderr,
          runTrackerScript: async (opts) => {
            calls.push(opts);
            return { status: 0, stdout: JSON.stringify({ total: 12 }), stderr: '' };
          },
        },
      );
      assert.equal(code2, 0);
      assert.equal(calls[1].scriptPath, join(RUNTIME_ROOT, 'stats.mjs'));
      assert.ok(!calls[1].args.includes('--json'), 'stats.mjs does not accept --json');
      assert.equal(JSON.parse(io2.getOut()).data.total, 12);
    } finally {
      rmSync(base, { recursive: true, force: true });
    }
  });
});
