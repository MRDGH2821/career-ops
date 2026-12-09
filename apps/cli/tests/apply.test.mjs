import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runCli } from '../src/cli.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const RUNTIME_ROOT = resolve(__dirname, '..', '..', '..');

function makeBufferIo() {
  let stdout = '';
  let stderr = '';
  return {
    stdout: { write: (s) => { stdout += s; } },
    stderr: { write: (s) => { stderr += s; } },
    getStdout: () => stdout,
    getStderr: () => stderr,
  };
}

function makeTempWorkspace(base, name = 'workspace') {
  const ws = join(base, name);
  mkdirSync(join(ws, 'config'), { recursive: true });
  mkdirSync(join(ws, 'data'), { recursive: true });
  mkdirSync(join(ws, 'reports'), { recursive: true });
  mkdirSync(join(ws, 'output'), { recursive: true });
  mkdirSync(join(ws, 'jds'), { recursive: true });
  writeFileSync(join(ws, 'cv.md'), '# Candidate\n\nSenior Backend Engineer\n');
  writeFileSync(join(ws, 'config', 'profile.yml'), 'language:\n  output: en\ncandidate:\n  full_name: Jane Doe\n');
  writeFileSync(join(ws, 'data', 'applications.md'), '| # | Date | Company | Role | Score | Status | PDF | Report | Notes |\n|---|---|---|---|---|---|---|---|---|\n');
  writeFileSync(join(ws, 'portals.yml'), 'companies: []\n');
  writeFileSync(join(ws, 'output', 'cv-acme.pdf'), '%PDF-1.4\n');
  writeFileSync(join(ws, 'reports', '042-acme-2026-12-01.md'), '# Evaluation: Acme — Staff Engineer\n\n**Company:** Acme\n**Role:** Staff Engineer\n**URL:** https://boards.greenhouse.io/acme/jobs/123\n**Score:** 4.5/5\n');
  return ws;
}

describe('career-ops apply', () => {
  it('fails with actionable error when no workspace is configured', async () => {
    const base = mkdtempSync(join(tmpdir(), 'co-apply-noworkspace-'));
    try {
      const io = makeBufferIo();
      const code = await runCli(['apply', '--json'], {
        cwd: base,
        env: {
          ...process.env,
          CAREER_OPS_CONFIG_DIR: join(base, 'cfg'),
          CAREER_OPS_RUNTIME_DIR: RUNTIME_ROOT,
        },
        ...io,
      });
      assert.equal(code, 1);
      const parsed = JSON.parse(io.getStderr());
      assert.equal(parsed.ok, false);
      assert.match(parsed.error, /workspace/i);
    } finally {
      rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    }
  });

  it('routes prepare, init, star, precheck, confirm-employer, and scope subcommands with anchored workspace env', async () => {
    const base = mkdtempSync(join(tmpdir(), 'co-apply-subcmds-'));
    try {
      const ws = makeTempWorkspace(base);
      const env = {
        ...process.env,
        CAREER_OPS_CONFIG_DIR: join(base, 'cfg'),
        CAREER_OPS_RUNTIME_DIR: RUNTIME_ROOT,
      };
      const calls = [];
      const runApplyScript = async (opts) => {
        calls.push(opts);
        if (opts.subcommand === 'init' || opts.subcommand === 'precheck' || opts.subcommand === 'confirm-employer') {
          return { status: 0, stdout: JSON.stringify({ ok: true, subcommand: opts.subcommand }), stderr: '' };
        }
        return { status: 0, stdout: `ran ${opts.subcommand}`, stderr: '' };
      };

      const cases = [
        ['apply', 'prepare', '--workspace', ws, '--url', 'https://boards.greenhouse.io/acme/jobs/123', '--pdf', 'output/cv-acme.pdf', '--json'],
        ['apply', 'init', '--workspace', ws, '--report', '42', '--company', 'Acme', '--role', 'Staff Engineer', '--json'],
        ['apply', 'star', '--workspace', ws, 'Tell me about leadership', '--top', '2', '--json'],
        ['apply', 'precheck', '--workspace', ws, '--company', 'Acme', '--title', 'Staff Engineer', '--json'],
        ['apply', 'confirm-employer', '--workspace', ws, '--input', join(ws, 'jds', 'posting.json'), '--json'],
        ['apply', 'scope', '--workspace', ws, 'launch-options', '--json'],
      ];

      writeFileSync(join(ws, 'jds', 'posting.json'), '{"company":"Acme","title":"Staff Engineer"}');

      for (const argv of cases) {
        const io = makeBufferIo();
        const code = await runCli(argv, { cwd: base, env, ...io, runApplyScript });
        assert.equal(code, 0, `${argv.join(' ')} stderr: ${io.getStderr()}`);
        const parsed = JSON.parse(io.getStdout());
        assert.equal(parsed.ok, true);
        assert.equal(parsed.workspace.path, ws);
      }

      assert.equal(calls.length, cases.length);
      assert.match(calls[0].scriptPath, /prepare-application\.mjs$/);
      assert.match(calls[1].scriptPath, /application-artifacts\.mjs$/);
      assert.ok(calls[1].args.includes('--init'));
      assert.match(calls[2].scriptPath, /match-star\.mjs$/);
      assert.match(calls[3].scriptPath, /precheck-duplicate\.mjs$/);
      assert.ok(calls[3].args.includes('--json'));
      assert.match(calls[4].scriptPath, /confirm-at-employer\.mjs$/);
      assert.ok(calls[4].args.includes('--json'));
      assert.match(calls[5].scriptPath, /apply-scope\.mjs$/);
      assert.equal(calls[5].env.CAREER_OPS_ROOT, ws);
      assert.equal(calls[5].env.CAREER_OPS_DATA_DIR, ws);
    } finally {
      rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    }
  });

  it('rejects paths outside the workspace and runtime via apply-scope boundaries', async () => {
    const base = mkdtempSync(join(tmpdir(), 'co-apply-scope-'));
    try {
      const ws = makeTempWorkspace(base);
      const env = {
        ...process.env,
        CAREER_OPS_CONFIG_DIR: join(base, 'cfg'),
        CAREER_OPS_RUNTIME_DIR: RUNTIME_ROOT,
      };
      const io = makeBufferIo();
      const code = await runCli(
        ['apply', 'prepare', '--workspace', ws, '--url', 'https://boards.greenhouse.io/acme/jobs/123', '--pdf', '../../etc/passwd', '--json'],
        { cwd: base, env, ...io },
      );
      assert.equal(code, 1);
      const parsed = JSON.parse(io.getStderr());
      assert.equal(parsed.ok, false);
      assert.match(parsed.error, /outside/i);
    } finally {
      rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    }
  });

  it('routes apply --agent openrouter to openrouter-runner.mjs apply', async () => {
    const base = mkdtempSync(join(tmpdir(), 'co-apply-or-'));
    try {
      const ws = makeTempWorkspace(base);
      const env = {
        ...process.env,
        CAREER_OPS_CONFIG_DIR: join(base, 'cfg'),
        CAREER_OPS_RUNTIME_DIR: RUNTIME_ROOT,
      };
      let captured = null;
      const io = makeBufferIo();
      const code = await runCli(
        ['apply', '42', '--workspace', ws, '--agent', 'openrouter', '--json'],
        {
          cwd: base,
          env,
          ...io,
          runApplyScript: async (opts) => {
            captured = opts;
            return { status: 0, stdout: 'Q1: Draft answer', stderr: '' };
          },
        },
      );
      assert.equal(code, 0, io.getStderr());
      assert.match(captured.scriptPath, /openrouter-runner\.mjs$/);
      assert.deepEqual(captured.args, ['apply', '42']);
      assert.equal(captured.env.CAREER_OPS_ROOT, ws);
      const parsed = JSON.parse(io.getStdout());
      assert.equal(parsed.ok, true);
      assert.equal(parsed.draftOnly, true);
      assert.equal(parsed.stopBeforeSubmit, true);
      assert.equal(parsed.requiresHumanReview, true);
    } finally {
      rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    }
  });

  it('enforces blacklist gate unless --force is passed', async () => {
    const base = mkdtempSync(join(tmpdir(), 'co-apply-blacklist-'));
    try {
      const ws = makeTempWorkspace(base);
      writeFileSync(
        join(ws, 'data', 'blacklist.md'),
        '| Company | Since | Reason | Scope |\n|---|---|---|---|\n| Acme | 2026-01-01 | Bad experience | company |\n',
      );
      const env = {
        ...process.env,
        CAREER_OPS_CONFIG_DIR: join(base, 'cfg'),
        CAREER_OPS_RUNTIME_DIR: RUNTIME_ROOT,
      };

      const ioBlocked = makeBufferIo();
      const blockedCode = await runCli(
        ['apply', '--workspace', ws, '--agent', 'codex', '--company', 'Acme', '--dry-run', '--json'],
        { cwd: base, env, ...ioBlocked },
      );
      assert.equal(blockedCode, 1);
      const blockedJson = JSON.parse(ioBlocked.getStderr());
      assert.equal(blockedJson.ok, false);
      assert.match(blockedJson.error, /blacklist/i);

      const ioForced = makeBufferIo();
      const forcedCode = await runCli(
        ['apply', '--workspace', ws, '--agent', 'codex', '--company', 'Acme', '--force', '--dry-run', '--json'],
        { cwd: base, env, ...ioForced },
      );
      assert.equal(forcedCode, 0, ioForced.getStderr());
      const forcedJson = JSON.parse(ioForced.getStdout());
      assert.equal(forcedJson.ok, true);
    } finally {
      rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    }
  });

  it('enforces agent permissions and ethical-use stop-before-submit rules in dry-run and execution', async () => {
    const base = mkdtempSync(join(tmpdir(), 'co-apply-ethics-'));
    try {
      const ws = makeTempWorkspace(base);
      const binDir = join(base, 'bin');
      mkdirSync(binDir, { recursive: true });
      writeFileSync(join(binDir, 'pi'), '#!/bin/sh\nexit 0\n', { mode: 0o755 });
      const env = {
        ...process.env,
        PATH: `${binDir}:${process.env.PATH || ''}`,
        CAREER_OPS_CONFIG_DIR: join(base, 'cfg'),
        CAREER_OPS_RUNTIME_DIR: RUNTIME_ROOT,
      };

      // Restricted agent (pi cannot run apply)
      const ioRestricted = makeBufferIo();
      const restrictedCode = await runCli(
        ['apply', '42', '--workspace', ws, '--agent', 'pi', '--dry-run', '--json'],
        { cwd: base, env, ...ioRestricted },
      );
      assert.equal(restrictedCode, 1);
      assert.match(ioRestricted.getStderr(), /cannot safely|restricted|permission/i);

      // Dry run with codex
      const ioDry = makeBufferIo();
      const dryCode = await runCli(
        ['apply', '42', '--workspace', ws, '--agent', 'codex', '--dry-run', '--json'],
        { cwd: base, env, ...ioDry },
      );
      assert.equal(dryCode, 0, ioDry.getStderr());
      const dryJson = JSON.parse(ioDry.getStdout());
      assert.equal(dryJson.ok, true);
      assert.equal(dryJson.dryRun, true);
      assert.equal(dryJson.draftOnly, true);
      assert.equal(dryJson.stopBeforeSubmit, true);
      assert.equal(dryJson.requiresHumanReview, true);
      assert.match(dryJson.prompt, /STOP before Submit, Send, or Apply/i);
      assert.match(dryJson.prompt, /apply-scope\.mjs/i);
      assert.match(dryJson.prompt, /connectOverCDP|DevToolsActivePort/i);
    } finally {
      rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    }
  });
});
