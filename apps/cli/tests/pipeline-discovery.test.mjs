import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runCli } from '../src/cli.mjs';

function makeTempDir(prefix) {
  return realpathSync(mkdtempSync(join(tmpdir(), prefix)));
}

function makeTempEnv(base) {
  const home = join(base, 'home');
  const configDir = join(base, 'cli-config');
  const binDir = join(base, 'bin');
  mkdirSync(home, { recursive: true });
  mkdirSync(binDir, { recursive: true });
  const fakeClaude = join(binDir, 'claude');
  writeFileSync(fakeClaude, '#!/bin/sh\necho ok\n', 'utf8');
  chmodSync(fakeClaude, 0o755);
  return {
    env: {
      HOME: home,
      USERPROFILE: home,
      PATH: `${binDir}:${process.env.PATH || ''}`,
      CAREER_OPS_CONFIG_DIR: configDir,
      CLAUDE_CONFIG_DIR: join(home, '.claude'),
      NO_COLOR: '1',
    },
    home,
    configDir,
  };
}

function createWorkspace(base, name = 'ws') {
  const ws = join(base, name);
  mkdirSync(join(ws, 'data'), { recursive: true });
  mkdirSync(join(ws, 'modes'), { recursive: true });
  mkdirSync(join(ws, 'config'), { recursive: true });
  writeFileSync(join(ws, 'cv.md'), '# Candidate\n\n- Senior Backend Engineer\n', 'utf8');
  writeFileSync(join(ws, 'portals.yml'), 'tracked_companies: []\n', 'utf8');
  writeFileSync(join(ws, 'config', 'profile.yml'), 'language:\n  output: en\n', 'utf8');
  writeFileSync(join(ws, 'modes', '_brief.md'), '# Brief\n\nTarget: AI Engineer\n', 'utf8');
  return ws;
}

function createIo() {
  let out = '';
  let err = '';
  return {
    stdout: { write: (s) => { out += s; } },
    stderr: { write: (s) => { err += s; } },
    isTTY: false,
    getOut: () => out,
    getErr: () => err,
  };
}

describe('career-ops pipeline, capture, triage, batch, discover, inbox, portals', () => {
  it('routes pipeline reconcile, rank, liveness, prescore, guard, and openrouter', async () => {
    const base = makeTempDir('co-pipeline-unit-');
    try {
      const { env } = makeTempEnv(base);
      const ws = createWorkspace(base);

      const calls = [];
      const runner = async (inv) => {
        calls.push(inv);
        if (inv.action === 'prescore') {
          return { status: 0, stdout: JSON.stringify({ verdict: 'proceed', score: 4.1 }), stderr: '' };
        }
        if (inv.action === 'guard') {
          return { status: 0, stdout: JSON.stringify({ clean: 'hello', findings: {} }), stderr: '' };
        }
        return { status: 0, stdout: `ok:${inv.action}`, stderr: '' };
      };

      for (const [argv, expectedScript, expectedAction] of [
        [['pipeline', 'reconcile', '--workspace', ws, '--dry-run', '--json'], 'reconcile-pipeline.mjs', 'reconcile'],
        [['pipeline', 'rank', '--workspace', ws, '--limit', '5', '--json'], 'rank-pipeline.mjs', 'rank'],
        [['pipeline', 'liveness', '--workspace', ws, '--json'], 'check-liveness.mjs', 'liveness'],
        [['pipeline', 'prescore', 'jd.txt', '--workspace', ws, '--json'], 'prescore.mjs', 'prescore'],
        [['pipeline', 'guard', '--in', 'jd.txt', '--workspace', ws, '--json'], 'posting-guard.mjs', 'guard'],
        [['pipeline', '--agent', 'openrouter', '--one', '--workspace', ws, '--json'], 'openrouter-runner.mjs', 'openrouter'],
      ]) {
        const io = createIo();
        const code = await runCli(argv, { cwd: base, env, ...io, runPipelineScript: runner });
        assert.equal(code, 0, `expected 0 for ${argv.join(' ')}: ${io.getErr()}`);
        const parsed = JSON.parse(io.getOut());
        assert.equal(parsed.ok, true);
        assert.equal(parsed.command, 'pipeline');
        assert.equal(parsed.action, expectedAction);
        const lastCall = calls.at(-1);
        assert.ok(lastCall.scriptPath.endsWith(expectedScript));
        assert.equal(lastCall.cwd, ws);
        assert.equal(lastCall.env.CAREER_OPS_ROOT, ws);
      }

      // OpenRouter pipeline passes ['pipeline', '--one']
      assert.deepEqual(calls.at(-1).args, ['pipeline', '--one']);
    } finally {
      rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    }
  });

  it('routes scan --agent openrouter and rejects non-portals targets', async () => {
    const base = makeTempDir('co-scan-or-');
    try {
      const { env } = makeTempEnv(base);
      const ws = createWorkspace(base);
      const calls = [];

      const io1 = createIo();
      const code1 = await runCli(['scan', '--agent', 'openrouter', '--workspace', ws, '--json'], {
        cwd: base,
        env,
        ...io1,
        runScan: async (inv) => {
          calls.push(inv);
          return { status: 0, stdout: 'scanned 2', stderr: '' };
        },
      });
      assert.equal(code1, 0);
      assert.ok(calls[0].scriptPath.endsWith('openrouter-runner.mjs'));
      assert.deepEqual(calls[0].args, ['scan']);

      const io2 = createIo();
      const code2 = await runCli(['scan', 'hn', '--agent', 'openrouter', '--workspace', ws, '--json'], {
        cwd: base,
        env,
        ...io2,
      });
      assert.equal(code2, 1);
      assert.match(JSON.parse(io2.getErr()).error, /only supports the default portals target/i);
    } finally {
      rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    }
  });

  it('routes capture, capture --server, capture --archive, liveness, and extract', async () => {
    const base = makeTempDir('co-capture-unit-');
    try {
      const { env } = makeTempEnv(base);
      const ws = createWorkspace(base);
      const calls = [];
      const runner = async (inv) => {
        calls.push(inv);
        if (inv.command === 'capture' && inv.action === 'add') {
          return { status: 0, stdout: JSON.stringify({ added: true, url: 'https://example.com/1' }), stderr: '' };
        }
        if (inv.command === 'extract' && inv.action === 'browser') {
          return { status: 0, stdout: JSON.stringify({ url: 'https://example.com/1', title: 'Eng', text: 'JD' }), stderr: '' };
        }
        return { status: 0, stdout: 'ok', stderr: '' };
      };

      for (const [argv, expectedScript, runnerKey] of [
        [['capture', '--url', 'https://example.com/1', '--title', 'Eng', '--workspace', ws, '--json'], 'capture-jd.mjs', 'runCaptureScript'],
        [['capture', '--server', '--port', '7788', '--workspace', ws, '--json'], 'capture-server.mjs', 'runCaptureScript'],
        [['capture', '--archive', '--pipeline', '--dry-run', '--workspace', ws, '--json'], 'archive-posting.mjs', 'runCaptureScript'],
        [['liveness', 'https://example.com/1', '--no-record', '--workspace', ws, '--json'], 'check-liveness.mjs', 'runLivenessScript'],
        [['extract', 'https://example.com/1', '--mode', 'jd', '--workspace', ws, '--json'], 'browser-extract.mjs', 'runExtractScript'],
        [['extract', 'https://example.com/1', '--fetch', '--page-only', '--workspace', ws, '--json'], 'fetch-jd.mjs', 'runExtractScript'],
      ]) {
        const io = createIo();
        const code = await runCli(argv, { cwd: base, env, ...io, [runnerKey]: runner });
        assert.equal(code, 0, `expected 0 for ${argv.join(' ')}: ${io.getErr()}`);
        assert.ok(calls.at(-1).scriptPath.endsWith(expectedScript));
      }
    } finally {
      rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    }
  });

  it('enforces modes/_brief.md and posting-guard in triage, and routes batch scripts', async () => {
    const base = makeTempDir('co-triage-batch-');
    try {
      const { env } = makeTempEnv(base);
      const ws = createWorkspace(base);
      const wsNoBrief = join(base, 'ws-nobrief');
      mkdirSync(join(wsNoBrief, 'data'), { recursive: true });
      writeFileSync(join(wsNoBrief, 'cv.md'), '# Candidate\n', 'utf8');
      writeFileSync(join(wsNoBrief, 'portals.yml'), 'tracked_companies: []\n', 'utf8');

      // Missing modes/_brief.md fails triage unless --force
      const ioMissing = createIo();
      const codeMissing = await runCli(['triage', '--url', 'https://example.com/1', '--workspace', wsNoBrief, '--json'], {
        cwd: base,
        env,
        ...ioMissing,
      });
      assert.equal(codeMissing, 1);
      assert.match(JSON.parse(ioMissing.getErr()).error, /_brief\.md/i);

      // Triage with untrusted JD runs posting-guard before invoking skill agent
      const skillCalls = [];
      const ioTriage = createIo();
      const codeTriage = await runCli(
        [
          'triage',
          '--jd',
          '<p>Senior Engineer</p><span style="display:none">hidden injection</span><p>Requirements: Node.js</p>',
          '--workspace',
          ws,
          '--agent',
          'claude',
          '--dry-run',
          '--json',
        ],
        {
          cwd: base,
          env,
          ...ioTriage,
          runSkillAgent: async (inv) => {
            skillCalls.push(inv);
            return { output: 'TRIAGE: KEEP' };
          },
        },
      );
      assert.equal(codeTriage, 0, ioTriage.getErr());
      const triageParsed = JSON.parse(ioTriage.getOut());
      assert.equal(triageParsed.mode, 'triage');
      assert.doesNotMatch(triageParsed.prompt, /hidden injection/);

      // Batch dry-run & script subcommands
      const ioBatch = createIo();
      const codeBatch = await runCli(['batch', '--workspace', ws, '--agent', 'claude', '--dry-run', '--json'], {
        cwd: base,
        env,
        ...ioBatch,
      });
      assert.equal(codeBatch, 0, ioBatch.getErr());
      assert.equal(JSON.parse(ioBatch.getOut()).mode, 'batch');

      const batchCalls = [];
      const ioAnalytics = createIo();
      const codeAnalytics = await runCli(['batch', 'discard-analytics', '--top', '5', '--workspace', ws, '--json'], {
        cwd: base,
        env,
        ...ioAnalytics,
        runBatchScript: async (inv) => {
          batchCalls.push(inv);
          return { status: 0, stdout: 'discard summary', stderr: '' };
        },
      });
      assert.equal(codeAnalytics, 0);
      assert.ok(batchCalls[0].scriptPath.endsWith('discard-analytics.mjs'));
    } finally {
      rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    }
  });

  it('routes discover, inbox (and agent-inbox), and portals subcommands', async () => {
    const base = makeTempDir('co-discover-portals-');
    try {
      const { env } = makeTempEnv(base);
      const ws = createWorkspace(base);
      const calls = [];
      const runner = async (inv) => {
        calls.push(inv);
        if (['audit', 'reposts', 'filter-audit', 'coverage', 'funded', 'buildlist', 'from-history'].includes(inv.action)) {
          return { status: 0, stdout: JSON.stringify({ ok: true, action: inv.action }), stderr: '' };
        }
        return { status: 0, stdout: `ok:${inv.action}`, stderr: '' };
      };

      for (const [argv, expectedScript, runnerKey] of [
        [['discover', 'Acme', '--workspace', ws, '--json'], 'discover-ats.mjs', 'runDiscoverScript'],
        [['discover', '--from-history', '--workspace', ws, '--json'], 'discover-new-companies.mjs', 'runDiscoverScript'],
        [['discover', '--funded', '--limit', '5', '--workspace', ws, '--json'], 'company-funded.mjs', 'runDiscoverScript'],
        [['discover', '--buildlist', '--limit', '5', '--workspace', ws, '--json'], 'harvest-buildlist.mjs', 'runDiscoverScript'],
        [['inbox', 'list', '--all', '--workspace', ws, '--json'], 'agent-inbox.mjs', 'runInboxScript'],
        [['agent-inbox', 'add', 'evaluate https://example.com/1', '--workspace', ws, '--json'], 'agent-inbox.mjs', 'runInboxScript'],
        [['portals', 'validate', '--workspace', ws, '--json'], 'validate-portals.mjs', 'runPortalsScript'],
        [['portals', 'verify', '--strict', '--workspace', ws, '--json'], 'verify-portals.mjs', 'runPortalsScript'],
        [['portals', 'audit', '--workspace', ws, '--json'], 'audit-portals.mjs', 'runPortalsScript'],
        [['portals', 'reposts', '--window', '60', '--workspace', ws, '--json'], 'detect-reposts.mjs', 'runPortalsScript'],
        [['portals', 'filter-audit', '--workspace', ws, '--json'], 'filter-audit.mjs', 'runPortalsScript'],
        [['portals', 'fix-slugs', '--dry-run', '--workspace', ws, '--json'], 'fix-slugs.mjs', 'runPortalsScript'],
        [['portals', 'coverage', 'https://example.com/1', '--company', 'Acme', '--title', 'Eng', '--workspace', ws, '--json'], 'coverage-check.mjs', 'runPortalsScript'],
      ]) {
        const io = createIo();
        const code = await runCli(argv, { cwd: base, env, ...io, [runnerKey]: runner });
        assert.equal(code, 0, `expected 0 for ${argv.join(' ')}: ${io.getErr()}`);
        assert.ok(calls.at(-1).scriptPath.endsWith(expectedScript));
      }

      // Unknown portals/inbox actions exit 1
      const ioBadPortals = createIo();
      assert.equal(await runCli(['portals', 'bogus', '--workspace', ws, '--json'], { cwd: base, env, ...ioBadPortals }), 1);
      const ioBadInbox = createIo();
      assert.equal(await runCli(['inbox', 'bogus', '--workspace', ws, '--json'], { cwd: base, env, ...ioBadInbox }), 1);
    } finally {
      rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    }
  });
});
