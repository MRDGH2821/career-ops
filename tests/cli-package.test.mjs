import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, '..');
const CLI_PKG_DIR = join(ROOT, 'apps', 'cli');

describe('career-ops npm workspace and local package installation', () => {
  it('configures npm workspaces and root build/test scripts', () => {
    const rootPkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
    assert.ok(Array.isArray(rootPkg.workspaces), 'root package.json must define workspaces');
    assert.ok(rootPkg.workspaces.includes('apps/*'), 'workspaces must include apps/*');
    assert.ok(rootPkg.scripts?.build, 'root package.json must define build script');
    assert.ok(rootPkg.scripts?.test, 'root package.json must define test script');
  });

  it('configures apps/cli package with career-ops bin and build/test scripts', () => {
    const cliPkg = JSON.parse(readFileSync(join(CLI_PKG_DIR, 'package.json'), 'utf8'));
    assert.equal(cliPkg.name, 'career-ops');
    assert.ok(cliPkg.bin?.['career-ops'], 'apps/cli must expose career-ops bin');
    assert.ok(cliPkg.scripts?.build, 'apps/cli must define build script');
    assert.ok(cliPkg.scripts?.test, 'apps/cli must define test script');
  });

  it('packs locally, installs into an unrelated directory, and runs without git or repo clone', () => {
    const tempBase = mkdtempSync(join(tmpdir(), 'co-pkg-install-'));
    const packDir = join(tempBase, 'pack');
    const installDir = join(tempBase, 'install');
    const runDir = join(tempBase, 'unrelated-cwd');

    try {
      mkdirSync(packDir, { recursive: true });
      mkdirSync(installDir, { recursive: true });
      mkdirSync(runDir, { recursive: true });

      const npmCmd = process.platform === 'win32' ? 'npm.cmd' : 'npm';
      execFileSync(npmCmd, ['pack', '--pack-destination', packDir], {
        cwd: CLI_PKG_DIR,
        encoding: 'utf8',
      });

      const packedOut = readdirSync(packDir).find((f) => f.endsWith('.tgz'));

      assert.ok(packedOut, `expected a .tgz tarball in ${packDir}`);
      const tarballPath = join(packDir, packedOut);

      execFileSync(npmCmd, ['install', '--no-audit', '--no-fund', '--prefix', installDir, tarballPath], {
        cwd: tempBase,
        encoding: 'utf8',
      });

      const installedBin = join(
        installDir,
        'node_modules',
        '.bin',
        process.platform === 'win32' ? 'career-ops.cmd' : 'career-ops',
      );
      assert.ok(existsSync(installedBin), `expected installed binary at ${installedBin}`);

      assert.ok(!existsSync(join(runDir, '.git')), 'unrelated runDir must not contain .git');

      const versionOut = execFileSync(installedBin, ['--version'], {
        cwd: runDir,
        encoding: 'utf8',
      }).trim();
      const cliPkg = JSON.parse(readFileSync(join(CLI_PKG_DIR, 'package.json'), 'utf8'));
      assert.equal(versionOut, cliPkg.version);

      const statusOut = execFileSync(installedBin, ['status', '--json'], {
        cwd: runDir,
        encoding: 'utf8',
      });
      const status = JSON.parse(statusOut);
      assert.equal(status.ok, true);
      assert.equal(status.cli.name, 'career-ops');
      assert.equal(status.cwd, runDir);
    } finally {
      rmSync(tempBase, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    }
  });
});
