import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT, CORE_ROOT, SKILLS_ROOT, PLUGINS_ROOT } from './helpers.mjs';
import {
  getCareerOpsRoot,
  getCodeRoot,
  getModesDir,
  getMonorepoRoot,
  getPluginsDir,
} from '../packages/core/path-resolver.mjs';
import {
  resolveDashboardDir,
  resolveModesDir,
  resolveMonorepoRoot,
  resolveRuntimeRoot,
  resolveSkillEntrypoint,
  resolveWebDir,
} from '../apps/cli/src/runtime-script.mjs';
import { NODE_ENGINES } from '../packages/core/lib/node-floor.mjs';

test('monorepo layout: agreed app, package, doc, and test directories exist', () => {
  const expectedDirs = [
    'apps/cli',
    'apps/web',
    'apps/dashboard',
    'packages/core',
    'packages/skills',
    'packages/skills/modes',
    'packages/plugins',
    'packages/plugins/plugins-registry',
    'docs',
    'tests',
  ];
  for (const rel of expectedDirs) {
    const abs = join(ROOT, rel);
    assert.ok(existsSync(abs) && statSync(abs).isDirectory(), `missing monorepo dir: ${rel}`);
  }
});

test('monorepo layout: repository root contains only intended entry files and config', () => {
  const entries = readdirSync(ROOT, { withFileTypes: true });
  const rootMjs = entries
    .filter((e) => (e.isFile() || e.isSymbolicLink()) && e.name.endsWith('.mjs'))
    .map((e) => e.name)
    .sort();
  assert.deepEqual(rootMjs, ['playwright.cv.config.mjs']);

  const suppressedDirs = [
    'batch',
    'dashboard',
    'employers',
    'evals',
    'lib',
    'modes',
    'plugins',
    'plugins-registry',
    'providers',
    'scaffolder',
    'seeds',
    'templates',
    'templates-registry',
    'web',
  ];
  for (const dir of suppressedDirs) {
    assert.equal(existsSync(join(ROOT, dir)), false, `superseded root path still exists: ${dir}`);
  }
});

test('monorepo layout: workspace packages and Go dashboard declare expected manifests and Node floor', () => {
  assert.ok(existsSync(join(ROOT, 'apps', 'dashboard', 'go.mod')), 'missing apps/dashboard/go.mod');
  const workspaces = [
    'apps/cli/package.json',
    'packages/core/package.json',
    'packages/skills/package.json',
    'packages/plugins/package.json',
  ];
  for (const rel of workspaces) {
    const abs = join(ROOT, rel);
    assert.ok(existsSync(abs), `missing workspace manifest: ${rel}`);
    const pkg = JSON.parse(readFileSync(abs, 'utf8'));
    assert.ok(pkg.name && pkg.version, `${rel} must declare name and version`);
    assert.equal(pkg.engines?.node, NODE_ENGINES, `${rel} engines.node mismatch`);
  }
  const webPkg = JSON.parse(readFileSync(join(ROOT, 'apps', 'web', 'package.json'), 'utf8'));
  assert.ok(webPkg.name && webPkg.version, 'apps/web/package.json must declare name and version');
});

test('monorepo path resolution: core path-resolver and CLI runtime-script agree', () => {
  assert.equal(getMonorepoRoot(), ROOT);
  assert.equal(getCodeRoot(), CORE_ROOT);
  assert.equal(getModesDir(), join(SKILLS_ROOT, 'modes'));
  assert.equal(getPluginsDir(), PLUGINS_ROOT);
  const prevRoot = process.env.CAREER_OPS_ROOT;
  const prevDataDir = process.env.CAREER_OPS_DATA_DIR;
  delete process.env.CAREER_OPS_ROOT;
  delete process.env.CAREER_OPS_DATA_DIR;
  try {
    assert.equal(getCareerOpsRoot(), ROOT);
  } finally {
    if (prevRoot !== undefined) process.env.CAREER_OPS_ROOT = prevRoot;
    if (prevDataDir !== undefined) process.env.CAREER_OPS_DATA_DIR = prevDataDir;
  }

  const runtimeRoot = resolveRuntimeRoot();
  assert.equal(runtimeRoot, CORE_ROOT);
  assert.equal(resolveRuntimeRoot({ CAREER_OPS_RUNTIME_DIR: ROOT }, 'doctor.mjs'), CORE_ROOT);
  assert.equal(resolveMonorepoRoot(runtimeRoot), ROOT);
  assert.equal(resolveWebDir(runtimeRoot), join(ROOT, 'apps', 'web'));
  assert.equal(resolveDashboardDir(runtimeRoot), join(ROOT, 'apps', 'dashboard'));
  assert.equal(resolveModesDir(runtimeRoot), join(SKILLS_ROOT, 'modes'));
  assert.equal(resolveSkillEntrypoint(runtimeRoot), join(ROOT, '.agents', 'skills', 'career-ops', 'SKILL.md'));
});

test('release configuration coordinates CLI, core, skills, and plugins while keeping apps/web independent', () => {
  const rootPkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
  const rpConfig = JSON.parse(readFileSync(join(ROOT, 'release-please-config.json'), 'utf8'));
  const rpManifest = JSON.parse(readFileSync(join(ROOT, '.release-please-manifest.json'), 'utf8'));

  assert.ok(rpConfig.packages['apps/web'], 'release-please-config.json must configure apps/web');
  assert.equal(rpConfig.packages.web, undefined, 'legacy web release-please entry must be removed');
  assert.ok(rpConfig.packages['.']['exclude-paths'].includes('apps/web'), 'root package must exclude apps/web');
  assert.ok(rpManifest['apps/web'], '.release-please-manifest.json must track apps/web');
  assert.equal(rpManifest.web, undefined, 'legacy web manifest entry must be removed');

  const extraPaths = new Set(rpConfig.packages['.']['extra-files'].map((f) => f.path));
  for (const coordinated of [
    'package.json',
    'apps/cli/package.json',
    'packages/core/package.json',
    'packages/skills/package.json',
    'packages/plugins/package.json',
    'packages/core/scaffolder/package.json',
  ]) {
    assert.ok(extraPaths.has(coordinated), `release-please extra-files missing ${coordinated}`);
    const pkg = JSON.parse(readFileSync(join(ROOT, coordinated), 'utf8'));
    assert.equal(pkg.version, rootPkg.version, `${coordinated} version must match root ${rootPkg.version}`);
  }
});
