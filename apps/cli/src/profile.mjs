import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import {
  buildWorkspaceChildEnv,
  emitScriptError,
  emitScriptJsonFailure,
  resolveRuntimeRoot,
  runRuntimeScript,
} from './runtime-script.mjs';
import { executeSkillMode } from './skill.mjs';
import { resolveActiveWorkspace } from './workspace.mjs';

const PROFILE_SUBCOMMANDS = new Set([
  'interview',
  'master',
  'master-profile',
  'intake',
  'add',
  'expand',
  'skill-proof',
]);

const MASTER_ACTIONS = new Set(['import', 'validate', 'prepare-cv', 'verify-cv']);

function parseJsonValue(text) {
  const trimmed = String(text || '').trim();
  if (!trimmed) return null;
  try {
    return JSON.parse(trimmed);
  } catch {
    return null;
  }
}

/**
 * Format help text for `career-ops profile --help`.
 *
 * @returns {string}
 */
export function formatProfileHelp() {
  return [
    'Usage:',
    '  career-ops profile <subcommand> [args...] [options]',
    '',
    'Subcommands:',
    '  interview                        Run interactive CV & profile interview (confirm-before-write)',
    '  master [import|validate|prepare-cv|verify-cv]',
    '                                   Build, validate, or select from Master Career Profile',
    '  intake [scan|run]                Scan documents/ or run multi-source intake (confirm-before-write)',
    '  add [source]                     Add project, paper, or role to cv.md (confirm-before-write)',
    '  expand [run|evidence|freshness]  Discover GitHub/portfolio competencies or check evidence freshness',
    '  skill-proof                      Map target skills to GitHub repository evidence',
    '',
    'Common options:',
    '  -w, --workspace <path>           Use a specific workspace for this run only',
    '  -a, --agent <id>                 Use a specific coding agent (for skill-backed subcommands)',
    '      --dry-run                    Preview changes without writing',
    '  -y, --yes, --confirm             Confirm write operations where required',
    '      --json                       Output structured JSON',
    '  -h, --help                       Show this help message',
  ].join('\n');
}

async function handleProfileMaster(positionals, flags, ctx, { runtimeRoot, active, childEnv, runner }) {
  const { cwd, stdout, stderr, promptFn } = ctx;
  const rawAction = positionals[2] && !positionals[2].startsWith('-') ? positionals[2] : 'import';
  if (!MASTER_ACTIONS.has(rawAction)) {
    return emitScriptError(
      stderr,
      `Unknown profile master action: "${rawAction}". Expected one of: ${[...MASTER_ACTIONS].join(', ')}.`,
      flags.json,
    );
  }

  const scriptPath = join(runtimeRoot, 'career-profile.mjs');
  if (!existsSync(scriptPath)) {
    return emitScriptError(stderr, `Profile script not found: ${scriptPath}`, flags.json);
  }

  const extraPos = positionals.slice(positionals[2] === rawAction ? 3 : 2);
  const args = [rawAction, ...extraPos];

  if (rawAction === 'import') {
    if (flags.review) {
      if (flags.dryRun) {
        return emitScriptError(
          stderr,
          'Cannot combine --review with --dry-run; omit --review for a read-only preview.',
          flags.json,
        );
      }
      if (!promptFn && !process.stdin.isTTY) {
        return emitScriptError(
          stderr,
          'profile master import --review requires an interactive terminal. Run without --review for a read-only preview.',
          flags.json,
        );
      }
      args.push('--review');
    }
  } else if (rawAction === 'prepare-cv' || rawAction === 'verify-cv') {
    if (flags.payload) args.push('--payload', resolve(cwd, flags.payload));
    if (flags.selection) args.push('--selection', resolve(cwd, flags.selection));
    if (flags.prepared && rawAction === 'verify-cv') args.push('--prepared', resolve(cwd, flags.prepared));
    if (flags.profile) args.push('--profile', resolve(cwd, flags.profile));
  }

  const res = await runner({
    subcommand: 'master',
    action: rawAction,
    scriptPath,
    args,
    cwd: active.workspace.path,
    env: childEnv,
  });

  if (res.status !== 0) {
    if (flags.json) {
      return emitScriptJsonFailure(stderr, {
        command: 'profile',
        subcommand: 'master',
        action: rawAction,
        exitCode: res.status || 1,
        error: (res.stderr || res.stdout || '').trim() || `career-profile.mjs exited with status ${res.status}`,
      });
    }
    if (res.stdout) stdout.write(res.stdout);
    if (res.stderr) stderr.write(res.stderr);
    return res.status || 1;
  }

  if (flags.json) {
    const parsed = rawAction === 'prepare-cv' ? parseJsonValue(res.stdout) : null;
    stdout.write(`${JSON.stringify({
      ok: true,
      command: 'profile',
      subcommand: 'master',
      action: rawAction,
      workspace: active.workspace,
      ...(parsed ? { data: parsed } : { output: res.stdout.trimEnd() }),
    }, null, 2)}\n`);
  } else {
    stdout.write(res.stdout);
    if (res.stderr) stderr.write(res.stderr);
  }
  return 0;
}

async function handleProfileIntake(positionals, flags, ctx, { runtimeRoot, active, childEnv, runner }) {
  const { stdout, stderr, promptFn } = ctx;
  const sub = positionals[2] ?? null;

  if (sub === 'run' || (flags.agent && !flags.commit && !flags.text && !flags.diff && !flags.summary && sub !== 'scan')) {
    const inputText = positionals.slice(sub === 'run' ? 3 : 2).join('\n').trim();
    return executeSkillMode({
      mode: 'intake',
      inputText,
      flags,
      ctx,
      runtimeRoot,
    });
  }

  const scriptPath = join(runtimeRoot, 'intake.mjs');
  if (!existsSync(scriptPath)) {
    return emitScriptError(stderr, `Intake script not found: ${scriptPath}`, flags.json);
  }

  if (flags.commit) {
    let confirmed = Boolean(flags.yes);
    if (!confirmed && promptFn) {
      const ans = (await promptFn('Commit ingested sources to data/intake-state.json? [y/N] ')).trim().toLowerCase();
      confirmed = ans === 'y' || ans === 'yes';
    }
    if (!confirmed) {
      const msg = 'Confirmation required before committing intake state. Re-run with --confirm.';
      if (flags.json) {
        stdout.write(`${JSON.stringify({
          ok: false,
          confirmationRequired: true,
          command: 'profile',
          subcommand: 'intake',
          error: msg,
        }, null, 2)}\n`);
      } else {
        stderr.write(`${msg}\n`);
      }
      return 1;
    }
  }

  const extraPos = positionals.slice(sub === 'scan' ? 3 : 2);
  const args = [];
  if (flags.summary) args.push('--summary');
  if (flags.text) args.push('--text', flags.text);
  if (flags.diff) args.push('--diff', flags.diff);
  if (flags.commit) {
    args.push('--commit');
    if (flags.all) args.push('--all');
    args.push(...extraPos);
  }

  const res = await runner({
    subcommand: 'intake',
    action: flags.commit ? 'commit' : 'scan',
    scriptPath,
    args,
    cwd: active.workspace.path,
    env: childEnv,
  });

  if (res.status !== 0) {
    if (flags.json) {
      return emitScriptJsonFailure(stderr, {
        command: 'profile',
        subcommand: 'intake',
        exitCode: res.status || 1,
        error: (res.stderr || res.stdout || '').trim() || `intake.mjs exited with status ${res.status}`,
      });
    }
    if (res.stdout) stdout.write(res.stdout);
    if (res.stderr) stderr.write(res.stderr);
    return res.status || 1;
  }

  if (flags.json) {
    const parsed = parseJsonValue(res.stdout);
    stdout.write(`${JSON.stringify({
      ok: true,
      command: 'profile',
      subcommand: 'intake',
      workspace: active.workspace,
      ...(parsed !== null ? { data: parsed } : { output: res.stdout.trimEnd() }),
    }, null, 2)}\n`);
  } else {
    stdout.write(res.stdout);
    if (res.stderr) stderr.write(res.stderr);
  }
  return 0;
}

async function handleProfileAdd(positionals, flags, ctx, { runtimeRoot, active, childEnv, runner }) {
  const { cwd, stdout, stderr, promptFn } = ctx;

  if (!flags.payload && !flags.stdin) {
    const inputParts = [...positionals.slice(2)];
    if (flags.url) inputParts.push(`URL: ${flags.url}`);
    return executeSkillMode({
      mode: 'add',
      inputText: inputParts.join('\n').trim(),
      flags,
      ctx,
      runtimeRoot,
    });
  }

  const scriptPath = join(runtimeRoot, 'add-entry.mjs');
  if (!existsSync(scriptPath)) {
    return emitScriptError(stderr, `add-entry script not found: ${scriptPath}`, flags.json);
  }

  const baseArgs = flags.stdin
    ? ['--stdin']
    : [resolve(cwd, flags.payload)];

  if (flags.dryRun) {
    const res = await runner({
      subcommand: 'add',
      action: 'dry-run',
      scriptPath,
      args: [...baseArgs, '--dry-run'],
      cwd: active.workspace.path,
      env: childEnv,
    });
    if (res.status !== 0) {
      if (flags.json) {
        return emitScriptJsonFailure(stderr, {
          command: 'profile',
          subcommand: 'add',
          exitCode: res.status || 1,
          error: (res.stderr || res.stdout || '').trim() || `add-entry.mjs exited with status ${res.status}`,
        });
      }
      if (res.stdout) stdout.write(res.stdout);
      if (res.stderr) stderr.write(res.stderr);
      return res.status || 1;
    }
    const parsed = parseJsonValue(res.stdout);
    if (flags.json) {
      stdout.write(`${JSON.stringify({
        ok: true,
        command: 'profile',
        subcommand: 'add',
        dryRun: true,
        workspace: active.workspace,
        ...(parsed !== null ? { data: parsed } : { output: res.stdout.trimEnd() }),
      }, null, 2)}\n`);
    } else {
      stdout.write(res.stdout);
    }
    return 0;
  }

  if (!flags.yes) {
    const previewRes = await runner({
      subcommand: 'add',
      action: 'preview',
      scriptPath,
      args: [...baseArgs, '--dry-run'],
      cwd: active.workspace.path,
      env: childEnv,
    });
    const previewData = parseJsonValue(previewRes.stdout);

    let confirmed = false;
    if (promptFn) {
      if (!flags.json) {
        stdout.write(`Preview:\n${previewRes.stdout}\n`);
      }
      const ans = (await promptFn('Apply this addition to cv.md / article-digest.md? [y/N] ')).trim().toLowerCase();
      confirmed = ans === 'y' || ans === 'yes';
    }

    if (!confirmed) {
      const msg = 'Confirmation required before writing cv.md or article-digest.md. Re-run with --confirm (or --dry-run to preview).';
      if (flags.json) {
        stdout.write(`${JSON.stringify({
          ok: false,
          confirmationRequired: true,
          command: 'profile',
          subcommand: 'add',
          workspace: active.workspace,
          preview: previewData ?? previewRes.stdout.trimEnd(),
          error: msg,
        }, null, 2)}\n`);
      } else {
        if (!promptFn && previewRes.stdout) stdout.write(previewRes.stdout);
        stderr.write(`${msg}\n`);
      }
      return 1;
    }
  }

  const res = await runner({
    subcommand: 'add',
    action: 'write',
    scriptPath,
    args: baseArgs,
    cwd: active.workspace.path,
    env: childEnv,
  });

  if (res.status !== 0) {
    if (flags.json) {
      return emitScriptJsonFailure(stderr, {
        command: 'profile',
        subcommand: 'add',
        exitCode: res.status || 1,
        error: (res.stderr || res.stdout || '').trim() || `add-entry.mjs exited with status ${res.status}`,
      });
    }
    if (res.stdout) stdout.write(res.stdout);
    if (res.stderr) stderr.write(res.stderr);
    return res.status || 1;
  }

  const parsed = parseJsonValue(res.stdout);
  if (flags.json) {
    stdout.write(`${JSON.stringify({
      ok: true,
      command: 'profile',
      subcommand: 'add',
      dryRun: false,
      workspace: active.workspace,
      ...(parsed !== null ? { data: parsed } : { output: res.stdout.trimEnd() }),
    }, null, 2)}\n`);
  } else {
    stdout.write(res.stdout);
    if (res.stderr) stderr.write(res.stderr);
  }
  return 0;
}

async function handleProfileExpand(positionals, flags, ctx, { runtimeRoot, active, childEnv, runner }) {
  const { stdout, stderr } = ctx;
  const action = positionals[2] ?? 'run';

  if (action === 'freshness' || action === 'evidence' || action === 'github-evidence') {
    const scriptName = action === 'freshness' ? 'evidence-freshness.mjs' : 'github-evidence.mjs';
    const scriptPath = join(runtimeRoot, scriptName);
    if (!existsSync(scriptPath)) {
      return emitScriptError(stderr, `Expand helper script not found: ${scriptPath}`, flags.json);
    }
    const args = [];
    if (action !== 'freshness') {
      if (flags.json) args.push('--json');
      if (flags.since) args.push('--since', flags.since);
    }

    const res = await runner({
      subcommand: 'expand',
      action,
      scriptPath,
      args,
      cwd: active.workspace.path,
      env: childEnv,
    });

    if (res.status !== 0) {
      if (flags.json) {
        return emitScriptJsonFailure(stderr, {
          command: 'profile',
          subcommand: 'expand',
          action,
          exitCode: res.status || 1,
          error: (res.stderr || res.stdout || '').trim() || `${scriptName} exited with status ${res.status}`,
        });
      }
      if (res.stdout) stdout.write(res.stdout);
      if (res.stderr) stderr.write(res.stderr);
      return res.status || 1;
    }

    if (flags.json) {
      const parsed = parseJsonValue(res.stdout);
      stdout.write(`${JSON.stringify({
        ok: true,
        command: 'profile',
        subcommand: 'expand',
        action,
        workspace: active.workspace,
        ...(parsed !== null ? { data: parsed } : { output: res.stdout.trimEnd() }),
      }, null, 2)}\n`);
    } else {
      stdout.write(res.stdout);
      if (res.stderr) stderr.write(res.stderr);
    }
    return 0;
  }

  const inputText = positionals.slice(action === 'run' ? 3 : 2).join('\n').trim();
  return executeSkillMode({
    mode: 'expand',
    inputText,
    flags,
    ctx,
    runtimeRoot,
  });
}

async function handleProfileSkillProof(flags, ctx, { runtimeRoot, active, childEnv, runner }) {
  const { cwd, stdout, stderr } = ctx;
  const scriptPath = join(runtimeRoot, 'skill-proof.mjs');
  if (!existsSync(scriptPath)) {
    return emitScriptError(stderr, `skill-proof script not found: ${scriptPath}`, flags.json);
  }

  const args = [];
  if (flags.jdFile || flags.jd) args.push('--jd', resolve(cwd, flags.jdFile || flags.jd));
  if (flags.skills) args.push('--skills', flags.skills);
  if (flags.repo) args.push('--repo', flags.repo);
  if (flags.maxRepos) args.push('--max-repos', flags.maxRepos);
  if (flags.json) args.push('--json');

  const res = await runner({
    subcommand: 'skill-proof',
    action: 'run',
    scriptPath,
    args,
    cwd: active.workspace.path,
    env: childEnv,
  });

  if (res.status !== 0) {
    if (flags.json) {
      return emitScriptJsonFailure(stderr, {
        command: 'profile',
        subcommand: 'skill-proof',
        exitCode: res.status || 1,
        error: (res.stderr || res.stdout || '').trim() || `skill-proof.mjs exited with status ${res.status}`,
      });
    }
    if (res.stdout) stdout.write(res.stdout);
    if (res.stderr) stderr.write(res.stderr);
    return res.status || 1;
  }

  if (flags.json) {
    const parsed = parseJsonValue(res.stdout);
    stdout.write(`${JSON.stringify({
      ok: true,
      command: 'profile',
      subcommand: 'skill-proof',
      workspace: active.workspace,
      ...(parsed !== null ? { data: parsed } : { output: res.stdout.trimEnd() }),
    }, null, 2)}\n`);
  } else {
    stdout.write(res.stdout);
    if (res.stderr) stderr.write(res.stderr);
  }
  return 0;
}

/**
 * Execute `career-ops profile <subcommand> [args...] [options]`.
 *
 * @param {string[]} positionals
 * @param {Record<string, any>} flags
 * @param {any} ctx
 * @returns {Promise<number>}
 */
export async function handleProfile(positionals, flags, ctx) {
  const { cwd, env, stderr } = ctx;
  const subcommand = positionals[1] ?? null;

  if (!subcommand) {
    return emitScriptError(
      stderr,
      'Missing profile subcommand. Expected one of: interview, master, intake, add, expand, skill-proof.',
      flags.json,
    );
  }

  if (!PROFILE_SUBCOMMANDS.has(subcommand)) {
    return emitScriptError(
      stderr,
      `Unknown profile subcommand: "${subcommand}". Expected one of: interview, master, intake, add, expand, skill-proof.`,
      flags.json,
    );
  }

  let runtimeRoot;
  try {
    runtimeRoot = resolveRuntimeRoot(env, 'path-resolver.mjs');
  } catch (err) {
    return emitScriptError(stderr, err.message, flags.json);
  }

  let active;
  try {
    active = resolveActiveWorkspace(cwd, env, flags.workspace);
  } catch (err) {
    return emitScriptError(stderr, err.message, flags.json);
  }

  if (!active.workspace.exists) {
    return emitScriptError(
      stderr,
      'No active workspace configured. Run "career-ops init <path>" or pass "--workspace <path>".',
      flags.json,
    );
  }

  const childEnv = buildWorkspaceChildEnv(env, active);
  const runner = ctx.runProfileScript || runRuntimeScript;

  if (subcommand === 'interview') {
    const inputText = positionals.slice(2).join('\n').trim();
    return executeSkillMode({ mode: 'interview', inputText, flags, ctx, runtimeRoot });
  }

  if (subcommand === 'master' || subcommand === 'master-profile') {
    return handleProfileMaster(positionals, flags, ctx, { runtimeRoot, active, childEnv, runner });
  }

  if (subcommand === 'intake') {
    return handleProfileIntake(positionals, flags, ctx, { runtimeRoot, active, childEnv, runner });
  }

  if (subcommand === 'add') {
    return handleProfileAdd(positionals, flags, ctx, { runtimeRoot, active, childEnv, runner });
  }

  if (subcommand === 'expand') {
    return handleProfileExpand(positionals, flags, ctx, { runtimeRoot, active, childEnv, runner });
  }

  return handleProfileSkillProof(flags, ctx, { runtimeRoot, active, childEnv, runner });
}
