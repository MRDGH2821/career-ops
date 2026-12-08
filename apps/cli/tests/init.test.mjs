import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runCli } from '../src/cli.mjs';
import { readCliConfig } from '../src/config.mjs';
import { checkOptionalDependencies } from '../src/deps.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const CLI_RUNTIME_DIR = resolve(__dirname, '..');

function makeTempEnv(base) {
  const home = join(base, 'home');
  const binDir = join(base, 'bin');
  const configDir = join(base, 'cli-config');
  mkdirSync(home, { recursive: true });
  mkdirSync(binDir, { recursive: true });
  return {
    env: {
      HOME: home,
      USERPROFILE: home,
      PATH: binDir,
      CAREER_OPS_CONFIG_DIR: configDir,
      CLAUDE_CONFIG_DIR: join(home, '.claude'),
      NO_COLOR: '1',
    },
    home,
    binDir,
    configDir,
  };
}

function createFakeBin(binDir, name) {
  const filename = process.platform === 'win32' ? `${name}.cmd` : name;
  const fullPath = join(binDir, filename);
  writeFileSync(fullPath, process.platform === 'win32' ? '@echo off\r\n' : '#!/bin/sh\nexit 0\n', 'utf8');
  if (process.platform !== 'win32') {
    chmodSync(fullPath, 0o755);
  }
  return fullPath;
}

function makeIo(promptAnswers = []) {
  let out = '';
  let err = '';
  const answers = [...promptAnswers];
  return {
    stdout: { write: (s) => { out += s; } },
    stderr: { write: (s) => { err += s; } },
    prompt: async () => (answers.length > 0 ? answers.shift() : ''),
    isTTY: true,
    getOut: () => out,
    getErr: () => err,
  };
}

describe('career-ops init (new workspace + agent setup)', () => {
  it('creates a new workspace with CV, job targets, tracker, and remembers agent outside workspace', async () => {
    const base = mkdtempSync(join(tmpdir(), 'co-init-nonint-'));
    try {
      const { env, binDir } = makeTempEnv(base);
      createFakeBin(binDir, 'claude');

      const sourceCv = join(base, 'my-cv.md');
      writeFileSync(sourceCv, '# Ada Lovelace\n\n## Experience\n\n### Analytical Engine\n**Lead Mathematician**\n', 'utf8');

      const wsDir = join(base, 'my-career-ws');
      const io = makeIo();
      const code = await runCli([
        'init',
        wsDir,
        '--yes',
        '--agent', 'claude',
        '--cv', sourceCv,
        '--name', 'Ada Lovelace',
        '--target-roles', 'Staff Backend Engineer, AI Architect',
        '--location', 'Remote, United States',
        '--currency', 'USD',
        '--target-range', '180k-220k',
        '--json',
      ], { cwd: base, env, ...io });

      assert.equal(code, 0, io.getErr());
      const payload = JSON.parse(io.getOut());
      assert.equal(payload.ok, true);
      assert.equal(payload.workspace.path, wsDir);
      assert.equal(payload.agent.id, 'claude');
      assert.ok(Array.isArray(payload.dependencies));

      // Verify user-layer files exist inside new workspace
      assert.equal(readFileSync(join(wsDir, 'cv.md'), 'utf8'), readFileSync(sourceCv, 'utf8'));
      const profile = readFileSync(join(wsDir, 'config', 'profile.yml'), 'utf8');
      assert.match(profile, /Ada Lovelace/);
      assert.match(profile, /Staff Backend Engineer/);
      assert.match(profile, /Remote, United States/);
      assert.doesNotMatch(profile, /api_key|apiKey|token|secret/i);

      const portals = readFileSync(join(wsDir, 'portals.yml'), 'utf8');
      assert.match(portals, /Staff Backend Engineer/);

      const tracker = readFileSync(join(wsDir, 'data', 'applications.md'), 'utf8');
      assert.match(tracker, /# Applications Tracker/);

      assert.ok(existsSync(join(wsDir, 'modes', '_profile.md')));
      assert.ok(existsSync(join(wsDir, 'reports')));

      // Runtime and config must stay outside the new user workspace
      assert.ok(!existsSync(join(wsDir, 'package.json')));
      assert.ok(!existsSync(join(wsDir, 'bin', 'career-ops.mjs')));
      assert.ok(!existsSync(join(wsDir, '.env')));

      const cfg = readCliConfig(env);
      assert.equal(cfg.defaultWorkspace?.path, wsDir);
      assert.equal(cfg.defaultAgent?.id, 'claude');
    } finally {
      rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    }
  });

  it('guides interactive workspace creation, agent selection, CV, targets, and dependency checks', async () => {
    const base = mkdtempSync(join(tmpdir(), 'co-init-int-'));
    try {
      const { env, binDir } = makeTempEnv(base);
      createFakeBin(binDir, 'codex');

      const wsDir = join(base, 'guided-ws');
      const io = makeIo([
        wsDir,            // workspace path
        'codex',          // agent choice
        '',               // CV path (empty -> starter template)
        'Grace Hopper',   // candidate name
        'Principal Engineer', // target roles
        'New York, USA',  // location
        'y',              // confirm creation
      ]);

      const code = await runCli(['init'], { cwd: base, env, ...io });
      assert.equal(code, 0, io.getErr());

      const out = io.getOut();
      assert.match(out, /codex/i);
      assert.match(out, /Optional dependencies/i);
      assert.ok(existsSync(join(wsDir, 'cv.md')));
      assert.match(readFileSync(join(wsDir, 'config', 'profile.yml'), 'utf8'), /Grace Hopper/);

      const cfg = readCliConfig(env);
      assert.equal(cfg.defaultWorkspace?.path, wsDir);
      assert.equal(cfg.defaultAgent?.id, 'codex');
    } finally {
      rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    }
  });

  it('refuses creating a workspace inside the CLI runtime or a Claude plugin install copy', async () => {
    const base = mkdtempSync(join(tmpdir(), 'co-init-refuse-'));
    try {
      const { env, home } = makeTempEnv(base);
      const pluginDir = join(home, '.claude', 'plugins', 'cache', 'org', 'career-ops', '1.0', 'ws');

      const pluginIo = makeIo();
      const pluginCode = await runCli(['init', pluginDir, '--yes', '--json'], { cwd: base, env, ...pluginIo });
      assert.equal(pluginCode, 1);
      assert.match(pluginIo.getErr(), /plugin/i);

      const runtimeTarget = join(CLI_RUNTIME_DIR, 'tmp-ws-test');
      const runtimeIo = makeIo();
      const runtimeCode = await runCli(['init', runtimeTarget, '--yes', '--json'], { cwd: base, env, ...runtimeIo });
      assert.equal(runtimeCode, 1);
      assert.match(runtimeIo.getErr(), /runtime/i);
    } finally {
      rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    }
  });

  it('reports optional dependencies cleanly without failing when optional tools are missing', () => {
    const base = mkdtempSync(join(tmpdir(), 'co-deps-'));
    try {
      const { env } = makeTempEnv(base);
      const deps = checkOptionalDependencies(env);
      assert.ok(deps.some((d) => d.id === 'node'));
      assert.ok(deps.some((d) => d.id === 'git' && d.required === false));
      assert.ok(deps.some((d) => d.id === 'playwright' && d.required === false));
    } finally {
      rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    }
  });

  it('exits non-zero on invalid interactive menu option', async () => {
    const base = mkdtempSync(join(tmpdir(), 'co-menu-invalid-'));
    try {
      const { env } = makeTempEnv(base);
      const io = makeIo(['9']);
      const code = await runCli([], { cwd: base, env, ...io });
      assert.equal(code, 1);
      assert.match(io.getErr(), /Invalid menu option/i);
    } finally {
      rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    }
  });
});
