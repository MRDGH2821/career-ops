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

describe('career-ops tracker', () => {
  it('fails with actionable error when no workspace is configured', async () => {
    const base = makeTempDir('co-tracker-nows-');
    try {
      const { env } = makeTempEnv(base);
      const unrelated = join(base, 'unrelated');
      mkdirSync(unrelated, { recursive: true });

      const io = createIo();
      const code = await runCli(['tracker', '--json'], { cwd: unrelated, env, ...io });
      assert.equal(code, 1);
      const parsed = JSON.parse(io.getErr());
      assert.equal(parsed.ok, false);
      assert.match(parsed.error, /No active workspace configured/i);
    } finally {
      rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    }
  });

  it('rejects unknown tracker actions with exit code 1', async () => {
    const base = makeTempDir('co-tracker-badaction-');
    try {
      const { env } = makeTempEnv(base);
      const ws = join(base, 'ws');
      mkdirSync(join(ws, 'data'), { recursive: true });
      writeFileSync(join(ws, 'cv.md'), '# Candidate\n', 'utf8');
      writeFileSync(join(ws, 'data', 'applications.md'), '# Tracker\n', 'utf8');

      const io = createIo();
      const code = await runCli(['tracker', 'bogus', '--workspace', ws, '--json'], {
        cwd: base,
        env,
        ...io,
      });
      assert.equal(code, 1);
      const parsed = JSON.parse(io.getErr());
      assert.equal(parsed.ok, false);
      assert.match(parsed.error, /Unknown tracker action/i);
    } finally {
      rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    }
  });

  it('runs tracker query with anchored workspace env and wraps --json array receipt', async () => {
    const base = makeTempDir('co-tracker-query-');
    try {
      const { env } = makeTempEnv(base);
      const ws = join(base, 'ws');
      const unrelated = join(base, 'unrelated');
      mkdirSync(join(ws, 'data'), { recursive: true });
      mkdirSync(unrelated, { recursive: true });
      writeFileSync(join(ws, 'cv.md'), '# Candidate\n', 'utf8');
      writeFileSync(join(ws, 'data', 'applications.md'), '# Tracker\n', 'utf8');

      const calls = [];
      const io = createIo();
      const code = await runCli(
        ['tracker', 'list', '--workspace', ws, '--status', 'Applied', '--min-score', '4', '--limit', '10', '--json'],
        {
          cwd: unrelated,
          env,
          ...io,
          runTrackerScript: async (invocation) => {
            calls.push(invocation);
            return {
              status: 0,
              stdout: JSON.stringify([
                { id: 1, company: 'Acme', role: 'Staff Engineer', score: '4.5/5', status: 'Applied' },
              ]),
              stderr: '',
            };
          },
        },
      );

      assert.equal(code, 0);
      assert.equal(calls.length, 1);
      assert.equal(calls[0].action, 'query');
      assert.match(calls[0].scriptPath, /tracker\.mjs$/);
      assert.equal(calls[0].cwd, ws);
      assert.equal(calls[0].env.CAREER_OPS_DATA_DIR, ws);
      assert.equal(calls[0].env.CAREER_OPS_ROOT, ws);
      assert.equal(calls[0].env.CAREER_OPS_TRACKER, join(ws, 'data', 'applications.md'));
      assert.deepEqual(calls[0].args, ['query', '--status', 'Applied', '--min-score', '4', '--limit', '10', '--json']);

      const parsed = JSON.parse(io.getOut());
      assert.equal(parsed.ok, true);
      assert.equal(parsed.action, 'query');
      assert.equal(parsed.count, 1);
      assert.equal(parsed.workspace.path, ws);
      assert.equal(parsed.resolved.tracker, join(ws, 'data', 'applications.md'));
      assert.equal(parsed.data[0].company, 'Acme');
    } finally {
      rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    }
  });

  it('routes tracker set-status with positional args and preserves exit codes on failure', async () => {
    const base = makeTempDir('co-tracker-setstatus-');
    try {
      const { env } = makeTempEnv(base);
      const ws = join(base, 'ws');
      mkdirSync(join(ws, 'data'), { recursive: true });
      writeFileSync(join(ws, 'cv.md'), '# Candidate\n', 'utf8');
      writeFileSync(join(ws, 'data', 'applications.md'), '# Tracker\n', 'utf8');

      const calls = [];
      const io = createIo();
      const code = await runCli(
        [
          'tracker',
          'set-status',
          '1',
          'Applied',
          '--workspace',
          ws,
          '--note',
          'submitted form',
          '--expect-status',
          'Evaluated',
          '--json',
        ],
        {
          cwd: base,
          env,
          ...io,
          runTrackerScript: async (invocation) => {
            calls.push(invocation);
            return {
              status: 4,
              stdout: JSON.stringify({ ok: false, error: 'Tracker lock timeout' }),
              stderr: '',
            };
          },
        },
      );

      assert.equal(code, 4);
      assert.equal(calls.length, 1);
      assert.equal(calls[0].action, 'set-status');
      assert.match(calls[0].scriptPath, /set-status\.mjs$/);
      assert.deepEqual(calls[0].args, [
        '1',
        'Applied',
        '--note',
        'submitted form',
        '--expect-status',
        'Evaluated',
        '--json',
      ]);

      const parsed = JSON.parse(io.getErr());
      assert.equal(parsed.ok, false);
      assert.equal(parsed.action, 'set-status');
      assert.equal(parsed.exitCode, 4);
      assert.match(parsed.error, /Tracker lock timeout/i);
    } finally {
      rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    }
  });

  it('forwards readable output in non-json mode and wraps non-native-json actions in --json mode', async () => {
    const base = makeTempDir('co-tracker-other-');
    try {
      const { env } = makeTempEnv(base);
      const ws = join(base, 'ws');
      mkdirSync(ws, { recursive: true });
      writeFileSync(join(ws, 'cv.md'), '# Candidate\n', 'utf8');
      writeFileSync(join(ws, 'applications.md'), '# Legacy Flat Tracker\n', 'utf8');

      const io1 = createIo();
      const code1 = await runCli(['tracker', 'normalize', '--workspace', ws, '--dry-run'], {
        cwd: base,
        env,
        ...io1,
        runTrackerScript: async (invocation) => {
          assert.match(invocation.scriptPath, /normalize-statuses\.mjs$/);
          assert.equal(invocation.env.CAREER_OPS_TRACKER, join(ws, 'applications.md'));
          assert.deepEqual(invocation.args, ['--dry-run']);
          return { status: 0, stdout: 'Normalized 2 row(s) (dry-run)\n', stderr: '' };
        },
      });
      assert.equal(code1, 0);
      assert.match(io1.getOut(), /Normalized 2 row\(s\)/);

      const io2 = createIo();
      const code2 = await runCli(['tracker', 'history', '1', '--workspace', ws, '--json'], {
        cwd: base,
        env,
        ...io2,
        runTrackerScript: async (invocation) => {
          assert.match(invocation.scriptPath, /tracker\.mjs$/);
          assert.deepEqual(invocation.args, ['history', '1']);
          return { status: 0, stdout: '#1 Acme — Staff Engineer\n  2026-12-08  Applied\n', stderr: '' };
        },
      });
      assert.equal(code2, 0);
      const parsed = JSON.parse(io2.getOut());
      assert.equal(parsed.ok, true);
      assert.equal(parsed.action, 'history');
      assert.match(parsed.output, /#1 Acme/);
    } finally {
      rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    }
  });

  it('returns a readable error message when tracker find --json has no matches', async () => {
    const base = makeTempDir('co-tracker-find-empty-');
    try {
      const { env } = makeTempEnv(base);
      const ws = join(base, 'ws');
      mkdirSync(join(ws, 'data'), { recursive: true });
      writeFileSync(join(ws, 'cv.md'), '# Candidate\n', 'utf8');
      writeFileSync(join(ws, 'data', 'applications.md'), '# Tracker\n', 'utf8');

      const io = createIo();
      const code = await runCli(['tracker', 'find', 'Nobody', '--workspace', ws, '--json'], {
        cwd: base,
        env,
        ...io,
        runTrackerScript: async () => ({ status: 1, stdout: '[]\n', stderr: '' }),
      });
      assert.equal(code, 1);
      const parsed = JSON.parse(io.getErr());
      assert.equal(parsed.ok, false);
      assert.equal(parsed.action, 'find');
      assert.equal(parsed.error, 'No matching applications found.');
      assert.deepEqual(parsed.data, []);
    } finally {
      rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    }
  });
});
