import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  ROOT,
  TESTS_ROOT,
  CORE_ROOT,
  SKILLS_ROOT,
  PLUGINS_ROOT,
  CLI_ROOT,
  WEB_ROOT,
  DASHBOARD_ROOT,
  coreScript,
  coreAsset,
  skillAsset,
  modesPath,
  pluginAsset,
  templatePath,
  employersPath,
  webPath,
  dashboardPath,
  cliPath,
  testPath,
} from './repo-paths.mjs';

test('workspace package exports resolve @career-ops/core, @career-ops/skills, and @career-ops/plugins', async () => {
  const corePkgUrl = import.meta.resolve('@career-ops/core/package.json');
  const skillsPkgUrl = import.meta.resolve('@career-ops/skills/package.json');
  const pluginsPkgUrl = import.meta.resolve('@career-ops/plugins/package.json');

  assert.equal(corePkgUrl, pathToFileURL(join(CORE_ROOT, 'package.json')).href);
  assert.equal(skillsPkgUrl, pathToFileURL(join(SKILLS_ROOT, 'package.json')).href);
  assert.equal(pluginsPkgUrl, pathToFileURL(join(PLUGINS_ROOT, 'package.json')).href);

  const pathResolver = await import('@career-ops/core/path-resolver.mjs');
  assert.equal(typeof pathResolver.getMonorepoRoot, 'function');

  const walkTree = await import('@career-ops/core/lib/walk-tree.mjs');
  assert.equal(typeof walkTree.walkTree, 'function');

  // Query-string cache-busting imports used by tests must also resolve through exports.
  const queryMod = await import('@career-ops/core/lib/local-today.mjs?repo-paths-test');
  assert.equal(typeof queryMod.localToday, 'function');

  const pluginEngine = await import('@career-ops/plugins/_engine.mjs');
  assert.ok(pluginEngine);
});

test('tests/repo-paths.mjs resolves monorepo roots and named helpers to existing paths', () => {
  for (const dir of [ROOT, TESTS_ROOT, CORE_ROOT, SKILLS_ROOT, PLUGINS_ROOT, CLI_ROOT, WEB_ROOT, DASHBOARD_ROOT]) {
    assert.ok(existsSync(dir) && statSync(dir).isDirectory(), `expected directory to exist: ${dir}`);
  }

  assert.ok(existsSync(coreScript('scan.mjs')));
  assert.ok(existsSync(coreScript('lib', 'walk-tree.mjs')));
  assert.ok(existsSync(coreAsset('seeds', 'employers-fold.mjs')));
  assert.ok(existsSync(skillAsset('modes', '_shared.md')));
  assert.ok(existsSync(modesPath('_shared.md')));
  assert.ok(existsSync(pluginAsset('_engine.mjs')));
  assert.ok(existsSync(templatePath('cv-template.html')));
  assert.ok(statSync(employersPath()).isDirectory());
  assert.ok(existsSync(webPath('package.json')));
  assert.ok(existsSync(dashboardPath('go.mod')));
  assert.ok(existsSync(cliPath('package.json')));
  assert.ok(existsSync(testPath('repo-paths.mjs')));
});

test('tests/helpers.mjs re-exports all repo-paths symbols identically', async () => {
  const helpers = await import('./helpers.mjs');
  assert.equal(helpers.ROOT, ROOT);
  assert.equal(helpers.CORE_ROOT, CORE_ROOT);
  assert.equal(helpers.SKILLS_ROOT, SKILLS_ROOT);
  assert.equal(helpers.PLUGINS_ROOT, PLUGINS_ROOT);
  assert.equal(helpers.coreScript, coreScript);
  assert.equal(helpers.coreAsset, coreAsset);
  assert.equal(helpers.skillAsset, skillAsset);
  assert.equal(helpers.modesPath, modesPath);
  assert.equal(helpers.pluginAsset, pluginAsset);
  assert.equal(helpers.templatePath, templatePath);
  assert.equal(helpers.employersPath, employersPath);
  assert.equal(helpers.webPath, webPath);
  assert.equal(helpers.dashboardPath, dashboardPath);
  assert.equal(helpers.cliPath, cliPath);
  assert.equal(helpers.testPath, testPath);
});
