// tests/cli-workflow-inventory.test.mjs — release-gate check that every
// career-ops mode, market set, and package.json script is mapped in the
// machine-checkable CLI workflow inventory and documented in
// docs/WORKFLOW_INVENTORY.md (#12).

import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fail, pass, ROOT } from './helpers.mjs';
import {
  MARKET_MODE_SETS,
  MODE_INVENTORY,
  SCRIPT_INVENTORY,
  WORKFLOW_FAMILIES,
} from '../apps/cli/src/workflow-inventory.mjs';

console.log('\nCLI workflow inventory & coverage gate (#12)');

const agents = readFileSync(join(ROOT, 'AGENTS.md'), 'utf8').replace(/\r\n/g, '\n');
const skill = readFileSync(join(ROOT, '.agents', 'skills', 'career-ops', 'SKILL.md'), 'utf8').replace(/\r\n/g, '\n');
const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
const docPath = join(ROOT, 'docs', 'WORKFLOW_INVENTORY.md');

if (!existsSync(docPath)) {
  fail('docs/WORKFLOW_INVENTORY.md does not exist');
}
const inventoryDoc = existsSync(docPath) ? readFileSync(docPath, 'utf8').replace(/\r\n/g, '\n') : '';

// Build lookup of every mode name + alias in MODE_INVENTORY
const modeMap = new Map();
for (const entry of MODE_INVENTORY) {
  modeMap.set(entry.mode, entry);
  for (const alias of entry.aliases ?? []) {
    modeMap.set(alias, entry);
  }
}

// 1. Every mode in AGENTS.md "Skill Modes" table must be in MODE_INVENTORY
const skillModesTable = agents.match(/### Skill Modes\n\n([\s\S]*?)\n\n/)?.[1] ?? '';
const agentsModes = [...new Set(
  [...skillModesTable.matchAll(/\|\s*`([a-z][a-z/-]*)[^`]*`[^|\n]*\|\s*$/gm)].map((m) => m[1]),
)];

const missingFromAgents = agentsModes.filter((m) => !modeMap.has(m));
if (agentsModes.length < 20) {
  fail(`could not parse AGENTS.md Skill Modes table (found ${agentsModes.length})`);
} else if (missingFromAgents.length === 0) {
  pass(`all ${agentsModes.length} AGENTS.md Skill Modes are mapped in MODE_INVENTORY`);
} else {
  fail(`AGENTS.md modes missing from MODE_INVENTORY: ${missingFromAgents.join(', ')}`);
}

// 2. Every mode in SKILL.md "Mode Routing" table must be in MODE_INVENTORY
const routedModes = [...new Set(
  [...skill.matchAll(/^\| `[^`]+` \| `([^`]+)` \|$/gm)].map((m) => m[1]),
)];
const missingFromSkill = routedModes.filter((m) => !modeMap.has(m));
if (routedModes.length < 20) {
  fail(`could not parse SKILL.md Mode Routing table (found ${routedModes.length})`);
} else if (missingFromSkill.length === 0) {
  pass(`all ${routedModes.length} SKILL.md routed modes are mapped in MODE_INVENTORY`);
} else {
  fail(`SKILL.md modes missing from MODE_INVENTORY: ${missingFromSkill.join(', ')}`);
}

// 3. Every package.json script must be in SCRIPT_INVENTORY
const pkgScripts = Object.keys(pkg.scripts ?? {});
const scriptSet = new Set(SCRIPT_INVENTORY.map((s) => s.script));
const missingScripts = pkgScripts.filter((s) => !scriptSet.has(s));
const extraScripts = [...scriptSet].filter((s) => !pkgScripts.includes(s));

if (missingScripts.length === 0 && extraScripts.length === 0) {
  pass(`all ${pkgScripts.length} package.json scripts are mapped in SCRIPT_INVENTORY`);
} else {
  if (missingScripts.length) fail(`package.json scripts missing from SCRIPT_INVENTORY: ${missingScripts.join(', ')}`);
  if (extraScripts.length) fail(`SCRIPT_INVENTORY lists removed package.json scripts: ${extraScripts.join(', ')}`);
}

// 4. Every market directory under modes/ must be in MARKET_MODE_SETS
const modesDir = join(ROOT, 'packages', 'skills', 'modes');
const nonMarketDirs = new Set(['heuristics', 'interview', 'oferta-signals', 'pdf', 'regional']);
const marketDirs = readdirSync(modesDir, { withFileTypes: true })
  .filter((d) => d.isDirectory() && !nonMarketDirs.has(d.name))
  .map((d) => d.name)
  .sort();
const trackedMarkets = new Set(MARKET_MODE_SETS.map((m) => m.code));
const missingMarkets = marketDirs.filter((m) => !trackedMarkets.has(m));
const extraMarkets = [...trackedMarkets].filter((m) => !marketDirs.includes(m));

if (missingMarkets.length === 0 && extraMarkets.length === 0) {
  pass(`all ${marketDirs.length} market mode directories are mapped in MARKET_MODE_SETS`);
} else {
  if (missingMarkets.length) fail(`modes/ market directories missing from MARKET_MODE_SETS: ${missingMarkets.join(', ')}`);
  if (extraMarkets.length) fail(`MARKET_MODE_SETS lists unknown market directories: ${extraMarkets.join(', ')}`);
}

// 5. docs/WORKFLOW_INVENTORY.md must reference every family issue and every mode
if (inventoryDoc) {
  const missingIssues = WORKFLOW_FAMILIES.filter((f) => !inventoryDoc.includes(`#${f.issue}`));
  const missingDocModes = MODE_INVENTORY.filter((m) => !inventoryDoc.includes(`\`${m.mode}\``));
  if (missingIssues.length === 0 && missingDocModes.length === 0) {
    pass(`docs/WORKFLOW_INVENTORY.md documents all ${WORKFLOW_FAMILIES.length} workflow-family issues and ${MODE_INVENTORY.length} modes`);
  } else {
    if (missingIssues.length) fail(`docs/WORKFLOW_INVENTORY.md missing issue references: ${missingIssues.map((f) => `#${f.issue}`).join(', ')}`);
    if (missingDocModes.length) fail(`docs/WORKFLOW_INVENTORY.md missing modes: ${missingDocModes.map((m) => m.mode).join(', ')}`);
  }
}
