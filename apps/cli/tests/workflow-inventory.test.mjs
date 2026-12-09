import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  MARKET_MODE_SETS,
  MODE_INVENTORY,
  SCRIPT_INVENTORY,
  WORKFLOW_FAMILIES,
  getWorkflowCoverageSummary,
} from '../src/workflow-inventory.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const PKG_DIR = resolve(__dirname, '..');
const BIN_PATH = join(PKG_DIR, 'bin', 'career-ops.mjs');

describe('career-ops workflow inventory', () => {
  it('defines workflow families with valid issue numbers and titles', () => {
    assert.ok(WORKFLOW_FAMILIES.length >= 10);
    const ids = new Set();
    for (const family of WORKFLOW_FAMILIES) {
      assert.ok(family.id && typeof family.id === 'string');
      assert.ok(!ids.has(family.id), `duplicate family id: ${family.id}`);
      ids.add(family.id);
      assert.ok(family.title && typeof family.title === 'string');
      assert.ok(Number.isInteger(family.issue) && family.issue > 0, `invalid issue for ${family.id}`);
      assert.ok(['implemented', 'planned'].includes(family.status));
    }
  });

  it('maps every mode to a valid family, command, status, and issue', () => {
    const familyIds = new Set(WORKFLOW_FAMILIES.map((f) => f.id));
    const modes = new Set();

    for (const entry of MODE_INVENTORY) {
      assert.ok(entry.mode && typeof entry.mode === 'string');
      assert.ok(!modes.has(entry.mode), `duplicate mode: ${entry.mode}`);
      modes.add(entry.mode);
      assert.ok(familyIds.has(entry.family), `unknown family "${entry.family}" for mode "${entry.mode}"`);
      assert.ok(['implemented', 'planned'].includes(entry.status), `invalid status for "${entry.mode}"`);
      assert.ok(
        entry.command === 'career-ops' || entry.command.startsWith('career-ops '),
        `command must start with "career-ops": ${entry.command}`,
      );
      assert.ok(Number.isInteger(entry.issue) && entry.issue > 0, `invalid issue for "${entry.mode}"`);
      if (entry.aliases !== undefined) {
        assert.ok(Array.isArray(entry.aliases), `aliases must be an array for "${entry.mode}"`);
      }
    }
  });

  it('verifies every implemented mode references a top-level command exposed by the CLI', () => {
    const helpOut = execFileSync(process.execPath, [BIN_PATH, '--help'], { encoding: 'utf8' });
    const implementedCommands = new Set(
      MODE_INVENTORY
        .filter((m) => m.status === 'implemented')
        .map((m) => m.command.split(/\s+/)[1])
        .filter(Boolean),
    );

    assert.ok(implementedCommands.size > 0);
    for (const cmd of implementedCommands) {
      assert.match(helpOut, new RegExp(`\\b${cmd}\\b`), `implemented command "${cmd}" missing from CLI --help`);
    }
  });

  it('maps every script entry with valid category, command, status, and issue', () => {
    const scripts = new Set();
    for (const entry of SCRIPT_INVENTORY) {
      assert.ok(entry.script && typeof entry.script === 'string');
      assert.ok(!scripts.has(entry.script), `duplicate script: ${entry.script}`);
      scripts.add(entry.script);
      assert.ok(['implemented', 'planned', 'internal'].includes(entry.status), `invalid status for script "${entry.script}"`);
      assert.ok(entry.command && typeof entry.command === 'string');
      assert.ok(Number.isInteger(entry.issue) && entry.issue > 0, `invalid issue for script "${entry.script}"`);
    }
  });

  it('includes all market mode sets and computes accurate coverage summary', () => {
    assert.ok(MARKET_MODE_SETS.length >= 23);
    const summary = getWorkflowCoverageSummary();
    assert.equal(summary.modes.total, MODE_INVENTORY.length);
    assert.equal(summary.modes.implemented + summary.modes.planned, MODE_INVENTORY.length);
    assert.equal(summary.scripts.total, SCRIPT_INVENTORY.length);
    assert.equal(
      summary.scripts.implemented + summary.scripts.planned + summary.scripts.internal,
      SCRIPT_INVENTORY.length,
    );
    assert.equal(summary.markets.total, MARKET_MODE_SETS.length);
  });
});
