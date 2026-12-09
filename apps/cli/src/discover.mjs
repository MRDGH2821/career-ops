import { join } from 'node:path';
import { executeWorkspaceScript } from './runtime-script.mjs';

/**
 * Format help text for `career-ops discover --help`.
 *
 * @returns {string}
 */
export function formatDiscoverHelp() {
  return [
    'Usage:',
    '  career-ops discover [companies...] [options]   Resolve companies to ATS boards (discover-ats.mjs)',
    '  career-ops discover --from-history [options]   Extract unconfigured companies from scan-history',
    '  career-ops discover --funded [options]         Find recently funded companies (company-funded.mjs)',
    '  career-ops discover --buildlist [options]      Harvest BuildList ATS boards (harvest-buildlist.mjs)',
    '',
    'ATS discovery options:',
    '      --in <file>            YAML file with companies list',
    '      --write                Append resolved entries to portals.yml (default: preview)',
    '      --dry-run              Preview without writing portals.yml',
    '      --summary              Human-readable table output',
    '      --vendors <csv>        Restrict probed ATS vendors',
    '      --small-threshold <n>  Small-board warning threshold (default: 5)',
    '',
    'Common options:',
    '  -w, --workspace <path>     Use a specific workspace for this run only',
    '      --json                 Output structured JSON',
    '  -h, --help                 Show this help message',
  ].join('\n');
}

function discoverResolvedPaths(active, childEnv) {
  return {
    dataRoot: active.resolved.dataRoot,
    portals: active.resolved.portals,
    blacklist: childEnv.CAREER_OPS_BLACKLIST || join(active.workspace.path, 'data', 'blacklist.md'),
    scanHistory: childEnv.CAREER_OPS_SCAN_HISTORY || join(active.workspace.path, 'data', 'scan-history.tsv'),
  };
}

/**
 * Execute `career-ops discover [action|companies...] [options]`.
 *
 * @param {string[]} positionals
 * @param {Record<string, any>} flags
 * @param {any} ctx
 * @returns {Promise<number>}
 */
export async function handleDiscover(positionals, flags, ctx) {
  const sub = positionals[1] ?? null;
  const passthrough = ctx.passthroughArgs ?? [];

  if (flags.funded || sub === 'funded') {
    const extraPos = sub === 'funded' ? positionals.slice(2) : positionals.slice(1);
    const args = [...extraPos, ...passthrough.filter((a) => a !== '--funded')];
    return executeWorkspaceScript({
      command: 'discover',
      action: 'funded',
      scriptFile: 'company-funded.mjs',
      args,
      flags,
      ctx,
      runner: ctx.runDiscoverScript,
      nativeJson: true,
      appendJsonFlag: true,
      resolvedPaths: discoverResolvedPaths,
    });
  }

  if (flags.buildlist || sub === 'buildlist') {
    const extraPos = sub === 'buildlist' ? positionals.slice(2) : positionals.slice(1);
    const args = [...extraPos, ...passthrough.filter((a) => a !== '--buildlist')];
    const isSummary = args.includes('--summary');
    return executeWorkspaceScript({
      command: 'discover',
      action: 'buildlist',
      scriptFile: 'harvest-buildlist.mjs',
      args,
      flags,
      ctx,
      runner: ctx.runDiscoverScript,
      nativeJson: !isSummary,
      appendJsonFlag: !isSummary,
      resolvedPaths: discoverResolvedPaths,
    });
  }

  if (flags.fromHistory || sub === 'new' || sub === 'from-history') {
    const extraPos = (sub === 'new' || sub === 'from-history')
      ? positionals.slice(2)
      : positionals.slice(1);
    const args = [...extraPos, ...passthrough.filter((a) => a !== '--from-history')];
    const isSummary = args.includes('--summary');
    return executeWorkspaceScript({
      command: 'discover',
      action: 'from-history',
      scriptFile: 'discover-new-companies.mjs',
      args,
      flags,
      ctx,
      runner: ctx.runDiscoverScript,
      nativeJson: !isSummary,
      appendJsonFlag: !isSummary,
      resolvedPaths: discoverResolvedPaths,
    });
  }

  const extraPos = sub === 'ats' ? positionals.slice(2) : positionals.slice(1);
  const args = [...extraPos, ...passthrough];
  return executeWorkspaceScript({
    command: 'discover',
    action: 'ats',
    scriptFile: 'discover-ats.mjs',
    args,
    flags,
    ctx,
    runner: ctx.runDiscoverScript,
    nativeJson: false,
    resolvedPaths: discoverResolvedPaths,
  });
}
