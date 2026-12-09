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
  writeFileSync(join(ws, 'cv.md'), '# Candidate\n\nSenior Backend Engineer\n');
  writeFileSync(join(ws, 'config', 'profile.yml'), 'language:\n  output: en\ncandidate:\n  full_name: Jane Doe\n');
  writeFileSync(join(ws, 'data', 'applications.md'), '| # | Date | Company | Role | Score | Status | PDF | Report | Notes |\n|---|---|---|---|---|---|---|---|---|\n');
  writeFileSync(join(ws, 'portals.yml'), 'companies: []\n');
  writeFileSync(join(ws, 'reports', '042-acme-2026-12-01.md'), '# Evaluation: Acme — Staff Engineer\n\n**Company:** Acme\n**Role:** Staff Engineer\n**Score:** 4.6/5\n');
  return ws;
}

describe('career-ops email, proposal, outreach, and gambit', () => {
  it('email enforces draft-only gate and supports stuck/noshow variants', async () => {
    const base = mkdtempSync(join(tmpdir(), 'co-email-unit-'));
    try {
      const ws = makeTempWorkspace(base);
      const env = {
        ...process.env,
        CAREER_OPS_CONFIG_DIR: join(base, 'cfg'),
        CAREER_OPS_RUNTIME_DIR: RUNTIME_ROOT,
      };

      const io = makeBufferIo();
      const code = await runCli(
        ['email', 'stuck', '42', '--workspace', ws, '--agent', 'codex', '--dry-run', '--json'],
        { cwd: base, env, ...io },
      );
      assert.equal(code, 0, io.getStderr());
      const parsed = JSON.parse(io.getStdout());
      assert.equal(parsed.ok, true);
      assert.equal(parsed.mode, 'email');
      assert.equal(parsed.variant, 'stuck');
      assert.equal(parsed.draftOnly, true);
      assert.equal(parsed.neverSend, true);
      assert.equal(parsed.requiresHumanReview, true);
      assert.match(parsed.prompt, /Never submit\. Never send email/i);
      assert.match(parsed.prompt, /042-acme-2026-12-01\.md/);
    } finally {
      rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    }
  });

  it('proposal enforces draft-only gate and supports report range and JD input', async () => {
    const base = mkdtempSync(join(tmpdir(), 'co-proposal-unit-'));
    try {
      const ws = makeTempWorkspace(base);
      const env = {
        ...process.env,
        CAREER_OPS_CONFIG_DIR: join(base, 'cfg'),
        CAREER_OPS_RUNTIME_DIR: RUNTIME_ROOT,
      };

      const io = makeBufferIo();
      const code = await runCli(
        ['proposal', '42-44', '--workspace', ws, '--agent', 'codex', '--dry-run', '--json'],
        { cwd: base, env, ...io },
      );
      assert.equal(code, 0, io.getStderr());
      const parsed = JSON.parse(io.getStdout());
      assert.equal(parsed.ok, true);
      assert.equal(parsed.mode, 'proposal');
      assert.equal(parsed.draftOnly, true);
      assert.equal(parsed.neverSubmit, true);
      assert.equal(parsed.requiresHumanReview, true);
      assert.match(parsed.prompt, /Never submit\. Never click Apply, Send or Submit/i);
      assert.match(parsed.prompt, /42-44/);
    } finally {
      rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    }
  });

  it('outreach (and contacto alias) routes lookup, contacts, and linkedin subcommands and checks warm leads', async () => {
    const base = mkdtempSync(join(tmpdir(), 'co-outreach-unit-'));
    try {
      const ws = makeTempWorkspace(base);
      const env = {
        ...process.env,
        CAREER_OPS_CONFIG_DIR: join(base, 'cfg'),
        CAREER_OPS_RUNTIME_DIR: RUNTIME_ROOT,
      };

      const calls = [];
      const runOutreachScript = async (opts) => {
        calls.push(opts);
        if (opts.subcommand === 'lookup') {
          return {
            status: 0,
            stdout: JSON.stringify({ company: 'Acme', matches: [{ name: 'Jane Manager', title: 'VP Eng', type: 'interviewer', tracker: '012' }], total: 1 }),
            stderr: '',
          };
        }
        return { status: 0, stdout: JSON.stringify({ ok: true, subcommand: opts.subcommand }), stderr: '' };
      };

      // Subcommands
      for (const argv of [
        ['outreach', 'lookup', '--workspace', ws, '--company', 'Acme', '--json'],
        ['outreach', 'contacts', '--workspace', ws, '--summary', '--json'],
        ['outreach', 'linkedin', '--workspace', ws, '--company', 'Acme', '--include-weak', '--json'],
      ]) {
        const io = makeBufferIo();
        const code = await runCli(argv, { cwd: base, env, ...io, runOutreachScript });
        assert.equal(code, 0, `${argv.join(' ')} stderr: ${io.getStderr()}`);
        const parsed = JSON.parse(io.getStdout());
        assert.equal(parsed.ok, true);
      }

      assert.match(calls[0].scriptPath, /contact-lookup\.mjs$/);
      assert.match(calls[1].scriptPath, /contacts\.mjs$/);
      assert.match(calls[2].scriptPath, /linkedin-join\.mjs$/);

      // Default outreach via contacto alias checks warm leads first and supports --greeting
      const ioDry = makeBufferIo();
      const dryCode = await runCli(
        ['contacto', 'Acme', '--workspace', ws, '--agent', 'codex', '--greeting', '--dry-run', '--json'],
        { cwd: base, env, ...ioDry, runOutreachScript },
      );
      assert.equal(dryCode, 0, ioDry.getStderr());
      const dryJson = JSON.parse(ioDry.getStdout());
      assert.equal(dryJson.ok, true);
      assert.equal(dryJson.mode, 'contacto');
      assert.equal(dryJson.variant, 'greeting');
      assert.equal(dryJson.warmLeads.total, 1);
      assert.match(dryJson.prompt, /Jane Manager/);
    } finally {
      rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    }
  });

  it('gambit preserves interactive thesis checkpoint and Evaluated -> Speculative confirm-sent rule', async () => {
    const base = mkdtempSync(join(tmpdir(), 'co-gambit-unit-'));
    try {
      const ws = makeTempWorkspace(base);
      const env = {
        ...process.env,
        CAREER_OPS_CONFIG_DIR: join(base, 'cfg'),
        CAREER_OPS_RUNTIME_DIR: RUNTIME_ROOT,
      };

      // 1. Default gambit enforces Step 3 thesis checkpoint
      const ioDry = makeBufferIo();
      const dryCode = await runCli(
        ['gambit', 'Acme', '--workspace', ws, '--agent', 'codex', '--dry-run', '--json'],
        { cwd: base, env, ...ioDry },
      );
      assert.equal(dryCode, 0, ioDry.getStderr());
      const dryJson = JSON.parse(ioDry.getStdout());
      assert.equal(dryJson.ok, true);
      assert.equal(dryJson.mode, 'gambit');
      assert.equal(dryJson.thesisCheckpoint, true);
      assert.equal(dryJson.initialTrackerStatus, 'Evaluated');
      assert.match(dryJson.prompt, /Step 3.*CHECKPOINT/i);
      assert.match(dryJson.prompt, /Evaluated.*never.*Speculative/i);

      // 2. confirm-sent enforces --report and Evaluated -> Speculative without --force
      const ioMissing = makeBufferIo();
      const missingCode = await runCli(
        ['gambit', 'confirm-sent', '--workspace', ws, '--json'],
        { cwd: base, env, ...ioMissing },
      );
      assert.equal(missingCode, 1);

      let capturedSetStatus = null;
      const ioSent = makeBufferIo();
      const sentCode = await runCli(
        ['gambit', 'confirm-sent', '--workspace', ws, '--report', '42', '--json'],
        {
          cwd: base,
          env,
          ...ioSent,
          runOutreachScript: async (opts) => {
            capturedSetStatus = opts;
            return { status: 0, stdout: JSON.stringify({ ok: true, status: 'Speculative' }), stderr: '' };
          },
        },
      );
      assert.equal(sentCode, 0, ioSent.getStderr());
      assert.match(capturedSetStatus.scriptPath, /set-status\.mjs$/);
      assert.deepEqual(capturedSetStatus.args, ['--report', '42', 'Speculative', '--expect-status', 'Evaluated', '--json']);
      assert.ok(!capturedSetStatus.args.includes('--force'));
    } finally {
      rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    }
  });
});
