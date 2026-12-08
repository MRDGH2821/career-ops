import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runCli } from '../src/cli.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const PKG_DIR = resolve(__dirname, '..');
const BIN_PATH = join(PKG_DIR, 'bin', 'career-ops.mjs');

function makeTempDir(prefix) {
  return realpathSync(mkdtempSync(join(tmpdir(), prefix)));
}

function writeFiles(root, files) {
  for (const [rel, content] of Object.entries(files)) {
    const abs = join(root, rel);
    mkdirSync(dirname(abs), { recursive: true });
    writeFileSync(abs, content, 'utf8');
  }
}

function sha256(filePath) {
  return createHash('sha256').update(readFileSync(filePath)).digest('hex');
}

function createBufferIo(answers = null) {
  let out = '';
  let err = '';
  let idx = 0;
  const io = {
    stdout: { write: (s) => { out += s; } },
    stderr: { write: (s) => { err += s; } },
    isTTY: Array.isArray(answers),
    getOut: () => out,
    getErr: () => err,
  };
  if (Array.isArray(answers)) {
    io.prompt = async () => answers[idx++] ?? '';
  }
  return io;
}

function cleanEnv(overrides = {}) {
  const base = Object.fromEntries(
    Object.entries(process.env).filter(([k]) => !k.startsWith('CAREER_OPS_')),
  );
  return { ...base, NO_COLOR: '1', ...overrides };
}

describe('career-ops open & workspace resolution', () => {
  it('opens a checkout-local workspace, remembers it outside runtime, and resolves files from any cwd', async () => {
    const base = makeTempDir('co-ws-local-');
    try {
      const workspace = join(base, 'repo');
      const configDir = join(base, 'user-config');
      const unrelatedCwd = join(base, 'elsewhere');
      mkdirSync(unrelatedCwd, { recursive: true });
      writeFiles(workspace, {
        'cv.md': '# Candidate CV\n',
        'config/profile.yml': 'candidate:\n  full_name: Test User\n',
        'data/applications.md': '# Tracker\n',
      });

      const beforeCv = sha256(join(workspace, 'cv.md'));
      const io = createBufferIo(['n', 'y']); // no backup, yes confirm
      const code = await runCli(['open', workspace, '--json'], {
        cwd: unrelatedCwd,
        env: cleanEnv({ CAREER_OPS_CONFIG_DIR: configDir }),
        ...io,
      });

      assert.equal(code, 0, io.getErr());
      const opened = JSON.parse(io.getOut());
      assert.equal(opened.ok, true);
      assert.equal(opened.workspace.path, workspace);
      assert.equal(opened.workspace.source, 'checkout-local');
      assert.equal(opened.resolved.tracker, join(workspace, 'data/applications.md'));
      assert.equal(opened.resolved.profile, join(workspace, 'config/profile.yml'));
      assert.equal(opened.resolved.cv, join(workspace, 'cv.md'));
      assert.equal(sha256(join(workspace, 'cv.md')), beforeCv);
      assert.ok(existsSync(join(configDir, 'config.json')), 'config.json must be saved outside runtime');

      // Status from unrelated directory should now remember the workspace
      const statusIo = createBufferIo();
      const statusCode = await runCli(['status', '--json'], {
        cwd: unrelatedCwd,
        env: cleanEnv({ CAREER_OPS_CONFIG_DIR: configDir }),
        ...statusIo,
      });
      assert.equal(statusCode, 0, statusIo.getErr());
      const status = JSON.parse(statusIo.getOut());
      assert.equal(status.workspace.path, workspace);
      assert.equal(status.workspace.exists, true);
      assert.equal(status.workspace.remembered, true);
    } finally {
      rmSync(base, { recursive: true, force: true });
    }
  });

  it('creates a byte-for-byte backup outside the workspace when requested', async () => {
    const base = makeTempDir('co-ws-backup-');
    try {
      const workspace = join(base, 'workspace');
      const configDir = join(base, 'user-config');
      writeFiles(workspace, {
        'cv.md': '# Backup CV\n',
        'config/profile.yml': 'candidate:\n  full_name: Backup User\n',
        'data/applications.md': '# Backup Tracker\n',
        'reports/001-role.md': '# Report\n',
        '.career-ops-web/chats/c1.json': '{"ok":true}\n',
      });

      const origHashes = {
        'cv.md': sha256(join(workspace, 'cv.md')),
        'config/profile.yml': sha256(join(workspace, 'config/profile.yml')),
        'data/applications.md': sha256(join(workspace, 'data/applications.md')),
        'reports/001-role.md': sha256(join(workspace, 'reports/001-role.md')),
        '.career-ops-web/chats/c1.json': sha256(join(workspace, '.career-ops-web/chats/c1.json')),
      };

      const io = createBufferIo();
      const code = await runCli(['open', workspace, '--yes', '--backup', '--json'], {
        cwd: base,
        env: cleanEnv({ CAREER_OPS_CONFIG_DIR: configDir }),
        ...io,
      });

      assert.equal(code, 0, io.getErr());
      const res = JSON.parse(io.getOut());
      assert.equal(res.backup.created, true);
      assert.ok(res.backup.path, 'backup path must be reported');
      assert.ok(!res.backup.path.startsWith(workspace), 'backup must live outside workspace');
      assert.ok(res.backup.fileCount >= 5);

      for (const [rel, expected] of Object.entries(origHashes)) {
        assert.equal(sha256(join(workspace, rel)), expected, `original ${rel} modified`);
        assert.equal(sha256(join(res.backup.path, rel)), expected, `backup ${rel} mismatch`);
      }
    } finally {
      rmSync(base, { recursive: true, force: true });
    }
  });

  it('retains original resolution base for .career-ops-data marker and relative CAREER_OPS_TRACKER', async () => {
    const base = makeTempDir('co-ws-relbase-');
    try {
      const legacyCheckout = join(base, 'legacy-checkout');
      const externalData = join(base, 'external-data');
      const configDir = join(base, 'user-config');
      const unrelatedCwd = join(base, 'unrelated');
      mkdirSync(legacyCheckout, { recursive: true });
      mkdirSync(unrelatedCwd, { recursive: true });

      writeFiles(externalData, {
        'cv.md': '# External CV\n',
        'config/profile.yml': 'candidate:\n  full_name: External\n',
        'custom-tracker.md': '# Custom Tracker\n',
      });
      writeFileSync(join(legacyCheckout, '.career-ops-data'), relative(legacyCheckout, externalData), 'utf8');

      const relTracker = relative(legacyCheckout, join(externalData, 'custom-tracker.md'));
      const io = createBufferIo();
      const code = await runCli(['open', legacyCheckout, '--yes', '--no-backup', '--json'], {
        cwd: unrelatedCwd,
        env: cleanEnv({
          CAREER_OPS_CONFIG_DIR: configDir,
          CAREER_OPS_TRACKER: relTracker,
        }),
        ...io,
      });

      assert.equal(code, 0, io.getErr());
      const res = JSON.parse(io.getOut());
      assert.equal(res.workspace.path, externalData);
      assert.equal(res.workspace.source, 'marker');
      assert.equal(res.workspace.resolutionBase, legacyCheckout);
      assert.equal(res.resolved.tracker, join(externalData, 'custom-tracker.md'));

      // Now run status from unrelatedCwd with the same relative CAREER_OPS_TRACKER:
      // it must still resolve relative to legacyCheckout, NOT unrelatedCwd!
      const statusIo = createBufferIo();
      const statusCode = await runCli(['status', '--json'], {
        cwd: unrelatedCwd,
        env: cleanEnv({
          CAREER_OPS_CONFIG_DIR: configDir,
          CAREER_OPS_TRACKER: relTracker,
        }),
        ...statusIo,
      });
      assert.equal(statusCode, 0, statusIo.getErr());
      const status = JSON.parse(statusIo.getOut());
      assert.equal(status.workspace.path, externalData);
      assert.equal(status.resolved.tracker, join(externalData, 'custom-tracker.md'));
    } finally {
      rmSync(base, { recursive: true, force: true });
    }
  });

  it('detects conflicting data locations, applies precedence, and reports conflicts before confirmation', async () => {
    const base = makeTempDir('co-ws-conflict-');
    try {
      const checkout = join(base, 'checkout');
      const markerTarget = join(base, 'marker-workspace');
      const envTarget = join(base, 'env-workspace');
      const configDir = join(base, 'user-config');

      writeFiles(checkout, {
        'cv.md': '# Local CV\n',
        'config/profile.yml': 'candidate:\n  full_name: Local\n',
        '.career-ops-data': relative(checkout, markerTarget),
      });
      writeFiles(markerTarget, {
        'cv.md': '# Marker CV\n',
        'config/profile.yml': 'candidate:\n  full_name: Marker\n',
      });
      writeFiles(envTarget, {
        'cv.md': '# Env CV\n',
        'config/profile.yml': 'candidate:\n  full_name: Env\n',
      });

      // Without --yes in non-interactive mode, it must NOT save config and must exit non-zero while reporting conflicts
      const previewIo = createBufferIo();
      const previewCode = await runCli(['open', checkout, '--json'], {
        cwd: base,
        env: cleanEnv({
          CAREER_OPS_CONFIG_DIR: configDir,
          CAREER_OPS_ROOT: envTarget,
        }),
        ...previewIo,
      });
      assert.notEqual(previewCode, 0);
      assert.equal(existsSync(join(configDir, 'config.json')), false);
      const preview = JSON.parse(previewIo.getOut());
      assert.equal(preview.confirmationRequired, true);
      assert.equal(preview.workspace.path, envTarget);
      assert.equal(preview.workspace.source, 'env');
      assert.ok(preview.conflicts.length >= 2, 'should report marker and local conflicting paths');
    } finally {
      rmSync(base, { recursive: true, force: true });
    }
  });

  it('supports one-run --workspace override without mutating remembered default', async () => {
    const base = makeTempDir('co-ws-override-');
    try {
      const defaultWs = join(base, 'default-ws');
      const overrideWs = join(base, 'override-ws');
      const configDir = join(base, 'user-config');
      writeFiles(defaultWs, { 'cv.md': '# Default\n', 'config/profile.yml': 'candidate:\n  full_name: Default\n' });
      writeFiles(overrideWs, { 'cv.md': '# Override\n', 'config/profile.yml': 'candidate:\n  full_name: Override\n' });

      await runCli(['open', defaultWs, '--yes', '--no-backup', '--json'], {
        cwd: base,
        env: cleanEnv({ CAREER_OPS_CONFIG_DIR: configDir }),
        ...createBufferIo(),
      });

      const overrideIo = createBufferIo();
      const code = await runCli(['status', '--workspace', overrideWs, '--json'], {
        cwd: base,
        env: cleanEnv({ CAREER_OPS_CONFIG_DIR: configDir }),
        ...overrideIo,
      });
      assert.equal(code, 0, overrideIo.getErr());
      const overrideStatus = JSON.parse(overrideIo.getOut());
      assert.equal(overrideStatus.workspace.path, overrideWs);
      assert.equal(overrideStatus.workspace.source, 'override');

      const afterIo = createBufferIo();
      await runCli(['status', '--json'], {
        cwd: base,
        env: cleanEnv({ CAREER_OPS_CONFIG_DIR: configDir }),
        ...afterIo,
      });
      const afterStatus = JSON.parse(afterIo.getOut());
      assert.equal(afterStatus.workspace.path, defaultWs);
    } finally {
      rmSync(base, { recursive: true, force: true });
    }
  });

  it('rejects Claude plugin install copy paths and inaccessible workspace paths', async () => {
    const base = makeTempDir('co-ws-errors-');
    try {
      const home = join(base, 'home');
      const pluginCopy = join(home, '.claude', 'plugins', 'cache', 'career-ops', '1.0');
      const configDir = join(base, 'user-config');
      mkdirSync(pluginCopy, { recursive: true });
      writeFiles(pluginCopy, { 'cv.md': '# Unsafe\n' });

      const pluginIo = createBufferIo();
      const pluginCode = await runCli(['open', pluginCopy, '--yes', '--json'], {
        cwd: base,
        env: cleanEnv({
          HOME: home,
          USERPROFILE: home,
          CLAUDE_CONFIG_DIR: join(home, '.claude'),
          CAREER_OPS_CONFIG_DIR: configDir,
        }),
        ...pluginIo,
      });
      assert.notEqual(pluginCode, 0);
      assert.match(pluginIo.getErr(), /plugin/i);

      const missingIo = createBufferIo();
      const missingCode = await runCli(['open', join(base, 'does-not-exist'), '--yes', '--json'], {
        cwd: base,
        env: cleanEnv({ CAREER_OPS_CONFIG_DIR: configDir }),
        ...missingIo,
      });
      assert.notEqual(missingCode, 0);
      assert.match(missingIo.getErr(), /does not exist|not found|inaccessible/i);

      // Unreadable file check (skip on root/win32 if chmod doesn't restrict)
      if (process.platform !== 'win32' && process.getuid?.() !== 0) {
        const lockedWs = join(base, 'locked-ws');
        writeFiles(lockedWs, {
          'cv.md': '# Locked\n',
          'config/profile.yml': 'candidate:\n  full_name: Locked\n',
        });
        chmodSync(join(lockedWs, 'cv.md'), 0o000);
        try {
          const lockedIo = createBufferIo();
          const lockedCode = await runCli(['open', lockedWs, '--yes', '--json'], {
            cwd: base,
            env: cleanEnv({ CAREER_OPS_CONFIG_DIR: configDir }),
            ...lockedIo,
          });
          assert.notEqual(lockedCode, 0);
          assert.match(lockedIo.getErr(), /inaccessible|permission/i);
        } finally {
          chmodSync(join(lockedWs, 'cv.md'), 0o644);
        }
      }
    } finally {
      rmSync(base, { recursive: true, force: true });
    }
  });

  it('discovers plugin default data root ~/career-ops-data when invoked via binary', () => {
    const base = makeTempDir('co-ws-bin-');
    try {
      const home = join(base, 'home');
      const pluginData = join(home, 'career-ops-data');
      const configDir = join(base, 'user-config');
      writeFiles(pluginData, {
        'cv.md': '# Plugin Data CV\n',
        'config/profile.yml': 'candidate:\n  full_name: Plugin User\n',
        'data/applications.md': '# Plugin Tracker\n',
      });

      const res = spawnSync(process.execPath, [BIN_PATH, 'open', pluginData, '--yes', '--no-backup', '--json'], {
        cwd: base,
        encoding: 'utf8',
        env: cleanEnv({
          HOME: home,
          USERPROFILE: home,
          CAREER_OPS_CONFIG_DIR: configDir,
        }),
      });
      assert.equal(res.status, 0, res.stderr);
      const parsed = JSON.parse(res.stdout);
      assert.equal(parsed.ok, true);
      assert.equal(parsed.workspace.path, pluginData);
      assert.equal(parsed.workspace.source, 'plugin');
    } finally {
      rmSync(base, { recursive: true, force: true });
    }
  });

  it('discovers workspaces interactively when open is called without a path', async () => {
    const base = makeTempDir('co-ws-discover-');
    try {
      const home = join(base, 'home');
      const pluginData = join(home, 'career-ops-data');
      const configDir = join(base, 'user-config');
      const unrelatedCwd = join(base, 'elsewhere');
      mkdirSync(unrelatedCwd, { recursive: true });
      writeFiles(pluginData, {
        'cv.md': '# Discovered CV\n',
        'config/profile.yml': 'candidate:\n  full_name: Discovered\n',
      });

      const io = createBufferIo(['1', 'n', 'y']);
      const code = await runCli(['open', '--json'], {
        cwd: unrelatedCwd,
        env: cleanEnv({
          HOME: home,
          USERPROFILE: home,
          CAREER_OPS_CONFIG_DIR: configDir,
        }),
        ...io,
      });
      assert.equal(code, 0, io.getErr());
      assert.match(io.getOut(), /Discovered workspaces:/);
    } finally {
      rmSync(base, { recursive: true, force: true });
    }
  });
});
