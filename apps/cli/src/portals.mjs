import { join } from 'node:path';
import { emitScriptError, executeWorkspaceScript } from './runtime-script.mjs';

const PORTALS_ACTIONS = new Map([
  ['validate', { script: 'validate-portals.mjs', nativeJson: false, appendJsonFlag: false }],
  ['verify', { script: 'verify-portals.mjs', nativeJson: false, appendJsonFlag: false }],
  ['audit', { script: 'audit-portals.mjs', nativeJson: 'unless-summary', appendJsonFlag: true }],
  ['reposts', { script: 'detect-reposts.mjs', nativeJson: 'unless-summary', appendJsonFlag: false }],
  ['filter-audit', { script: 'filter-audit.mjs', nativeJson: 'unless-summary', appendJsonFlag: false }],
  ['fix-slugs', { script: 'fix-slugs.mjs', nativeJson: false, appendJsonFlag: false }],
  ['coverage', { script: 'coverage-check.mjs', nativeJson: true, appendJsonFlag: true }],
]);

const CANONICAL_ACTIONS = [...PORTALS_ACTIONS.keys()];

/**
 * Format help text for `career-ops portals --help`.
 *
 * @returns {string}
 */
export function formatPortalsHelp() {
  return [
    'Usage:',
    '  career-ops portals <action> [options]',
    '',
    'Actions:',
    '  validate [--file <path>]             Validate portals.yml structure and filters',
    '  verify [--add <name>] [--strict]     Verify ATS slugs & boards in portals.yml',
    '  audit [--company <name>] [--strict]  Audit enabled companies and board health',
    '  reposts [--window <days>]            Detect reposted jobs in scan-history.tsv',
    '  filter-audit [--summary]             Audit title_filter precision over scan history',
    '  fix-slugs [--dry-run|--fix]          Preview or fix ATS slugs in portals.yml',
    '  coverage <url> --company C --title T Check if a missed job matches portals.yml filters',
    '',
    'Common options:',
    '  -w, --workspace <path>     Use a specific workspace for this run only',
    '      --json                 Output structured JSON',
    '  -h, --help                 Show this help message',
  ].join('\n');
}

/**
 * Execute `career-ops portals <action> [options]`.
 *
 * @param {string[]} positionals
 * @param {Record<string, any>} flags
 * @param {any} ctx
 * @returns {Promise<number>}
 */
export async function handlePortals(positionals, flags, ctx) {
  const rawAction = positionals[1] ?? null;
  if (!rawAction) {
    return emitScriptError(
      ctx.stderr,
      `Missing portals action. Expected one of: ${CANONICAL_ACTIONS.join(', ')}.`,
      flags.json,
    );
  }

  const spec = PORTALS_ACTIONS.get(rawAction);
  if (!spec) {
    return emitScriptError(
      ctx.stderr,
      `Unknown portals action: "${rawAction}". Expected one of: ${CANONICAL_ACTIONS.join(', ')}.`,
      flags.json,
    );
  }

  const args = [...positionals.slice(2), ...(ctx.passthroughArgs ?? [])];
  const isSummary = args.includes('--summary');
  const nativeJson = spec.nativeJson === 'unless-summary' ? !isSummary : Boolean(spec.nativeJson);
  const appendJsonFlag = Boolean(spec.appendJsonFlag && !isSummary);

  return executeWorkspaceScript({
    command: 'portals',
    action: rawAction,
    scriptFile: spec.script,
    args,
    flags,
    ctx,
    runner: ctx.runPortalsScript,
    nativeJson,
    appendJsonFlag,
    resolvedPaths: (active, childEnv) => ({
      dataRoot: active.resolved.dataRoot,
      portals: active.resolved.portals,
      scanHistory: childEnv.CAREER_OPS_SCAN_HISTORY || join(active.workspace.path, 'data', 'scan-history.tsv'),
    }),
  });
}
