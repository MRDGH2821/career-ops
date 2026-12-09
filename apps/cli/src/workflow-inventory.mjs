/**
 * Machine-checkable workflow, mode, market-set, and script inventory for the
 * standalone career-ops CLI migration (Issue #12 under parent #3).
 */

export const WORKFLOW_FAMILIES = [
  {
    id: 'core-cli',
    title: 'Core CLI, workspace, agent, and dependency setup',
    issue: 7,
    status: 'implemented',
  },
  {
    id: 'evaluation',
    title: 'Single-role evaluation and safe resume',
    issue: 8,
    status: 'implemented',
  },
  {
    id: 'scanning',
    title: 'Portal and ATS scanning',
    issue: 10,
    status: 'implemented',
  },
  {
    id: 'tracker-core',
    title: 'Core application tracker queries and updates',
    issue: 11,
    status: 'implemented',
  },
  {
    id: 'ui-dashboard',
    title: 'Web UI and terminal dashboard launchers',
    issue: 13,
    status: 'implemented',
  },
  {
    id: 'skills-plugins',
    title: 'Coding-agent skills, plugins, and provider runtimes',
    issue: 14,
    status: 'planned',
  },
  {
    id: 'release-updates',
    title: 'Installation, updates, rollback, and release gates',
    issue: 16,
    status: 'planned',
  },
  {
    id: 'cv-docs',
    title: 'CV and document generation workflows',
    issue: 26,
    status: 'implemented',
  },
  {
    id: 'pipeline-discovery',
    title: 'Pipeline, triage, batch, and portal discovery workflows',
    issue: 27,
    status: 'implemented',
  },
  {
    id: 'outreach-apply',
    title: 'Application, outreach, and role-pitching workflows',
    issue: 28,
    status: 'implemented',
  },
  {
    id: 'profile-skills',
    title: 'Profile, portfolio, and skill-strategy workflows',
    issue: 29,
    status: 'implemented',
  },
  {
    id: 'interview-offers',
    title: 'Interview prep, company research, and offer-prep workflows',
    issue: 30,
    status: 'implemented',
  },
  {
    id: 'analytics-lifecycle',
    title: 'Analytics, calibration, reply-watch, and lifecycle workflows',
    issue: 31,
    status: 'implemented',
  },
];

export const MODE_INVENTORY = [
  // Implemented core workflows
  { mode: 'discovery', family: 'core-cli', status: 'implemented', command: 'career-ops', issue: 5 },
  { mode: '_onboarding', family: 'core-cli', status: 'implemented', command: 'career-ops init', issue: 7 },
  { mode: 'auto-pipeline', family: 'evaluation', status: 'implemented', command: 'career-ops evaluate', issue: 8 },
  { mode: 'oferta', family: 'evaluation', status: 'implemented', command: 'career-ops evaluate --no-pdf', issue: 8 },
  { mode: 'scan', family: 'scanning', status: 'implemented', command: 'career-ops scan', issue: 10 },
  { mode: 'tracker', family: 'tracker-core', status: 'implemented', command: 'career-ops tracker', issue: 11 },
  { mode: 'update', family: 'release-updates', status: 'planned', command: 'career-ops update', issue: 16 },

  // #26 — CV & Document Generation
  { mode: 'pdf', family: 'cv-docs', status: 'implemented', command: 'career-ops cv pdf', issue: 26 },
  { mode: 'pdf/hm-audit', family: 'cv-docs', status: 'implemented', command: 'career-ops cv pdf --hm-audit', issue: 26 },
  { mode: 'ats', family: 'cv-docs', status: 'implemented', command: 'career-ops cv ats', issue: 26 },
  { mode: 'text', family: 'cv-docs', status: 'implemented', command: 'career-ops cv text', issue: 26 },
  { mode: 'latex', family: 'cv-docs', status: 'implemented', command: 'career-ops cv latex', issue: 26 },
  { mode: 'latex-tex', family: 'cv-docs', status: 'implemented', command: 'career-ops cv latex-tex', issue: 26 },
  { mode: 'cover', family: 'cv-docs', status: 'implemented', command: 'career-ops cover', issue: 26 },

  // #27 — Pipeline, Triage, Batch & Portal Discovery
  { mode: 'pipeline', family: 'pipeline-discovery', status: 'implemented', command: 'career-ops pipeline', issue: 27 },
  { mode: 'capture', family: 'pipeline-discovery', status: 'implemented', command: 'career-ops capture', issue: 27 },
  { mode: 'triage', family: 'pipeline-discovery', status: 'implemented', command: 'career-ops triage', issue: 27 },
  { mode: 'batch', family: 'pipeline-discovery', status: 'implemented', command: 'career-ops batch', issue: 27 },
  { mode: 'discover', family: 'pipeline-discovery', status: 'implemented', command: 'career-ops discover', issue: 27 },
  { mode: 'agent-inbox', aliases: ['inbox'], family: 'pipeline-discovery', status: 'implemented', command: 'career-ops inbox', issue: 27 },

  // #28 — Applications, Outreach & Role Pitching
  { mode: 'apply', family: 'outreach-apply', status: 'implemented', command: 'career-ops apply', issue: 28 },
  { mode: 'email', family: 'outreach-apply', status: 'implemented', command: 'career-ops email', issue: 28 },
  { mode: 'proposal', family: 'outreach-apply', status: 'implemented', command: 'career-ops proposal', issue: 28 },
  { mode: 'contacto', family: 'outreach-apply', status: 'implemented', command: 'career-ops outreach', issue: 28 },
  { mode: 'gambit', family: 'outreach-apply', status: 'implemented', command: 'career-ops gambit', issue: 28 },

  // #29 — Profile, Portfolio & Skill Strategy
  { mode: 'interview', family: 'profile-skills', status: 'implemented', command: 'career-ops profile interview', issue: 29 },
  { mode: 'master-profile', family: 'profile-skills', status: 'implemented', command: 'career-ops profile master', issue: 29 },
  { mode: 'intake', family: 'profile-skills', status: 'implemented', command: 'career-ops profile intake', issue: 29 },
  { mode: 'add', family: 'profile-skills', status: 'implemented', command: 'career-ops profile add', issue: 29 },
  { mode: 'expand', family: 'profile-skills', status: 'implemented', command: 'career-ops profile expand', issue: 29 },
  { mode: 'training', family: 'profile-skills', status: 'implemented', command: 'career-ops training', issue: 29 },
  { mode: 'project', family: 'profile-skills', status: 'implemented', command: 'career-ops project', issue: 29 },
  { mode: 'ideas', family: 'profile-skills', status: 'implemented', command: 'career-ops ideas', issue: 29 },
  { mode: 'titles', family: 'profile-skills', status: 'implemented', command: 'career-ops titles', issue: 29 },
  { mode: 'upskill', family: 'profile-skills', status: 'implemented', command: 'career-ops upskill', issue: 29 },

  // #30 — Interview Prep, Company Research & Offer Prep
  { mode: 'deep', family: 'interview-offers', status: 'implemented', command: 'career-ops research', issue: 30 },
  { mode: 'interview-prep', family: 'interview-offers', status: 'implemented', command: 'career-ops interview prep', issue: 30 },
  { mode: 'interview/plan', family: 'interview-offers', status: 'implemented', command: 'career-ops interview plan', issue: 30 },
  { mode: 'interview/practice', family: 'interview-offers', status: 'implemented', command: 'career-ops interview practice', issue: 30 },
  { mode: 'interview/debrief', family: 'interview-offers', status: 'implemented', command: 'career-ops interview debrief', issue: 30 },
  { mode: 'interview-redflag', family: 'interview-offers', status: 'implemented', command: 'career-ops interview redflag', issue: 30 },
  { mode: 'ofertas', family: 'interview-offers', status: 'implemented', command: 'career-ops compare', issue: 30 },
  { mode: 'offer-prep', family: 'interview-offers', status: 'implemented', command: 'career-ops offer-prep', issue: 30 },

  // #31 — Analytics, Calibration, Reply-Watch & Lifecycle
  { mode: 'patterns', family: 'analytics-lifecycle', status: 'implemented', command: 'career-ops patterns', issue: 31 },
  { mode: 'calibrate', family: 'analytics-lifecycle', status: 'implemented', command: 'career-ops calibrate', issue: 31 },
  { mode: 'followup', family: 'analytics-lifecycle', status: 'implemented', command: 'career-ops followup', issue: 31 },
  { mode: 'reply-watch', family: 'analytics-lifecycle', status: 'implemented', command: 'career-ops reply-watch', issue: 31 },
  { mode: 'outcome', family: 'analytics-lifecycle', status: 'implemented', command: 'career-ops outcome', issue: 31 },
  { mode: 'retro', family: 'analytics-lifecycle', status: 'implemented', command: 'career-ops retro', issue: 31 },
  { mode: 'regional/eu-swe', aliases: ['eu-swe'], family: 'analytics-lifecycle', status: 'implemented', command: 'career-ops regional eu-swe', issue: 31 },
];

export const MARKET_MODE_SETS = [
  { code: 'ar', label: 'Arabic (Middle East)', overlay: 'language.modes_dir: modes/ar', issue: 14 },
  { code: 'at', label: 'Austria (English)', overlay: 'language.modes_dir: modes/at', issue: 14 },
  { code: 'da', label: 'Danish (Denmark)', overlay: 'language.modes_dir: modes/da', issue: 14 },
  { code: 'de', label: 'German (DACH)', overlay: 'language.modes_dir: modes/de', issue: 14 },
  { code: 'es', label: 'Spanish (ES/LatAm)', overlay: 'language.modes_dir: modes/es', issue: 14 },
  { code: 'fr', label: 'French (FR/BE/CH/LU)', overlay: 'language.modes_dir: modes/fr', issue: 14 },
  { code: 'hi', label: 'Hindi (India)', overlay: 'language.modes_dir: modes/hi', issue: 14 },
  { code: 'id', label: 'Indonesian (Indonesia)', overlay: 'language.modes_dir: modes/id', issue: 14 },
  { code: 'in', label: 'India (English)', overlay: 'language.modes_dir: modes/in', issue: 14 },
  { code: 'it', label: 'Italian (Italy)', overlay: 'language.modes_dir: modes/it', issue: 14 },
  { code: 'ja', label: 'Japanese (Japan)', overlay: 'language.modes_dir: modes/ja', issue: 14 },
  { code: 'ko', label: 'Korean (South Korea)', overlay: 'language.modes_dir: modes/ko', issue: 14 },
  { code: 'nb', label: 'Norwegian Bokmal (Norway)', overlay: 'language.modes_dir: modes/nb', issue: 14 },
  { code: 'nl', label: 'Dutch (NL/BE)', overlay: 'language.modes_dir: modes/nl', issue: 14 },
  { code: 'pl', label: 'Polish (Poland)', overlay: 'language.modes_dir: modes/pl', issue: 14 },
  { code: 'pt', label: 'Portuguese (BR/PT)', overlay: 'language.modes_dir: modes/pt', issue: 14 },
  { code: 'ru', label: 'Russian', overlay: 'language.modes_dir: modes/ru', issue: 14 },
  { code: 'sg', label: 'Singapore (English)', overlay: 'language.modes_dir: modes/sg', issue: 14 },
  { code: 'tr', label: 'Turkish (Turkey)', overlay: 'language.modes_dir: modes/tr', issue: 14 },
  { code: 'ua', label: 'Ukrainian (Ukraine)', overlay: 'language.modes_dir: modes/ua', issue: 14 },
  { code: 'vi', label: 'Vietnamese (Vietnam)', overlay: 'language.modes_dir: modes/vi', issue: 14 },
  { code: 'zh', label: 'Chinese, Simplified', overlay: 'language.modes_dir: modes/zh', issue: 14 },
  { code: 'zh-TW', label: 'Chinese, Traditional', overlay: 'language.modes_dir: modes/zh-TW', issue: 14 },
];

export const SCRIPT_INVENTORY = [
  // Internal / repo build & test scripts
  { script: 'build', status: 'internal', command: 'npm run build', issue: 15 },
  { script: 'test', status: 'internal', command: 'npm test', issue: 16 },
  { script: 'test:workspaces', status: 'internal', command: 'npm run test:workspaces', issue: 15 },
  { script: 'lint', status: 'internal', command: 'npm run lint', issue: 15 },
  { script: 'test:cv-visual', status: 'internal', command: 'npm run test:cv-visual', issue: 16 },
  { script: 'test:cv-visual:update', status: 'internal', command: 'npm run test:cv-visual:update', issue: 16 },
  { script: 'update:test', status: 'internal', command: 'npm run update:test', issue: 16 },
  { script: 'eval:golden', status: 'internal', command: 'npm run eval:golden', issue: 16 },
  { script: 'build:dashboard', status: 'internal', command: 'npm run build:dashboard', issue: 13 },
  { script: 'postinstall', status: 'internal', command: 'npm postinstall', issue: 16 },

  // Implemented in CLI
  { script: 'doctor', status: 'implemented', command: 'career-ops status / deps / init', issue: 7 },
  { script: 'ui', status: 'implemented', command: 'career-ops ui', issue: 13 },
  { script: 'serve:dashboard', status: 'implemented', command: 'career-ops dashboard', issue: 13 },
  { script: 'merge', status: 'implemented', command: 'career-ops evaluate', issue: 8 },
  { script: 'posting-guard', status: 'implemented', command: 'career-ops evaluate', issue: 8 },
  { script: 'scan', status: 'implemented', command: 'career-ops scan', issue: 10 },
  { script: 'scan:full', status: 'implemented', command: 'career-ops scan full', issue: 10 },
  { script: 'scan:seeds', status: 'implemented', command: 'career-ops scan full --seeds yc,a16z', issue: 10 },
  { script: 'scan:yc', status: 'implemented', command: 'career-ops scan full --seeds yc', issue: 10 },
  { script: 'scan:hn', status: 'implemented', command: 'career-ops scan hn', issue: 10 },
  { script: 'scan:interamt', status: 'implemented', command: 'career-ops scan interamt', issue: 10 },
  { script: 'scan:dayforce', status: 'implemented', command: 'career-ops scan dayforce', issue: 10 },
  { script: 'scan:topdev', status: 'implemented', command: 'career-ops scan topdev', issue: 10 },
  { script: 'scan:seek', status: 'implemented', command: 'career-ops scan seek', issue: 10 },
  { script: 'tracker', status: 'implemented', command: 'career-ops tracker query', issue: 11 },
  { script: 'find', status: 'implemented', command: 'career-ops tracker find', issue: 11 },
  { script: 'normalize', status: 'implemented', command: 'career-ops tracker normalize', issue: 11 },
  { script: 'dedup', status: 'implemented', command: 'career-ops tracker dedup', issue: 11 },
  { script: 'fix-report-links', status: 'implemented', command: 'career-ops tracker fix-links', issue: 11 },

  // Planned: #14 provider runtimes
  { script: 'or', status: 'planned', command: 'career-ops evaluate --agent openrouter', issue: 14 },
  { script: 'or:eval', status: 'planned', command: 'career-ops evaluate --agent openrouter', issue: 14 },
  { script: 'gemini:eval', status: 'planned', command: 'career-ops evaluate --agent gemini', issue: 14 },
  { script: 'ollama:eval', status: 'planned', command: 'career-ops evaluate --agent ollama', issue: 14 },
  { script: 'openai:eval', status: 'planned', command: 'career-ops evaluate --agent openai', issue: 14 },

  // Planned: #16 updates & rollback
  { script: 'update:check', status: 'planned', command: 'career-ops update --check', issue: 16 },
  { script: 'update', status: 'planned', command: 'career-ops update', issue: 16 },
  { script: 'rollback', status: 'planned', command: 'career-ops update --rollback', issue: 16 },

  // Implemented: #26 CV & document generation
  { script: 'pdf', status: 'implemented', command: 'career-ops cv pdf', issue: 26 },
  { script: 'jd:similarity', status: 'implemented', command: 'career-ops cv similarity', issue: 26 },
  { script: 'img-to-pdf', status: 'implemented', command: 'career-ops cv img-to-pdf', issue: 26 },
  { script: 'cover-letter', status: 'implemented', command: 'career-ops cover', issue: 26 },
  { script: 'cv:verify-facts', status: 'implemented', command: 'career-ops cv verify --facts', issue: 26 },
  { script: 'cv:verify-ats', status: 'implemented', command: 'career-ops cv ats', issue: 26 },
  { script: 'cv:verify-all', status: 'implemented', command: 'career-ops cv verify', issue: 26 },
  { script: 'sync-check', status: 'implemented', command: 'career-ops cv sync-check', issue: 26 },
  { script: 'attach-pdf', status: 'implemented', command: 'career-ops cv attach', issue: 26 },
  { script: 'keyword-match', status: 'implemented', command: 'career-ops cv keywords', issue: 26 },
  { script: 'openai:tailor', status: 'implemented', command: 'career-ops cv pdf --agent openai', issue: 26 },

  // Implemented: #27 pipeline, triage, batch & portal discovery
  { script: 'or:scan', status: 'implemented', command: 'career-ops scan --agent openrouter', issue: 27 },
  { script: 'or:pipeline', status: 'implemented', command: 'career-ops pipeline --agent openrouter', issue: 27 },
  { script: 'reconcile', status: 'implemented', command: 'career-ops pipeline reconcile', issue: 27 },
  { script: 'liveness', status: 'implemented', command: 'career-ops liveness', issue: 27 },
  { script: 'capture', status: 'implemented', command: 'career-ops capture', issue: 27 },
  { script: 'capture:server', status: 'implemented', command: 'career-ops capture --server', issue: 27 },
  { script: 'extract', status: 'implemented', command: 'career-ops extract', issue: 27 },
  { script: 'archive', status: 'implemented', command: 'career-ops capture --archive', issue: 27 },
  { script: 'company:funded', status: 'implemented', command: 'career-ops discover --funded', issue: 27 },
  { script: 'harvest:buildlist', status: 'implemented', command: 'career-ops discover --buildlist', issue: 27 },
  { script: 'validate:portals', status: 'implemented', command: 'career-ops portals validate', issue: 27 },
  { script: 'verify:portals', status: 'implemented', command: 'career-ops portals verify', issue: 27 },
  { script: 'reposts', status: 'implemented', command: 'career-ops portals reposts', issue: 27 },
  { script: 'filter-audit', status: 'implemented', command: 'career-ops portals filter-audit', issue: 27 },

  // #28 application & outreach
  { script: 'or:apply', status: 'implemented', command: 'career-ops apply --agent openrouter', issue: 28 },
  { script: 'star', status: 'implemented', command: 'career-ops apply star', issue: 28 },
  { script: 'prepare:application', status: 'implemented', command: 'career-ops apply prepare', issue: 28 },
  { script: 'application:init', status: 'implemented', command: 'career-ops apply init', issue: 28 },

  // Implemented: #29 profile, portfolio & skill strategy
  { script: 'skill-proof', status: 'implemented', command: 'career-ops profile skill-proof', issue: 29 },
  { script: 'upskill', status: 'implemented', command: 'career-ops upskill', issue: 29 },
  { script: 'career-profile', status: 'implemented', command: 'career-ops profile master', issue: 29 },
  { script: 'add', status: 'implemented', command: 'career-ops profile add', issue: 29 },
  { script: 'manifesto', status: 'implemented', command: 'career-ops manifesto', issue: 29 },

  // #30 interview prep, research & offer prep
  { script: 'digest', status: 'implemented', command: 'career-ops interview digest', issue: 30 },
  { script: 'role-clarity', status: 'implemented', command: 'career-ops research clarity', issue: 30 },
  { script: 'ics-interview', status: 'implemented', command: 'career-ops interview ics', issue: 30 },
  { script: 'panelist-roles', status: 'implemented', command: 'career-ops interview panelists', issue: 30 },
  { script: 'plan-ics', status: 'implemented', command: 'career-ops interview plan --ics', issue: 30 },

  // Implemented: #31 analytics, calibration, reply-watch & lifecycle
  { script: 'verify', status: 'implemented', command: 'career-ops tracker verify', issue: 31 },
  { script: 'patterns', status: 'implemented', command: 'career-ops patterns', issue: 31 },
  { script: 'calibrate', status: 'implemented', command: 'career-ops calibrate', issue: 31 },
  { script: 'interview-jd-terms', status: 'implemented', command: 'career-ops tracker interview-jd-terms', issue: 31 },
  { script: 'freshness', status: 'implemented', command: 'career-ops tracker freshness', issue: 31 },
  { script: 'jd-archive', status: 'implemented', command: 'career-ops tracker jd-archive', issue: 31 },
  { script: 'rejection-latency', status: 'implemented', command: 'career-ops tracker rejection-latency', issue: 31 },
  { script: 'closing-soon', status: 'implemented', command: 'career-ops tracker closing-soon', issue: 31 },
  { script: 'close-stale', status: 'implemented', command: 'career-ops tracker close-stale', issue: 31 },
  { script: 'import-tracker', status: 'implemented', command: 'career-ops tracker import', issue: 31 },
  { script: 'reeval-candidates', status: 'implemented', command: 'career-ops tracker reeval', issue: 31 },
  { script: 'invite-match', status: 'implemented', command: 'career-ops reply-watch invite-match', issue: 31 },
  { script: 'paste-reply', status: 'implemented', command: 'career-ops reply-watch paste', issue: 31 },
  { script: 'pii:scrub', status: 'implemented', command: 'career-ops privacy scrub', issue: 31 },
  { script: 'pii:restore', status: 'implemented', command: 'career-ops privacy restore', issue: 31 },
  { script: 'pii:status', status: 'implemented', command: 'career-ops privacy status', issue: 31 },
  { script: 'privacy:status', status: 'implemented', command: 'career-ops privacy status', issue: 31 },
];

export function getWorkflowCoverageSummary() {
  const modeImplemented = MODE_INVENTORY.filter((m) => m.status === 'implemented').length;
  const scriptImplemented = SCRIPT_INVENTORY.filter((s) => s.status === 'implemented').length;
  const scriptPlanned = SCRIPT_INVENTORY.filter((s) => s.status === 'planned').length;
  const scriptInternal = SCRIPT_INVENTORY.filter((s) => s.status === 'internal').length;

  return {
    families: WORKFLOW_FAMILIES.length,
    modes: {
      total: MODE_INVENTORY.length,
      implemented: modeImplemented,
      planned: MODE_INVENTORY.length - modeImplemented,
    },
    scripts: {
      total: SCRIPT_INVENTORY.length,
      implemented: scriptImplemented,
      planned: scriptPlanned,
      internal: scriptInternal,
    },
    markets: {
      total: MARKET_MODE_SETS.length,
    },
  };
}
