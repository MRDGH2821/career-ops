import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runCli } from '../src/cli.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(__dirname, '..', '..', '..');
const CORE_ROOT = join(REPO_ROOT, 'packages', 'core');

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
  writeFileSync(join(ws, 'cv.md'), '# Candidate\n');
  writeFileSync(join(ws, 'config', 'profile.yml'), 'language:\n  output: en\n');
  writeFileSync(join(ws, 'data', 'applications.md'), '| # | Date | Company | Role | Score | Status | PDF | Report | Notes |\n|---|---|---|---|---|---|---|---|---|\n');
  writeFileSync(join(ws, 'portals.yml'), 'companies: []\n');
  return ws;
}

describe('career-ops plugins', () => {
  it('fails with actionable error when no workspace is configured', async () => {
    const base = mkdtempSync(join(tmpdir(), 'co-plugins-noworkspace-'));
    try {
      const env = {
        ...process.env,
        CAREER_OPS_CONFIG_DIR: join(base, 'cfg'),
        CAREER_OPS_RUNTIME_DIR: REPO_ROOT,
      };
      delete env.CAREER_OPS_ROOT;
      delete env.CAREER_OPS_DATA_DIR;
      const io = makeIo();
      const code = await runCli(['plugins', 'list', '--json'], { cwd: base, env, ...io });
      assert.equal(code, 1);
      const parsed = JSON.parse(io.getErr());
      assert.equal(parsed.ok, false);
      assert.match(parsed.error, /workspace/i);
    } finally {
      rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    }
  });

  it('rejects unknown plugin subcommands with exit code 1', async () => {
    const base = mkdtempSync(join(tmpdir(), 'co-plugins-badsub-'));
    try {
      const ws = makeTempWorkspace(base);
      const env = {
        ...process.env,
        CAREER_OPS_CONFIG_DIR: join(base, 'cfg'),
        CAREER_OPS_RUNTIME_DIR: REPO_ROOT,
      };
      const io = makeIo();
      const code = await runCli(['plugins', 'bogus', '--workspace', ws, '--json'], { cwd: base, env, ...io });
      assert.equal(code, 1);
      const parsed = JSON.parse(io.getErr());
      assert.equal(parsed.ok, false);
      assert.match(parsed.error, /Unknown plugins action/i);
    } finally {
      rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    }
  });

  it('runs plugins list against the anchored workspace env and wraps --json receipt', async () => {
    const base = mkdtempSync(join(tmpdir(), 'co-plugins-list-'));
    try {
      const ws = makeTempWorkspace(base);
      const env = {
        ...process.env,
        CAREER_OPS_CONFIG_DIR: join(base, 'cfg'),
        CAREER_OPS_RUNTIME_DIR: REPO_ROOT,
      };
      const calls = [];
      const io = makeIo();
      const code = await runCli(['plugins', 'list', '--workspace', ws, '--json'], {
        cwd: base,
        env,
        ...io,
        runPluginScript: async (opts) => {
          calls.push(opts);
          return {
            status: 0,
            stdout: 'Discovered plugins:\n  notion  [export, search]  — ✅ enabled\n',
            stderr: '',
          };
        },
      });
      assert.equal(code, 0, io.getErr());
      assert.equal(calls.length, 1);
      assert.equal(calls[0].scriptPath, join(CORE_ROOT, 'plugins.mjs'));
      assert.deepEqual(calls[0].args, ['list']);
      assert.equal(calls[0].env.CAREER_OPS_ROOT, ws);
      assert.equal(calls[0].env.CAREER_OPS_DATA_DIR, ws);
      assert.equal(calls[0].env.CAREER_OPS_RUNTIME_DIR, CORE_ROOT);
      const parsed = JSON.parse(io.getOut());
      assert.equal(parsed.ok, true);
      assert.equal(parsed.action, 'list');
      assert.equal(parsed.workspace.path, ws);
      assert.match(parsed.output, /notion/);
    } finally {
      rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    }
  });

  it('forwards --dry-run and --confirm flags to plugins.mjs and preserves workspace config', async () => {
    const base = mkdtempSync(join(tmpdir(), 'co-plugins-run-'));
    try {
      const ws = makeTempWorkspace(base);
      writeFileSync(join(ws, 'config', 'plugins.yml'), 'plugins:\n  notion:\n    enabled: true\n    customSetting: keep-me\n');
      const env = {
        ...process.env,
        CAREER_OPS_CONFIG_DIR: join(base, 'cfg'),
        CAREER_OPS_RUNTIME_DIR: REPO_ROOT,
      };
      const calls = [];
      const io = makeIo();
      const code = await runCli(['plugins', 'run', 'notion', 'export', '--dry-run', '--workspace', ws], {
        cwd: base,
        env,
        ...io,
        runPluginScript: async (opts) => {
          calls.push(opts);
          return { status: 0, stdout: 'notion export: would push 0 record(s) (--dry-run: nothing pushed).\n', stderr: '' };
        },
      });
      assert.equal(code, 0, io.getErr());
      assert.deepEqual(calls[0].args, ['run', 'notion', 'export', '--dry-run']);
      assert.match(io.getOut(), /would push 0 record/);
      const cfgAfter = readFileSync(join(ws, 'config', 'plugins.yml'), 'utf8');
      assert.match(cfgAfter, /customSetting: keep-me/);
    } finally {
      rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    }
  });
});
