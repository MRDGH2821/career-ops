import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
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
  writeFileSync(join(ws, 'cv.md'), '# Ada Lovelace\n\n## Skills\nNode.js, PostgreSQL\n', 'utf8');
  writeFileSync(join(ws, 'config', 'profile.yml'), 'candidate:\n  name: Ada Lovelace\nlanguage:\n  output: en\n', 'utf8');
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

describe('career-ops strategy commands (training, project, ideas, titles, upskill, manifesto)', () => {
  it('routes training, project, ideas, and titles to their skill modes with --workspace and --json', async () => {
    const base = makeTempDir('co-strategy-modes-');
    try {
      const binDir = makeFakeClaude(base);
      const { env } = makeTempEnv(base, { binDir });
      const ws = makeWorkspace(base);

      for (const [cmd, extra] of [
        ['training', ['https://example.com/course']],
        ['project', ['https://github.com/acme/demo']],
        ['ideas', ['--jd', 'Requires Rust and Kubernetes']],
        ['titles', []],
      ]) {
        const io = createIo();
        const code = await runCli(
          [cmd, ...extra, '--workspace', ws, '--agent', 'claude', '--dry-run', '--json'],
          { cwd: base, env, ...io },
        );
        assert.equal(code, 0, `${cmd} failed: ${io.getErr()}`);
        const parsed = JSON.parse(io.getOut());
        assert.equal(parsed.ok, true);
        assert.equal(parsed.mode, cmd);
        assert.equal(parsed.dryRun, true);
        assert.equal(parsed.workspace.path, ws);
      }
    } finally {
      rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    }
  });

  it('runs ideas --gaps-only deterministically via upskill.mjs --url-text', async () => {
    const base = makeTempDir('co-ideas-gaps-');
    try {
      const { env } = makeTempEnv(base);
      const ws = makeWorkspace(base);
      const jdFile = join(base, 'jd.md');
      writeFileSync(jdFile, '## Requirements\n- Kubernetes\n- Terraform\n', 'utf8');
      const io = createIo();

      const code = await runCli(
        ['ideas', '--gaps-only', '--jd-file', jdFile, '--workspace', ws, '--json'],
        {
          cwd: base,
          env,
          ...io,
          runStrategyScript: async (opts) => {
            assert.match(opts.scriptPath, /upskill\.mjs$/);
            assert.deepEqual(opts.args, ['--url-text', jdFile]);
            return {
              status: 0,
              stdout: JSON.stringify({ mode: 'targeted', gaps: ['Kubernetes', 'Terraform'], excludedAsKnown: [], knownSkills: ['Node.js'] }),
              stderr: '',
            };
          },
        },
      );
      assert.equal(code, 0);
      const parsed = JSON.parse(io.getOut());
      assert.equal(parsed.ok, true);
      assert.equal(parsed.command, 'ideas');
      assert.deepEqual(parsed.data.gaps, ['Kubernetes', 'Terraform']);
    } finally {
      rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    }
  });

  it('runs upskill analyze, upskill jd-gap, and upskill plan', async () => {
    const base = makeTempDir('co-upskill-');
    try {
      const binDir = makeFakeClaude(base);
      const { env } = makeTempEnv(base, { binDir });
      const ws = makeWorkspace(base);

      // Default analyze -> upskill.mjs
      const ioAnalyze = createIo();
      const codeAnalyze = await runCli(
        ['upskill', '--min-reports', '3', '--workspace', ws, '--json'],
        {
          cwd: base,
          env,
          ...ioAnalyze,
          runStrategyScript: async (opts) => {
            assert.match(opts.scriptPath, /upskill\.mjs$/);
            assert.ok(opts.args.includes('--min-reports'));
            assert.ok(opts.args.includes('3'));
            return {
              status: 0,
              stdout: JSON.stringify({ schema_version: 1, gaps: [{ skill: 'Kubernetes', tier: 'high' }] }),
              stderr: '',
            };
          },
        },
      );
      assert.equal(codeAnalyze, 0);
      assert.equal(JSON.parse(ioAnalyze.getOut()).data.gaps[0].skill, 'Kubernetes');

      // jd-gap -> jd-skill-gap.mjs
      const jdFile = join(base, 'jd.md');
      writeFileSync(jdFile, '## Requirements\n- Kubernetes\n', 'utf8');
      const ioGap = createIo();
      const codeGap = await runCli(
        ['upskill', 'jd-gap', jdFile, '--workspace', ws, '--json'],
        {
          cwd: base,
          env,
          ...ioGap,
          runStrategyScript: async (opts) => {
            assert.match(opts.scriptPath, /jd-skill-gap\.mjs$/);
            assert.deepEqual(opts.args, [jdFile]);
            return {
              status: 0,
              stdout: JSON.stringify({ existing: [], supportedByResume: [], gap: ['Kubernetes'] }),
              stderr: '',
            };
          },
        },
      );
      assert.equal(codeGap, 0);
      assert.deepEqual(JSON.parse(ioGap.getOut()).data.gap, ['Kubernetes']);

      // plan -> skill mode upskill
      const ioPlan = createIo();
      const codePlan = await runCli(
        ['upskill', 'plan', '--workspace', ws, '--agent', 'claude', '--dry-run', '--json'],
        { cwd: base, env, ...ioPlan },
      );
      assert.equal(codePlan, 0);
      assert.equal(JSON.parse(ioPlan.getOut()).mode, 'upskill');
    } finally {
      rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    }
  });

  it('supports manifesto --json without opening browser and community-asks status', async () => {
    const base = makeTempDir('co-manifesto-');
    try {
      const { env } = makeTempEnv(base);
      const ws = makeWorkspace(base);
      const io = createIo();

      const code = await runCli(['manifesto', '--json'], { cwd: base, env, ...io });
      assert.equal(code, 0);
      const parsed = JSON.parse(io.getOut());
      assert.equal(parsed.ok, true);
      assert.equal(parsed.url, 'https://career-ops.org/manifesto');

      const ioAsks = createIo();
      const codeAsks = await runCli(
        ['community-asks', 'status', '--workspace', ws, '--json'],
        {
          cwd: base,
          env,
          ...ioAsks,
          runStrategyScript: async (opts) => {
            assert.match(opts.scriptPath, /community-asks\.mjs$/);
            assert.deepEqual(opts.args, ['status']);
            return {
              status: 0,
              stdout: JSON.stringify({ reports: 0, asks: { star: { shown: false }, manifesto: { shown: false } } }),
              stderr: '',
            };
          },
        },
      );
      assert.equal(codeAsks, 0);
      assert.equal(JSON.parse(ioAsks.getOut()).data.reports, 0);
    } finally {
      rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    }
  });
});
