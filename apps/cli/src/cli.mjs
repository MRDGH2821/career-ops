import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const PACKAGE_JSON_PATH = resolve(__dirname, '..', 'package.json');

function readPackageMeta() {
  const raw = readFileSync(PACKAGE_JSON_PATH, 'utf8');
  const pkg = JSON.parse(raw);
  return { name: pkg.name, version: pkg.version };
}

function formatHelp(meta) {
  return [
    `${meta.name} v${meta.version}`,
    '',
    'Usage:',
    '  career-ops [command] [options]',
    '',
    'Commands:',
    '  status      Show CLI version, working directory, and workspace detection',
    '  help        Show this help message',
    '',
    'Options:',
    '  -h, --help     Show help',
    '  -v, --version  Show version',
    '      --json     Output structured JSON where supported',
  ].join('\n');
}

function detectWorkspace(cwd) {
  const envRoot = process.env.CAREER_OPS_ROOT || process.env.CAREER_OPS_DATA_DIR || null;
  if (envRoot) {
    return { source: 'env', path: resolve(cwd, envRoot), exists: existsSync(resolve(cwd, envRoot)) };
  }
  const markerPath = join(cwd, '.career-ops-data');
  if (existsSync(markerPath)) {
    return { source: 'marker', path: cwd, exists: true };
  }
  const localConfig = join(cwd, 'config', 'profile.yml');
  if (existsSync(localConfig)) {
    return { source: 'cwd', path: cwd, exists: true };
  }
  return { source: 'none', path: null, exists: false };
}

function parseArgs(argv) {
  const positionals = [];
  const flags = { help: false, version: false, json: false };
  let error = null;

  for (const arg of argv) {
    if (arg === '-h' || arg === '--help') {
      flags.help = true;
    } else if (arg === '-v' || arg === '--version') {
      flags.version = true;
    } else if (arg === '--json') {
      flags.json = true;
    } else if (arg.startsWith('-') && error === null) {
      error = `Unknown option: ${arg}`;
    } else if (!arg.startsWith('-')) {
      positionals.push(arg);
    }
  }

  return { positionals, flags, error };
}

function writeError(stderr, message, json) {
  if (json) {
    stderr.write(`${JSON.stringify({ ok: false, error: message })}\n`);
  } else {
    stderr.write(`${message}\nRun "career-ops --help" for usage.\n`);
  }
}

/**
 * Execute the career-ops CLI with the given argument vector.
 *
 * @param {string[]} argv
 * @param {{ cwd?: string, stdout?: { write: (s: string) => void }, stderr?: { write: (s: string) => void } }} [io]
 * @returns {Promise<number>}
 */
export async function runCli(argv, io = {}) {
  const cwd = io.cwd ?? process.cwd();
  const stdout = io.stdout ?? process.stdout;
  const stderr = io.stderr ?? process.stderr;
  const meta = readPackageMeta();

  const parsed = parseArgs(argv);
  if (parsed.error) {
    writeError(stderr, parsed.error, parsed.flags.json);
    return 1;
  }

  const { positionals, flags } = parsed;

  if (flags.version) {
    if (flags.json) {
      stdout.write(`${JSON.stringify({ name: meta.name, version: meta.version })}\n`);
    } else {
      stdout.write(`${meta.version}\n`);
    }
    return 0;
  }

  const command = positionals[0] ?? null;

  if (flags.help || command === 'help') {
    stdout.write(`${formatHelp(meta)}\n`);
    return 0;
  }

  if (command === null) {
    stdout.write(
      [
        `${meta.name} v${meta.version}`,
        'Run "career-ops --help" for available commands and options.',
      ].join('\n') + '\n',
    );
    return 0;
  }

  if (command === 'status') {
    const workspace = detectWorkspace(cwd);
    const payload = {
      ok: true,
      cli: meta,
      cwd,
      workspace,
    };

    if (flags.json) {
      stdout.write(`${JSON.stringify(payload, null, 2)}\n`);
    } else {
      stdout.write(
        [
          `${meta.name} v${meta.version}`,
          `cwd: ${cwd}`,
          `workspace: ${workspace.exists ? `${workspace.path} (${workspace.source})` : 'not configured'}`,
        ].join('\n') + '\n',
      );
    }
    return 0;
  }

  writeError(stderr, `Unknown command: ${command}`, flags.json);
  return 1;
}
