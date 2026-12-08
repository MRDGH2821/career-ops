import {
  accessSync,
  constants,
  existsSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { inspectWorkspaceTarget, isPluginInstallCopy, pluginDefaultDataRoot } from './workspace.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const CLI_RUNTIME_DIR = resolve(__dirname, '..');

function realSpelling(targetPath) {
  let current = resolve(targetPath);
  const missing = [];
  for (;;) {
    try {
      return join(realpathSync(current), ...missing);
    } catch {
      const parent = dirname(current);
      if (parent === current) return resolve(targetPath);
      missing.unshift(basename(current));
      current = parent;
    }
  }
}

function isSameOrWithin(target, parent) {
  const realTarget = realSpelling(target);
  const realParent = realSpelling(parent);
  const rel = relative(realParent, realTarget);
  return rel === '' || (rel !== '..' && !rel.startsWith(`..${sep}`) && !isAbsolute(rel));
}

function yamlScalar(value) {
  const str = String(value ?? '').replace(/\r?\n/g, ' ').trim();
  return JSON.stringify(str);
}

function renderStarterCv(name, targetRoles) {
  const displayName = name || 'Your Name';
  const headline = targetRoles.length > 0 ? targetRoles.join(' | ') : 'Target Role';
  return [
    `# ${displayName}`,
    '',
    headline,
    '',
    '## Summary',
    '',
    'Add a brief summary of your background, core strengths, and impact.',
    '',
    '## Experience',
    '',
    '### Company Name — Location',
    '**Role Title**',
    'YYYY-MM — Present',
    '- Describe measurable outcomes and technical or leadership ownership.',
    '',
    '## Projects',
    '',
    '- Notable projects, open-source work, or case studies.',
    '',
    '## Education',
    '',
    '- Degree, Institution',
    '',
    '## Skills',
    '',
    '- List your core languages, frameworks, tools, and domain skills.',
    '',
  ].join('\n');
}

function renderProfileYml({ name, targetRoles, location, currency, targetRange }) {
  const roles = targetRoles.length > 0 ? targetRoles : ['Software Engineer'];
  const roleLines = roles.map((r) => `    - ${yamlScalar(r)}`).join('\n');
  return [
    '# career-ops user profile (never store API keys or agent credentials here)',
    'candidate:',
    `  full_name: ${yamlScalar(name || '')}`,
    `  location: ${yamlScalar(location || '')}`,
    '',
    'target_roles:',
    '  primary:',
    roleLines,
    '',
    'location:',
    `  preference: ${yamlScalar(location || 'Remote')}`,
    '',
    'compensation:',
    `  currency: ${yamlScalar(currency || 'USD')}`,
    `  target_range: ${yamlScalar(targetRange || '')}`,
    '',
    'spend_tier: "standard"',
    '',
  ].join('\n');
}

function renderPortalsYml({ targetRoles, location }) {
  const roles = targetRoles.length > 0 ? targetRoles : ['Software Engineer'];
  const positiveLines = roles.map((r) => `    - ${yamlScalar(r)}`).join('\n');
  const locLine = location ? `    - ${yamlScalar(location)}` : '    []';
  return [
    '# career-ops job portal & targeting configuration',
    'title_filter:',
    '  positive:',
    positiveLines,
    '  negative:',
    '    - "Intern"',
    '    - "Internship"',
    '',
    'location_filter:',
    location ? `  allow:\n${locLine}` : '  allow: []',
    '',
    'max_posting_age_days: 45',
    'portals: []',
    '',
  ].join('\n');
}

function renderModesProfile({ name, targetRoles, location }) {
  const roles = targetRoles.length > 0 ? targetRoles.join(', ') : 'Software Engineer';
  return [
    '# Candidate Targeting Profile',
    '',
    `- **Candidate:** ${name || 'Not set yet'}`,
    `- **Target roles:** ${roles}`,
    `- **Location preference:** ${location || 'Flexible / Remote'}`,
    '',
    '## Evaluation Notes',
    '',
    'Customize archetypes, deal-breakers, and proof points here.',
    '',
  ].join('\n');
}

function renderApplicationsTracker() {
  return [
    '# Applications Tracker',
    '',
    '| # | Date | Company | Role | Score | Status | PDF | Report | Notes |',
    '|---|------|---------|------|-------|--------|-----|--------|-------|',
    '',
  ].join('\n');
}

function hasExistingWorkspaceFiles(dir) {
  return [
    join(dir, 'cv.md'),
    join(dir, 'config', 'profile.yml'),
    join(dir, 'portals.yml'),
    join(dir, 'data', 'applications.md'),
  ].some((p) => existsSync(p));
}

/**
 * Create a new user-owned career-ops workspace outside the CLI runtime.
 *
 * @param {{
 *   targetPath: string,
 *   cwd: string,
 *   cvPath?: string | null,
 *   name?: string | null,
 *   targetRoles?: string[],
 *   location?: string | null,
 *   currency?: string | null,
 *   targetRange?: string | null,
 *   force?: boolean,
 * }} options
 * @param {NodeJS.ProcessEnv} [env]
 */
export function createWorkspace(options, env = process.env) {
  const workspaceDir = resolve(options.cwd, options.targetPath);

  if (isSameOrWithin(workspaceDir, CLI_RUNTIME_DIR)) {
    throw new Error(
      `Refusing to create workspace inside the CLI runtime directory (${CLI_RUNTIME_DIR}). `
      + 'Choose a separate user directory outside the runtime.',
    );
  }

  if (isPluginInstallCopy(workspaceDir, env)) {
    throw new Error(
      `Refusing Claude Code plugin install copy (${workspaceDir}). `
      + `Use ${pluginDefaultDataRoot(env)} or another directory outside ~/.claude/plugins.`,
    );
  }

  if (existsSync(workspaceDir)) {
    const st = statSync(workspaceDir);
    if (!st.isDirectory()) {
      throw new Error(`Workspace path exists and is not a directory: ${workspaceDir}`);
    }
    if (hasExistingWorkspaceFiles(workspaceDir) && !options.force) {
      throw new Error(
        `Workspace already contains career-ops files at ${workspaceDir}. `
        + 'Use "career-ops open" to connect to it, or pass --force to re-initialize.',
      );
    }
  }

  let cvContent = null;
  if (options.cvPath) {
    const resolvedCv = resolve(options.cwd, options.cvPath);
    if (!existsSync(resolvedCv)) {
      throw new Error(`CV file does not exist: ${resolvedCv}`);
    }
    const st = statSync(resolvedCv);
    if (!st.isFile()) {
      throw new Error(`CV path is not a file: ${resolvedCv}`);
    }
    accessSync(resolvedCv, constants.R_OK);
    cvContent = readFileSync(resolvedCv, 'utf8');
  }

  const targetRoles = (options.targetRoles || [])
    .map((r) => String(r).trim())
    .filter(Boolean);

  if (!cvContent) {
    cvContent = renderStarterCv(options.name, targetRoles);
  }

  const subdirs = [
    'config',
    'data',
    'modes',
    'reports',
    'documents',
    'jds',
    'output',
    'interview-prep',
  ];
  mkdirSync(workspaceDir, { recursive: true });
  for (const sub of subdirs) {
    mkdirSync(join(workspaceDir, sub), { recursive: true });
  }

  const filesToWrite = [
    ['cv.md', cvContent],
    [join('config', 'profile.yml'), renderProfileYml({
      name: options.name,
      targetRoles,
      location: options.location,
      currency: options.currency,
      targetRange: options.targetRange,
    })],
    ['portals.yml', renderPortalsYml({
      targetRoles,
      location: options.location,
    })],
    [join('modes', '_profile.md'), renderModesProfile({
      name: options.name,
      targetRoles,
      location: options.location,
    })],
    [join('data', 'applications.md'), renderApplicationsTracker()],
  ];

  const created = [];
  const skipped = [];
  for (const [relPath, content] of filesToWrite) {
    const fullPath = join(workspaceDir, relPath);
    if (existsSync(fullPath) && !options.force) {
      skipped.push(relPath);
      continue;
    }
    writeFileSync(fullPath, content, 'utf8');
    created.push(relPath);
  }

  const inspection = inspectWorkspaceTarget(workspaceDir, options.cwd, env);
  return {
    ...inspection,
    created,
    skipped,
  };
}
