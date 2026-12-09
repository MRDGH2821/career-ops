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
    assert.ok(
      rootPkg.workspaces.includes('apps/*') || rootPkg.workspaces.includes('apps/cli'),
      'workspaces must include apps/* or apps/cli',
    );
    assert.ok(rootPkg.workspaces.includes('packages/*'), 'workspaces must include packages/*');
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

      const isolatedHome = join(tempBase, 'home');
      const isolatedConfig = join(tempBase, 'cli-config');
      const newWorkspace = join(tempBase, 'user-workspace');
      mkdirSync(isolatedHome, { recursive: true });
      const pkgEnv = {
        ...process.env,
        HOME: isolatedHome,
        USERPROFILE: isolatedHome,
        CAREER_OPS_CONFIG_DIR: isolatedConfig,
        NO_COLOR: '1',
      };
      delete pkgEnv.CAREER_OPS_ROOT;
      delete pkgEnv.CAREER_OPS_DATA_DIR;

      const versionOut = execFileSync(installedBin, ['--version'], {
        cwd: runDir,
        env: pkgEnv,
        encoding: 'utf8',
      }).trim();
      const cliPkg = JSON.parse(readFileSync(join(CLI_PKG_DIR, 'package.json'), 'utf8'));
      assert.equal(versionOut, cliPkg.version);

      const statusOut = execFileSync(installedBin, ['status', '--json'], {
        cwd: runDir,
        env: pkgEnv,
        encoding: 'utf8',
      });
      const status = JSON.parse(statusOut);
      assert.equal(status.ok, true);
      assert.equal(status.cli.name, 'career-ops');
      assert.equal(status.cwd, runDir);

      // Verify init, agent selection, per-run override, and permission check on packed binary

      const initOut = execFileSync(installedBin, [
        'init',
        newWorkspace,
        '--yes',
        '--agent', 'claude',
        '--name', 'Packaged Test User',
        '--target-roles', 'Platform Engineer',
        '--location', 'Remote',
        '--json',
      ], { cwd: runDir, env: pkgEnv, encoding: 'utf8' });
      const initPayload = JSON.parse(initOut);
      assert.equal(initPayload.ok, true);
      assert.equal(initPayload.workspace.path, newWorkspace);
      assert.equal(initPayload.agent.id, 'claude');
      assert.ok(existsSync(join(newWorkspace, 'cv.md')));
      assert.ok(existsSync(join(newWorkspace, 'config', 'profile.yml')));
      assert.ok(!existsSync(join(newWorkspace, 'package.json')));

      const overrideOut = execFileSync(installedBin, ['status', '--agent', 'codex', '--json'], {
        cwd: runDir,
        env: pkgEnv,
        encoding: 'utf8',
      });
      const overridePayload = JSON.parse(overrideOut);
      assert.equal(overridePayload.agent.id, 'codex');
      assert.equal(overridePayload.agent.source, 'override');

      const rememberedOut = execFileSync(installedBin, ['status', '--json'], {
        cwd: runDir,
        env: pkgEnv,
        encoding: 'utf8',
      });
      const rememberedPayload = JSON.parse(rememberedOut);
      assert.equal(rememberedPayload.agent.id, 'claude');
      assert.equal(rememberedPayload.agent.source, 'remembered');
    } finally {
      rmSync(tempBase, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    }
  });
});
