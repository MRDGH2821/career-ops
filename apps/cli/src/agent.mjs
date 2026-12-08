import { accessSync, constants, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { delimiter, join } from 'node:path';
import { readCliConfig } from './config.mjs';

/**
 * Supported coding-agent runtimes and their permission capabilities.
 * Credentials are always managed by the user's chosen agent, never stored by career-ops.
 */
export const SUPPORTED_AGENTS = [
  {
    id: 'claude',
    name: 'Claude Code',
    bin: 'claude',
    run: 'claude -p',
    url: 'https://claude.ai/code',
    permissions: {
      fencing: 'full',
      canWrite: true,
      restrictedWorkflows: [],
      summary: 'Supports per-tool deny lists and full workflow fencing (evaluate, research, cover, pdf, apply).',
      remediation: null,
    },
  },
  {
    id: 'codex',
    name: 'Codex',
    bin: 'codex',
    run: 'codex exec',
    url: 'https://github.com/openai/codex',
    permissions: {
      fencing: 'sandbox',
      canWrite: true,
      restrictedWorkflows: [],
      summary: 'Supports sandboxed read-only and workspace-write execution with --ask-for-approval never.',
      remediation: null,
    },
  },
  {
    id: 'gemini',
    name: 'Gemini CLI',
    bin: 'gemini',
    run: 'gemini -p',
    url: 'https://github.com/google-gemini/gemini-cli',
    permissions: {
      fencing: 'none',
      canWrite: true,
      restrictedWorkflows: [],
      summary: 'Runs with your configured Gemini CLI permissions (no per-worker tool deny list).',
      remediation: 'Use Claude Code or Codex when strict per-worker tool fencing is required.',
    },
  },
  {
    id: 'opencode',
    name: 'OpenCode',
    bin: 'opencode',
    run: 'opencode run',
    url: 'https://opencode.ai',
    permissions: {
      fencing: 'none',
      canWrite: true,
      restrictedWorkflows: [],
      summary: 'Runs with your configured OpenCode permissions (no per-worker tool deny list).',
      remediation: 'Use Claude Code or Codex when strict per-worker tool fencing is required.',
    },
  },
  {
    id: 'pi',
    name: 'Pi',
    bin: 'pi',
    run: 'pi -p',
    url: 'https://github.com/earendil-works/pi',
    permissions: {
      fencing: 'none',
      canWrite: false,
      restrictedWorkflows: ['evaluate', 'research', 'cover', 'pdf', 'write', 'apply'],
      summary: 'Requires /trust in interactive sessions; headless mode cannot safely restrict write/pdf tools.',
      remediation: 'Run interactive `pi` or switch to Claude Code / Codex for automated write or PDF workflows.',
    },
  },
  {
    id: 'antigravity',
    name: 'Antigravity CLI',
    bin: 'agy',
    run: 'agy -p',
    url: 'https://antigravity.google',
    permissions: {
      fencing: 'none',
      canWrite: false,
      restrictedWorkflows: ['batch', 'pdf', 'write'],
      summary: 'Interactive `agy` is supported; headless `agy -p` denies shell commands without blanket allow rules.',
      remediation: 'Use interactive `agy` or switch to Claude Code / Codex for batch or PDF workflows.',
    },
  },
  {
    id: 'grok',
    name: 'Grok Build CLI',
    bin: 'grok',
    run: 'grok -p',
    url: 'https://docs.x.ai/build/overview',
    permissions: {
      fencing: 'none',
      canWrite: true,
      restrictedWorkflows: [],
      summary: 'Runs with your configured Grok CLI permissions (no per-worker tool deny list).',
      remediation: 'Use Claude Code or Codex when strict per-worker tool fencing is required.',
    },
  },
  {
    id: 'qwen',
    name: 'Qwen CLI',
    bin: 'qwen',
    run: 'qwen -p',
    url: 'https://qwen.ai/qwencode',
    permissions: {
      fencing: 'none',
      canWrite: true,
      restrictedWorkflows: [],
      summary: 'Runs with your configured Qwen CLI permissions (no per-worker tool deny list).',
      remediation: 'Use Claude Code or Codex when strict per-worker tool fencing is required.',
    },
  },
  {
    id: 'kimi',
    name: 'Kimi Code CLI',
    bin: 'kimi',
    run: 'kimi -p',
    url: 'https://www.kimi.com/code/docs/en/',
    permissions: {
      fencing: 'none',
      canWrite: false,
      restrictedWorkflows: ['pdf', 'write', 'apply', 'portal-repair'],
      summary: 'Headless `kimi -p` auto-approves file writes and shell commands; restricted from write and pdf workflows.',
      remediation: 'Use interactive `kimi` or switch to Claude Code / Codex for write-capable or PDF workflows.',
    },
  },
  {
    id: 'copilot',
    name: 'GitHub Copilot CLI',
    bin: 'copilot',
    run: 'copilot -p',
    url: 'https://docs.github.com/en/copilot/github-copilot-in-the-cli',
    permissions: {
      fencing: 'none',
      canWrite: true,
      restrictedWorkflows: [],
      summary: 'Runs with your configured Copilot CLI permissions (no per-worker tool deny list).',
      remediation: 'Use Claude Code or Codex when strict per-worker tool fencing is required.',
    },
  },
  {
    id: 'hermes',
    name: 'Hermes Agent',
    bin: 'hermes',
    run: 'hermes chat',
    url: 'https://github.com/NousResearch/hermes-agent',
    permissions: {
      fencing: 'none',
      canWrite: false,
      restrictedWorkflows: ['write', 'apply', 'portal-repair', 'batch'],
      summary: 'Inherits Hermes configured approvals without per-worker sandboxing; restricted from write/batch workflows.',
      remediation: 'Trust the workspace with `hermes skills trust` or switch to Claude Code / Codex for write workflows.',
    },
  },
  {
    id: 'omp',
    name: 'Oh My Pi',
    bin: 'omp',
    run: 'omp -p',
    url: 'https://github.com/can1357/oh-my-pi',
    permissions: {
      fencing: 'none',
      canWrite: false,
      restrictedWorkflows: ['evaluate', 'research', 'cover', 'pdf', 'write', 'apply'],
      summary: 'Interactive `omp` is supported; headless mode does not support evaluate, research, cover, or pdf workers.',
      remediation: 'Use interactive `omp` or switch to Claude Code / Codex for headless evaluation or PDF workflows.',
    },
  },
];

const AGENT_BY_ID = new Map(SUPPORTED_AGENTS.map((a) => [a.id, a]));

function getHome(env = process.env) {
  return env.HOME?.trim() || env.USERPROFILE?.trim() || homedir();
}

/**
 * Build candidate executable search directories from PATH and common per-user install locations.
 *
 * @param {NodeJS.ProcessEnv} [env]
 * @returns {string[]}
 */
export function agentSearchDirs(env = process.env) {
  const fromPath = (env.PATH || '').split(delimiter).filter(Boolean);
  const home = getHome(env);
  const extra = [
    join(home, '.local', 'bin'),
    join(home, '.grok', 'bin'),
    join(home, '.npm-global', 'bin'),
    join(home, '.bun', 'bin'),
    join(home, '.deno', 'bin'),
    join(home, '.kimi-code', 'bin'),
    join(home, '.opencode', 'bin'),
  ];
  if (process.platform === 'win32') {
    const localAppData = env.LOCALAPPDATA || join(home, 'AppData', 'Local');
    const appData = env.APPDATA || join(home, 'AppData', 'Roaming');
    extra.push(
      join(localAppData, 'agy', 'bin'),
      join(localAppData, 'grok', 'bin'),
      join(localAppData, 'Microsoft', 'WindowsApps'),
      join(appData, 'npm'),
    );
  }
  return [...new Set([...fromPath, ...extra])];
}

function binCandidates(bin, env = process.env) {
  if (process.platform !== 'win32') return [bin];
  const pathext = env.PATHEXT || '.COM;.EXE;.BAT;.CMD';
  const exts = pathext
    .split(';')
    .map((e) => e.trim())
    .filter((e) => ['.com', '.exe', '.bat', '.cmd'].includes(e.toLowerCase()));
  return [bin, ...exts.map((ext) => `${bin}${ext}`)];
}

/**
 * Locate an executable binary across the configured search directories.
 *
 * @param {string} bin
 * @param {string[]} dirs
 * @param {NodeJS.ProcessEnv} [env]
 * @returns {string | null}
 */
export function findExecutable(bin, dirs, env = process.env) {
  for (const dir of dirs) {
    for (const candidate of binCandidates(bin, env)) {
      const fullPath = join(dir, candidate);
      try {
        const st = statSync(fullPath);
        if (!st.isFile()) continue;
        if (process.platform !== 'win32') {
          accessSync(fullPath, constants.X_OK);
        }
        return fullPath;
      } catch {
        // Not present or not executable here.
      }
    }
  }
  return null;
}

/**
 * Get the metadata spec for a supported agent ID, or throw an informative error.
 *
 * @param {string} agentId
 */
export function getAgentSpec(agentId) {
  const normalized = String(agentId || '').trim().toLowerCase();
  const spec = AGENT_BY_ID.get(normalized);
  if (!spec) {
    const valid = SUPPORTED_AGENTS.map((a) => a.id).join(', ');
    throw new Error(`Unknown agent "${agentId}". Supported agents: ${valid}`);
  }
  return spec;
}

/**
 * Detect all supported coding agents on this machine.
 *
 * @param {NodeJS.ProcessEnv} [env]
 */
export function detectAgents(env = process.env) {
  const dirs = agentSearchDirs(env);
  return SUPPORTED_AGENTS.map((spec) => {
    const binPath = findExecutable(spec.bin, dirs, env);
    return {
      ...spec,
      installed: Boolean(binPath),
      path: binPath,
    };
  });
}

/**
 * Inspect a single supported agent, including installation status and permissions.
 *
 * @param {string} agentId
 * @param {NodeJS.ProcessEnv} [env]
 */
export function inspectAgent(agentId, env = process.env) {
  const spec = getAgentSpec(agentId);
  const dirs = agentSearchDirs(env);
  const binPath = findExecutable(spec.bin, dirs, env);
  return {
    ...spec,
    installed: Boolean(binPath),
    path: binPath,
  };
}

/**
 * Check whether an agent is installed and has sufficient permissions for a workflow.
 * Returns structured diagnostics and alternative agents when missing or restricted.
 *
 * @param {string} agentId
 * @param {string} [workflowKind]
 * @param {NodeJS.ProcessEnv} [env]
 */
export function checkAgentPermissions(agentId, workflowKind = 'general', env = process.env) {
  const target = inspectAgent(agentId, env);
  const normalizedWorkflow = String(workflowKind || 'general').trim().toLowerCase();
  const allDetected = detectAgents(env);

  const alternatives = allDetected
    .filter((a) => a.id !== target.id && a.installed)
    .filter((a) => {
      if (normalizedWorkflow === 'general') return true;
      if (normalizedWorkflow === 'write' && !a.permissions.canWrite) return false;
      return !a.permissions.restrictedWorkflows.includes(normalizedWorkflow);
    })
    .map((a) => ({ id: a.id, name: a.name, fencing: a.permissions.fencing, path: a.path }));

  if (!target.installed) {
    const altNames = alternatives.map((a) => a.id).join(', ');
    const altHint = altNames
      ? ` Detected alternatives: ${altNames} (use --agent <id> or "career-ops agent <id>").`
      : '';
    return {
      ok: false,
      sufficient: false,
      reason: 'missing',
      workflow: normalizedWorkflow,
      agent: target,
      warnings: [],
      alternatives,
      message: `${target.name} (${target.bin}) is not installed or not executable on PATH. Install from ${target.url}.${altHint}`,
    };
  }

  const isWriteWorkflow = normalizedWorkflow === 'write' || normalizedWorkflow === 'apply' || normalizedWorkflow === 'portal-repair';
  const restricted = target.permissions.restrictedWorkflows.includes(normalizedWorkflow)
    || (isWriteWorkflow && !target.permissions.canWrite);

  if (restricted) {
    const altNames = alternatives.map((a) => a.id).join(', ');
    const altHint = altNames
      ? ` Switch for this run with "--agent ${alternatives[0].id}" or set default with "career-ops agent ${alternatives[0].id}" (available: ${altNames}).`
      : ' Install Claude Code or Codex to run this workflow with enforced permissions.';
    return {
      ok: false,
      sufficient: false,
      reason: 'insufficient_permissions',
      workflow: normalizedWorkflow,
      agent: target,
      warnings: [target.permissions.summary],
      alternatives,
      message: `${target.name} lacks required permission controls for "${normalizedWorkflow}": ${target.permissions.summary}${altHint}`,
    };
  }

  const warnings = [];
  if (target.permissions.fencing === 'none') {
    warnings.push(`${target.name} has no per-worker tool deny list; it runs with your agent's default permissions. ${target.permissions.remediation || ''}`.trim());
  }

  return {
    ok: true,
    sufficient: true,
    reason: 'ok',
    workflow: normalizedWorkflow,
    agent: target,
    warnings,
    alternatives,
    message: `${target.name} is installed (${target.path}) and ready for "${normalizedWorkflow}".`,
  };
}

/**
 * Resolve the active agent for a CLI invocation, honoring a per-run `--agent` override,
 * `CAREER_OPS_AGENT` env var, or the remembered default in per-user CLI config.
 *
 * @param {NodeJS.ProcessEnv} [env]
 * @param {string | null} [explicitOverride]
 */
export function resolveActiveAgent(env = process.env, explicitOverride = null) {
  const overrideId = explicitOverride?.trim() || null;
  if (overrideId) {
    const details = inspectAgent(overrideId, env);
    return {
      id: details.id,
      agentId: details.id,
      source: 'override',
      remembered: false,
      installed: details.installed,
      path: details.path,
      details,
    };
  }

  const envId = env.CAREER_OPS_AGENT?.trim() || null;
  if (envId) {
    const details = inspectAgent(envId, env);
    return {
      id: details.id,
      agentId: details.id,
      source: 'env',
      remembered: false,
      installed: details.installed,
      path: details.path,
      details,
    };
  }

  const cfg = readCliConfig(env);
  if (cfg.defaultAgent?.id) {
    const details = inspectAgent(cfg.defaultAgent.id, env);
    return {
      id: details.id,
      agentId: details.id,
      source: 'remembered',
      remembered: true,
      installed: details.installed,
      path: details.path,
      details,
    };
  }

  return {
    id: null,
    agentId: null,
    source: 'none',
    remembered: false,
    installed: false,
    path: null,
    details: null,
  };
}
