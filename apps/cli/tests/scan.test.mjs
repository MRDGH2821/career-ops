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

function makeTempEnv(base) {
  const home = join(base, 'home');
  const configDir = join(base, 'cli-config');
  mkdirSync(home, { recursive: true });
  return {
    env: {
      HOME: home,
      USERPROFILE: home,
      PATH: process.env.PATH || '',
      CAREER_OPS_CONFIG_DIR: configDir,
      CLAUDE_CONFIG_DIR: join(home, '.claude'),
      NO_COLOR: '1',
    },
    home,
    configDir,
  };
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

describe('career-ops scan', () => {
  it('fails with actionable error when no workspace is configured', async () => {
    const base = makeTempDir('co-scan-nows-');
    try {
      const { env } = makeTempEnv(base);
      const unrelated = join(base, 'unrelated');
      mkdirSync(unrelated, { recursive: true });

      const io = createIo();
      const code = await runCli(['scan', '--json'], { cwd: unrelated, env, ...io });
      assert.equal(code, 1);
      const parsed = JSON.parse(io.getErr());
      assert.equal(parsed.ok, false);
      assert.match(parsed.error, /No active workspace configured/i);
    } finally {
      rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    }
  });

  it('rejects unknown scan targets with exit code 1', async () => {
    const base = makeTempDir('co-scan-badtarget-');
    try {
      const { env } = makeTempEnv(base);
      const ws = join(base, 'ws');
      mkdirSync(join(ws, 'data'), { recursive: true });
      writeFileSync(join(ws, 'cv.md'), '# Candidate\n', 'utf8');
      writeFileSync(join(ws, 'portals.yml'), 'tracked_companies: []\n', 'utf8');

      const io = createIo();
      const code = await runCli(['scan', 'bogus', '--workspace', ws, '--json'], {
        cwd: base,
        env,
        ...io,
      });
      assert.equal(code, 1);
      const parsed = JSON.parse(io.getErr());
      assert.equal(parsed.ok, false);
      assert.match(parsed.error, /Unknown scan target/i);
    } finally {
      rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    }
  });

  it('runs default portals scan with anchored workspace env and wraps --json receipt', async () => {
    const base = makeTempDir('co-scan-portals-');
    try {
      const { env } = makeTempEnv(base);
      const ws = join(base, 'ws');
      const unrelated = join(base, 'unrelated');
      mkdirSync(join(ws, 'data'), { recursive: true });
      mkdirSync(unrelated, { recursive: true });
      writeFileSync(join(ws, 'cv.md'), '# Candidate\n', 'utf8');
      writeFileSync(join(ws, 'portals.yml'), 'tracked_companies: []\n', 'utf8');

      const calls = [];
      const io = createIo();
      const code = await runCli(
        ['scan', '--workspace', ws, '--dry-run', '--company', 'Acme', '--throttle', '8000', '--json'],
        {
          cwd: unrelated,
          env,
          ...io,
          runScan: async (invocation) => {
            calls.push(invocation);
            return {
              status: 0,
              stdout: JSON.stringify({
                version: 'careerops.scan.receipt@1',
                date: '2026-12-08',
                scanned: 1,
                skipped: 0,
                found: 2,
                filtered: 1,
                duplicates: 0,
                added: 1,
                added_urls: ['https://example.com/job/1'],
                errors: [],
                failed_boards: [],
                recovered_boards: [],
                unverified_zero: [],
                partial: [],
                dry_run: true,
              }) + '\n',
              stderr: 'Scanning Acme...\n',
            };
          },
        },
      );

      assert.equal(code, 0);
      assert.equal(calls.length, 1);
      assert.equal(calls[0].target, 'portals');
      assert.match(calls[0].scriptPath, /scan\.mjs$/);
      assert.deepEqual(calls[0].args, ['--dry-run', '--company', 'Acme', '--throttle', '8000', '--json']);
      assert.equal(calls[0].env.CAREER_OPS_ROOT, ws);
      assert.equal(calls[0].env.CAREER_OPS_DATA_DIR, ws);
      assert.equal(calls[0].env.CAREER_OPS_PORTALS, join(ws, 'portals.yml'));

      const parsed = JSON.parse(io.getOut());
      assert.equal(parsed.ok, true);
      assert.equal(parsed.target, 'portals');
      assert.equal(parsed.exitCode, 0);
      assert.equal(parsed.workspace.path, ws);
      assert.equal(parsed.receipt.version, 'careerops.scan.receipt@1');
      assert.equal(parsed.receipt.added, 1);
    } finally {
      rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    }
  });

  it('forwards readable output in non-json mode and preserves exit code 2 on scan failures', async () => {
    const base = makeTempDir('co-scan-readable-');
    try {
      const { env } = makeTempEnv(base);
      const ws = join(base, 'ws');
      mkdirSync(join(ws, 'data'), { recursive: true });
      writeFileSync(join(ws, 'cv.md'), '# Candidate\n', 'utf8');
      writeFileSync(join(ws, 'portals.yml'), 'tracked_companies: []\n', 'utf8');

      const io = createIo();
      const code = await runCli(['scan', 'full', '--workspace', ws, '--since', '7', '--dry-run'], {
        cwd: base,
        env,
        ...io,
        runScan: async (invocation) => {
          assert.equal(invocation.target, 'full');
          assert.match(invocation.scriptPath, /scan-ats-full\.mjs$/);
          assert.deepEqual(invocation.args, ['--since', '7', '--dry-run']);
          return {
            status: 2,
            stdout: 'Scanned 0 companies.\n',
            stderr: 'Error: every scan target failed.\n',
          };
        },
      });

      assert.equal(code, 2);
      assert.match(io.getOut(), /Scanned 0 companies/);
      assert.match(io.getErr(), /every scan target failed/);
    } finally {
      rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    }
  });

  it('routes sibling scan targets like hn without passing --json to the underlying script', async () => {
    const base = makeTempDir('co-scan-hn-');
    try {
      const { env } = makeTempEnv(base);
      const ws = join(base, 'ws');
      mkdirSync(join(ws, 'data'), { recursive: true });
      writeFileSync(join(ws, 'cv.md'), '# Candidate\n', 'utf8');
      writeFileSync(join(ws, 'portals.yml'), 'tracked_companies: []\n', 'utf8');

      const calls = [];
      const io = createIo();
      const code = await runCli(['scan', 'hn', '--workspace', ws, '--json'], {
        cwd: base,
        env,
        ...io,
        runScan: async (invocation) => {
          calls.push(invocation);
          return {
            status: 0,
            stdout: 'HN scan complete: 3 offers added.\n',
            stderr: '',
          };
        },
      });

      assert.equal(code, 0);
      assert.equal(calls.length, 1);
      assert.equal(calls[0].target, 'hn');
      assert.match(calls[0].scriptPath, /scan-hn\.mjs$/);
      assert.deepEqual(calls[0].args, []);

      const parsed = JSON.parse(io.getOut());
      assert.equal(parsed.ok, true);
      assert.equal(parsed.target, 'hn');
      assert.match(parsed.output, /3 offers added/);
    } finally {
      rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    }
  });
});
