import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runCli } from '../src/cli.mjs';

function makeTempDir(prefix) {
  return realpathSync(mkdtempSync(join(tmpdir(), prefix)));
}

function makeCaptureStream() {
  let buf = '';
  return {
    stream: {
      write(chunk) {
        buf += String(chunk);
      },
    },
    read() {
      return buf;
    },
  };
}

function makeEnv(base, extra = {}) {
  const home = join(base, 'home');
  const configDir = join(base, 'cli-config');
  mkdirSync(home, { recursive: true });
  return {
    PATH: process.env.PATH || '',
    HOME: home,
    USERPROFILE: home,
    CAREER_OPS_CONFIG_DIR: configDir,
    CLAUDE_CONFIG_DIR: join(home, '.claude'),
    ...extra,
  };
}

function createWorkspace(base, name = 'ws') {
  const ws = join(base, name);
  mkdirSync(join(ws, 'data'), { recursive: true });
  mkdirSync(join(ws, 'config'), { recursive: true });
  writeFileSync(join(ws, 'cv.md'), '# Candidate\n', 'utf8');
  writeFileSync(join(ws, 'portals.yml'), 'tracked_companies: []\n', 'utf8');
  writeFileSync(join(ws, 'config', 'profile.yml'), 'candidate:\n  name: Test\n', 'utf8');
  writeFileSync(
    join(ws, 'data', 'applications.md'),
    '| # | Date | Company | Role | Score | Status | PDF | Report | Notes |\n|---|------|---------|------|-------|--------|-----|--------|-------|\n',
    'utf8',
  );
  return ws;
}

function createStubRuntime(base, { withWebDeps = false, withDashboardBin = false } = {}) {
  const runtime = join(base, 'runtime');
  mkdirSync(join(runtime, 'scripts'), { recursive: true });
  mkdirSync(join(runtime, 'web'), { recursive: true });
  mkdirSync(join(runtime, 'dashboard'), { recursive: true });
  writeFileSync(join(runtime, 'path-resolver.mjs'), 'export function getCareerOpsRoot() { return process.cwd(); }\n', 'utf8');
  writeFileSync(join(runtime, 'scripts', 'ui-server.mjs'), 'console.log("stub ui-server");\n', 'utf8');
  writeFileSync(join(runtime, 'web', 'package.json'), JSON.stringify({ name: '@career-ops/web', version: '0.19.0' }), 'utf8');
  writeFileSync(join(runtime, 'dashboard', 'go.mod'), 'module github.com/santifer/career-ops/dashboard\n\ngo 1.26.0\n', 'utf8');
  if (withWebDeps) {
    mkdirSync(join(runtime, 'web', 'node_modules', 'next'), { recursive: true });
    writeFileSync(join(runtime, 'web', 'node_modules', 'next', 'package.json'), '{"name":"next","version":"16.4.6"}\n', 'utf8');
  }
  if (withDashboardBin) {
    const binName = process.platform === 'win32' ? 'career-dashboard.exe' : 'career-dashboard';
    writeFileSync(join(runtime, 'dashboard', binName), '#!/bin/sh\nexit 0\n', 'utf8');
  }
  return runtime;
}

describe('career-ops ui and dashboard', () => {
  test('fails with actionable error when no workspace is configured', async () => {
    const base = makeTempDir('co-ui-nows-');
    try {
      const env = makeEnv(base);
      for (const cmd of ['ui', 'dashboard']) {
        const out = makeCaptureStream();
        const err = makeCaptureStream();
        const code = await runCli([cmd, '--json'], {
          cwd: base,
          env,
          stdout: out.stream,
          stderr: err.stream,
        });
        assert.equal(code, 1);
        const payload = JSON.parse(err.read());
        assert.equal(payload.ok, false);
        assert.match(payload.error, /No active workspace configured/);
      }
    } finally {
      rmSync(base, { recursive: true, force: true });
    }
  });

  test('ui offers install when web deps are missing, installs on confirm, and reuses on later runs', async () => {
    const base = makeTempDir('co-ui-install-');
    try {
      const ws = createWorkspace(base);
      const runtime = createStubRuntime(base, { withWebDeps: false });
      const env = makeEnv(base, { CAREER_OPS_RUNTIME_DIR: runtime });

      // 1. Scripted mode without --install/--yes fails with actionable hint
      const err1 = makeCaptureStream();
      const code1 = await runCli(['ui', '-w', ws, '--json'], {
        cwd: base,
        env,
        stdout: makeCaptureStream().stream,
        stderr: err1.stream,
      });
      assert.equal(code1, 1);
      assert.match(JSON.parse(err1.read()).error, /--install/);

      // 2. Interactive mode where user declines cancels cleanly
      const err2 = makeCaptureStream();
      const code2 = await runCli(['ui', '-w', ws], {
        cwd: base,
        env,
        stdout: makeCaptureStream().stream,
        stderr: err2.stream,
        prompt: async () => 'n',
      });
      assert.equal(code2, 1);
      assert.match(err2.read(), /cancelled/i);

      // 3. Interactive mode where user confirms installs and launches with anchored env
      let installCount = 0;
      let launched = null;
      const out3 = makeCaptureStream();
      const code3 = await runCli(['ui', '-w', ws, '--port', '4123', '--host', '127.0.0.1', '--no-open', '--json'], {
        cwd: base,
        env,
        stdout: out3.stream,
        stderr: makeCaptureStream().stream,
        prompt: async () => 'y',
        installApp: async ({ webDir }) => {
          installCount += 1;
          mkdirSync(join(webDir, 'node_modules', 'next'), { recursive: true });
          writeFileSync(join(webDir, 'node_modules', 'next', 'package.json'), '{"name":"next","version":"16.4.6"}\n', 'utf8');
          return { webDir };
        },
        launchApp: async (opts) => {
          launched = opts;
          return { status: 0, stderr: '' };
        },
      });
      assert.equal(code3, 0);
      assert.equal(installCount, 1);
      const receipt3 = JSON.parse(out3.read());
      assert.equal(receipt3.ok, true);
      assert.equal(receipt3.installed, true);
      assert.equal(receipt3.reused, false);
      assert.equal(receipt3.codeRoot, runtime);
      assert.equal(receipt3.workspace.path, ws);
      assert.equal(launched.env.CAREER_OPS_CODE_ROOT, runtime);
      assert.equal(launched.env.CAREER_OPS_ROOT, ws);
      assert.equal(launched.env.CAREER_OPS_TRACKER, join(ws, 'data', 'applications.md'));
      assert.ok(launched.args.includes('--port=4123'));
      assert.ok(launched.args.includes('--host=127.0.0.1'));
      assert.ok(launched.args.includes('--no-open'));

      // 4. Subsequent run reuses installed web files without calling installApp
      const out4 = makeCaptureStream();
      const code4 = await runCli(['web', '-w', ws, '--json'], {
        cwd: base,
        env,
        stdout: out4.stream,
        stderr: makeCaptureStream().stream,
        installApp: async () => {
          installCount += 1;
          return {};
        },
        launchApp: async () => ({ status: 0, stderr: '' }),
      });
      assert.equal(code4, 0);
      assert.equal(installCount, 1);
      const receipt4 = JSON.parse(out4.read());
      assert.equal(receipt4.installed, false);
      assert.equal(receipt4.reused, true);
    } finally {
      rmSync(base, { recursive: true, force: true });
    }
  });

  test('dashboard installs to per-user cache when missing and reuses cached binary on later runs', async () => {
    const base = makeTempDir('co-dash-install-');
    try {
      const ws = createWorkspace(base);
      const runtime = createStubRuntime(base, { withDashboardBin: false });
      const env = makeEnv(base, { CAREER_OPS_RUNTIME_DIR: runtime });

      // 1. Scripted mode without --install/--yes fails with hint
      const err1 = makeCaptureStream();
      const code1 = await runCli(['dashboard', '-w', ws, '--json'], {
        cwd: base,
        env,
        stdout: makeCaptureStream().stream,
        stderr: err1.stream,
      });
      assert.equal(code1, 1);
      assert.match(JSON.parse(err1.read()).error, /--install/);

      // 2. --install builds/installs into per-user apps cache and launches with core + workspace
      let installCount = 0;
      let launched = null;
      const out2 = makeCaptureStream();
      const code2 = await runCli(['dashboard', '-w', ws, '--lang', 'en', '--install', '--json'], {
        cwd: base,
        env,
        stdout: out2.stream,
        stderr: makeCaptureStream().stream,
        installApp: async ({ binaryPath }) => {
          installCount += 1;
          mkdirSync(join(binaryPath, '..'), { recursive: true });
          writeFileSync(binaryPath, '#!/bin/sh\nexit 0\n', 'utf8');
          return { binaryPath };
        },
        launchApp: async (opts) => {
          launched = opts;
          return { status: 0, stderr: '' };
        },
      });
      assert.equal(code2, 0);
      assert.equal(installCount, 1);
      const receipt2 = JSON.parse(out2.read());
      assert.equal(receipt2.ok, true);
      assert.equal(receipt2.app, 'dashboard');
      assert.equal(receipt2.installed, true);
      assert.equal(receipt2.reused, false);
      assert.equal(receipt2.codeRoot, runtime);
      assert.equal(launched.env.CAREER_OPS_CODE_ROOT, runtime);
      assert.equal(launched.env.CAREER_OPS_RUNTIME_DIR, runtime);
      assert.equal(launched.env.CAREER_OPS_ROOT, ws);
      assert.deepEqual(launched.args, ['--path', ws, '--lang', 'en']);

      // 3. Subsequent run (via tui alias) reuses cached binary
      const out3 = makeCaptureStream();
      const code3 = await runCli(['tui', '-w', ws, '--json'], {
        cwd: base,
        env,
        stdout: out3.stream,
        stderr: makeCaptureStream().stream,
        installApp: async () => {
          installCount += 1;
          return {};
        },
        launchApp: async () => ({ status: 0, stderr: '' }),
      });
      assert.equal(code3, 0);
      assert.equal(installCount, 1);
      const receipt3 = JSON.parse(out3.read());
      assert.equal(receipt3.installed, false);
      assert.equal(receipt3.reused, true);
    } finally {
      rmSync(base, { recursive: true, force: true });
    }
  });

  test('ui rejects invalid --port and supports --help for ui and dashboard', async () => {
    const base = makeTempDir('co-ui-help-');
    try {
      const env = makeEnv(base);
      const helpUi = makeCaptureStream();
      assert.equal(await runCli(['ui', '--help'], { cwd: base, env, stdout: helpUi.stream, stderr: makeCaptureStream().stream }), 0);
      assert.match(helpUi.read(), /career-ops ui/);

      const helpDash = makeCaptureStream();
      assert.equal(await runCli(['dashboard', '--help'], { cwd: base, env, stdout: helpDash.stream, stderr: makeCaptureStream().stream }), 0);
      assert.match(helpDash.read(), /career-ops dashboard/);

      const errPort = makeCaptureStream();
      assert.equal(await runCli(['ui', '--port', '99999', '--json'], { cwd: base, env, stdout: makeCaptureStream().stream, stderr: errPort.stream }), 1);
      assert.match(JSON.parse(errPort.read()).error, /Invalid --port/);
    } finally {
      rmSync(base, { recursive: true, force: true });
    }
  });
});
