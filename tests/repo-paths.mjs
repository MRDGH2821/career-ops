// tests/repo-paths.mjs — centralized repository path resolver for test suites.
//
// Keeps test suites decoupled from physical monorepo directory layout:
// - Package roots (CORE_ROOT, SKILLS_ROOT, PLUGINS_ROOT) resolve via Node's
//   workspace package exports (`import.meta.resolve('@career-ops/.../package.json')`).
// - Subprocess scripts, fixtures, templates, modes, plugins, and app directories
//   resolve through named helpers instead of scattered `join(ROOT, 'packages/...')`.
// - Side-effect-free on import (unlike tests/helpers.mjs, which pins the test
//   sandbox data root), so node:test suites can import it directly.
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));

function resolveWorkspaceRoot(specifier) {
  return dirname(fileURLToPath(import.meta.resolve(specifier)));
}

export const ROOT = join(__dirname, '..');
export const TESTS_ROOT = __dirname;
export const CORE_ROOT = resolveWorkspaceRoot('@career-ops/core/package.json');
export const SKILLS_ROOT = resolveWorkspaceRoot('@career-ops/skills/package.json');
export const PLUGINS_ROOT = resolveWorkspaceRoot('@career-ops/plugins/package.json');
export const CLI_ROOT = join(ROOT, 'apps', 'cli');
export const WEB_ROOT = join(ROOT, 'apps', 'web');
export const DASHBOARD_ROOT = join(ROOT, 'apps', 'dashboard');

/** Resolve a script or module path inside `@career-ops/core`. */
export function coreScript(...segments) {
  return join(CORE_ROOT, ...segments);
}

/** Resolve an asset or fixture path inside `@career-ops/core`. */
export function coreAsset(...segments) {
  return join(CORE_ROOT, ...segments);
}

/** Resolve an asset path inside `@career-ops/skills`. */
export function skillAsset(...segments) {
  return join(SKILLS_ROOT, ...segments);
}

/** Resolve a path inside `@career-ops/skills/modes`. */
export function modesPath(...segments) {
  return join(SKILLS_ROOT, 'modes', ...segments);
}

/** Resolve a path inside `@career-ops/plugins`. */
export function pluginAsset(...segments) {
  return join(PLUGINS_ROOT, ...segments);
}

/** Resolve a path inside `@career-ops/core/templates`. */
export function templatePath(...segments) {
  return join(CORE_ROOT, 'templates', ...segments);
}

/** Resolve a path inside `@career-ops/core/employers`. */
export function employersPath(...segments) {
  return join(CORE_ROOT, 'employers', ...segments);
}

/** Resolve a path inside `apps/web`. */
export function webPath(...segments) {
  return join(WEB_ROOT, ...segments);
}

/** Resolve a path inside `apps/dashboard`. */
export function dashboardPath(...segments) {
  return join(DASHBOARD_ROOT, ...segments);
}

/** Resolve a path inside `apps/cli`. */
export function cliPath(...segments) {
  return join(CLI_ROOT, ...segments);
}

/** Resolve a path inside `tests`. */
export function testPath(...segments) {
  return join(TESTS_ROOT, ...segments);
}
