import { existsSync } from 'node:fs';
import { join } from 'node:path';
import {
  buildWorkspaceChildEnv,
  emitScriptError,
  emitScriptJsonFailure,
  executeWorkspaceScript,
  resolveRuntimeRoot,
  runRuntimeScript,
} from './runtime-script.mjs';
import { resolveActiveWorkspace } from './workspace.mjs';

export function formatPrivacyHelp() {
  return [
    'Usage:',
    '  career-ops privacy <status|scrub|restore> [options]',
    '',
    'Actions:',
    '  status (default)              Report outbound LLM privacy guard status and workspace PII token status',
    '  scrub                         Replace configured PII in user files with stable tokens',
    '  restore                       Restore real values from .pii-token-map.json and remove the map',
    '',
    'Options:',
    '  -w, --workspace <path>        Use a specific workspace for this run only',
    '      --json                    Output structured JSON',
    '  -h, --help                    Show this help message',
  ].join('\n');
}

export function formatBackupHelp() {
  return [
    'Usage:',
    '  career-ops backup (--dest <dir> | --provider <name>) [options]',
    '',
    'Options:',
    '  -w, --workspace <path>        Use a specific workspace for this run only',
    '      --dest <dir>              Destination directory for the backup',
    '      --provider <name>         Cloud/sync provider preset (e.g. icloud, gdrive, onedrive, dropbox)',
    '      --account <text>          Account identifier for provider destination',
    '      --folder <name>           Subfolder name inside destination',
    '      --include-contacts        Include contacts data (blocked on synced destinations unless overridden)',
    '      --allow-synced-contacts   Override contact-sync safeguard for synced destinations',
    '      --include-claude-memory   Include Claude memory directory in backup',
    '      --claude-memory-dir <dir> Custom Claude memory directory path',
    '      --dry-run                 Preview files that would be copied without writing',
    '      --quiet                   Suppress non-error output',
    '      --json                    Output structured JSON',
    '  -h, --help                    Show this help message',
  ].join('\n');
}

export async function handlePrivacy(positionals, flags, ctx) {
  const action = positionals[1] ?? 'status';
  if (!['status', 'scrub', 'restore'].includes(action)) {
    return emitScriptError(
      ctx.stderr,
      `Unknown privacy action: "${action}". Expected one of: status, scrub, restore.`,
      flags.json,
    );
  }

  if (action === 'scrub' || action === 'restore') {
    return executeWorkspaceScript({
      command: 'privacy',
      action,
      scriptName: 'pii-workspace.mjs',
      args: [action, ...positionals.slice(2)],
      flags,
      ctx,
      jsonMode: 'text-only',
    });
  }

  let runtimeRoot;
  try {
    runtimeRoot = resolveRuntimeRoot(ctx.env, 'privacy-status.mjs');
  } catch (err) {
    return emitScriptError(ctx.stderr, err.message, flags.json);
  }

  const guardScript = join(runtimeRoot, 'privacy-status.mjs');
  const piiScript = join(runtimeRoot, 'pii-workspace.mjs');
  if (!existsSync(guardScript)) {
    return emitScriptError(ctx.stderr, `Privacy status script not found: ${guardScript}`, flags.json);
  }
  if (!existsSync(piiScript)) {
    return emitScriptError(ctx.stderr, `PII workspace script not found: ${piiScript}`, flags.json);
  }

  let active;
  try {
    active = resolveActiveWorkspace(ctx.cwd, ctx.env, flags.workspace);
  } catch (err) {
    return emitScriptError(ctx.stderr, err.message, flags.json);
  }

  if (!active.workspace.exists) {
    return emitScriptError(
      ctx.stderr,
      'No active workspace configured. Run "career-ops init <path>" or pass "--workspace <path>".',
      flags.json,
    );
  }

  const childEnv = {
    ...buildWorkspaceChildEnv(ctx.env, active),
    CAREER_OPS_RUNTIME_DIR: runtimeRoot,
  };
  const runner = ctx.runScript ?? runRuntimeScript;

  const guardRes = await runner({
    command: 'privacy',
    action: 'guard-status',
    scriptPath: guardScript,
    args: flags.json ? ['--json'] : [],
    cwd: active.workspace.path,
    env: childEnv,
  });

  const piiRes = await runner({
    command: 'privacy',
    action: 'pii-status',
    scriptPath: piiScript,
    args: ['status'],
    cwd: active.workspace.path,
    env: childEnv,
  });

  const guardExit = typeof guardRes.status === 'number' ? guardRes.status : 1;
  const piiExit = typeof piiRes.status === 'number' ? piiRes.status : 1;
  const exitCode = guardExit !== 0 ? guardExit : piiExit;

  if (!flags.json) {
    if (guardRes.stdout) ctx.stdout.write(guardRes.stdout);
    if (guardRes.stderr) ctx.stderr.write(guardRes.stderr);
    if (piiRes.stdout) ctx.stdout.write(piiRes.stdout);
    if (piiRes.stderr) ctx.stderr.write(piiRes.stderr);
    return exitCode;
  }

  let guardData = null;
  try {
    guardData = JSON.parse(String(guardRes.stdout || '').trim());
  } catch {
    guardData = { raw: String(guardRes.stdout || '').trim() };
  }

  const workspaceInfo = {
    path: active.workspace.path,
    source: active.workspace.source,
  };
  const resolvedPaths = {
    dataRoot: active.resolved.dataRoot,
    profile: active.resolved.profile,
  };

  if (exitCode !== 0) {
    return emitScriptJsonFailure(ctx.stderr, {
      command: 'privacy',
      action: 'status',
      exitCode,
      error: (guardRes.stderr || piiRes.stderr || 'Privacy status check failed').trim(),
      workspace: workspaceInfo,
      resolved: resolvedPaths,
      guard: guardData,
      workspacePii: {
        exitCode: piiExit,
        output: String(piiRes.stdout || '').trim(),
      },
    });
  }

  ctx.stdout.write(`${JSON.stringify({
    ok: true,
    command: 'privacy',
    action: 'status',
    exitCode: 0,
    workspace: workspaceInfo,
    resolved: resolvedPaths,
    guard: guardData,
    workspacePii: {
      exitCode: piiExit,
      output: String(piiRes.stdout || '').trim(),
    },
  }, null, 2)}\n`);
  return 0;
}

export async function handleBackup(positionals, flags, ctx) {
  const args = [...positionals.slice(1)];
  if (flags.dest) args.push('--dest', flags.dest);
  if (flags.provider) args.push('--provider', flags.provider);
  if (flags.account) args.push('--account', flags.account);
  if (flags.folder) args.push('--folder', flags.folder);
  if (flags.includeContacts) args.push('--include-contacts');
  if (flags.allowSyncedContacts) args.push('--allow-synced-contacts');
  if (flags.includeClaudeMemory) args.push('--include-claude-memory');
  if (flags.claudeMemoryDir) args.push('--claude-memory-dir', flags.claudeMemoryDir);
  if (flags.dryRun) args.push('--dry-run');
  if (flags.quiet) args.push('--quiet');

  return executeWorkspaceScript({
    command: 'backup',
    action: 'run',
    scriptName: 'backup.mjs',
    args,
    flags,
    ctx,
    jsonMode: 'native-json',
  });
}
