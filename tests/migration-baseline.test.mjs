// The migration baseline uses only synthetic workspaces and never reads a user's files.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { snapshotDataRoot } from './data-root-guard.mjs';

const checkout = resolve(import.meta.dirname, '..');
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
const pluginFile = 'plugins.local/example/manifest.json';
const pluginContent = '{"id":"synthetic"}\n';
const lockContent = '{"plugins":{}}\n';

function writeFixture(root, files) {
  for (const [path, contents] of Object.entries(files)) {
    const file = join(root, path);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, contents);
  }
}

function snapshot(codeRoot, dataRoot) {
  const files = Object.fromEntries(snapshotDataRoot(dataRoot, codeRoot));
  for (const path of Object.keys(fixtureFiles).filter((name) => !(name in files))) {
    files[path] = createHash('sha256').update(readFileSync(join(dataRoot, path))).digest('hex');
  }
  return files;
}

function resolvePaths(codeRoot, environment) {
  const cleanEnv = Object.fromEntries(
    Object.entries(process.env).filter(([key]) => !key.startsWith('CAREER_OPS_')),
  );
  const resolver = pathToFileURL(join(codeRoot, 'path-resolver.mjs')).href;
  const source = `import { getCareerOpsRoot, resolveTrackerPath } from ${JSON.stringify(resolver)};
    const root = getCareerOpsRoot();
    console.log(JSON.stringify({ root, tracker: resolveTrackerPath(root) }));`;
  const result = spawnSync(process.execPath, ['--input-type=module', '-e', source], {
    cwd: codeRoot,
    env: { ...cleanEnv, ...environment },
    encoding: 'utf8',
    timeout: 30_000,
  });
  assert.ifError(result.error);
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout);
}

for (const layout of ['checkout-local', 'external-relative', 'marker-relative', 'plugin']) {
  test(`migration baseline captures user paths and hashes for ${layout}`, () => {
    const base = realpathSync(mkdtempSync(join(tmpdir(), 'career-ops-migration-baseline-')));
    try {
      const home = join(base, 'home');
      const codeRoot = layout === 'plugin'
        ? join(home, '.claude/plugins/cache/fixture/career-ops/1.0')
        : join(base, 'checkout');
      const dataRoot = layout === 'checkout-local'
        ? codeRoot
        : layout === 'plugin' ? join(home, 'career-ops-data') : join(base, 'workspace');
      mkdirSync(codeRoot, { recursive: true });
      copyFileSync(join(checkout, 'packages/core/path-resolver.mjs'), join(codeRoot, 'path-resolver.mjs'));
      writeFixture(dataRoot, fixtureFiles);
      writeFixture(codeRoot, { [pluginFile]: pluginContent, 'plugins.lock': lockContent });

      const environment = {
        HOME: home,
        USERPROFILE: home,
        CLAUDE_CONFIG_DIR: join(home, '.claude'),
        CLAUDE_CODE_PLUGIN_CACHE_DIR: '',
      };
      const expectedTracker = join(dataRoot, 'data/applications.md');
      if (layout === 'external-relative') {
        environment.CAREER_OPS_ROOT = relative(codeRoot, dataRoot);
        environment.CAREER_OPS_TRACKER = relative(codeRoot, expectedTracker);
      }
      if (layout === 'marker-relative') {
        writeFileSync(join(codeRoot, '.career-ops-data'), relative(codeRoot, dataRoot));
      }

      const before = snapshot(codeRoot, dataRoot);
      const result = resolvePaths(codeRoot, environment);
      assert.equal(result.root, dataRoot);
      assert.equal(result.tracker, expectedTracker);
      assert.deepEqual(snapshot(codeRoot, dataRoot), before);

      for (const path of Object.keys(fixtureFiles)) {
        assert.equal(before[path], expectedHashes[path], `missing or changed fixture ${path}`);
      }
      const pluginKey = layout === 'checkout-local' ? pluginFile : `<checkout>/${pluginFile}`;
      assert.equal(before[pluginKey], expectedHashes[pluginFile]);
      const lockKey = layout === 'checkout-local' ? 'plugins.lock' : '<checkout>/plugins.lock';
      assert.equal(before[lockKey], expectedHashes['plugins.lock']);
    } finally {
      rmSync(base, { recursive: true, force: true });
    }
  });
}
