// tests/no-hardcoded-repo-paths.test.mjs — static guardrail against direct
// relative imports into packages/ or hardcoded join(ROOT, 'packages/...') paths
// in tests/.
//
// Tests must import workspace modules via package specifiers (`@career-ops/core/...`,
// `@career-ops/plugins/...`, `@career-ops/skills/...`) and resolve subprocess
// scripts/assets/apps through `tests/repo-paths.mjs` (or `tests/helpers.mjs`).
//
// Only tests that deliberately inspect physical monorepo layout or implement
// the resolver/guardrail itself belong in ALLOWLIST.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { collectMjsFiles } from '@career-ops/core/lib/mjs-files.mjs';
import { ROOT, TESTS_ROOT } from './repo-paths.mjs';

const ALLOWLIST = new Set([
  'tests/repo-paths.mjs',
  'tests/repo-paths.test.mjs',
  'tests/monorepo-layout.test.mjs',
  'tests/no-root-suites.test.mjs',
  'tests/no-hardcoded-repo-paths.test.mjs',
]);

const RELATIVE_PKG_IMPORT_RE = /(?:from\s+|import\()['"`](?:\.\.\/)+packages\/(?:core|skills|plugins)\//;
const HARDCODED_PKG_JOIN_RE = /(?:join|resolve)\([^)]*(?:ROOT|CODE_ROOT|REPO_ROOT|__dirname)[^)]*['"`]packages(?:\/|['"`])/;
const HARDCODED_APP_JOIN_RE = /(?:join|resolve)\([^)]*(?:ROOT|CODE_ROOT|REPO_ROOT|__dirname)[^)]*['"`]apps\/(?:web|dashboard|cli)(?:\/|['"`])/;

test('no-hardcoded-repo-paths: TESTS_ROOT sentinel exists and scan is non-vacuous', () => {
  assert.ok(
    statSync(join(TESTS_ROOT, 'repo-paths.mjs')).isFile(),
    `TESTS_ROOT must contain repo-paths.mjs (${TESTS_ROOT})`,
  );
  const files = collectMjsFiles(TESTS_ROOT);
  assert.ok(files.length > 100, `expected >100 test files under ${TESTS_ROOT}, found ${files.length}`);
});

test('no-hardcoded-repo-paths: no relative ../packages/ imports or hardcoded join(ROOT, packages/...) in tests/', () => {
  const files = collectMjsFiles(TESTS_ROOT);
  const violations = [];

  for (const abs of files) {
    const rel = relative(ROOT, abs).replace(/\\/g, '/');
    if (ALLOWLIST.has(rel)) continue;

    const lines = readFileSync(abs, 'utf8').split('\n');
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      const trimmed = line.trimStart();
      if (trimmed.startsWith('//') || trimmed.startsWith('*')) continue;

      if (RELATIVE_PKG_IMPORT_RE.test(line)) {
        violations.push(`${rel}:${i + 1} [relative-pkg-import]: ${trimmed.slice(0, 120)}`);
      }
      if (HARDCODED_PKG_JOIN_RE.test(line)) {
        violations.push(`${rel}:${i + 1} [hardcoded-pkg-join]: ${trimmed.slice(0, 120)}`);
      }
      if (HARDCODED_APP_JOIN_RE.test(line)) {
        violations.push(`${rel}:${i + 1} [hardcoded-app-join]: ${trimmed.slice(0, 120)}`);
      }
    }
  }

  assert.deepEqual(
    violations,
    [],
    `Found ${violations.length} hardcoded repo path(s) in tests/. Use @career-ops/* package imports or tests/repo-paths.mjs helpers:\n${violations.slice(0, 25).join('\n')}`,
  );
});
