// Verifies opening existing workspaces via the packaged CLI across all migration
// baseline layouts using only synthetic fixtures and disposable directories.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { snapshotDataRoot } from './data-root-guard.mjs';

const checkout = resolve(import.meta.dirname, '..');
const cliBin = join(checkout, 'apps', 'cli', 'bin', 'career-ops.mjs');
const expectedHashes = JSON.parse(readFileSync(join(checkout, 'tests/fixtures/migration-baseline-hashes.json'), 'utf8'));

const fixtureFiles = {
  'cv.md': '# Synthetic candidate\n',
  'config/profile.yml': 'candidate:\n  full_name: Synthetic Candidate\n',
  'config/plugins.yml': 'plugins: []\n',
  'config/cv-facts.json': '{"facts":[]}\n',
  'data/applications.md': '# Synthetic tracker\n',
  'reports/001-fixture.md': '# Synthetic evaluation\n',
  'batch/tracker-additions/fixture.tsv': 'Synthetic\tRole\n',
  '.career-ops-web/runs/fixture.md': '# Synthetic web run\n',
  '.career-ops-web/chats/fixture.json': '{"messages":[]}\n',
  '.career-ops-web/cv-studio/fixture.json': '{"draft":"synthetic"}\n',
};

function writeFixture(root, files) {
  for (const [rel, contents] of Object.entries(files)) {
    const file = join(root, rel);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, contents);
  }
}

function sha256(filePath) {
  return createHash('sha256').update(readFileSync(filePath)).digest('hex');
}

function snapshot(codeRoot, dataRoot) {
  const files = Object.fromEntries(snapshotDataRoot(dataRoot, codeRoot));
  for (const rel of Object.keys(fixtureFiles).filter((name) => !(name in files))) {
    files[rel] = sha256(join(dataRoot, rel));
  }
  return files;
}

function runCli(args, cwd, env) {
  const cleanEnv = Object.fromEntries(
    Object.entries(process.env).filter(([k]) => !k.startsWith('CAREER_OPS_')),
  );
  const res = spawnSync(process.execPath, [cliBin, ...args], {
    cwd,
    env: { ...cleanEnv, NO_COLOR: '1', ...env },
    encoding: 'utf8',
    timeout: 30_000,
  });
  assert.ifError(res.error);
  return res;
}

for (const layout of ['checkout-local', 'external-relative', 'marker-relative', 'plugin']) {
  test(`CLI opens existing ${layout} workspace in place, backs up, and preserves bytes`, () => {
    const base = realpathSync(mkdtempSync(join(tmpdir(), 'career-ops-cli-migration-')));
    try {
      const home = join(base, 'home');
      const configDir = join(base, 'cli-config');
      const unrelatedCwd = join(base, 'unrelated');
      const codeRoot = layout === 'plugin'
        ? join(home, '.claude/plugins/cache/fixture/career-ops/1.0')
        : join(base, 'checkout');
      const dataRoot = layout === 'checkout-local'
        ? codeRoot
        : layout === 'plugin' ? join(home, 'career-ops-data') : join(base, 'workspace');

      mkdirSync(codeRoot, { recursive: true });
      mkdirSync(unrelatedCwd, { recursive: true });
      writeFixture(dataRoot, fixtureFiles);
      writeFixture(codeRoot, {
        'plugins.local/example/manifest.json': '{"id":"synthetic"}\n',
        'plugins.lock': '{"plugins":{}}\n',
      });

      const env = {
        HOME: home,
        USERPROFILE: home,
        CLAUDE_CONFIG_DIR: join(home, '.claude'),
        CLAUDE_CODE_PLUGIN_CACHE_DIR: '',
        CAREER_OPS_CONFIG_DIR: configDir,
      };
      const expectedTracker = join(dataRoot, 'data/applications.md');
      if (layout === 'external-relative') {
        env.CAREER_OPS_ROOT = relative(codeRoot, dataRoot);
        env.CAREER_OPS_TRACKER = relative(codeRoot, expectedTracker);
      }
      if (layout === 'marker-relative') {
        writeFileSync(join(codeRoot, '.career-ops-data'), relative(codeRoot, dataRoot));
      }

      const before = snapshot(codeRoot, dataRoot);

      const targetArg = layout === 'plugin' ? dataRoot : codeRoot;
      const openRes = runCli(['open', targetArg, '--yes', '--backup', '--json'], codeRoot, env);
      assert.equal(openRes.status, 0, openRes.stderr);
      const opened = JSON.parse(openRes.stdout);
      assert.equal(opened.ok, true);
      assert.equal(opened.workspace.path, dataRoot);
      assert.equal(opened.resolved.tracker, expectedTracker);
      assert.equal(opened.backup.created, true);
      assert.ok(!opened.backup.path.startsWith(dataRoot), 'backup must be outside dataRoot');

      // Original files must be byte-for-byte unchanged
      assert.deepEqual(snapshot(codeRoot, dataRoot), before);

      // Backup files must match baseline hashes byte-for-byte
      for (const rel of Object.keys(fixtureFiles)) {
        assert.equal(sha256(join(opened.backup.path, rel)), expectedHashes[rel], `backup mismatch for ${rel}`);
      }

      // Status from an unrelated cwd (without relative env overrides) still resolves remembered workspace
      const statusEnv = {
        HOME: home,
        USERPROFILE: home,
        CLAUDE_CONFIG_DIR: join(home, '.claude'),
        CAREER_OPS_CONFIG_DIR: configDir,
      };
      if (layout === 'external-relative') {
        statusEnv.CAREER_OPS_TRACKER = env.CAREER_OPS_TRACKER;
      }
      const statusRes = runCli(['status', '--json'], unrelatedCwd, statusEnv);
      assert.equal(statusRes.status, 0, statusRes.stderr);
      const status = JSON.parse(statusRes.stdout);
      assert.equal(status.workspace.path, dataRoot);
      assert.equal(status.resolved.tracker, expectedTracker);
    } finally {
      rmSync(base, { recursive: true, force: true });
    }
  });
}
