import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { fileURLToPath } from 'node:url';
import {
  checkAgentPermissions,
  detectAgents,
  inspectAgent,
  resolveActiveAgent,
} from './agent.mjs';
import { formatBatchHelp, handleBatch } from './batch.mjs';
import { formatCaptureHelp, handleCapture } from './capture.mjs';
import { writeCliConfig } from './config.mjs';
import {
  formatCalibrateHelp,
  formatPatternsHelp,
  handleCalibrate,
  handlePatterns,
} from './analytics.mjs';
import { formatCoverHelp, formatCvHelp, handleCover, handleCv } from './cv.mjs';
import { checkOptionalDependencies } from './deps.mjs';
import { formatDiscoverHelp, handleDiscover } from './discover.mjs';
import { handleEvaluate } from './evaluate.mjs';
import { formatApplyHelp, handleApply } from './apply.mjs';
import { formatExtractHelp, handleExtract } from './extract.mjs';
import { formatInboxHelp, handleInbox } from './inbox.mjs';
import { createWorkspace } from './init.mjs';
import {
  formatCompareHelp,
  formatInterviewHelp,
  formatOfferPrepHelp,
  formatResearchHelp,
  handleCompare,
  handleInterview,
  handleOfferPrep,
  handleResearch,
} from './interview-offers.mjs';
import {
  formatFollowupHelp,
  formatOutcomeHelp,
  formatRegionalHelp,
  formatReplyWatchHelp,
  formatRetroHelp,
  handleFollowup,
  handleOutcome,
  handleRegional,
  handleReplyWatch,
  handleRetro,
} from './lifecycle.mjs';
import { formatLivenessHelp, handleLiveness } from './liveness.mjs';
import {
  formatEmailHelp,
  formatGambitHelp,
  formatOutreachHelp,
  formatProposalHelp,
  handleEmail,
  handleGambit,
  handleOutreach,
  handleProposal,
} from './outreach.mjs';
import { formatPipelineHelp, handlePipeline } from './pipeline.mjs';
import { formatPluginsHelp, handlePlugins } from './plugins.mjs';
import { formatPortalsHelp, handlePortals } from './portals.mjs';
import {
  formatBackupHelp,
  formatPrivacyHelp,
  handleBackup,
  handlePrivacy,
} from './privacy-backup.mjs';
import { formatProfileHelp, handleProfile } from './profile.mjs';
import { formatScanHelp, handleScan } from './scan.mjs';
import { formatSkillHelp, handleSkill } from './skill.mjs';
import {
  formatCommunityAsksHelp,
  formatIdeasHelp,
  formatManifestoHelp,
  formatProjectHelp,
  formatTitlesHelp,
  formatTrainingHelp,
  formatUpskillHelp,
  handleCommunityAsks,
  handleIdeas,
  handleManifesto,
  handleProject,
  handleTitles,
  handleTraining,
  handleUpskill,
} from './strategy.mjs';
import { formatTrackerHelp, handleTracker } from './tracker.mjs';
import { formatTriageHelp, handleTriage } from './triage.mjs';
import {
  formatDashboardHelp,
  formatUiHelp,
  handleDashboard,
  handleUi,
} from './ui-dashboard.mjs';
import {
  backupWorkspace,
  discoverWorkspaces,
  inspectWorkspaceTarget,
  pluginDefaultDataRoot,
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
    '  init [path]           Create a new workspace, select an agent, set CV & job targets, check deps',
    '  open [path]           Select an existing workspace, inspect paths, optionally back up, and remember it',
    '  evaluate [url]        Evaluate one role end to end (report, tailored CV, tracker update)',
    '  cv <subcommand>       Generate, tailor, verify, and manage CVs (pdf, ats, text, latex, verify, ...)',
    '  cover [input]         Draft or render a tailored cover letter',
    '  apply [target]        Prepare or draft application answers (never submits automatically)',
    '  email [variant]       Draft formal application or recovery emails (draft-only)',
    '  proposal [target]     Draft job or Upwork proposals as markdown files (draft-only)',
    '  outreach [target]     Find warm leads or draft outreach messages (contacto)',
    '  gambit [company]      Create-a-role pitch workflow with thesis checkpoint',
    '  research [target]     Deep company research or JD role-clarity analysis (alias: deep)',
    '  interview <subcmd>    Interview prep, plan, practice, debrief, redflag, digest, ics, panelists',
    '  compare [jobs...]     Compare multiple job offers across 10 weighted dimensions (alias: ofertas)',
    '  offer-prep [subcmd]   Non-legal-advice contract reading companion, salary-gap, and negotiation ROI',
    '  scan [target]         Run configured portal or ATS scans against the active workspace',
    '  pipeline [action]     Process, reconcile, rank, or check liveness of pipeline URLs',
    '  capture [options]     Capture a posting into pipeline.md & jds/, run server, or archive',
    '  triage [action]       First-pass quick score, prescore gate, posting-guard, or analytics',
    '  batch [action]        Run batch evaluation workflow, reconcile, or discard analytics',
    '  discover [options]    Resolve companies to ATS boards, scan history, funded, or buildlist',
    '  inbox [action]        List, add, resolve, or drain items in data/agent-inbox.md',
    '  portals <action>      Validate, verify, audit, fix-slugs, reposts, or filter-audit portals',
    '  liveness [urls...]    Check posting liveness across ATS APIs and Playwright',
    '  extract <url>         Extract JD or listing content via browser or fetch-jd',
    '  tracker [action]      Query, find, inspect, and update applications in the active tracker',
    '  profile <subcommand>  Profile interview, master-profile, intake, add, expand, skill-proof',
    '  training [course]     Evaluate a course or certification across 6 dimensions',
    '  project [idea]        Evaluate a portfolio project across 6 weighted dimensions',
    '  ideas [jd]            Propose project & certification ideas for a JD\'s skill gaps',
    '  titles                Propose adjacent job titles (Lateral, Stretch, Pivot) from cv.md',
    '  upskill [action]      Analyze skill gaps from tracker/reports or a single JD',
    '  manifesto             Read the CareerOps Manifesto and open the signing page',
    '  community-asks <act>  Manage local community-ask prompts (next, open, status, off)',
    '  patterns [action]     Analyze rejection/interview patterns, velocity, latency, and company history',
    '  calibrate [action]    Check whether evaluation scores predict real interview/offer outcomes',
    '  followup [action]     Track follow-up cadence and seed follow-up schedules',
    '  reply-watch [action]  Classify employer replies, paste emails, and match interview invites',
    '  outcome <sel> <type>  Record application outcome, archive artifacts, and update tracker',
    '  retro [check|apply]   Review session lessons into confirmed rule edits',
    '  regional <region>     Run regional application calibration (e.g. eu-swe)',
    '  privacy <action>      Inspect privacy guard status and scrub/restore workspace PII',
    '  backup [options]      Back up the active workspace with contact-sync safeguards',
    '  skill [list|run]      List or run a coding-agent skill mode with the active workspace',
    '  plugins [action]      Discover, enable, install, and run plugins against the active workspace',
    '  ui [options]          Launch the local web UI against the active workspace',
    '  dashboard [options]   Launch the terminal dashboard against the active workspace',
    '  agent [id|check]      Detect agents, select default agent, or check workflow permissions',
    '  deps                  Check optional runtime dependencies (Playwright, Git, Go)',
    '  status                Show CLI version, working directory, active workspace, and active agent',
    '  help                  Show this help message',
    '',
    'Options:',
    '  -w, --workspace <path>     Use a specific workspace for this run only',
    '  -a, --agent <id>           Use a specific coding agent for this run only (or set with init/agent)',
    '      --cv <path>            Import an existing CV file during init',
    '      --name <name>          Candidate full name for init',
    '      --target-roles <list>  Comma-separated target roles for init',
    '      --location <loc>       Target location or remote preference for init',
    '      --currency <code>      Compensation currency for init (default: USD)',
    '      --target-range <val>   Compensation target range for init',
    '      --force                Re-initialize existing workspace files during init',
    '      --url <url>            Job posting URL to evaluate',
    '      --jd <text>            Job description text to evaluate',
    '      --jd-file <path>       File containing job description text to evaluate',
    '      --no-pdf               Skip tailored CV PDF generation during evaluate',
    '      --resume [id]          Resume an interrupted evaluation (latest if id omitted)',
    '      --dry-run              Preview scan without writing pipeline or history files',
    '      --company <name>       Scan a single company (with scan)',
    '      --since <days>         Scan postings from the last N days',
    '  -y, --yes, --confirm       Confirm selection without prompting',
    '      --backup               Create a backup before connecting (with open)',
    '      --no-backup            Skip backup before connecting (with open)',
    '      --json                 Output structured JSON where supported',
    '  -h, --help                 Show help',
    '  -v, --version              Show version',
  ].join('\n');
}

const CORE_VALUE_OPTIONS = [
  ['-w', 'workspace'],
  ['--workspace', 'workspace'],
  ['-a', 'agent'],
  ['--agent', 'agent'],
  ['--cv', 'cv'],
  ['--name', 'name'],
  ['--target-roles', 'targetRoles'],
  ['--location', 'location'],
  ['--currency', 'currency'],
  ['--target-range', 'targetRange'],
  ['--url', 'url'],
  ['--jd', 'jd'],
  ['--jd-file', 'jdFile'],
  ['--port', 'port'],
  ['--host', 'host'],
  ['--lang', 'lang'],
  ['--sha', 'sha'],
  ['--pdf', 'pdf'],
  ['--cover', 'cover'],
  ['--title', 'title'],
  ['--req', 'req'],
  ['--top', 'top'],
  ['--input', 'input'],
  ['--root', 'root'],
  ['--cv-version', 'cvVersion'],
  ['--out-dir', 'outDir'],
  ['--thesis', 'thesis'],
  ['--variant', 'variant'],
];

const SCAN_VALUE_OPTIONS = [
  ['--company', 'company'],
  ['--posted-after', 'postedAfter'],
  ['--posted-before', 'postedBefore'],
  ['--since', 'since'],
  ['--limit', 'limit'],
  ['--ats', 'ats'],
  ['--vendors', 'vendors'],
  ['--skip-vendors', 'skipVendors'],
  ['--seeds', 'seeds'],
  ['--md-out', 'mdOut'],
  ['--tenant', 'tenant'],
  ['--keyword', 'keyword'],
  ['--daterange', 'daterange'],
  ['--pages', 'pages'],
  ['--max-pages', 'maxPages'],
  ['--delay-ms', 'delayMs'],
];

const TRACKER_VALUE_OPTIONS = [
  ['--status', 'trackerStatus'],
  ['--company', 'company'],
  ['--role', 'trackerRole'],
  ['--since', 'since'],
  ['--min-score', 'trackerMinScore'],
  ['--id', 'trackerId'],
  ['--limit', 'limit'],
  ['--row', 'trackerRow'],
  ['--report', 'trackerReport'],
  ['--report-link', 'trackerReportLink'],
  ['--note', 'trackerNote'],
  ['--replace-note', 'trackerReplaceNote'],
  ['--on', 'trackerOn'],
  ['--source', 'trackerSource'],
  ['--expect-tracker', 'trackerExpectTracker'],
  ['--expect-row', 'trackerExpectRow'],
  ['--expect-status', 'trackerExpectStatus'],
  ['--num', 'trackerNum'],
  ['--days', 'days'],
  ['--today', 'today'],
  ['--max-age-months', 'maxAgeMonths'],
  ['--threshold', 'threshold'],
  ['--silence-window', 'silenceWindow'],
  ['--top', 'top'],
  ['--tracker', 'trackerPath'],
  ['--within', 'within'],
  ['--jds', 'jds'],
  ['--clash-min', 'clashMin'],
  ['--interviews', 'interviews'],
];

const CV_VALUE_OPTIONS = [
  ['--format', 'format'],
  ['--country', 'country'],
  ['--kind', 'kind'],
  ['--max-pages', 'maxPages'],
  ['--allow-ask', 'allowAsk'],
  ['--upload-role', 'uploadRole'],
  ['--batch', 'batch'],
  ['--template', 'template'],
  ['--source', 'source'],
  ['--keywords', 'keywords'],
  ['--min-score', 'minScore'],
  ['--jd-text', 'jdText'],
  ['--payload', 'payload'],
  ['--out', 'out'],
  ['--model', 'model'],
  ['--key', 'key'],
  ['--date', 'date'],
];

const PASSTHROUGH_VALUE_OPTIONS = [
  ['--state', 'state'],
  ['--cli', 'cli'],
  ['--model', 'model'],
  ['--threshold', 'threshold'],
  ['--title', 'title'],
  ['--text-file', 'textFile'],
  ['--find', 'find'],
  ['--file', 'file'],
  ['--mode', 'mode'],
  ['--max', 'max'],
  ['--max-chars', 'maxChars'],
  ['--timeout', 'timeout'],
  ['--in', 'inFile'],
  ['--out', 'outFile'],
  ['--log', 'logFile'],
  ['--reason', 'reason'],
  ['--top', 'top'],
  ['--months', 'months'],
  ['--sort', 'sort'],
  ['--sources', 'sources'],
  ['--min-rows', 'minRows'],
  ['--delay', 'delay'],
  ['--portals-file', 'portalsFile'],
  ['--small-threshold', 'smallThreshold'],
  ['--add', 'addCompany'],
  ['--baseline', 'baseline'],
  ['--window', 'window'],
  ['--min-span', 'minSpan'],
  ['--retain-days', 'retainDays'],
  ['--supersede', 'supersede'],
  ['--expect', 'expect'],
  ['--result', 'resultText'],
  ['--location', 'location'],
  ['--count', 'count'],
  ['--release', 'release'],
];

const PROFILE_STRATEGY_VALUE_OPTIONS = [
  ['--payload', 'payload'],
  ['--selection', 'selection'],
  ['--prepared', 'prepared'],
  ['--profile', 'profile'],
  ['--text', 'text'],
  ['--diff', 'diff'],
  ['--skills', 'skills'],
  ['--repo', 'repo'],
  ['--max-repos', 'maxRepos'],
  ['--min-reports', 'minReports'],
  ['--url-text', 'urlText'],
];

const INTERVIEW_OFFERS_VALUE_OPTIONS = [
  ['--from', 'from'],
  ['--to', 'to'],
  ['--dir', 'dir'],
  ['--tz', 'tz'],
  ['--match', 'match'],
  ['--out', 'out'],
  ['--table', 'table'],
  ['--file', 'file'],
  ['--min-threshold', 'minThreshold'],
  ['--stated-for', 'statedFor'],
  ['--gross', 'gross'],
  ['--posting-location', 'postingLocation'],
  ['--posting-location-file', 'postingLocationFile'],
  ['--home-location', 'homeLocation'],
  ['--wage', 'wage'],
  ['--frequency', 'frequency'],
  ['--occurrences', 'occurrences'],
  ['--story-bank', 'storyBank'],
];

const EXTRA_VALUE_OPTIONS = [
  ['--min-threshold', 'minThreshold'],
  ['--min-vendor-n', 'minVendorN'],
  ['--min-family-n', 'minFamilyN'],
  ['--min-band-n', 'minBandN'],
  ['--benchmarks', 'benchmarks'],
  ['--applied-days', 'appliedDays'],
  ['--date', 'date'],
  ['--file', 'file'],
  ['--stage', 'stage'],
  ['--feedback', 'feedback'],
  ['--cover', 'cover'],
  ['--anonymity', 'anonymity'],
  ['--story', 'story'],
  ['--weeks', 'weeks'],
  ['--feature', 'feature'],
  ['--root', 'root'],
  ['--accept', 'accept'],
  ['--reject', 'reject'],
  ['--reply', 'reply'],
  ['--reply-file', 'replyFile'],
  ['--dest', 'dest'],
  ['--provider', 'provider'],
  ['--account', 'account'],
  ['--folder', 'folder'],
  ['--claude-memory-dir', 'claudeMemoryDir'],
];

const VALUE_OPTIONS = new Map([
  ...CORE_VALUE_OPTIONS,
  ...SCAN_VALUE_OPTIONS,
  ...TRACKER_VALUE_OPTIONS,
  ...CV_VALUE_OPTIONS,
  ...PASSTHROUGH_VALUE_OPTIONS,
  ...PROFILE_STRATEGY_VALUE_OPTIONS,
  ...INTERVIEW_OFFERS_VALUE_OPTIONS,
  ...EXTRA_VALUE_OPTIONS,
]);

const CV_VALUE_FLAGS = new Set([
  ...CV_VALUE_OPTIONS.map(([flag]) => flag),
  '--cv',
  '--report',
  '--role',
]);

const CV_BOOLEAN_FLAGS = new Set([
  '--hm-audit',
  '--ats',
  '--facts',
  '--structure',
  '--titles',
  '--all',
  '--links',
  '--strict',
  '--self-test',
  '--summary',
  '--compile-only',
  '--skip-fact-check',
  '--strict-fact-check',
  '--allow-reorder',
  '--allow-nonchronological',
  '--strict-pages',
  '--upload-copy',
  '--missing',
  '--dry-run',
  '--force',
]);

const SCAN_BOOLEAN_FLAGS = new Set([
  '--dry-run',
  '--verify',
  '--headed-fallback',
  '--rediscover-404',
  '--include-blacklisted',
  '--quiet',
  '--history-seeds',
  '--probe-unknown-hosts',
  '--liveness',
  '--verbose',
  '--include-undated',
  '--shuffle',
  '--resume-if-compatible',
  '--debug',
  '--all',
]);

const TRACKER_BOOLEAN_FLAGS = new Set([
  '--dry-run',
  '--force',
  '--check',
  '--undo',
  '--repair-status-log',
  '--repair-followup',
  '--detach-jd-archive',
  '--summary',
  '--day-first',
  '--no-hints',
  '--prune',
  '--no-tracker',
  '--include-stale',
  '--emit-signal',
  '--clashes',
]);

const EXTRA_BOOLEAN_FLAGS = new Map([
  ['--summary', 'summary'],
  ['--overdue-only', 'overdueOnly'],
  ['--backfill', 'backfill'],
  ['--apply', 'apply'],
  ['--no-clarification-draft', 'noClarificationDraft'],
  ['--clean-output', 'cleanOutput'],
  ['--open', 'openFlag'],
  ['--mark', 'mark'],
  ['--include-contacts', 'includeContacts'],
  ['--allow-synced-contacts', 'allowSyncedContacts'],
  ['--include-claude-memory', 'includeClaudeMemory'],
  ['--quiet', 'quiet'],
  ['--include-stale', 'includeStale'],
  ['--emit-signal', 'emitSignal'],
]);

const OUTREACH_BOOLEAN_FLAGS = new Map([
  ['--list', 'list'],
  ['--summary', 'summary'],
  ['--caller-id', 'callerId'],
  ['--greeting', 'greeting'],
  ['--include-weak', 'includeWeak'],
  ['--tracker-only', 'trackerOnly'],
  ['--portals-only', 'portalsOnly'],
  ['--tsv', 'tsv'],
]);

const PROFILE_STRATEGY_BOOLEAN_FLAGS = new Set([
  '--review',
  '--stdin',
  '--summary',
  '--commit',
  '--gaps-only',
]);

const SCAN_VALUE_FLAGS = new Set(SCAN_VALUE_OPTIONS.map(([flag]) => flag));
const TRACKER_VALUE_FLAGS = new Set(TRACKER_VALUE_OPTIONS.map(([flag]) => flag));
const PASSTHROUGH_VALUE_FLAGS = new Set([
  ...PASSTHROUGH_VALUE_OPTIONS.map(([flag]) => flag),
  '--url',
  '--company',
  '--role',
  '--since',
  '--limit',
  '--status',
  '--report',
  '--note',
  '--vendors',
  '--port',
  '--host',
]);

const PASSTHROUGH_BOOLEAN_FLAGS = new Set([
  '--server',
  '--archive',
  '--fetch',
  '--funded',
  '--buildlist',
  '--from-history',
  '--one',
  '-1',
  '--commit',
  '--push',
  '--no-eval',
  '--no-fallback',
  '--no-record',
  '--tracker',
  '--discard-expired',
  '--apply',
  '--summary',
  '--html',
  '--text',
  '--strict',
  '--page-only',
  '--write',
  '--added-only',
  '--disabled',
  '--include-tracked',
  '--unmined',
  '--queries',
  '--fix',
  '--gc',
  '--self-test',
  '--dry-run',
  '--all',
  '--force',
]);

function parseArgs(argv) {
  const positionals = [];
  const scanArgs = [];
  const trackerArgs = [];
  const cvArgs = [];
  const passthroughArgs = [];
  const flags = {
    help: false,
    version: false,
    json: false,
    yes: false,
    force: false,
    backup: null,
    workspace: null,
    agent: null,
    cv: null,
    name: null,
    targetRoles: null,
    location: null,
    currency: null,
    targetRange: null,
    url: null,
    jd: null,
    jdFile: null,
    noPdf: false,
    noOpen: false,
    install: false,
    dryRun: false,
    hmAudit: false,
    ats: false,
    facts: false,
    structure: false,
    titles: false,
    jdText: null,
    payload: null,
    report: null,
    server: false,
    archive: false,
    fetch: false,
    funded: false,
    buildlist: false,
    fromHistory: false,
    one: false,
    ics: false,
    relocation: false,
    port: null,
    host: null,
    lang: null,
    sha: null,
    resume: null,
    pdf: null,
    cover: null,
    title: null,
    req: null,
    top: null,
    input: null,
    root: null,
    cvVersion: null,
    outDir: null,
    thesis: null,
    variant: null,
    list: false,
    callerId: false,
    greeting: false,
    includeWeak: false,
    trackerOnly: false,
    portalsOnly: false,
    tsv: false,
    vcf: null,
    csvPath: null,
    since: null,
    all: false,
    payload: null,
    selection: null,
    prepared: null,
    profile: null,
    text: null,
    diff: null,
    skills: null,
    repo: null,
    maxRepos: null,
    minReports: null,
    urlText: null,
    review: false,
    stdin: false,
    summary: false,
    commit: false,
    gapsOnly: false,
  };
  let error = null;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    const isCvCommand = positionals[0] === 'cv' || positionals[0] === 'cover';
    if (arg === '-h' || arg === '--help') {
      flags.help = true;
    } else if (arg === '-v' || arg === '--version') {
      flags.version = true;
    } else if (arg === '--json') {
      flags.json = true;
    } else if (arg === '-y' || arg === '--yes' || arg === '--confirm') {
      flags.yes = true;
    } else if (arg === '--force') {
      flags.force = true;
      trackerArgs.push(arg);
      cvArgs.push(arg);
      passthroughArgs.push(arg);
    } else if (arg === '--backup') {
      flags.backup = true;
    } else if (arg === '--no-backup') {
      flags.backup = false;
    } else if (arg === '--no-pdf') {
      flags.noPdf = true;
    } else if (arg === '--no-open' || arg === '--noopen') {
      flags.noOpen = true;
    } else if (arg === '--install') {
      flags.install = true;
    } else if (isCvCommand && CV_BOOLEAN_FLAGS.has(arg)) {
      if (arg === '--dry-run') flags.dryRun = true;
      if (arg === '--hm-audit') flags.hmAudit = true;
      if (arg === '--ats') flags.ats = true;
      if (arg === '--facts') flags.facts = true;
      if (arg === '--structure') flags.structure = true;
      if (arg === '--titles') flags.titles = true;
      if (arg === '--summary') flags.summary = true;
      cvArgs.push(arg);
    } else if (OUTREACH_BOOLEAN_FLAGS.has(arg)) {
      flags[OUTREACH_BOOLEAN_FLAGS.get(arg)] = true;
      if (TRACKER_BOOLEAN_FLAGS.has(arg)) trackerArgs.push(arg);
      if (PASSTHROUGH_BOOLEAN_FLAGS.has(arg)) passthroughArgs.push(arg);
    } else if (arg === '--csv') {
      trackerArgs.push(arg);
      const next = argv[i + 1];
      if (next && !next.startsWith('-') && (positionals[0] === 'outreach' || positionals[0] === 'contacto')) {
        flags.csvPath = next;
        i += 1;
      }
    } else if (arg === '--vcf') {
      const next = argv[i + 1];
      if (next && !next.startsWith('-')) {
        flags.vcf = next;
        i += 1;
      } else {
        flags.vcf = true;
      }
    } else if (arg === '--ics') {
      flags.ics = true;
    } else if (arg === '--relocation') {
      flags.relocation = true;
    } else if (isCvCommand && CV_BOOLEAN_FLAGS.has(arg)) {
      if (arg === '--dry-run') flags.dryRun = true;
      if (arg === '--hm-audit') flags.hmAudit = true;
      if (arg === '--ats') flags.ats = true;
      if (arg === '--facts') flags.facts = true;
      if (arg === '--structure') flags.structure = true;
      if (arg === '--titles') flags.titles = true;
      if (arg === '--summary') flags.summary = true;
      cvArgs.push(arg);
    } else if (arg === '--pipeline') {
      const next = argv[i + 1];
      if (next && !next.startsWith('-') && (next.endsWith('.md') || next.includes('/') || next.includes('\\'))) {
        passthroughArgs.push(arg, next);
        i += 1;
      } else {
        passthroughArgs.push(arg);
      }
    } else if (arg.startsWith('--pipeline=')) {
      const val = arg.slice('--pipeline='.length);
      if (!val) {
        if (error === null) error = 'Option --pipeline= requires a non-empty value';
      } else {
        passthroughArgs.push(arg);
      }
    } else if (SCAN_BOOLEAN_FLAGS.has(arg) || TRACKER_BOOLEAN_FLAGS.has(arg) || PASSTHROUGH_BOOLEAN_FLAGS.has(arg) || EXTRA_BOOLEAN_FLAGS.has(arg)) {
      if (arg === '--dry-run') flags.dryRun = true;
      if (arg === '--server') flags.server = true;
      if (arg === '--archive') flags.archive = true;
      if (arg === '--fetch') flags.fetch = true;
      if (arg === '--funded') flags.funded = true;
      if (arg === '--buildlist') flags.buildlist = true;
      if (arg === '--from-history') flags.fromHistory = true;
      if (arg === '--one' || arg === '-1') flags.one = true;
      if (arg === '--all') flags.all = true;
      if (arg === '--commit') flags.commit = true;
      if (arg === '--summary') flags.summary = true;
      if (EXTRA_BOOLEAN_FLAGS.has(arg)) flags[EXTRA_BOOLEAN_FLAGS.get(arg)] = true;
      if (SCAN_BOOLEAN_FLAGS.has(arg)) scanArgs.push(arg);
      if (TRACKER_BOOLEAN_FLAGS.has(arg)) trackerArgs.push(arg);
      if (PASSTHROUGH_BOOLEAN_FLAGS.has(arg)) passthroughArgs.push(arg);
    } else if (PROFILE_STRATEGY_BOOLEAN_FLAGS.has(arg)) {
      if (arg === '--review') flags.review = true;
      else if (arg === '--stdin') flags.stdin = true;
      else if (arg === '--summary') flags.summary = true;
      else if (arg === '--commit') flags.commit = true;
      else if (arg === '--gaps-only') flags.gapsOnly = true;
    } else if (arg === '--throttle') {
      scanArgs.push(arg);
      passthroughArgs.push(arg);
      const next = argv[i + 1];
      if (next && !next.startsWith('-') && /^\d+$/.test(next)) {
        scanArgs.push(next);
        passthroughArgs.push(next);
        i += 1;
      }
    } else if (arg.startsWith('--throttle=')) {
      const val = arg.slice('--throttle='.length);
      if (!val) {
        if (error === null) error = 'Option --throttle= requires a non-empty value';
      } else {
        scanArgs.push(arg);
        passthroughArgs.push(arg);
      }
    } else if (arg === '--resume') {
      scanArgs.push(arg);
      passthroughArgs.push(arg);
      const next = argv[i + 1];
      if (next && !next.startsWith('-') && !/^https?:\/\//i.test(next)) {
        flags.resume = next;
        scanArgs.push(next);
        passthroughArgs.push(next);
        i += 1;
      } else {
        flags.resume = true;
      }
    } else if (VALUE_OPTIONS.has(arg)) {
      const key = VALUE_OPTIONS.get(arg);
      const next = argv[i + 1];
      if (!next || next.startsWith('-')) {
        if (error === null) error = `Option ${arg} requires a value`;
      } else {
        flags[key] = next;
        if (SCAN_VALUE_FLAGS.has(arg)) {
          scanArgs.push(arg, next);
        }
        if (TRACKER_VALUE_FLAGS.has(arg)) {
          trackerArgs.push(arg, next);
        }
        if (CV_VALUE_FLAGS.has(arg)) {
          cvArgs.push(arg, next);
        }
        if (PASSTHROUGH_VALUE_FLAGS.has(arg)) {
          passthroughArgs.push(arg, next);
        }
        i += 1;
      }
    } else if (arg.startsWith('--') && arg.includes('=')) {
      const eqIdx = arg.indexOf('=');
      const optName = arg.slice(0, eqIdx);
      const val = arg.slice(eqIdx + 1);
      if (optName === '--resume') {
        if (!val) {
          if (error === null) error = 'Option --resume= requires a non-empty value';
        } else {
          flags.resume = val;
          scanArgs.push(arg);
          passthroughArgs.push(arg);
        }
        continue;
      }
      const key = VALUE_OPTIONS.get(optName);
      if (!key) {
        if (error === null) error = `Unknown option: ${optName}`;
      } else if (!val) {
        if (error === null) error = `Option ${optName}= requires a non-empty value`;
      } else {
        flags[key] = val;
        if (SCAN_VALUE_FLAGS.has(optName)) {
          scanArgs.push(arg);
        }
        if (TRACKER_VALUE_FLAGS.has(optName)) {
          trackerArgs.push(arg);
        }
        if (CV_VALUE_FLAGS.has(optName)) {
          cvArgs.push(arg);
        }
        if (PASSTHROUGH_VALUE_FLAGS.has(optName)) {
          passthroughArgs.push(arg);
        }
      }
    } else if (arg !== '-' && arg.startsWith('-') && error === null) {
      error = `Unknown option: ${arg}`;
    } else if (arg === '-' || !arg.startsWith('-')) {
      positionals.push(arg);
    }
  }

  return { positionals, flags, scanArgs, trackerArgs, cvArgs, passthroughArgs, error };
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

function formatDependencyLines(deps) {
  const lines = ['Optional dependencies:'];
  for (const dep of deps) {
    const status = dep.available ? 'ok' : dep.required ? 'missing (required)' : 'missing (optional)';
    const detail = dep.version ? ` ${dep.version}` : dep.path ? ` (${dep.path})` : '';
    lines.push(`  - ${dep.name}: ${status}${detail} — ${dep.purpose}`);
    if (!dep.available && dep.installHint) {
      lines.push(`    Install: ${dep.installHint}`);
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

function parseTargetRoles(raw) {
  if (!raw) return [];
  return String(raw)
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

async function handleInit(positionals, flags, ctx) {
  const { cwd, env, stdout, stderr, promptFn } = ctx;
  let targetPath = positionals[1] ?? flags.workspace ?? null;

  if (!targetPath) {
    if (!promptFn) {
      writeError(stderr, 'Missing workspace path. Pass "career-ops init <path>" or run interactively.', flags.json);
      return 1;
    }
    const suggested = pluginDefaultDataRoot(env);
    const answer = (await promptFn(`Workspace directory [${suggested}]: `)).trim();
    targetPath = answer || suggested;
  }

  let selectedAgentId = flags.agent ?? null;
  const detectedAgents = detectAgents(env);

  if (!selectedAgentId && !flags.yes && promptFn) {
    stdout.write('Detected coding agents:\n');
    detectedAgents.forEach((a, idx) => {
      const status = a.installed ? `installed (${a.path})` : 'not installed';
      stdout.write(`  ${idx + 1}) ${a.id} (${a.name}) — ${status}\n`);
    });
    const ans = (await promptFn('Choose an agent (number, id, or blank to skip): ')).trim();
    if (ans) {
      const idx = Number.parseInt(ans, 10);
      if (Number.isInteger(idx) && idx >= 1 && idx <= detectedAgents.length && String(idx) === ans) {
        selectedAgentId = detectedAgents[idx - 1].id;
      } else {
        selectedAgentId = ans;
      }
    }
  }

  let agentDetails = null;
  let agentCheck = null;
  if (selectedAgentId) {
    try {
      agentDetails = inspectAgent(selectedAgentId, env);
      agentCheck = checkAgentPermissions(agentDetails.id, 'evaluate', env);
    } catch (err) {
      writeError(stderr, err.message, flags.json);
      return 1;
    }
    if (!agentCheck.sufficient && !flags.yes && promptFn && !flags.json) {
      stdout.write(`Note: ${agentCheck.message}\n`);
    }
  }

  let cvPath = flags.cv ?? null;
  let candidateName = flags.name ?? null;
  let targetRoles = parseTargetRoles(flags.targetRoles);
  let location = flags.location ?? null;

  if (!flags.yes && promptFn) {
    if (!cvPath) {
      const cvAns = (await promptFn('Path to an existing CV file (leave blank to create starter cv.md): ')).trim();
      if (cvAns) cvPath = cvAns;
    }
    if (!candidateName) {
      candidateName = (await promptFn('Your full name (optional): ')).trim() || null;
    }
    if (targetRoles.length === 0) {
      const rolesAns = (await promptFn('Target job titles (comma-separated, e.g. Senior Backend Engineer): ')).trim();
      targetRoles = parseTargetRoles(rolesAns);
    }
    if (!location) {
      location = (await promptFn('Preferred location / remote policy (e.g. Remote, United States): ')).trim() || null;
    }
  }

  const dependencies = checkOptionalDependencies(env);

  if (!flags.yes && promptFn) {
    if (!flags.json) {
      stdout.write(`${formatDependencyLines(dependencies).join('\n')}\n`);
    }
    const confirmAns = (await promptFn(`Create workspace at ${resolve(cwd, targetPath)}? [Y/n] `)).trim().toLowerCase();
    if (confirmAns !== '' && confirmAns !== 'y' && confirmAns !== 'yes') {
      if (flags.json) {
        stdout.write(`${JSON.stringify({ ok: false, cancelled: true }, null, 2)}\n`);
      } else {
        stdout.write('Cancelled. No workspace was created.\n');
      }
      return 1;
    }
  }

  let result;
  try {
    result = createWorkspace({
      targetPath,
      cwd,
      cvPath,
      name: candidateName,
      targetRoles,
      location,
      currency: flags.currency,
      targetRange: flags.targetRange,
      force: flags.force,
    }, env);
  } catch (err) {
    writeError(stderr, err.message, flags.json);
    return 1;
  }

  const now = new Date().toISOString();
  writeCliConfig({
    defaultWorkspace: {
      path: result.workspace.path,
      source: 'cli-init',
      resolutionBase: result.workspace.resolutionBase,
      configuredAt: now,
    },
    ...(agentDetails ? { defaultAgent: { id: agentDetails.id, configuredAt: now } } : {}),
  }, env);

  const payload = {
    ok: true,
    workspace: result.workspace,
    resolved: result.resolved,
    created: result.created,
    skipped: result.skipped,
    agent: agentDetails
      ? {
          id: agentDetails.id,
          name: agentDetails.name,
          installed: agentDetails.installed,
          path: agentDetails.path,
          permissions: agentDetails.permissions,
          check: agentCheck,
        }
      : null,
    dependencies,
  };

  if (flags.json) {
    stdout.write(`${JSON.stringify(payload, null, 2)}\n`);
  } else {
    const lines = [
      ...formatInspectionLines(result),
      `Created files: ${result.created.join(', ') || 'none'}`,
      agentDetails
        ? `Agent: ${agentDetails.name} (${agentDetails.id}) — ${agentDetails.installed ? `installed at ${agentDetails.path}` : 'not installed'}`
        : 'Agent: not configured yet (run "career-ops agent" later)',
      ...formatDependencyLines(dependencies),
      'Workspace initialized. Runtime and credentials remain outside the workspace.',
    ];
    stdout.write(`${lines.join('\n')}\n`);
  }
  return 0;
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

async function handleAgent(positionals, flags, ctx) {
  const { env, stdout, stderr, promptFn } = ctx;
  const sub = positionals[1] ?? null;

  if (sub === 'check') {
    const workflow = positionals[2] ?? 'general';
    let active;
    try {
      active = resolveActiveAgent(env, flags.agent);
    } catch (err) {
      writeError(stderr, err.message, flags.json);
      return 1;
    }
    if (!active.agentId) {
      const msg = 'No agent configured. Run "career-ops agent <id>" or pass "--agent <id>".';
      writeError(stderr, msg, flags.json);
      return 1;
    }
    const check = checkAgentPermissions(active.agentId, workflow, env);
    if (flags.json) {
      stdout.write(`${JSON.stringify(check, null, 2)}\n`);
    } else {
      stdout.write(`${check.message}\n`);
      for (const w of check.warnings) {
        stdout.write(`Warning: ${w}\n`);
      }
    }
    return check.sufficient ? 0 : 1;
  }

  if (sub === 'list' || (!sub && !promptFn && !flags.agent)) {
    const agents = detectAgents(env);
    let active;
    try {
      active = resolveActiveAgent(env, flags.agent);
    } catch (err) {
      writeError(stderr, err.message, flags.json);
      return 1;
    }
    if (flags.json) {
      stdout.write(`${JSON.stringify({ ok: true, active, agents }, null, 2)}\n`);
    } else {
      stdout.write('Supported coding agents:\n');
      for (const a of agents) {
        const marker = active.agentId === a.id ? '*' : ' ';
        const status = a.installed ? `installed (${a.path})` : 'not installed';
        stdout.write(`${marker} ${a.id.padEnd(12)} ${a.name.padEnd(20)} ${status}\n`);
        stdout.write(`    ${a.permissions.summary}\n`);
      }
    }
    return 0;
  }

  let targetAgent = sub === 'select' ? (positionals[2] ?? flags.agent ?? null) : (sub ?? flags.agent ?? null);
  const agents = detectAgents(env);

  if (!targetAgent && promptFn) {
    stdout.write('Available coding agents:\n');
    agents.forEach((a, idx) => {
      const status = a.installed ? `installed (${a.path})` : 'not installed';
      stdout.write(`  ${idx + 1}) ${a.id} (${a.name}) — ${status}\n`);
    });
    const ans = (await promptFn('Select agent number or id: ')).trim();
    const idx = Number.parseInt(ans, 10);
    if (Number.isInteger(idx) && idx >= 1 && idx <= agents.length && String(idx) === ans) {
      targetAgent = agents[idx - 1].id;
    } else {
      targetAgent = ans;
    }
  }

  if (!targetAgent) {
    writeError(stderr, 'No agent selected.', flags.json);
    return 1;
  }

  let details;
  try {
    details = inspectAgent(targetAgent, env);
  } catch (err) {
    writeError(stderr, err.message, flags.json);
    return 1;
  }

  const check = checkAgentPermissions(details.id, 'evaluate', env);

  if (!flags.yes && promptFn) {
    if (!flags.json) {
      stdout.write(`Agent: ${details.name} (${details.id})\n`);
      stdout.write(`Status: ${details.installed ? `installed at ${details.path}` : 'not installed'}\n`);
      stdout.write(`Permissions: ${details.permissions.summary}\n`);
      if (!check.sufficient) {
        stdout.write(`Notice: ${check.message}\n`);
      }
    }
    const confirmAns = (await promptFn('Save this agent as your default? [Y/n] ')).trim().toLowerCase();
    if (confirmAns !== '' && confirmAns !== 'y' && confirmAns !== 'yes') {
      if (flags.json) {
        stdout.write(`${JSON.stringify({ ok: false, cancelled: true, agent: details }, null, 2)}\n`);
      } else {
        stdout.write('Cancelled. No changes were saved.\n');
      }
      return 1;
    }
  }

  writeCliConfig({
    defaultAgent: {
      id: details.id,
      configuredAt: new Date().toISOString(),
    },
  }, env);

  const payload = {
    ok: true,
    agent: details,
    check,
  };

  if (flags.json) {
    stdout.write(`${JSON.stringify(payload, null, 2)}\n`);
  } else {
    stdout.write(`Saved default agent: ${details.name} (${details.id}).\n`);
    if (!check.sufficient) {
      stdout.write(`Note: ${check.message}\n`);
    }
  }
  return 0;
}

async function handleMenu(flags, ctx) {
  const { stdout, stderr, promptFn } = ctx;
  stdout.write([
    'career-ops setup & workspace menu:',
    '  1) Create a new workspace (init)',
    '  2) Open an existing workspace (open)',
    '  3) Select coding agent (agent)',
    '  4) Show status (status)',
    '  5) Evaluate one role (evaluate)',
    '  6) Launch web UI (ui)',
    '  7) Launch terminal dashboard (dashboard)',
  ].join('\n') + '\n');
  const choice = (await promptFn('Choose an option [1-7]: ')).trim();
  if (choice === '1' || choice === 'init') return handleInit(['init'], flags, ctx);
  if (choice === '2' || choice === 'open') return handleOpen(['open'], flags, ctx);
  if (choice === '3' || choice === 'agent') return handleAgent(['agent'], flags, ctx);
  if (choice === '4' || choice === 'status') return 'status';
  if (choice === '5' || choice === 'evaluate' || choice === 'eval') return handleEvaluate(['evaluate'], flags, ctx);
  if (choice === '6' || choice === 'ui' || choice === 'web') return handleUi(['ui'], flags, ctx);
  if (choice === '7' || choice === 'dashboard' || choice === 'tui') return handleDashboard(['dashboard'], flags, ctx);
  writeError(stderr, `Invalid menu option: "${choice}".`, flags.json);
  return 1;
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

  let command = positionals[0] ?? null;

  if (flags.help || command === 'help') {
    if (command === 'scan') {
      stdout.write(`${formatScanHelp()}\n`);
    } else if (command === 'cv') {
      stdout.write(`${formatCvHelp()}\n`);
    } else if (command === 'cover') {
      stdout.write(`${formatCoverHelp()}\n`);
    } else if (command === 'pipeline') {
      stdout.write(`${formatPipelineHelp()}\n`);
    } else if (command === 'capture') {
      stdout.write(`${formatCaptureHelp()}\n`);
    } else if (command === 'triage') {
      stdout.write(`${formatTriageHelp()}\n`);
    } else if (command === 'batch') {
      stdout.write(`${formatBatchHelp()}\n`);
    } else if (command === 'discover') {
      stdout.write(`${formatDiscoverHelp()}\n`);
    } else if (command === 'inbox' || command === 'agent-inbox') {
      stdout.write(`${formatInboxHelp()}\n`);
    } else if (command === 'portals') {
      stdout.write(`${formatPortalsHelp()}\n`);
    } else if (command === 'liveness') {
      stdout.write(`${formatLivenessHelp()}\n`);
    } else if (command === 'extract') {
      stdout.write(`${formatExtractHelp()}\n`);
    } else if (command === 'tracker') {
      stdout.write(`${formatTrackerHelp()}\n`);
    } else if (command === 'patterns') {
      stdout.write(`${formatPatternsHelp()}\n`);
    } else if (command === 'calibrate') {
      stdout.write(`${formatCalibrateHelp()}\n`);
    } else if (command === 'followup' || command === 'follow-up') {
      stdout.write(`${formatFollowupHelp()}\n`);
    } else if (command === 'reply-watch') {
      stdout.write(`${formatReplyWatchHelp()}\n`);
    } else if (command === 'outcome') {
      stdout.write(`${formatOutcomeHelp()}\n`);
    } else if (command === 'retro') {
      stdout.write(`${formatRetroHelp()}\n`);
    } else if (command === 'regional' || command === 'eu-swe') {
      stdout.write(`${formatRegionalHelp()}\n`);
    } else if (command === 'privacy') {
      stdout.write(`${formatPrivacyHelp()}\n`);
    } else if (command === 'backup') {
      stdout.write(`${formatBackupHelp()}\n`);
    } else if (command === 'skill') {
      stdout.write(`${formatSkillHelp()}\n`);
    } else if (command === 'plugins') {
      stdout.write(`${formatPluginsHelp()}\n`);
    } else if (command === 'profile') {
      stdout.write(`${formatProfileHelp()}\n`);
    } else if (command === 'training') {
      stdout.write(`${formatTrainingHelp()}\n`);
    } else if (command === 'project') {
      stdout.write(`${formatProjectHelp()}\n`);
    } else if (command === 'ideas') {
      stdout.write(`${formatIdeasHelp()}\n`);
    } else if (command === 'titles') {
      stdout.write(`${formatTitlesHelp()}\n`);
    } else if (command === 'upskill') {
      stdout.write(`${formatUpskillHelp()}\n`);
    } else if (command === 'manifesto') {
      stdout.write(`${formatManifestoHelp()}\n`);
    } else if (command === 'community-asks') {
      stdout.write(`${formatCommunityAsksHelp()}\n`);
    } else if (command === 'ui' || command === 'web') {
      stdout.write(`${formatUiHelp()}\n`);
    } else if (command === 'dashboard' || command === 'tui') {
      stdout.write(`${formatDashboardHelp()}\n`);
    } else if (command === 'apply') {
      stdout.write(`${formatApplyHelp()}\n`);
    } else if (command === 'email') {
      stdout.write(`${formatEmailHelp()}\n`);
    } else if (command === 'proposal') {
      stdout.write(`${formatProposalHelp()}\n`);
    } else if (command === 'outreach' || command === 'contacto') {
      stdout.write(`${formatOutreachHelp()}\n`);
    } else if (command === 'gambit') {
      stdout.write(`${formatGambitHelp()}\n`);
    } else if (command === 'research' || command === 'deep') {
      stdout.write(`${formatResearchHelp()}\n`);
    } else if (command === 'interview') {
      stdout.write(`${formatInterviewHelp()}\n`);
    } else if (command === 'compare' || command === 'ofertas') {
      stdout.write(`${formatCompareHelp()}\n`);
    } else if (command === 'offer-prep') {
      stdout.write(`${formatOfferPrepHelp()}\n`);
    } else {
      stdout.write(`${formatHelp(meta)}\n`);
    }
    return 0;
  }

  const promptFn = createPromptFn(io);
  const ctx = {
    cwd,
    env,
    stdout,
    stderr,
    promptFn,
    scanArgs: parsed.scanArgs,
    trackerArgs: parsed.trackerArgs,
    cvArgs: parsed.cvArgs,
    passthroughArgs: parsed.passthroughArgs,
    runScan: io.runScan,
    runPipelineScript: io.runPipelineScript,
    runCaptureScript: io.runCaptureScript,
    runLivenessScript: io.runLivenessScript,
    runExtractScript: io.runExtractScript,
    runTriageScript: io.runTriageScript,
    runBatchScript: io.runBatchScript,
    runDiscoverScript: io.runDiscoverScript,
    runInboxScript: io.runInboxScript,
    runPortalsScript: io.runPortalsScript,
    runTrackerScript: io.runTrackerScript,
    runCvScript: io.runCvScript,
    runInterviewScript: io.runInterviewScript,
    runPluginScript: io.runPluginScript,
    runProfileScript: io.runProfileScript,
    runStrategyScript: io.runStrategyScript,
    runScript: io.runScript,
    runSkillAgent: io.runSkillAgent,
    runApplyScript: io.runApplyScript,
    runOutreachScript: io.runOutreachScript,
    runAgent: io.runAgent,
    renderPdf: io.renderPdf,
    mergeTracker: io.mergeTracker,
    launchApp: io.launchApp,
    installApp: io.installApp,
  };

  if (command === null) {
    if (promptFn) {
      const menuResult = await handleMenu(flags, ctx);
      if (menuResult !== 'status') return menuResult;
      command = 'status';
    } else {
      stdout.write(
        [
          `${meta.name} v${meta.version}`,
          'Run "career-ops --help" for available commands and options.',
        ].join('\n') + '\n',
      );
      return 0;
    }
  }

  if (command === 'init' || command === 'new') {
    return handleInit(positionals, flags, ctx);
  }

  if (command === 'open') {
    return handleOpen(positionals, flags, ctx);
  }

  if (command === 'evaluate' || command === 'eval') {
    return handleEvaluate(positionals, flags, ctx);
  }

  if (command === 'cv') {
    return handleCv(positionals, flags, ctx);
  }

  if (command === 'cover') {
    return handleCover(positionals, flags, ctx);
  }

  if (command === 'apply') {
    return handleApply(positionals, flags, ctx);
  }

  if (command === 'email') {
    return handleEmail(positionals, flags, ctx);
  }

  if (command === 'proposal') {
    return handleProposal(positionals, flags, ctx);
  }

  if (command === 'outreach' || command === 'contacto') {
    return handleOutreach(positionals, flags, ctx);
  }

  if (command === 'gambit') {
    return handleGambit(positionals, flags, ctx);
  }

  if (command === 'research' || command === 'deep') {
    return handleResearch(positionals, flags, ctx);
  }

  if (command === 'interview') {
    return handleInterview(positionals, flags, ctx);
  }

  if (command === 'compare' || command === 'ofertas') {
    return handleCompare(positionals, flags, ctx);
  }

  if (command === 'offer-prep') {
    return handleOfferPrep(positionals, flags, ctx);
  }

  if (command === 'scan') {
    return handleScan(positionals, flags, ctx);
  }

  if (command === 'pipeline') {
    return handlePipeline(positionals, flags, ctx);
  }

  if (command === 'capture') {
    return handleCapture(positionals, flags, ctx);
  }

  if (command === 'triage') {
    return handleTriage(positionals, flags, ctx);
  }

  if (command === 'batch') {
    return handleBatch(positionals, flags, ctx);
  }

  if (command === 'discover') {
    return handleDiscover(positionals, flags, ctx);
  }

  if (command === 'inbox' || command === 'agent-inbox') {
    return handleInbox(positionals, flags, ctx);
  }

  if (command === 'portals') {
    return handlePortals(positionals, flags, ctx);
  }

  if (command === 'liveness') {
    return handleLiveness(positionals, flags, ctx);
  }

  if (command === 'extract') {
    return handleExtract(positionals, flags, ctx);
  }

  if (command === 'tracker') {
    return handleTracker(positionals, flags, ctx);
  }

  if (command === 'patterns') {
    return handlePatterns(positionals, flags, ctx);
  }

  if (command === 'calibrate') {
    return handleCalibrate(positionals, flags, ctx);
  }

  if (command === 'followup' || command === 'follow-up') {
    return handleFollowup(positionals, flags, ctx);
  }

  if (command === 'reply-watch') {
    return handleReplyWatch(positionals, flags, ctx);
  }

  if (command === 'outcome') {
    return handleOutcome(positionals, flags, ctx);
  }

  if (command === 'retro') {
    return handleRetro(positionals, flags, ctx);
  }

  if (command === 'regional') {
    return handleRegional(positionals, flags, ctx);
  }

  if (command === 'eu-swe') {
    return handleRegional(['regional', 'eu-swe', ...positionals.slice(1)], flags, ctx);
  }

  if (command === 'privacy') {
    return handlePrivacy(positionals, flags, ctx);
  }

  if (command === 'backup') {
    return handleBackup(positionals, flags, ctx);
  }

  if (command === 'skill') {
    return handleSkill(positionals, flags, ctx);
  }

  if (command === 'plugins') {
    return handlePlugins(positionals, flags, ctx);
  }

  if (command === 'profile') {
    return handleProfile(positionals, flags, ctx);
  }

  if (command === 'training') {
    return handleTraining(positionals, flags, ctx);
  }

  if (command === 'project') {
    return handleProject(positionals, flags, ctx);
  }

  if (command === 'ideas') {
    return handleIdeas(positionals, flags, ctx);
  }

  if (command === 'titles') {
    return handleTitles(positionals, flags, ctx);
  }

  if (command === 'upskill') {
    return handleUpskill(positionals, flags, ctx);
  }

  if (command === 'manifesto') {
    return handleManifesto(positionals, flags, ctx);
  }

  if (command === 'community-asks') {
    return handleCommunityAsks(positionals, flags, ctx);
  }

  if (command === 'ui' || command === 'web') {
    return handleUi(positionals, flags, ctx);
  }

  if (command === 'dashboard' || command === 'tui') {
    return handleDashboard(positionals, flags, ctx);
  }

  if (command === 'agent') {
    return handleAgent(positionals, flags, ctx);
  }

  if (command === 'deps') {
    const dependencies = checkOptionalDependencies(env);
    if (flags.json) {
      stdout.write(`${JSON.stringify({ ok: true, dependencies }, null, 2)}\n`);
    } else {
      stdout.write(`${formatDependencyLines(dependencies).join('\n')}\n`);
    }
    return 0;
  }

  if (command === 'status') {
    let active;
    let activeAgent;
    try {
      active = resolveActiveWorkspace(cwd, env, flags.workspace);
      activeAgent = resolveActiveAgent(env, flags.agent);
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
      agent: activeAgent,
    };

    if (flags.json) {
      stdout.write(`${JSON.stringify(payload, null, 2)}\n`);
    } else {
      const wsLine = active.workspace.exists
        ? `${active.workspace.path} (${active.workspace.source}${active.workspace.remembered ? ', remembered' : ''})`
        : 'not configured';
      const agentLine = activeAgent.agentId
        ? `${activeAgent.agentId} (${activeAgent.source}${activeAgent.remembered ? ', remembered' : ''}, ${activeAgent.installed ? 'installed' : 'not installed'})`
        : 'not configured';
      const lines = [
        `${meta.name} v${meta.version}`,
        `cwd: ${cwd}`,
        `workspace: ${wsLine}`,
        `agent: ${agentLine}`,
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
