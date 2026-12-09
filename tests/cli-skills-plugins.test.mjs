import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, '..');
const BIN_PATH = join(ROOT, 'apps', 'cli', 'bin', 'career-ops.mjs');

function runBin(args, { cwd, env }) {
  return spawnSync(process.execPath, [BIN_PATH, ...args], {
    cwd,
    env,
    encoding: 'utf8',
    timeout: 30_000,
  });
}

function makeWorkspace(base, name = 'workspace') {
  const ws = join(base, name);
  mkdirSync(join(ws, 'config'), { recursive: true });
  mkdirSync(join(ws, 'data'), { recursive: true });
  writeFileSync(join(ws, 'cv.md'), '# Candidate\n');
  writeFileSync(join(ws, 'config', 'profile.yml'), 'language:\n  output: en\n  modes_dir: modes/de\n');
  writeFileSync(join(ws, 'data', 'applications.md'), '| # | Date | Company | Role | Score | Status | PDF | Report | Notes |\n|---|---|---|---|---|---|---|---|---|\n');
  writeFileSync(join(ws, 'data', 'pipeline.md'), '# Pipeline\n');
  writeFileSync(join(ws, 'portals.yml'), 'companies: []\n');
  return ws;
}

test('e2e: exercises a supported skill with selected workspace and installed runtime', () => {
  const base = mkdtempSync(join(tmpdir(), 'co-e2e-skill-'));
  try {
    const ws = makeWorkspace(base);
    const unrelatedCwd = join(base, 'unrelated');
    const binDir = join(base, 'bin');
    mkdirSync(unrelatedCwd, { recursive: true });
    mkdirSync(binDir, { recursive: true });

    // Fake codex binary that records cwd and anchored env vars and writes --output-last-message
    const probeFile = join(base, 'codex-probe.json');
    const fakeCodex = join(binDir, 'codex');
    writeFileSync(
      fakeCodex,
      [
        '#!/usr/bin/env node',
        'const fs = require("fs");',
        'const args = process.argv.slice(2);',
        'const outIdx = args.indexOf("--output-last-message");',
        'if (outIdx !== -1 && args[outIdx + 1]) {',
        '  fs.writeFileSync(args[outIdx + 1], "Skill executed cleanly");',
        '}',
        `fs.writeFileSync(${JSON.stringify(probeFile)}, JSON.stringify({`,
        '  cwd: process.cwd(),',
        '  root: process.env.CAREER_OPS_ROOT,',
        '  dataDir: process.env.CAREER_OPS_DATA_DIR,',
        '  runtimeDir: process.env.CAREER_OPS_RUNTIME_DIR,',
        '}));',
      ].join('\n'),
      { mode: 0o755 },
    );

    const env = {
      ...process.env,
      PATH: `${binDir}:${process.env.PATH || ''}`,
      CAREER_OPS_CONFIG_DIR: join(base, 'cli-cfg'),
      CAREER_OPS_RUNTIME_DIR: ROOT,
      NO_COLOR: '1',
    };
    delete env.CAREER_OPS_ROOT;
    delete env.CAREER_OPS_DATA_DIR;

    // Remember workspace and agent
    const openRes = runBin(['open', ws, '--yes', '--no-backup', '--json'], { cwd: unrelatedCwd, env });
    assert.equal(openRes.status, 0, openRes.stderr);
    const agentRes = runBin(['agent', 'codex', '--yes', '--json'], { cwd: unrelatedCwd, env });
    assert.equal(agentRes.status, 0, agentRes.stderr);

    // 1. skill list from unrelated cwd
    const listRes = runBin(['skill', 'list', '--json'], { cwd: unrelatedCwd, env });
    assert.equal(listRes.status, 0, listRes.stderr);
    const listJson = JSON.parse(listRes.stdout);
    assert.equal(listJson.ok, true);
    assert.equal(listJson.runtimeRoot, join(ROOT, 'packages', 'core'));
    assert.equal(listJson.workspace.path, ws);
    assert.equal(listJson.agent.agentId, 'codex');

    // 2. skill run --dry-run
    const dryRes = runBin(['skill', 'run', 'deep', 'Acme', '--dry-run', '--json'], { cwd: unrelatedCwd, env });
    assert.equal(dryRes.status, 0, dryRes.stderr);
    const dryJson = JSON.parse(dryRes.stdout);
    assert.equal(dryJson.ok, true);
    assert.equal(dryJson.dryRun, true);
    assert.equal(dryJson.mode, 'deep');
    assert.equal(dryJson.modeFile, join(ROOT, 'packages', 'skills', 'modes', 'deep.md'));
    assert.deepEqual(dryJson.marketOverlays, ['modes/de']);

    // 3. skill run executing the selected agent
    const execRes = runBin(['skill', 'run', 'tracker', 'summarize', '--json'], { cwd: unrelatedCwd, env });
    assert.equal(execRes.status, 0, execRes.stderr);
    const execJson = JSON.parse(execRes.stdout);
    assert.equal(execJson.ok, true);
    assert.equal(execJson.output, 'Skill executed cleanly');

    const probe = JSON.parse(readFileSync(probeFile, 'utf8'));
    assert.equal(probe.cwd, ws);
    assert.equal(probe.root, ws);
    assert.equal(probe.dataDir, ws);
    assert.equal(probe.runtimeDir, join(ROOT, 'packages', 'core'));
  } finally {
    rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }
});

test('e2e: discovers and runs workspace plugins with shared runtime while preserving user config and data', () => {
  const base = mkdtempSync(join(tmpdir(), 'co-e2e-plugins-'));
  try {
    const ws = makeWorkspace(base);
    const unrelatedCwd = join(base, 'unrelated');
    mkdirSync(unrelatedCwd, { recursive: true });

    // Pre-existing user-owned plugin config that must be preserved
    writeFileSync(
      join(ws, 'config', 'plugins.yml'),
      'plugins:\n  custom-existing:\n    enabled: false\n    note: user-owned-setting\n',
    );

    const env = {
      ...process.env,
      CAREER_OPS_CONFIG_DIR: join(base, 'cli-cfg'),
      CAREER_OPS_RUNTIME_DIR: ROOT,
      NO_COLOR: '1',
    };
    delete env.CAREER_OPS_ROOT;
    delete env.CAREER_OPS_DATA_DIR;

    const openRes = runBin(['open', ws, '--yes', '--no-backup', '--json'], { cwd: unrelatedCwd, env });
    assert.equal(openRes.status, 0, openRes.stderr);

    // 1. Scaffold local plugin in workspace (not in runtime checkout)
    const newRes = runBin(['plugins', 'new', 'sample-feed', '--json'], { cwd: unrelatedCwd, env });
    assert.equal(newRes.status, 0, newRes.stderr);
    const localPluginDir = join(ws, 'plugins.local', 'sample-feed');
    assert.equal(existsSync(join(localPluginDir, 'manifest.json')), true);
    assert.equal(existsSync(join(ROOT, 'plugins.local', 'sample-feed')), false);

    // Replace index.mjs with a compliant plugin using ctx.dataRoot and ctx.normalizePostingUrl
    writeFileSync(
      join(localPluginDir, 'manifest.json'),
      JSON.stringify({
        apiVersion: 1,
        id: 'sample-feed',
        version: '1.0.0',
        description: 'Sample workspace plugin',
        hooks: ['ingest'],
        entry: 'index.mjs',
        humanInTheLoop: true,
        jobPostings: false,
        requiredEnv: [],
        optionalEnv: [],
        allowedHosts: [],
      }, null, 2),
    );
    writeFileSync(
      join(localPluginDir, 'index.mjs'),
      [
        'import { writeFileSync } from "node:fs";',
        'import { join } from "node:path";',
        'export default {',
        '  async ingest(ctx) {',
        '    const key = ctx.normalizePostingUrl("https://example.com/jobs/123?utm_source=test");',
        '    if (!ctx.dryRun) {',
        '      writeFileSync(join(ctx.dataRoot, "data", "sample-feed-cursor.json"), JSON.stringify({ key }));',
        '    }',
        '    return [{ title: "Platform Engineer", company: "Acme", url: "https://example.com/jobs/123" }];',
        '  },',
        '};',
      ].join('\n'),
    );

    // 2. Enable + pin local plugin in workspace while preserving existing config
    const enableRes = runBin(['plugins', 'enable', 'sample-feed', '--confirm', '--json'], { cwd: unrelatedCwd, env });
    assert.equal(enableRes.status, 0, enableRes.stderr);
    assert.equal(existsSync(join(ws, 'plugins.lock')), true);

    const cfgAfter = readFileSync(join(ws, 'config', 'plugins.yml'), 'utf8');
    assert.match(cfgAfter, /user-owned-setting/);
    assert.match(cfgAfter, /sample-feed:/);

    // 3. List discovers both bundled runtime plugins and workspace local plugin
    const listRes = runBin(['plugins', 'list', '--json'], { cwd: unrelatedCwd, env });
    assert.equal(listRes.status, 0, listRes.stderr);
    const listJson = JSON.parse(listRes.stdout);
    assert.match(listJson.output, /notion/);
    assert.match(listJson.output, /sample-feed.*✅ enabled/);

    // 4. Run dry-run and real run
    const dryRes = runBin(['plugins', 'run', 'sample-feed', '--dry-run', '--json'], { cwd: unrelatedCwd, env });
    assert.equal(dryRes.status, 0, dryRes.stderr);
    assert.equal(existsSync(join(ws, 'data', 'sample-feed-cursor.json')), false);

    const runRes = runBin(['plugins', 'run', 'sample-feed', '--json'], { cwd: unrelatedCwd, env });
    assert.equal(runRes.status, 0, runRes.stderr);
    assert.equal(existsSync(join(ws, 'data', 'sample-feed-cursor.json')), true);
    const pipelineAfter = readFileSync(join(ws, 'data', 'pipeline.md'), 'utf8');
    assert.match(pipelineAfter, /https:\/\/example\.com\/jobs\/123/);
  } finally {
    rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }
});
