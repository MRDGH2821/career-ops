import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  checkAgentPermissions,
  resolveActiveAgent,
} from './agent.mjs';
import {
  buildWorkspaceChildEnv,
  emitScriptError,
  resolveRuntimeRoot,
} from './runtime-script.mjs';
import { MARKET_MODE_SETS, MODE_INVENTORY } from './workflow-inventory.mjs';
import { resolveActiveWorkspace } from './workspace.mjs';

const SKILL_ACTIONS = new Set(['list', 'run']);

const MODE_LOOKUP = new Map();
for (const entry of MODE_INVENTORY) {
  MODE_LOOKUP.set(entry.mode, entry);
  for (const alias of entry.aliases ?? []) {
    MODE_LOOKUP.set(alias, entry);
  }
}

export function resolveModeFile(runtimeRoot, mode) {
  if (mode === 'discovery') {
    return join(runtimeRoot, '.agents', 'skills', 'career-ops', 'SKILL.md');
  }
  if (mode === 'auto-pipeline') {
    return join(runtimeRoot, 'modes', 'oferta.md');
  }
  const direct = join(runtimeRoot, 'modes', `${mode}.md`);
  if (existsSync(direct)) return direct;
  return null;
}

export async function readProfileLanguage(runtimeRoot, profilePath) {
  if (!profilePath || !existsSync(profilePath)) {
    return { outputLanguage: 'en', marketOverlays: [] };
  }
  try {
    const { loadYaml } = await import(pathToFileURL(join(runtimeRoot, 'lib', 'yaml-document.mjs')).href);
    const parsed = loadYaml(readFileSync(profilePath, 'utf8'));
    const lang = parsed?.language;
    const outputLanguage = typeof lang?.output === 'string' && lang.output.trim()
      ? lang.output.trim()
      : 'en';
    const rawDirs = lang?.modes_dir;
    const marketOverlays = Array.isArray(rawDirs)
      ? rawDirs.filter((d) => typeof d === 'string' && d.trim()).map((d) => d.trim())
      : typeof rawDirs === 'string' && rawDirs.trim()
        ? [rawDirs.trim()]
        : [];
    return { outputLanguage, marketOverlays };
  } catch {
    return { outputLanguage: 'en', marketOverlays: [] };
  }
}

function buildSkillArgs(agentId, prompt, outputFile, runtimeRoot) {
  switch (agentId) {
    case 'claude':
      return ['-p', prompt, '--output-format', 'text'];
    case 'codex':
      return ['exec', '--ephemeral', '--output-last-message', outputFile, prompt];
    case 'opencode':
      return ['run', prompt];
    case 'hermes':
      return ['chat', '-q', prompt, '--oneshot', '-Q', '--no-restore-cwd'];
    case 'pi':
      return ['-p', '--no-approve', '--no-skills', '--skill', join(runtimeRoot, '.agents', 'skills', 'career-ops'), `/skill:career-ops ${prompt}`];
    default:
      return ['-p', prompt];
  }
}

export async function invokeSkillAgent({ agent, prompt, workspacePath, runtimeRoot, env }) {
  const { resolveCliLaunch } = await import(pathToFileURL(join(runtimeRoot, 'lib', 'agent-launch.mjs')).href);
  const tmpDir = mkdtempSync(join(tmpdir(), 'co-skill-agent-'));
  const outputFile = join(tmpDir, 'last-message.txt');
  try {
    const rawArgs = buildSkillArgs(agent.id, prompt, outputFile, runtimeRoot);
    const launch = resolveCliLaunch(agent.path || agent.bin, rawArgs, { env });
    const res = spawnSync(launch.command, launch.args, {
      cwd: workspacePath,
      env,
      encoding: 'utf8',
      maxBuffer: 16 * 1024 * 1024,
    });
    if (res.error) {
      throw new Error(`Failed to launch ${agent.name}: ${res.error.message}`);
    }
    if (res.status !== 0) {
      const detail = (res.stderr || res.stdout || '').trim();
      throw new Error(`${agent.name} exited with status ${res.status}${detail ? `: ${detail}` : ''}`);
    }
    if (agent.id === 'codex' && existsSync(outputFile)) {
      const msg = readFileSync(outputFile, 'utf8').trim();
      if (msg) return { output: msg };
    }
    return { output: String(res.stdout || '').trimEnd() };
  } finally {
    rmSync(tmpDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }
}

export function buildSkillPrompt({
  runtimeRoot,
  workspacePath,
  skillEntrypoint,
  mode,
  modeFile,
  outputLanguage,
  marketOverlays,
  inputText,
}) {
  const lines = [
    `Run career-ops skill mode "${mode}".`,
    '',
    '## Resolved Runtime & Workspace Roots',
    `- PROJECT_ROOT (shared runtime): ${runtimeRoot}`,
    `- DATA_ROOT (selected workspace): ${workspacePath}`,
    `- Skill router: ${skillEntrypoint}`,
    `- Contract: ${join(runtimeRoot, 'AGENTS.md')}`,
    ...(modeFile ? [`- Mode instructions: ${modeFile}`] : []),
    '',
    '## Output Language Directive',
    `Write all human-facing output in ${outputLanguage} regardless of the language of these instructions or the job description.`,
  ];

  if (marketOverlays.length > 0) {
    lines.push(`Market overlays configured (language.modes_dir): ${marketOverlays.join(', ')}`);
  }

  lines.push(
    '',
    '## Rules',
    '- Resolve User Layer files (cv.md, config/profile.yml, portals.yml, data/, reports/, output/) against DATA_ROOT.',
    '- Resolve System Layer files (AGENTS.md, modes/, scripts, templates/) against PROJECT_ROOT.',
    '- Follow Source-of-Truth, Untrusted External Content, and Ethical Use rules in AGENTS.md.',
  );

  if (inputText) {
    lines.push('', '## Request Input', inputText);
  }

  return lines.join('\n');
}

/**
 * Format help text for `career-ops skill --help`.
 *
 * @returns {string}
 */
export function formatSkillHelp() {
  return [
    'Usage:',
    '  career-ops skill <action> [args...] [options]',
    '',
    'Actions:',
    '  list (default)               Show the core skill, runtime root, workspace, and supported modes',
    '  run <mode> [input...]        Run a supported skill mode using the selected workspace and runtime',
    '',
    'Options:',
    '  -w, --workspace <path>       Use a specific workspace for this run only',
    '  -a, --agent <id>             Use a specific coding agent for this run only',
    '      --url <url>              Optional URL input for the skill mode',
    '      --jd <text>              Optional JD text input for the skill mode',
    '      --dry-run                Build and print the skill execution plan without launching the agent',
    '      --json                   Output structured JSON',
    '  -h, --help                   Show this help message',
  ].join('\n');
}

/**
 * Execute `career-ops skill <action> [args...] [options]`.
 *
 * @param {string[]} positionals
 * @param {Record<string, any>} flags
 * @param {{
 *   cwd: string,
 *   env: NodeJS.ProcessEnv,
 *   stdout: { write: (s: string) => void },
 *   stderr: { write: (s: string) => void },
 *   runSkillAgent?: (opts: {
 *     agent: any,
 *     mode: string,
 *     prompt: string,
 *     workspacePath: string,
 *     runtimeRoot: string,
 *     env: NodeJS.ProcessEnv,
 *   }) => Promise<{ output: string }>,
 * }} ctx
 * @returns {Promise<number>}
 */
export async function handleSkill(positionals, flags, ctx) {
  const { cwd, env, stdout, stderr } = ctx;
  const action = positionals[1] ?? 'list';

  if (!SKILL_ACTIONS.has(action)) {
    return emitScriptError(
      stderr,
      `Unknown skill action: ${action}. Supported actions: ${[...SKILL_ACTIONS].join(', ')}`,
      flags.json,
    );
  }

  let runtimeRoot;
  try {
    runtimeRoot = resolveRuntimeRoot(env, 'AGENTS.md');
  } catch (err) {
    return emitScriptError(stderr, err.message, flags.json);
  }

  const skillEntrypoint = join(runtimeRoot, '.agents', 'skills', 'career-ops', 'SKILL.md');
  if (!existsSync(skillEntrypoint)) {
    return emitScriptError(
      stderr,
      `Skill entrypoint not found at ${skillEntrypoint}.`,
      flags.json,
    );
  }

  if (action === 'list') {
    let active = null;
    let activeAgent = null;
    try {
      active = resolveActiveWorkspace(cwd, env, flags.workspace);
    } catch (err) {
      return emitScriptError(stderr, err.message, flags.json);
    }
    try {
      activeAgent = resolveActiveAgent(env, flags.agent);
    } catch (err) {
      return emitScriptError(stderr, err.message, flags.json);
    }

    const modes = MODE_INVENTORY.map((m) => ({
      mode: m.mode,
      aliases: m.aliases ?? [],
      family: m.family,
      command: m.command,
      status: m.status,
    }));

    if (flags.json) {
      stdout.write(`${JSON.stringify({
        ok: true,
        action: 'list',
        runtimeRoot,
        skillEntrypoint,
        workspace: active.workspace,
        agent: activeAgent,
        modes,
        markets: MARKET_MODE_SETS,
      }, null, 2)}\n`);
    } else {
      const lines = [
        `Skill: career-ops (${skillEntrypoint})`,
        `Runtime: ${runtimeRoot}`,
        `Workspace: ${active.workspace.exists ? active.workspace.path : 'not configured'}`,
        `Agent: ${activeAgent.agentId ? `${activeAgent.agentId} (${activeAgent.installed ? 'installed' : 'not installed'})` : 'not configured'}`,
        `Supported modes (${modes.length}): ${modes.map((m) => m.mode).join(', ')}`,
      ];
      stdout.write(`${lines.join('\n')}\n`);
    }
    return 0;
  }

  const rawMode = positionals[2] ?? null;
  if (!rawMode) {
    return emitScriptError(
      stderr,
      'Missing skill mode. Usage: career-ops skill run <mode> [input...]',
      flags.json,
    );
  }

  const inputParts = [...positionals.slice(3)];
  if (flags.url) inputParts.push(`URL: ${flags.url}`);
  if (flags.jd) inputParts.push(flags.jd);
  const inputText = inputParts.join('\n').trim();

  return executeSkillMode(rawMode, inputText, flags, ctx);
}

/**
 * Execute a named career-ops skill mode against the active workspace and agent.
 *
 * @param {string} rawMode
 * @param {string} inputText
 * @param {Record<string, any>} flags
 * @param {{
 *   cwd: string,
 *   env: NodeJS.ProcessEnv,
 *   stdout: { write: (s: string) => void },
 *   stderr: { write: (s: string) => void },
 *   runSkillAgent?: (opts: {
 *     agent: any,
 *     mode: string,
 *     prompt: string,
 *     workspacePath: string,
 *     runtimeRoot: string,
 *     env: NodeJS.ProcessEnv,
 *   }) => Promise<{ output: string }>,
 * }} ctx
 * @returns {Promise<number>}
 */
export async function executeSkillMode(rawMode, inputText, flags, ctx) {
  const { cwd, env, stdout, stderr } = ctx;

  let runtimeRoot;
  try {
    runtimeRoot = resolveRuntimeRoot(env, 'AGENTS.md');
  } catch (err) {
    return emitScriptError(stderr, err.message, flags.json);
  }

  const skillEntrypoint = join(runtimeRoot, '.agents', 'skills', 'career-ops', 'SKILL.md');
  if (!existsSync(skillEntrypoint)) {
    return emitScriptError(
      stderr,
      `Skill entrypoint not found at ${skillEntrypoint}.`,
      flags.json,
    );
  }

  const modeEntry = MODE_LOOKUP.get(rawMode);
  if (!modeEntry) {
    return emitScriptError(
      stderr,
      `Unknown skill mode: "${rawMode}". Run "career-ops skill list" to see supported modes.`,
      flags.json,
    );
  }

  const inputParts = [...positionals.slice(3)];
  if (flags.url) inputParts.push(`URL: ${flags.url}`);
  if (flags.jd) inputParts.push(flags.jd);
  const inputText = inputParts.join('\n').trim();

  return executeSkillMode({
    mode: modeEntry.mode,
    inputText,
    flags,
    ctx,
    runtimeRoot,
    skillEntrypoint,
  });
}

/**
 * Execute a named career-ops skill mode against the active workspace and agent.
 *
 * @param {{
 *   mode: string,
 *   inputText?: string,
 *   flags: Record<string, any>,
 *   ctx: {
 *     cwd: string,
 *     env: NodeJS.ProcessEnv,
 *     stdout: { write: (s: string) => void },
 *     stderr: { write: (s: string) => void },
 *     runSkillAgent?: (opts: any) => Promise<{ output: string }>,
 *   },
 *   runtimeRoot?: string,
 *   skillEntrypoint?: string,
 * }} opts
 * @returns {Promise<number>}
 */
export async function executeSkillMode({
  mode,
  inputText = '',
  flags,
  ctx,
  runtimeRoot: providedRuntimeRoot,
  skillEntrypoint: providedSkillEntrypoint,
}) {
  const { cwd, env, stdout, stderr } = ctx;

  let runtimeRoot = providedRuntimeRoot;
  if (!runtimeRoot) {
    try {
      runtimeRoot = resolveRuntimeRoot(env, 'AGENTS.md');
    } catch (err) {
      return emitScriptError(stderr, err.message, flags.json);
    }
  }

  const skillEntrypoint = providedSkillEntrypoint || join(runtimeRoot, '.agents', 'skills', 'career-ops', 'SKILL.md');
  if (!existsSync(skillEntrypoint)) {
    return emitScriptError(
      stderr,
      `Skill entrypoint not found at ${skillEntrypoint}.`,
      flags.json,
    );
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
      'No active workspace configured. Run "career-ops init" or "career-ops open <path>" first, or pass --workspace <path>.',
      flags.json,
    );
  }

  let activeAgent;
  try {
    activeAgent = resolveActiveAgent(env, flags.agent);
  } catch (err) {
    return emitScriptError(stderr, err.message, flags.json);
  }
  if (!activeAgent.agentId) {
    return emitScriptError(
      stderr,
      'No coding agent configured. Run "career-ops agent <id>" or pass "--agent <id>".',
      flags.json,
    );
  }

  const permCheck = checkAgentPermissions(activeAgent.agentId, mode, env);
  if (!permCheck.sufficient) {
    return emitScriptError(stderr, permCheck.message, flags.json);
  }

  const modeFile = resolveModeFile(runtimeRoot, mode);
  const { outputLanguage, marketOverlays } = await readProfileLanguage(runtimeRoot, active.resolved.profile);

  const prompt = buildSkillPrompt({
    runtimeRoot,
    workspacePath: active.workspace.path,
    skillEntrypoint,
    mode,
    modeFile,
    outputLanguage,
    marketOverlays,
    inputText,
  });

  const childEnv = {
    ...buildWorkspaceChildEnv(env, active),
    CAREER_OPS_RUNTIME_DIR: runtimeRoot,
  };

  if (flags.dryRun) {
    const payload = {
      ok: true,
      action: 'run',
      dryRun: true,
      mode,
      modeFile,
      runtimeRoot,
      skillEntrypoint,
      workspace: active.workspace,
      agent: activeAgent,
      outputLanguage,
      marketOverlays,
      prompt,
    };
    if (flags.json) {
      stdout.write(`${JSON.stringify(payload, null, 2)}\n`);
    } else {
      stdout.write([
        `Skill dry-run: ${mode}`,
        `Runtime: ${runtimeRoot}`,
        `Workspace: ${active.workspace.path}`,
        `Agent: ${activeAgent.agentId}`,
        `Output language: ${outputLanguage}`,
        ...(marketOverlays.length ? [`Market overlays: ${marketOverlays.join(', ')}`] : []),
        '',
        prompt,
      ].join('\n') + '\n');
    }
    return 0;
  }

  if (!ctx.runSkillAgent && !activeAgent.installed) {
    return emitScriptError(
      stderr,
      `${activeAgent.name} (${activeAgent.id}) is not installed on PATH. Install it or choose another agent with "career-ops agent".`,
      flags.json,
    );
  }

  let result;
  try {
    const runner = ctx.runSkillAgent || invokeSkillAgent;
    result = await runner({
      agent: activeAgent,
      mode,
      prompt,
      workspacePath: active.workspace.path,
      runtimeRoot,
      env: childEnv,
    });
  } catch (err) {
    return emitScriptError(stderr, err.message, flags.json);
  }

  const payload = {
    ok: true,
    action: 'run',
    dryRun: false,
    mode,
    modeFile,
    runtimeRoot,
    workspace: active.workspace,
    agent: activeAgent,
    outputLanguage,
    marketOverlays,
    output: result.output,
  };

  if (flags.json) {
    stdout.write(`${JSON.stringify(payload, null, 2)}\n`);
  } else {
    stdout.write(`${result.output}\n`);
  }
  return 0;
}
