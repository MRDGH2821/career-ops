import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import {
  buildWorkspaceChildEnv,
  emitScriptError,
  emitScriptJsonFailure,
  resolveMonorepoRoot,
  resolveRuntimeRoot,
  runRuntimeScript,
} from './runtime-script.mjs';
import { executeSkillMode } from './skill.mjs';
import { resolveActiveWorkspace } from './workspace.mjs';

const MANIFESTO_URL = 'https://career-ops.org/manifesto';
const COMMUNITY_ASK_ACTIONS = new Set(['next', 'open', 'status', 'off']);

function parseJsonValue(text) {
  const trimmed = String(text || '').trim();
  if (!trimmed) return null;
  try {
    return JSON.parse(trimmed);
  } catch {
    return null;
  }
}

export function formatTrainingHelp() {
  return [
    'Usage:',
    '  career-ops training [course-or-url...] [options]',
    '',
    'Evaluate a course or certification across 6 dimensions (modes/training.md).',
    '',
    'Options:',
    '  -w, --workspace <path>   Use a specific workspace for this run only',
    '  -a, --agent <id>         Use a specific coding agent for this run only',
    '      --url <url>          Course or certification URL',
    '      --dry-run            Build and print execution plan without launching agent',
    '      --json               Output structured JSON',
    '  -h, --help               Show this help message',
  ].join('\n');
}

export function formatProjectHelp() {
  return [
    'Usage:',
    '  career-ops project [url-or-idea...] [options]',
    '',
    'Evaluate a portfolio project idea across 6 weighted dimensions (modes/project.md).',
    '',
    'Options:',
    '  -w, --workspace <path>   Use a specific workspace for this run only',
    '  -a, --agent <id>         Use a specific coding agent for this run only',
    '      --url <url>          Project or repository URL',
    '      --dry-run            Build and print execution plan without launching agent',
    '      --json               Output structured JSON',
    '  -h, --help               Show this help message',
  ].join('\n');
}

export function formatIdeasHelp() {
  return [
    'Usage:',
    '  career-ops ideas [jd-or-url...] [options]',
    '',
    'Propose buildable project & certification ideas for a JD\'s skill gaps (modes/ideas.md).',
    '',
    'Options:',
    '  -w, --workspace <path>   Use a specific workspace for this run only',
    '  -a, --agent <id>         Use a specific coding agent for this run only',
    '      --url <url>          Job posting URL',
    '      --jd <text>          Job description text',
    '      --jd-file <path>     Path to a JD text/markdown file',
    '      --gaps-only          Run zero-LLM gap extraction only (upskill.mjs --url-text)',
    '      --dry-run            Build and print execution plan without launching agent',
    '      --json               Output structured JSON',
    '  -h, --help               Show this help message',
  ].join('\n');
}

export function formatTitlesHelp() {
  return [
    'Usage:',
    '  career-ops titles [options]',
    '',
    'Propose adjacent job titles (Lateral, Stretch, Pivot) from cv.md (confirm-before-write).',
    '',
    'Options:',
    '  -w, --workspace <path>   Use a specific workspace for this run only',
    '  -a, --agent <id>         Use a specific coding agent for this run only',
    '      --dry-run            Build and print execution plan without launching agent',
    '      --json               Output structured JSON',
    '  -h, --help               Show this help message',
  ].join('\n');
}

export function formatUpskillHelp() {
  return [
    'Usage:',
    '  career-ops upskill [analyze|jd-gap|plan] [args...] [options]',
    '',
    'Actions:',
    '  analyze (default)        Aggregate skill-gap analysis from tracker + reports (upskill.mjs)',
    '  jd-gap <jd-file>         Zero-LLM single-JD skill-gap classification (jd-skill-gap.mjs)',
    '  plan                     Generate web-searched learning plan via coding agent (modes/upskill.md)',
    '',
    'Options:',
    '  -w, --workspace <path>   Use a specific workspace for this run only',
    '  -a, --agent <id>         Use a specific coding agent (with plan)',
    '      --url-text <target>  Analyze a single JD URL or file via upskill.mjs --url-text',
    '      --min-reports <n>    Minimum scored reports threshold (default: 5)',
    '      --summary            Print human-readable summary table',
    '      --dry-run            Preview agent plan without launching agent (with plan)',
    '      --json               Output structured JSON',
    '  -h, --help               Show this help message',
  ].join('\n');
}

export function formatManifestoHelp() {
  return [
    'Usage:',
    '  career-ops manifesto [options]',
    '',
    'Print the CareerOps Manifesto opening and URL (and open in browser unless --no-open/--json).',
    '',
    'Options:',
    '      --no-open            Do not open the manifesto page in a browser',
    '      --json               Output structured JSON without opening a browser',
    '  -h, --help               Show this help message',
  ].join('\n');
}

export function formatCommunityAsksHelp() {
  return [
    'Usage:',
    '  career-ops community-asks <next|open|status|off> [ask] [options]',
    '',
    'Options:',
    '  -w, --workspace <path>   Use a specific workspace for this run only',
    '      --json               Output structured JSON',
    '  -h, --help               Show this help message',
  ].join('\n');
}

function buildSkillInput(positionals, flags) {
  const parts = [...positionals.slice(1)];
  if (flags.url) parts.push(`URL: ${flags.url}`);
  if (flags.jd) parts.push(flags.jd);
  if (flags.jdFile) parts.push(`JD file: ${flags.jdFile}`);
  return parts.join('\n').trim();
}

export async function handleTraining(positionals, flags, ctx) {
  return executeSkillMode({
    mode: 'training',
    inputText: buildSkillInput(positionals, flags),
    flags,
    ctx,
  });
}

export async function handleProject(positionals, flags, ctx) {
  return executeSkillMode({
    mode: 'project',
    inputText: buildSkillInput(positionals, flags),
    flags,
    ctx,
  });
}

export async function handleTitles(positionals, flags, ctx) {
  return executeSkillMode({
    mode: 'titles',
    inputText: buildSkillInput(positionals, flags),
    flags,
    ctx,
  });
}

export async function handleIdeas(positionals, flags, ctx) {
  const { cwd, env, stdout, stderr } = ctx;
  if (!flags.gapsOnly) {
    return executeSkillMode({
      mode: 'ideas',
      inputText: buildSkillInput(positionals, flags),
      flags,
      ctx,
    });
  }

  let runtimeRoot;
  try {
    runtimeRoot = resolveRuntimeRoot(env, 'upskill.mjs');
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

  const scriptPath = join(runtimeRoot, 'upskill.mjs');
  const childEnv = buildWorkspaceChildEnv(env, active);
  const runner = ctx.runStrategyScript || runRuntimeScript;

  let target = flags.urlText || flags.jdFile || flags.url || positionals[1] || null;
  let tmpDir = null;
  try {
    if (!target && flags.jd) {
      tmpDir = mkdtempSync(join(tmpdir(), 'co-ideas-jd-'));
      target = join(tmpDir, 'jd.txt');
      writeFileSync(target, flags.jd, 'utf8');
    } else if (target && !/^https?:\/\//i.test(target)) {
      target = resolve(cwd, target);
    }

    if (!target) {
      return emitScriptError(
        stderr,
        'Missing JD input for --gaps-only. Pass --jd-file <path>, --url <url>, --jd <text>, or a positional path.',
        flags.json,
      );
    }

    const res = await runner({
      command: 'ideas',
      action: 'gaps-only',
      scriptPath,
      args: ['--url-text', target],
      cwd: active.workspace.path,
      env: childEnv,
    });

    if (res.status !== 0) {
      if (flags.json) {
        return emitScriptJsonFailure(stderr, {
          command: 'ideas',
          action: 'gaps-only',
          exitCode: res.status || 1,
          error: (res.stderr || res.stdout || '').trim() || `upskill.mjs exited with status ${res.status}`,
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
        command: 'ideas',
        action: 'gaps-only',
        workspace: active.workspace,
        ...(parsed !== null ? { data: parsed } : { output: res.stdout.trimEnd() }),
      }, null, 2)}\n`);
    } else {
      stdout.write(res.stdout);
      if (res.stderr) stderr.write(res.stderr);
    }
    return 0;
  } finally {
    if (tmpDir) {
      rmSync(tmpDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    }
  }
}

export async function handleUpskill(positionals, flags, ctx) {
  const { cwd, env, stdout, stderr } = ctx;
  const sub = positionals[1] ?? 'analyze';

  if (sub === 'plan') {
    const inputText = positionals.slice(2).join('\n').trim();
    return executeSkillMode({
      mode: 'upskill',
      inputText,
      flags,
      ctx,
    });
  }

  let runtimeRoot;
  try {
    runtimeRoot = resolveRuntimeRoot(env, 'upskill.mjs');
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
  const runner = ctx.runStrategyScript || runRuntimeScript;

  if (sub === 'jd-gap' || sub === 'gap') {
    const rawJd = positionals[2] ?? flags.jdFile ?? null;
    if (!rawJd) {
      return emitScriptError(
        stderr,
        'Missing JD file path. Usage: career-ops upskill jd-gap <jd-file>',
        flags.json,
      );
    }
    const scriptPath = join(runtimeRoot, 'jd-skill-gap.mjs');
    if (!existsSync(scriptPath)) {
      return emitScriptError(stderr, `jd-skill-gap script not found: ${scriptPath}`, flags.json);
    }
    const jdPath = resolve(cwd, rawJd);
    const args = [jdPath];
    if (flags.summary && !flags.json) args.push('--summary');

    const res = await runner({
      command: 'upskill',
      action: 'jd-gap',
      scriptPath,
      args,
      cwd: active.workspace.path,
      env: childEnv,
    });

    if (res.status !== 0) {
      if (flags.json) {
        return emitScriptJsonFailure(stderr, {
          command: 'upskill',
          action: 'jd-gap',
          exitCode: res.status || 1,
          error: (res.stderr || res.stdout || '').trim() || `jd-skill-gap.mjs exited with status ${res.status}`,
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
        command: 'upskill',
        action: 'jd-gap',
        workspace: active.workspace,
        ...(parsed !== null ? { data: parsed } : { output: res.stdout.trimEnd() }),
      }, null, 2)}\n`);
    } else {
      stdout.write(res.stdout);
      if (res.stderr) stderr.write(res.stderr);
    }
    return 0;
  }

  if (sub !== 'analyze') {
    return emitScriptError(
      stderr,
      `Unknown upskill action: "${sub}". Expected one of: analyze, jd-gap, plan.`,
      flags.json,
    );
  }

  const scriptPath = join(runtimeRoot, 'upskill.mjs');
  const args = [];
  if (flags.urlText) {
    const target = /^https?:\/\//i.test(flags.urlText) ? flags.urlText : resolve(cwd, flags.urlText);
    args.push('--url-text', target);
  }
  if (flags.minReports) args.push('--min-reports', flags.minReports);
  if (flags.summary && !flags.json) args.push('--summary');

  const res = await runner({
    command: 'upskill',
    action: 'analyze',
    scriptPath,
    args,
    cwd: active.workspace.path,
    env: childEnv,
  });

  if (res.status !== 0) {
    if (flags.json) {
      return emitScriptJsonFailure(stderr, {
        command: 'upskill',
        action: 'analyze',
        exitCode: res.status || 1,
        error: (res.stderr || res.stdout || '').trim() || `upskill.mjs exited with status ${res.status}`,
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
      command: 'upskill',
      action: 'analyze',
      workspace: active.workspace,
      ...(parsed !== null ? { data: parsed } : { output: res.stdout.trimEnd() }),
    }, null, 2)}\n`);
  } else {
    stdout.write(res.stdout);
    if (res.stderr) stderr.write(res.stderr);
  }
  return 0;
}

export async function handleManifesto(_positionals, flags, ctx) {
  const { cwd, env, stdout, stderr } = ctx;
  let runtimeRoot;
  try {
    runtimeRoot = resolveRuntimeRoot(env, 'manifesto.mjs');
  } catch (err) {
    return emitScriptError(stderr, err.message, flags.json);
  }

  const monorepoRoot = resolveMonorepoRoot(runtimeRoot, env);
  const manifestoPath = existsSync(join(monorepoRoot, 'MANIFESTO.md'))
    ? join(monorepoRoot, 'MANIFESTO.md')
    : join(runtimeRoot, 'MANIFESTO.md');
  let couplet = '';
  if (existsSync(manifestoPath)) {
    const lines = readFileSync(manifestoPath, 'utf8').split(/\r?\n/);
    couplet = [lines[4] || '', lines[5] || ''].filter(Boolean).join('\n');
  }

  if (flags.json || flags.noOpen) {
    if (flags.json) {
      stdout.write(`${JSON.stringify({
        ok: true,
        command: 'manifesto',
        url: MANIFESTO_URL,
        manifestoPath,
        couplet,
      }, null, 2)}\n`);
    } else {
      stdout.write([
        couplet ? `\n  ${couplet.replace(/\n/g, '\n  ')}\n` : '',
        `Read it:  MANIFESTO.md  ·  ${MANIFESTO_URL}`,
        'Sign it:  takes 10 seconds, becomes a public signature with your name on the wall.',
        '',
      ].join('\n'));
    }
    return 0;
  }

  const runner = ctx.runStrategyScript || runRuntimeScript;
  const res = await runner({
    command: 'manifesto',
    action: 'open',
    scriptPath: join(runtimeRoot, 'manifesto.mjs'),
    args: [],
    cwd,
    env,
  });
  if (res.stdout) stdout.write(res.stdout);
  if (res.stderr) stderr.write(res.stderr);
  return res.status;
}

export async function handleCommunityAsks(positionals, flags, ctx) {
  const { cwd, env, stdout, stderr } = ctx;
  const action = positionals[1] ?? 'status';
  if (!COMMUNITY_ASK_ACTIONS.has(action)) {
    return emitScriptError(
      stderr,
      `Unknown community-asks action: "${action}". Expected one of: ${[...COMMUNITY_ASK_ACTIONS].join(', ')}.`,
      flags.json,
    );
  }

  let runtimeRoot;
  try {
    runtimeRoot = resolveRuntimeRoot(env, 'community-asks.mjs');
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
  const runner = ctx.runStrategyScript || runRuntimeScript;
  const res = await runner({
    command: 'community-asks',
    action,
    scriptPath: join(runtimeRoot, 'community-asks.mjs'),
    args: [action, ...positionals.slice(2)],
    cwd: active.workspace.path,
    env: childEnv,
  });

  if (res.status !== 0) {
    if (flags.json) {
      return emitScriptJsonFailure(stderr, {
        command: 'community-asks',
        action,
        exitCode: res.status || 1,
        error: (res.stderr || res.stdout || '').trim() || `community-asks.mjs exited with status ${res.status}`,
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
      command: 'community-asks',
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
