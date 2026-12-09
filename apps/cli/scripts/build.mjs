import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const PKG_DIR = resolve(__dirname, '..');
const pkg = JSON.parse(readFileSync(join(PKG_DIR, 'package.json'), 'utf8'));

const binRel = pkg.bin?.['career-ops'];
if (!binRel) {
  throw new Error('apps/cli/package.json must define bin["career-ops"]');
}

const binAbs = resolve(PKG_DIR, binRel);
if (!existsSync(binAbs)) {
  throw new Error(`Missing CLI entrypoint: ${binAbs}`);
}

const binContent = readFileSync(binAbs, 'utf8');
if (!binContent.startsWith('#!/usr/bin/env node')) {
  throw new Error(`CLI entrypoint must start with #!/usr/bin/env node: ${binAbs}`);
}

const mode = statSync(binAbs).mode;
if ((mode & 0o111) === 0) {
  throw new Error(`CLI entrypoint is not executable: ${binAbs}`);
}

for (const rel of [
  'bin/career-ops.mjs',
  'src/agent.mjs',
  'src/analytics.mjs',
  'src/cli.mjs',
  'src/config.mjs',
  'src/deps.mjs',
  'src/evaluate.mjs',
  'src/init.mjs',
  'src/lifecycle.mjs',
  'src/plugins.mjs',
  'src/privacy-backup.mjs',
  'src/runtime-script.mjs',
  'src/scan.mjs',
  'src/skill.mjs',
  'src/tracker.mjs',
  'src/ui-dashboard.mjs',
  'src/workflow-inventory.mjs',
  'src/workspace.mjs',
  'scripts/build.mjs',
]) {
  execFileSync(process.execPath, ['--check', join(PKG_DIR, rel)], { stdio: 'inherit' });
}

console.log(`Built ${pkg.name}@${pkg.version} (${binRel})`);
