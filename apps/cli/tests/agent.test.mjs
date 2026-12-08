import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runCli } from '../src/cli.mjs';
import { readCliConfig, writeCliConfig } from '../src/config.mjs';
import { checkAgentPermissions, detectAgents, resolveActiveAgent, SUPPORTED_AGENTS } from '../src/agent.mjs';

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

describe('agent detection, selection, override, and permissions', () => {
  it('detects installed agents on PATH without storing credentials', () => {
    const base = mkdtempSync(join(tmpdir(), 'co-agent-detect-'));
    try {
      const { env, binDir } = makeTempEnv(base);
      const claudePath = createFakeBin(binDir, 'claude');
      const kimiPath = createFakeBin(binDir, 'kimi');

      const detected = detectAgents(env);
      assert.equal(detected.length, SUPPORTED_AGENTS.length);

      const claude = detected.find((a) => a.id === 'claude');
      const kimi = detected.find((a) => a.id === 'kimi');
      const codex = detected.find((a) => a.id === 'codex');

      assert.equal(claude.installed, true);
      assert.equal(claude.path, claudePath);
      assert.equal(kimi.installed, true);
      assert.equal(kimi.path, kimiPath);
      assert.equal(codex.installed, false);
      assert.equal(codex.path, null);
    } finally {
      rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    }
  });

  it('remembers chosen agent in per-user config and allows per-run --agent override without mutating config', async () => {
    const base = mkdtempSync(join(tmpdir(), 'co-agent-remember-'));
    try {
      const { env, binDir } = makeTempEnv(base);
      createFakeBin(binDir, 'claude');
      createFakeBin(binDir, 'codex');

      const selectIo = makeIo();
      const selectCode = await runCli(['agent', 'claude', '--yes', '--json'], { cwd: base, env, ...selectIo });
      assert.equal(selectCode, 0, selectIo.getErr());

      const cfg = readCliConfig(env);
      assert.equal(cfg.defaultAgent?.id, 'claude');
      assert.equal(cfg.defaultAgent?.apiKey, undefined);
      assert.equal(cfg.defaultAgent?.token, undefined);

      // Verify status reports remembered agent
      const statusIo = makeIo();
      const statusCode = await runCli(['status', '--json'], { cwd: base, env, ...statusIo });
      assert.equal(statusCode, 0);
      const statusPayload = JSON.parse(statusIo.getOut());
      assert.equal(statusPayload.agent.id, 'claude');
      assert.equal(statusPayload.agent.source, 'remembered');
      assert.equal(statusPayload.agent.remembered, true);

      // Per-run --agent override does not mutate remembered default
      const overrideIo = makeIo();
      const overrideCode = await runCli(['status', '--agent', 'codex', '--json'], { cwd: base, env, ...overrideIo });
      assert.equal(overrideCode, 0);
      const overridePayload = JSON.parse(overrideIo.getOut());
      assert.equal(overridePayload.agent.id, 'codex');
      assert.equal(overridePayload.agent.source, 'override');
      assert.equal(overridePayload.agent.remembered, false);

      assert.equal(readCliConfig(env).defaultAgent?.id, 'claude');
    } finally {
      rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    }
  });

  it('explains missing agent binary and suggests alternatives', async () => {
    const base = mkdtempSync(join(tmpdir(), 'co-agent-missing-'));
    try {
      const { env, binDir } = makeTempEnv(base);
      createFakeBin(binDir, 'claude');

      const check = checkAgentPermissions('codex', 'evaluate', env);
      assert.equal(check.sufficient, false);
      assert.equal(check.reason, 'missing');
      assert.match(check.message, /not installed|not found/i);
      assert.ok(check.alternatives.some((a) => a.id === 'claude'));

      const io = makeIo();
      const code = await runCli(['agent', 'check', 'evaluate', '--agent', 'codex', '--json'], { cwd: base, env, ...io });
      assert.equal(code, 1);
      const payload = JSON.parse(io.getOut());
      assert.equal(payload.ok, false);
      assert.equal(payload.reason, 'missing');
    } finally {
      rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    }
  });

  it('explains insufficient agent permissions for restricted workflows like pdf/write', async () => {
    const base = mkdtempSync(join(tmpdir(), 'co-agent-perms-'));
    try {
      const { env, binDir } = makeTempEnv(base);
      createFakeBin(binDir, 'kimi');
      createFakeBin(binDir, 'claude');

      const check = checkAgentPermissions('kimi', 'pdf', env);
      assert.equal(check.sufficient, false);
      assert.equal(check.reason, 'insufficient_permissions');
      assert.match(check.message, /permission|restrict|pdf/i);
      assert.ok(check.alternatives.some((a) => a.id === 'claude'));

      const io = makeIo();
      const code = await runCli(['agent', 'check', 'pdf', '--agent', 'kimi', '--json'], { cwd: base, env, ...io });
      assert.equal(code, 1);
      const payload = JSON.parse(io.getOut());
      assert.equal(payload.sufficient, false);
      assert.equal(payload.reason, 'insufficient_permissions');
    } finally {
      rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    }
  });

  it('preserves defaultAgent when writeCliConfig updates defaultWorkspace and vice versa', () => {
    const base = mkdtempSync(join(tmpdir(), 'co-cfg-merge-'));
    try {
      const { env, configDir } = makeTempEnv(base);
      writeCliConfig({ defaultAgent: { id: 'claude', configuredAt: '2026-12-08T00:00:00.000Z' } }, env);
      writeCliConfig({
        defaultWorkspace: {
          path: join(base, 'ws'),
          source: 'cli-init',
          resolutionBase: join(base, 'ws'),
          configuredAt: '2026-12-08T00:01:00.000Z',
        },
      }, env);

      const cfg = readCliConfig(env);
      assert.equal(cfg.defaultAgent?.id, 'claude');
      assert.equal(cfg.defaultWorkspace?.path, join(base, 'ws'));

      const raw = readFileSync(join(configDir, 'config.json'), 'utf8');
      assert.doesNotMatch(raw, /apiKey|secret|password|token/i);
      assert.equal(resolveActiveAgent(env).agentId, 'claude');
    } finally {
      rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    }
  });
});
