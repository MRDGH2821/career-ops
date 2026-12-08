import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { ROOT } from './helpers.mjs';

const BIN_PATH = resolve(ROOT, 'apps', 'cli', 'bin', 'career-ops.mjs');
const FIXTURE_PARSER = resolve(ROOT, 'tests', 'providers', '_fixture-local-parser.mjs');

function makeTempDir(prefix) {
  return realpathSync(mkdtempSync(join(tmpdir(), prefix)));
}

function cleanEnv(base) {
  const home = join(base, 'home');
  const configDir = join(base, 'cli-config');
  mkdirSync(home, { recursive: true });
  const env = {
    ...process.env,
    HOME: home,
    USERPROFILE: home,
    CAREER_OPS_CONFIG_DIR: configDir,
    CLAUDE_CONFIG_DIR: join(home, '.claude'),
    NO_COLOR: '1',
  };
  for (const key of Object.keys(env)) {
    if (key.toUpperCase().startsWith('CAREER_OPS_') && key !== 'CAREER_OPS_CONFIG_DIR') {
      delete env[key];
    }
  }
  return env;
}

test('career-ops scan end-to-end with local fixture and existing workspace', () => {
  const base = makeTempDir('co-scan-e2e-');
  try {
    const env = cleanEnv(base);
    const wsDir = join(base, 'ws-primary');
    const overrideWsDir = join(base, 'ws-override');
    const unrelatedCwd = join(base, 'unrelated');
    mkdirSync(unrelatedCwd, { recursive: true });

    const sourceCv = join(base, 'cv.md');
    writeFileSync(sourceCv, '# Ada Lovelace\n\n## Experience\n- Distributed Systems Engineer\n', 'utf8');

    // 1. Initialize primary workspace via CLI
    execFileSync(
      process.execPath,
      [
        BIN_PATH,
        'init',
        wsDir,
        '--yes',
        '--cv',
        sourceCv,
        '--name',
        'Ada Lovelace',
        '--target-roles',
        'Standard Job',
        '--json',
      ],
      { cwd: unrelatedCwd, env, encoding: 'utf8' },
    );

    // Configure portals.yml with a local fixture parser and title filter
    const portalsYml = [
      'title_filter:',
      '  positive:',
      '    - "Standard"',
      'tracked_companies:',
      '  - name: LocalFixtureCo',
      '    careers_url: https://self-hosted.example.com/jobs',
      '    parser:',
      '      command: node',
      `      script: ${JSON.stringify(FIXTURE_PARSER)}`,
      '  - name: BlacklistedCo',
      '    careers_url: https://blacklisted.example.com/jobs',
      '    parser:',
      '      command: node',
      `      script: ${JSON.stringify(FIXTURE_PARSER)}`,
      'job_boards: []',
      '',
    ].join('\n');
    writeFileSync(join(wsDir, 'portals.yml'), portalsYml, 'utf8');

    // Add BlacklistedCo to data/blacklist.md to verify blacklist filtering under data root
    writeFileSync(
      join(wsDir, 'data', 'blacklist.md'),
      '| Company | Since | Scope | Reason |\n|---|---|---|---|\n| BlacklistedCo | 2026-01-01 | company | fixture |\n',
      'utf8',
    );

    // 2. Dry-run scan with --json does not write pipeline.md or scan-history.tsv
    const dryOut = execFileSync(
      process.execPath,
      [BIN_PATH, 'scan', '--dry-run', '--quiet', '--json'],
      { cwd: unrelatedCwd, env, encoding: 'utf8' },
    );
    const dryResult = JSON.parse(dryOut);
    assert.equal(dryResult.ok, true);
    assert.equal(dryResult.target, 'portals');
    assert.equal(dryResult.workspace.path, wsDir);
    assert.equal(dryResult.receipt.version, 'careerops.scan.receipt@1');
    assert.equal(dryResult.receipt.dry_run, true);
    assert.equal(dryResult.receipt.added, 1);
    assert.equal(existsSync(join(wsDir, 'data', 'pipeline.md')), false);
    assert.equal(existsSync(join(wsDir, 'data', 'scan-history.tsv')), false);

    // 3. Real scan with --json writes pipeline.md and scan-history.tsv under wsDir/data
    const realOut = execFileSync(
      process.execPath,
      [BIN_PATH, 'scan', '--quiet', '--json'],
      { cwd: unrelatedCwd, env, encoding: 'utf8' },
    );
    const realResult = JSON.parse(realOut);
    assert.equal(realResult.ok, true);
    assert.equal(realResult.receipt.added, 1);
    assert.deepEqual(realResult.receipt.added_urls, ['https://example.com/job1']);
    assert.ok(existsSync(join(wsDir, 'data', 'pipeline.md')));
    assert.ok(existsSync(join(wsDir, 'data', 'scan-history.tsv')));

    const pipelineText = readFileSync(join(wsDir, 'data', 'pipeline.md'), 'utf8');
    assert.match(pipelineText, /LocalFixtureCo/);
    assert.doesNotMatch(pipelineText, /BlacklistedCo/);

    // 4. Second scan deduplicates against scan-history.tsv (readable output mode)
    const readableOut = execFileSync(
      process.execPath,
      [BIN_PATH, 'scan', '--company', 'LocalFixtureCo', '--quiet'],
      { cwd: unrelatedCwd, env, encoding: 'utf8' },
    );
    assert.match(readableOut, /Portal Scan/);
    assert.match(readableOut, /Companies scanned:\s+1/);
    assert.match(readableOut, /Duplicates:\s+1 skipped/);
    assert.match(readableOut, /New offers added:\s+0/);

    // 5. One-run --workspace override targets overrideWsDir without touching remembered default
    mkdirSync(join(overrideWsDir, 'data'), { recursive: true });
    mkdirSync(join(overrideWsDir, 'config'), { recursive: true });
    writeFileSync(join(overrideWsDir, 'cv.md'), '# Override Candidate\n', 'utf8');
    writeFileSync(join(overrideWsDir, 'config', 'profile.yml'), '{}\n', 'utf8');
    writeFileSync(
      join(overrideWsDir, 'portals.yml'),
      [
        'title_filter:',
        '  positive:',
        '    - "Standard"',
        'tracked_companies:',
        '  - name: OverrideCo',
        '    careers_url: https://override.example.com/jobs',
        '    parser:',
        '      command: node',
        `      script: ${JSON.stringify(FIXTURE_PARSER)}`,
        'job_boards: []',
        '',
      ].join('\n'),
      'utf8',
    );

    const overrideOut = execFileSync(
      process.execPath,
      [BIN_PATH, 'scan', '--workspace', overrideWsDir, '--quiet', '--json'],
      { cwd: unrelatedCwd, env, encoding: 'utf8' },
    );
    const overrideResult = JSON.parse(overrideOut);
    assert.equal(overrideResult.ok, true);
    assert.equal(overrideResult.workspace.path, overrideWsDir);
    assert.equal(overrideResult.receipt.added, 1);
    assert.ok(existsSync(join(overrideWsDir, 'data', 'pipeline.md')));

    // Confirm remembered default workspace is still wsDir
    const statusOut = execFileSync(
      process.execPath,
      [BIN_PATH, 'status', '--json'],
      { cwd: unrelatedCwd, env, encoding: 'utf8' },
    );
    const status = JSON.parse(statusOut);
    assert.equal(status.workspace.path, wsDir);
  } finally {
    rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }
});
