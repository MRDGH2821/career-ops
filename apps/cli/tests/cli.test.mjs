import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const PKG_DIR = resolve(__dirname, '..');
const BIN_PATH = join(PKG_DIR, 'bin', 'career-ops.mjs');
const PKG_JSON = JSON.parse(readFileSync(join(PKG_DIR, 'package.json'), 'utf8'));

function runCli(args, cwd = tmpdir()) {
  return execFileSync(process.execPath, [BIN_PATH, ...args], {
    cwd,
    encoding: 'utf8',
    env: { ...process.env, NO_COLOR: '1' },
  });
}

describe('career-ops CLI entrypoint', () => {
  it('prints help with --help and -h', () => {
    const out = runCli(['--help']);
    assert.match(out, /career-ops/);
    assert.match(out, /Usage:/i);
    assert.match(out, /status/);

    const shortOut = runCli(['-h']);
    assert.equal(shortOut, out);
  });

  it('prints package version with --version and -v', () => {
    const out = runCli(['--version']).trim();
    assert.equal(out, PKG_JSON.version);

    const shortOut = runCli(['-v']).trim();
    assert.equal(shortOut, PKG_JSON.version);
  });

  it('prints JSON version with --version --json', () => {
    const out = runCli(['--version', '--json']);
    const parsed = JSON.parse(out);
    assert.equal(parsed.name, PKG_JSON.name);
    assert.equal(parsed.version, PKG_JSON.version);
  });

  it('reports status as JSON from an unrelated directory without git', () => {
    const unrelatedDir = mkdtempSync(join(tmpdir(), 'co-cli-unrelated-'));
    try {
      const out = runCli(['status', '--json'], unrelatedDir);
      const parsed = JSON.parse(out);
      assert.equal(parsed.ok, true);
      assert.equal(parsed.cli.name, PKG_JSON.name);
      assert.equal(parsed.cli.version, PKG_JSON.version);
      assert.equal(parsed.cwd, unrelatedDir);
    } finally {
      rmSync(unrelatedDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    }
  });

  it('prints overview when invoked with no arguments', () => {
    const unrelatedDir = mkdtempSync(join(tmpdir(), 'co-cli-noargs-'));
    try {
      const out = runCli([], unrelatedDir);
      assert.match(out, /career-ops/);
      assert.match(out, /--help/);
    } finally {
      rmSync(unrelatedDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    }
  });

  it('exits non-zero on unknown command or unknown flag', () => {
    assert.throws(
      () => runCli(['nonexistent-command']),
      (err) => err.status !== 0 && /Unknown command/i.test(String(err.stderr)),
    );
    assert.throws(
      () => runCli(['--nonexistent-flag']),
      (err) => err.status !== 0 && /Unknown option/i.test(String(err.stderr)),
    );
    assert.throws(
      () => runCli(['nonexistent-command', '--json']),
      (err) => {
        if (err.status === 0) return false;
        const parsed = JSON.parse(String(err.stderr));
        return parsed.ok === false && /Unknown command/i.test(parsed.error);
      },
    );
  });

  it('has executable permissions on bin/career-ops.mjs', () => {
    const mode = statSync(BIN_PATH).mode;
    assert.ok((mode & 0o111) !== 0, 'bin/career-ops.mjs should have executable bit set');
  });
});
