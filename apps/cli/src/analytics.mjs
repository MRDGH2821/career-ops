import { emitScriptError, executeWorkspaceScript } from './runtime-script.mjs';

const PATTERNS_ACTIONS = new Map([
  ['analyze', { action: 'analyze', scriptName: 'analyze-patterns.mjs', jsonMode: 'json-default' }],
  ['velocity', { action: 'velocity', scriptName: 'funnel-velocity.mjs', jsonMode: 'json-default' }],
  ['latency', { action: 'latency', scriptName: 'rejection-latency.mjs', jsonMode: 'json-default' }],
  ['company', { action: 'company', scriptName: 'company-history.mjs', jsonMode: 'json-default' }],
  ['jd-terms', { action: 'jd-terms', scriptName: 'interview-jd-terms.mjs', jsonMode: 'native-json' }],
]);

const CALIBRATE_ACTIONS = new Map([
  ['report', { action: 'report', scriptName: 'calibrate.mjs', jsonMode: 'native-json' }],
  ['velocity', { action: 'velocity', scriptName: 'funnel-velocity.mjs', jsonMode: 'json-default' }],
]);

export function formatPatternsHelp() {
  return [
    'Usage:',
    '  career-ops patterns [action] [options]',
    '',
    'Actions:',
    '  analyze (default)             Analyze rejection & interview patterns across applications',
    '  velocity                      Compute funnel conversion rates vs benchmarks & stage velocity',
    '  latency                       Flag companies with slow post-interview response times',
    '  company                       Show per-company responsiveness & reposting evidence cards',
    '  jd-terms                      Extract recurring JD terms across interviewed applications',
    '',
    'Options:',
    '  -w, --workspace <path>        Use a specific workspace for this run only',
    '      --min-threshold <n>       Minimum submitted applications for pattern analysis (default: 5)',
    '      --min-vendor-n <n>        Minimum sample per vendor/channel (default: 8)',
    '      --min-family-n <n>        Minimum applications per role family (default: 20)',
    '      --benchmarks <path>       Custom benchmark JSON for velocity',
    '      --threshold <days>        Silence threshold in days for latency',
    '      --company <name>          Company name for single-card company history lookup',
    '      --silence-window <days>   Silence window in days for company history',
    '      --include-stale           Include stale rows in company history',
    '      --top <n>                 Number of top terms for jd-terms',
    '      --summary                 Render human-readable summary',
    '      --json                    Output structured JSON',
    '  -h, --help                    Show this help message',
  ].join('\n');
}

export function formatCalibrateHelp() {
  return [
    'Usage:',
    '  career-ops calibrate [action] [options]',
    '',
    'Actions:',
    '  report (default)              Check whether evaluation scores predict real interview/offer outcomes',
    '  velocity                      Compute funnel conversion rates vs benchmarks & stage velocity',
    '',
    'Options:',
    '  -w, --workspace <path>        Use a specific workspace for this run only',
    '      --min-band-n <n>          Per-band sample floor (default: 5)',
    '      --benchmarks <path>       Custom benchmark JSON for velocity',
    '      --summary                 Render human-readable summary (velocity)',
    '      --json                    Output structured JSON',
    '  -h, --help                    Show this help message',
  ].join('\n');
}

function buildPatternsArgs(action, flags) {
  const args = [];
  if (action === 'analyze') {
    if (flags.minThreshold) args.push('--min-threshold', flags.minThreshold);
    if (flags.minVendorN) args.push('--min-vendor-n', flags.minVendorN);
    if (flags.minFamilyN) args.push('--min-family-n', flags.minFamilyN);
    if (flags.summary) args.push('--summary');
  } else if (action === 'velocity') {
    if (flags.benchmarks) args.push('--benchmarks', flags.benchmarks);
    if (flags.summary) args.push('--summary');
  } else if (action === 'latency') {
    if (flags.threshold) args.push('--threshold', flags.threshold);
    if (flags.summary) args.push('--summary');
  } else if (action === 'company') {
    if (flags.company) args.push('--company', flags.company);
    if (flags.silenceWindow) args.push('--silence-window', flags.silenceWindow);
    if (flags.includeStale) args.push('--include-stale');
    if (flags.emitSignal) args.push('--emit-signal');
    if (flags.summary) args.push('--summary');
  } else if (action === 'jd-terms') {
    if (flags.top) args.push('--top', flags.top);
  }
  return args;
}

export async function handlePatterns(positionals, flags, ctx) {
  const rawAction = positionals[1] ?? 'analyze';
  const spec = PATTERNS_ACTIONS.get(rawAction);
  if (!spec) {
    return emitScriptError(
      ctx.stderr,
      `Unknown patterns action: "${rawAction}". Expected one of: ${[...PATTERNS_ACTIONS.keys()].join(', ')}.`,
      flags.json,
    );
  }

  return executeWorkspaceScript({
    command: 'patterns',
    action: spec.action,
    scriptName: spec.scriptName,
    args: [...buildPatternsArgs(spec.action, flags), ...positionals.slice(2)],
    flags,
    ctx,
    jsonMode: spec.jsonMode,
  });
}

export async function handleCalibrate(positionals, flags, ctx) {
  const rawAction = positionals[1] ?? 'report';
  const spec = CALIBRATE_ACTIONS.get(rawAction);
  if (!spec) {
    return emitScriptError(
      ctx.stderr,
      `Unknown calibrate action: "${rawAction}". Expected one of: ${[...CALIBRATE_ACTIONS.keys()].join(', ')}.`,
      flags.json,
    );
  }

  const args = [];
  if (spec.action === 'report') {
    if (flags.minBandN) args.push('--min-band-n', flags.minBandN);
  } else if (spec.action === 'velocity') {
    if (flags.benchmarks) args.push('--benchmarks', flags.benchmarks);
    if (flags.summary) args.push('--summary');
  }

  return executeWorkspaceScript({
    command: 'calibrate',
    action: spec.action,
    scriptName: spec.scriptName,
    args: [...args, ...positionals.slice(2)],
    flags,
    ctx,
    jsonMode: spec.jsonMode,
  });
}
