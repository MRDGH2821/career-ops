import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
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
  writeFileSync(join(ws, 'config', 'profile.yml'), 'language:\n  output: en\n  modes_dir: modes/de\n');
  writeFileSync(join(ws, 'data', 'applications.md'), '| # | Date | Company | Role | Score | Status | PDF | Report | Notes |\n|---|---|---|---|---|---|---|---|---|\n');
  writeFileSync(join(ws, 'portals.yml'), 'companies: []\n');
  return ws;
}

describe('career-ops skill', () => {
  it('lists core skill, resolved runtime, and workspace metadata in --json mode', async () => {
    const base = mkdtempSync(join(tmpdir(), 'co-skill-list-'));
    try {
      const ws = makeTempWorkspace(base);
      const env = {
        ...process.env,
        CAREER_OPS_CONFIG_DIR: join(base, 'cfg'),
        CAREER_OPS_RUNTIME_DIR: REPO_ROOT,
      };
      const io = makeIo();
      const code = await runCli(['skill', 'list', '--workspace', ws, '--json'], { cwd: base, env, ...io });
      assert.equal(code, 0, io.getErr());
      const parsed = JSON.parse(io.getOut());
      assert.equal(parsed.ok, true);
      assert.equal(parsed.action, 'list');
      assert.equal(parsed.runtimeRoot, CORE_ROOT);
      assert.equal(parsed.workspace.path, ws);
      assert.ok(parsed.skillEntrypoint.endsWith('SKILL.md'));
      assert.ok(Array.isArray(parsed.modes) && parsed.modes.length > 0);
    } finally {
      rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    }
  });

  it('fails with actionable error when running a skill without a configured workspace', async () => {
    const base = mkdtempSync(join(tmpdir(), 'co-skill-noworkspace-'));
    try {
      const env = {
        ...process.env,
        CAREER_OPS_CONFIG_DIR: join(base, 'cfg'),
        CAREER_OPS_RUNTIME_DIR: REPO_ROOT,
      };
      delete env.CAREER_OPS_ROOT;
      delete env.CAREER_OPS_DATA_DIR;
      const io = makeIo();
      const code = await runCli(['skill', 'run', 'tracker', '--json'], { cwd: base, env, ...io });
      assert.equal(code, 1);
      const parsed = JSON.parse(io.getErr());
      assert.equal(parsed.ok, false);
      assert.match(parsed.error, /workspace/i);
    } finally {
      rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    }
  });

  it('rejects unknown skill modes with exit code 1', async () => {
    const base = mkdtempSync(join(tmpdir(), 'co-skill-badmode-'));
    try {
      const ws = makeTempWorkspace(base);
      const env = {
        ...process.env,
        CAREER_OPS_CONFIG_DIR: join(base, 'cfg'),
        CAREER_OPS_RUNTIME_DIR: REPO_ROOT,
      };
      const io = makeIo();
      const code = await runCli(['skill', 'run', 'not-a-real-mode', '--workspace', ws, '--json'], { cwd: base, env, ...io });
      assert.equal(code, 1);
      const parsed = JSON.parse(io.getErr());
      assert.equal(parsed.ok, false);
      assert.match(parsed.error, /Unknown skill mode/i);
    } finally {
      rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    }
  });

  it('supports --dry-run to build a workspace-anchored skill execution plan without invoking an agent', async () => {
    const base = mkdtempSync(join(tmpdir(), 'co-skill-dryrun-'));
    try {
      const ws = makeTempWorkspace(base);
      const env = {
        ...process.env,
        CAREER_OPS_CONFIG_DIR: join(base, 'cfg'),
        CAREER_OPS_RUNTIME_DIR: REPO_ROOT,
      };
      const io = makeIo();
      const code = await runCli(
        ['skill', 'run', 'deep', 'Acme Corp', '--workspace', ws, '--agent', 'codex', '--dry-run', '--json'],
        { cwd: base, env, ...io },
      );
      assert.equal(code, 0, io.getErr());
      const parsed = JSON.parse(io.getOut());
      assert.equal(parsed.ok, true);
      assert.equal(parsed.dryRun, true);
      assert.equal(parsed.mode, 'deep');
      assert.equal(parsed.runtimeRoot, CORE_ROOT);
      assert.equal(parsed.workspace.path, ws);
      assert.equal(parsed.agent.id, 'codex');
      assert.equal(parsed.outputLanguage, 'en');
      assert.deepEqual(parsed.marketOverlays, ['modes/de']);
      assert.match(parsed.prompt, /PROJECT_ROOT/);
      assert.match(parsed.prompt, /DATA_ROOT/);
      assert.match(parsed.prompt, /Acme Corp/);
    } finally {
      rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    }
  });

  it('invokes runSkillAgent with anchored workspace env and runtime root', async () => {
    const base = mkdtempSync(join(tmpdir(), 'co-skill-exec-'));
    try {
      const ws = makeTempWorkspace(base);
      const binDir = join(base, 'bin');
      mkdirSync(binDir, { recursive: true });
      writeFileSync(join(binDir, 'codex'), '#!/bin/sh\nexit 0\n', { mode: 0o755 });
      const env = {
        ...process.env,
        PATH: `${binDir}:${process.env.PATH || ''}`,
        CAREER_OPS_CONFIG_DIR: join(base, 'cfg'),
        CAREER_OPS_RUNTIME_DIR: REPO_ROOT,
      };
      const calls = [];
      const io = makeIo();
      const code = await runCli(
        ['skill', 'run', 'tracker', 'summarize', '--workspace', ws, '--agent', 'codex', '--json'],
        {
          cwd: base,
          env,
          ...io,
          runSkillAgent: async (opts) => {
            calls.push(opts);
            return { output: 'Tracker summary complete.' };
          },
        },
      );
      assert.equal(code, 0, io.getErr());
      assert.equal(calls.length, 1);
      assert.equal(calls[0].workspacePath, ws);
      assert.equal(calls[0].runtimeRoot, CORE_ROOT);
      assert.equal(calls[0].env.CAREER_OPS_ROOT, ws);
      assert.equal(calls[0].env.CAREER_OPS_DATA_DIR, ws);
      assert.equal(calls[0].env.CAREER_OPS_RUNTIME_DIR, CORE_ROOT);
      const parsed = JSON.parse(io.getOut());
      assert.equal(parsed.ok, true);
      assert.equal(parsed.output, 'Tracker summary complete.');
    } finally {
      rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    }
  });
});
