import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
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

function makeTempEnv(base, { binDir } = {}) {
  const home = join(base, 'home');
  const configDir = join(base, 'cli-config');
  mkdirSync(home, { recursive: true });
  return {
    env: {
      HOME: home,
      USERPROFILE: home,
      PATH: binDir ? `${binDir}:${process.env.PATH || ''}` : (process.env.PATH || ''),
      CAREER_OPS_CONFIG_DIR: configDir,
      CLAUDE_CONFIG_DIR: join(home, '.claude'),
      NO_COLOR: '1',
    },
    home,
    configDir,
  };
}

function makeFakeClaude(base) {
  const binDir = join(base, 'bin');
  mkdirSync(binDir, { recursive: true });
  const bin = join(binDir, process.platform === 'win32' ? 'claude.cmd' : 'claude');
  if (process.platform === 'win32') {
    writeFileSync(bin, '@echo off\necho ok\n', 'utf8');
  } else {
    writeFileSync(bin, '#!/usr/bin/env sh\necho ok\n', { mode: 0o755 });
  }
  return binDir;
}

function makeWorkspace(base, name = 'ws') {
  const ws = join(base, name);
  mkdirSync(join(ws, 'data'), { recursive: true });
  mkdirSync(join(ws, 'config'), { recursive: true });
  mkdirSync(join(ws, 'documents'), { recursive: true });
  writeFileSync(join(ws, 'cv.md'), '# Ada Lovelace\n\n## Experience\n### Analytical Engine — Lead Engineer\n- Built compiler pipeline\n\n## Skills\nNode.js, TypeScript, PostgreSQL\n', 'utf8');
  writeFileSync(join(ws, 'config', 'profile.yml'), 'candidate:\n  name: Ada Lovelace\n  github: adalovelace\nlanguage:\n  output: en\n', 'utf8');
  writeFileSync(join(ws, 'portals.yml'), 'title_filter:\n  positive:\n    - Staff Engineer\ntracked_companies: []\n', 'utf8');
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

describe('career-ops profile', () => {
  it('fails with actionable error when no workspace is configured', async () => {
    const base = makeTempDir('co-profile-nows-');
    try {
      const { env } = makeTempEnv(base);
      const unrelated = join(base, 'unrelated');
      mkdirSync(unrelated, { recursive: true });

      const io = createIo();
      const code = await runCli(['profile', 'master', '--json'], { cwd: unrelated, env, ...io });
      assert.equal(code, 1);
      const parsed = JSON.parse(io.getErr());
      assert.equal(parsed.ok, false);
      assert.match(parsed.error, /No active workspace configured/i);
    } finally {
      rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    }
  });

  it('rejects unknown profile subcommands with exit code 1', async () => {
    const base = makeTempDir('co-profile-bad-');
    try {
      const { env } = makeTempEnv(base);
      const ws = makeWorkspace(base);
      const io = createIo();
      const code = await runCli(['profile', 'bogus', '--workspace', ws, '--json'], {
        cwd: base,
        env,
        ...io,
      });
      assert.equal(code, 1);
      const parsed = JSON.parse(io.getErr());
      assert.equal(parsed.ok, false);
      assert.match(parsed.error, /Unknown profile subcommand/i);
    } finally {
      rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    }
  });

  it('supports profile interview via skill runner with --dry-run and --json', async () => {
    const base = makeTempDir('co-profile-interview-');
    try {
      const binDir = makeFakeClaude(base);
      const { env } = makeTempEnv(base, { binDir });
      const ws = makeWorkspace(base);
      const io = createIo();

      const code = await runCli(
        ['profile', 'interview', '--workspace', ws, '--agent', 'claude', '--dry-run', '--json'],
        { cwd: base, env, ...io },
      );
      assert.equal(code, 0);
      const parsed = JSON.parse(io.getOut());
      assert.equal(parsed.ok, true);
      assert.equal(parsed.mode, 'interview');
      assert.equal(parsed.dryRun, true);
      assert.equal(parsed.workspace.path, ws);
      assert.match(parsed.prompt, /modes\/interview\.md/);
    } finally {
      rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    }
  });

  it('runs profile master import in preview mode without writing career-profile.yml', async () => {
    const base = makeTempDir('co-profile-master-');
    try {
      const { env } = makeTempEnv(base);
      const ws = makeWorkspace(base);
      const calls = [];
      const io = createIo();

      const code = await runCli(
        ['profile', 'master', 'import', '--workspace', ws, '--json'],
        {
          cwd: base,
          env,
          ...io,
          runProfileScript: async (opts) => {
            calls.push(opts);
            return {
              status: 0,
              stdout: 'Found 3 review candidates in cv.md.\nPreview only; rerun with --review to approve items and save.\n',
              stderr: '',
            };
          },
        },
      );
      assert.equal(code, 0);
      assert.equal(calls.length, 1);
      assert.equal(calls[0].env.CAREER_OPS_DATA_DIR, ws);
      assert.deepEqual(calls[0].args, ['import']);
      const parsed = JSON.parse(io.getOut());
      assert.equal(parsed.ok, true);
      assert.equal(parsed.subcommand, 'master');
      assert.equal(parsed.action, 'import');
      assert.match(parsed.output, /Preview only/);
    } finally {
      rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    }
  });

  it('blocks profile master import --review when non-interactive without tty', async () => {
    const base = makeTempDir('co-profile-master-review-');
    try {
      const { env } = makeTempEnv(base);
      const ws = makeWorkspace(base);
      const io = createIo();

      const code = await runCli(
        ['profile', 'master', 'import', '--review', '--workspace', ws, '--json'],
        { cwd: base, env, ...io },
      );
      assert.equal(code, 1);
      const parsed = JSON.parse(io.getErr());
      assert.equal(parsed.ok, false);
      assert.match(parsed.error, /interactive terminal|confirm/i);
    } finally {
      rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    }
  });

  it('enforces confirm-before-write on profile intake --commit', async () => {
    const base = makeTempDir('co-profile-intake-commit-');
    try {
      const { env } = makeTempEnv(base);
      const ws = makeWorkspace(base);
      const io = createIo();

      const code = await runCli(
        ['profile', 'intake', '--commit', '--all', '--workspace', ws, '--json'],
        { cwd: base, env, ...io },
      );
      assert.equal(code, 1);
      const parsed = JSON.parse(io.getOut());
      assert.equal(parsed.ok, false);
      assert.equal(parsed.confirmationRequired, true);
    } finally {
      rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    }
  });

  it('runs profile intake scan deterministically and wraps JSON output', async () => {
    const base = makeTempDir('co-profile-intake-scan-');
    try {
      const { env } = makeTempEnv(base);
      const ws = makeWorkspace(base);
      const io = createIo();

      const code = await runCli(
        ['profile', 'intake', '--workspace', ws, '--json'],
        {
          cwd: base,
          env,
          ...io,
          runProfileScript: async (opts) => {
            assert.equal(opts.env.CAREER_OPS_DATA_DIR, ws);
            return {
              status: 0,
              stdout: JSON.stringify({ sources: [], pdfExtractor: 'pdftotext' }),
              stderr: '',
            };
          },
        },
      );
      assert.equal(code, 0);
      const parsed = JSON.parse(io.getOut());
      assert.equal(parsed.ok, true);
      assert.equal(parsed.subcommand, 'intake');
      assert.deepEqual(parsed.data, { sources: [], pdfExtractor: 'pdftotext' });
    } finally {
      rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    }
  });

  it('enforces confirm-before-write on profile add --payload unless --confirm or --dry-run is set', async () => {
    const base = makeTempDir('co-profile-add-confirm-');
    try {
      const { env } = makeTempEnv(base);
      const ws = makeWorkspace(base);
      const payloadFile = join(base, 'entry.json');
      writeFileSync(payloadFile, JSON.stringify({
        cv: { section: 'Projects', dedupKey: 'ProjX', entry: '- **ProjX** -- Built X' },
      }), 'utf8');

      // Without --confirm or --dry-run: runs preview (--dry-run) and returns confirmationRequired
      const ioPreview = createIo();
      const callsPreview = [];
      const code1 = await runCli(
        ['profile', 'add', '--payload', payloadFile, '--workspace', ws, '--json'],
        {
          cwd: base,
          env,
          ...ioPreview,
          runProfileScript: async (opts) => {
            callsPreview.push(opts);
            return {
              status: 0,
              stdout: JSON.stringify({ dryRun: true, cv: { status: 'would_add', section: 'Projects' } }),
              stderr: '',
            };
          },
        },
      );
      assert.equal(code1, 1);
      assert.ok(callsPreview[0].args.includes('--dry-run'));
      const parsed1 = JSON.parse(ioPreview.getOut());
      assert.equal(parsed1.ok, false);
      assert.equal(parsed1.confirmationRequired, true);
      assert.equal(parsed1.preview.dryRun, true);

      // With --confirm: writes via add-entry.mjs without --dry-run
      const ioWrite = createIo();
      const callsWrite = [];
      const code2 = await runCli(
        ['profile', 'add', '--payload', payloadFile, '--confirm', '--workspace', ws, '--json'],
        {
          cwd: base,
          env,
          ...ioWrite,
          runProfileScript: async (opts) => {
            callsWrite.push(opts);
            return {
              status: 0,
              stdout: JSON.stringify({ dryRun: false, cv: { status: 'added', section: 'Projects' } }),
              stderr: '',
            };
          },
        },
      );
      assert.equal(code2, 0);
      assert.ok(!callsWrite[0].args.includes('--dry-run'));
      const parsed2 = JSON.parse(ioWrite.getOut());
      assert.equal(parsed2.ok, true);
      assert.equal(parsed2.data.cv.status, 'added');
    } finally {
      rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    }
  });

  it('supports profile expand freshness, evidence, and agent dry-run', async () => {
    const base = makeTempDir('co-profile-expand-');
    try {
      const binDir = makeFakeClaude(base);
      const { env } = makeTempEnv(base, { binDir });
      const ws = makeWorkspace(base);

      // freshness
      const ioFresh = createIo();
      const codeFresh = await runCli(
        ['profile', 'expand', 'freshness', '--workspace', ws, '--json'],
        {
          cwd: base,
          env,
          ...ioFresh,
          runProfileScript: async (opts) => {
            assert.match(opts.scriptPath, /evidence-freshness\.mjs$/);
            return {
              status: 0,
              stdout: JSON.stringify({ enabled: false, stale: false }),
              stderr: '',
            };
          },
        },
      );
      assert.equal(codeFresh, 0);
      assert.equal(JSON.parse(ioFresh.getOut()).data.stale, false);

      // agent dry-run
      const ioAgent = createIo();
      const codeAgent = await runCli(
        ['profile', 'expand', '--workspace', ws, '--agent', 'claude', '--dry-run', '--json'],
        { cwd: base, env, ...ioAgent },
      );
      assert.equal(codeAgent, 0);
      const parsedAgent = JSON.parse(ioAgent.getOut());
      assert.equal(parsedAgent.mode, 'expand');
      assert.equal(parsedAgent.dryRun, true);
    } finally {
      rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    }
  });

  it('runs profile skill-proof with --skills and --json', async () => {
    const base = makeTempDir('co-profile-skillproof-');
    try {
      const { env } = makeTempEnv(base);
      const ws = makeWorkspace(base);
      const io = createIo();

      const code = await runCli(
        ['profile', 'skill-proof', '--skills', 'Node.js,Docker', '--max-repos', '5', '--workspace', ws, '--json'],
        {
          cwd: base,
          env,
          ...io,
          runProfileScript: async (opts) => {
            assert.match(opts.scriptPath, /skill-proof\.mjs$/);
            assert.ok(opts.args.includes('--skills'));
            assert.ok(opts.args.includes('Node.js,Docker'));
            assert.ok(opts.args.includes('--max-repos'));
            assert.ok(opts.args.includes('5'));
            return {
              status: 0,
              stdout: JSON.stringify({ summary: { total: 2, strong: 1 } }),
              stderr: '',
            };
          },
        },
      );
      assert.equal(code, 0);
      const parsed = JSON.parse(io.getOut());
      assert.equal(parsed.ok, true);
      assert.equal(parsed.subcommand, 'skill-proof');
      assert.equal(parsed.data.summary.total, 2);
    } finally {
      rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    }
  });
});
