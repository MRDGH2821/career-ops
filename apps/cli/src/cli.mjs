import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { fileURLToPath } from 'node:url';
import { writeCliConfig } from './config.mjs';
import {
  backupWorkspace,
  discoverWorkspaces,
  inspectWorkspaceTarget,
  resolveActiveWorkspace,
} from './workspace.mjs';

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
    '  open [path]   Select an existing workspace, inspect paths, optionally back up, and remember it',
    '  status        Show CLI version, working directory, and active workspace',
    '  help          Show this help message',
    '',
    'Options:',
    '  -w, --workspace <path>  Use a specific workspace for this run only',
    '  -y, --yes, --confirm    Confirm workspace selection without prompting',
    '      --backup            Create a backup before connecting (with open)',
    '      --no-backup         Skip backup before connecting (with open)',
    '      --json              Output structured JSON where supported',
    '  -h, --help              Show help',
    '  -v, --version           Show version',
  ].join('\n');
}

function parseArgs(argv) {
  const positionals = [];
  const flags = {
    help: false,
    version: false,
    json: false,
    yes: false,
    backup: null,
    workspace: null,
  };
  let error = null;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '-h' || arg === '--help') {
      flags.help = true;
    } else if (arg === '-v' || arg === '--version') {
      flags.version = true;
    } else if (arg === '--json') {
      flags.json = true;
    } else if (arg === '-y' || arg === '--yes' || arg === '--confirm') {
      flags.yes = true;
    } else if (arg === '--backup') {
      flags.backup = true;
    } else if (arg === '--no-backup') {
      flags.backup = false;
    } else if (arg === '-w' || arg === '--workspace') {
      const next = argv[i + 1];
      if (!next || next.startsWith('-')) {
        if (error === null) error = `Option ${arg} requires a path argument`;
      } else {
        flags.workspace = next;
        i += 1;
      }
    } else if (arg.startsWith('--workspace=')) {
      const val = arg.slice('--workspace='.length);
      if (!val) {
        if (error === null) error = 'Option --workspace= requires a non-empty path';
      } else {
        flags.workspace = val;
      }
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

function formatInspectionLines(inspection) {
  const lines = [
    `Workspace: ${inspection.workspace.path} (${inspection.workspace.source})`,
    `Resolution base: ${inspection.workspace.resolutionBase}`,
    'Resolved paths:',
    `  cv:      ${inspection.resolved.cv}`,
    `  profile: ${inspection.resolved.profile}`,
    `  tracker: ${inspection.resolved.tracker}`,
    `  portals: ${inspection.resolved.portals}`,
    `  reports: ${inspection.resolved.reportsDir}`,
  ];
  if (inspection.conflicts.length > 0) {
    lines.push('Conflicts (overridden by precedence):');
    for (const c of inspection.conflicts) {
      lines.push(`  - [${c.source}] ${c.path} (${c.reason})`);
    }
  }
  return lines;
}

function createPromptFn(io) {
  if (typeof io.prompt === 'function') {
    return io.prompt;
  }
  const interactive = io.isTTY ?? Boolean(process.stdin.isTTY && process.stdout.isTTY);
  if (!interactive) return null;
  return async (question) => {
    const rl = createInterface({ input: process.stdin, output: process.stdout });
    try {
      return await rl.question(question);
    } finally {
      rl.close();
    }
  };
}

async function handleOpen(positionals, flags, ctx) {
  const { cwd, env, stdout, stderr, promptFn } = ctx;
  let targetPath = positionals[1] ?? null;

  if (!targetPath) {
    const { candidates } = discoverWorkspaces(cwd, env);
    if (!promptFn) {
      writeError(stderr, 'Missing workspace path. Pass "career-ops open <path>" or run interactively.', flags.json);
      return 1;
    }
    if (candidates.length > 0) {
      stdout.write('Discovered workspaces:\n');
      candidates.forEach((c, idx) => {
        stdout.write(`  ${idx + 1}) ${c.workspace.path} (${c.workspace.source})\n`);
      });
    }
    const answer = (await promptFn('Enter workspace number or path: ')).trim();
    const index = Number.parseInt(answer, 10);
    if (Number.isInteger(index) && index >= 1 && index <= candidates.length && String(index) === answer) {
      targetPath = candidates[index - 1].workspace.path;
    } else if (answer) {
      targetPath = answer;
    } else {
      writeError(stderr, 'No workspace path selected.', flags.json);
      return 1;
    }
  }

  let inspection;
  try {
    inspection = inspectWorkspaceTarget(targetPath, cwd, env);
  } catch (err) {
    writeError(stderr, err.message, flags.json);
    return 1;
  }

  if (!flags.yes && !promptFn) {
    if (flags.json) {
      stdout.write(`${JSON.stringify({
        ok: false,
        confirmationRequired: true,
        ...inspection,
      }, null, 2)}\n`);
    } else {
      stdout.write(`${formatInspectionLines(inspection).join('\n')}\n`);
      stderr.write('Confirmation required. Re-run with --yes to save this workspace.\n');
    }
    return 1;
  }

  let wantBackup = flags.backup;
  if (!flags.yes && promptFn) {
    if (!flags.json) {
      stdout.write(`${formatInspectionLines(inspection).join('\n')}\n`);
    }
    if (wantBackup === null) {
      const backupAns = (await promptFn('Create a backup before connecting? [Y/n] ')).trim().toLowerCase();
      wantBackup = backupAns === '' || backupAns === 'y' || backupAns === 'yes';
    }
    const confirmAns = (await promptFn('Use this workspace as your default? [y/N] ')).trim().toLowerCase();
    if (confirmAns !== 'y' && confirmAns !== 'yes') {
      if (flags.json) {
        stdout.write(`${JSON.stringify({ ok: false, cancelled: true, ...inspection }, null, 2)}\n`);
      } else {
        stdout.write('Cancelled. No changes were saved.\n');
      }
      return 1;
    }
  }

  const backup = wantBackup
    ? backupWorkspace(inspection, env)
    : { created: false, path: null, fileCount: 0 };

  writeCliConfig({
    defaultWorkspace: {
      path: inspection.workspace.path,
      source: inspection.workspace.source,
      resolutionBase: inspection.workspace.resolutionBase,
      configuredAt: new Date().toISOString(),
    },
  }, env);

  const payload = {
    ok: true,
    ...inspection,
    backup,
  };

  if (flags.json) {
    stdout.write(`${JSON.stringify(payload, null, 2)}\n`);
  } else {
    const lines = [
      ...formatInspectionLines(inspection),
      backup.created
        ? `Backup created: ${backup.path} (${backup.fileCount} files)`
        : 'Backup: skipped',
      'Saved as default workspace.',
    ];
    stdout.write(`${lines.join('\n')}\n`);
  }
  return 0;
}

/**
 * Execute the career-ops CLI with the given argument vector.
 *
 * @param {string[]} argv
 * @param {{
 *   cwd?: string,
 *   env?: NodeJS.ProcessEnv,
 *   stdout?: { write: (s: string) => void },
 *   stderr?: { write: (s: string) => void },
 *   prompt?: (question: string) => Promise<string>,
 *   isTTY?: boolean,
 * }} [io]
 * @returns {Promise<number>}
 */
export async function runCli(argv, io = {}) {
  const cwd = io.cwd ?? process.cwd();
  const env = io.env ?? process.env;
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

  if (command === 'open') {
    const promptFn = createPromptFn(io);
    return handleOpen(positionals, flags, { cwd, env, stdout, stderr, promptFn });
  }

  if (command === 'status') {
    let active;
    try {
      active = resolveActiveWorkspace(cwd, env, flags.workspace);
    } catch (err) {
      writeError(stderr, err.message, flags.json);
      return 1;
    }

    const payload = {
      ok: true,
      cli: meta,
      cwd,
      workspace: active.workspace,
      resolved: active.resolved,
      conflicts: active.conflicts,
    };

    if (flags.json) {
      stdout.write(`${JSON.stringify(payload, null, 2)}\n`);
    } else {
      const wsLine = active.workspace.exists
        ? `${active.workspace.path} (${active.workspace.source}${active.workspace.remembered ? ', remembered' : ''})`
        : 'not configured';
      const lines = [
        `${meta.name} v${meta.version}`,
        `cwd: ${cwd}`,
        `workspace: ${wsLine}`,
      ];
      if (active.resolved) {
        lines.push(`tracker: ${active.resolved.tracker}`);
      }
      stdout.write(`${lines.join('\n')}\n`);
    }
    return 0;
  }

  writeError(stderr, `Unknown command: ${command}`, flags.json);
  return 1;
}
