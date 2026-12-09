import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { ROOT } from './helpers.mjs';
import { describeSpawn, exitedNonZero } from './helpers/describe-spawn.mjs';

const BIN_PATH = resolve(ROOT, 'apps', 'cli', 'bin', 'career-ops.mjs');

function makeTempDir(prefix) {
  return realpathSync(mkdtempSync(join(tmpdir(), prefix)));
}

function cleanEnv(base) {
  const home = join(base, 'home');
  const configDir = join(base, 'cli-config');
  mkdirSync(home, { recursive: true });
  const env = {
    ...process.env,
    HOME: home,
    USERPROFILE: home,
    CAREER_OPS_CONFIG_DIR: configDir,
    CLAUDE_CONFIG_DIR: join(home, '.claude'),
    NO_COLOR: '1',
  };
  for (const key of Object.keys(env)) {
    if (key.toUpperCase().startsWith('CAREER_OPS_') && key !== 'CAREER_OPS_CONFIG_DIR') {
      delete env[key];
    }
  }
  return env;
}

function runBin(args, { cwd, env }) {
  return execFileSync(process.execPath, [BIN_PATH, ...args], {
    cwd,
    env,
    encoding: 'utf8',
  });
}

function spawnBin(args, { cwd, env }) {
  return spawnSync(process.execPath, [BIN_PATH, ...args], {
    cwd,
    env,
    encoding: 'utf8',
  });
}

test('career-ops cv & cover end-to-end against a synthetic workspace', () => {
  const base = makeTempDir('co-cv-e2e-');
  try {
    const env = cleanEnv(base);
    const ws = join(base, 'ws');
    const unrelatedCwd = join(base, 'unrelated');
    mkdirSync(unrelatedCwd, { recursive: true });

    const sourceCv = join(base, 'source-cv.md');
    writeFileSync(
      sourceCv,
      [
        '# Grace Hopper',
        '',
        'grace@example.com | github.com/grace | San Francisco, CA',
        '',
        '## Summary',
        'Systems engineer focused on compilers, distributed runtimes, and reliability.',
        '',
        '## Experience',
        '',
        '### Acme Systems — Remote',
        '**Senior Systems Engineer** | Jan 2022 – Present',
        '- Built compiler pipelines in TypeScript, Python, and Kubernetes serving 50,000 daily builds.',
        '- Reduced build latency by 35% across 12 services.',
        '',
        '## Education',
        '',
        '### Yale University — New Haven, CT',
        '**PhD in Mathematics** | 1934',
        '',
        '## Skills',
        '- **Languages**: TypeScript, Python, SQL',
        '- **Infrastructure**: Kubernetes, Docker, PostgreSQL',
      ].join('\n'),
      'utf8',
    );

    // 1. Initialize workspace
    runBin(
      ['init', ws, '--yes', '--cv', sourceCv, '--name', 'Grace Hopper', '--json'],
      { cwd: unrelatedCwd, env },
    );

    // Ensure profile.yml has required fields for sync-check
    writeFileSync(
      join(ws, 'config', 'profile.yml'),
      [
        'candidate:',
        '  name: Grace Hopper',
        '  email: grace@example.com',
        '  location: San Francisco, CA',
        'language:',
        '  output: en',
        'target_roles:',
        '  - Staff Systems Engineer',
      ].join('\n'),
      'utf8',
    );
    writeFileSync(join(ws, 'article-digest.md'), '# Articles\n', 'utf8');

    // 2. cv sync-check
    const syncOut = runBin(['cv', 'sync-check', '--workspace', ws, '--json'], { cwd: unrelatedCwd, env });
    const syncParsed = JSON.parse(syncOut);
    assert.equal(syncParsed.ok, true);
    assert.equal(syncParsed.subcommand, 'sync-check');

    // 3. Valid CV HTML -> passes verify --facts and cv ats
    const validHtml = join(ws, 'output', 'valid-cv.html');
    writeFileSync(
      validHtml,
      `<!DOCTYPE html>
<html lang="en">
<head><meta charset="utf-8"><title>Grace Hopper — CV</title></head>
<body>
  <h1>Grace Hopper</h1>
  <p>grace@example.com | San Francisco, CA</p>
  <h2>Summary</h2>
  <p>Systems engineer focused on compilers, distributed runtimes, and reliability.</p>
  <h2>Experience</h2>
  <h3>Acme Systems — Remote</h3>
  <p>Senior Systems Engineer | Jan 2022 – Present</p>
  <ul>
    <li>Built compiler pipelines in TypeScript, Python, and Kubernetes serving 50,000 daily builds.</li>
    <li>Reduced build latency by 35% across 12 services.</li>
  </ul>
  <h2>Education</h2>
  <p>Yale University — PhD in Mathematics (1934)</p>
  <h2>Skills</h2>
  <p>Languages: TypeScript, Python, SQL. Infrastructure: Kubernetes, Docker, PostgreSQL.</p>
</body>
</html>`,
      'utf8',
    );

    const factsOk = runBin(['cv', 'verify', 'output/valid-cv.html', '--facts', '--workspace', ws, '--json'], {
      cwd: unrelatedCwd,
      env,
    });
    assert.equal(JSON.parse(factsOk).ok, true);

    const atsOk = runBin(['cv', 'ats', 'output/valid-cv.html', '--min-score', '60', '--workspace', ws, '--json'], {
      cwd: unrelatedCwd,
      env,
    });
    const atsParsed = JSON.parse(atsOk);
    assert.equal(atsParsed.ok, true);
    assert.ok(atsParsed.data.score >= 60);

    // 4. Fabricated metric in HTML -> verify --facts fails closed!
    const badHtml = join(ws, 'output', 'bad-cv.html');
    writeFileSync(
      badHtml,
      `<!DOCTYPE html><html><body><h1>Grace Hopper</h1><h2>Experience</h2><p>Grew revenue by 999% across 400 enterprise accounts.</p></body></html>`,
      'utf8',
    );
    const factsFail = spawnBin(['cv', 'verify', 'output/bad-cv.html', '--facts', '--workspace', ws, '--json'], {
      cwd: unrelatedCwd,
      env,
    });
    assert.ok(exitedNonZero(factsFail), describeSpawn(factsFail, 'factsFail should exit non-zero'));

    // 5. CV JSON payload -> ats transform, titles check, structure check, and latex build
    const cvJson = join(ws, 'output', 'cv.json');
    writeFileSync(
      cvJson,
      JSON.stringify({
        name: 'Grace Hopper',
        contact: {
          email: 'grace@example.com',
          location: 'San Francisco, CA',
        },
        summary: 'Systems engineer focused on compilers and distributed runtimes.',
        competencies: ['Compilers', 'Distributed Systems'],
        experience: [
          {
            company: 'Acme Systems',
            location: 'Remote',
            role: 'Senior Systems Engineer',
            dates: 'Jan 2022 – Present',
            bullets: ['Built compiler pipelines in TypeScript, Python, and Kubernetes serving 50,000 daily builds.'],
          },
        ],
        education: [
          {
            institution: 'Yale University',
            location: 'New Haven, CT',
            degree: 'PhD in Mathematics',
            dates: '1934',
          },
        ],
        skills: [
          { category: 'Languages', items: 'TypeScript, Python, SQL' },
          { category: 'Infrastructure', items: 'Kubernetes, Docker, PostgreSQL' },
        ],
      }),
      'utf8',
    );

    const atsTransform = runBin(['cv', 'ats', 'output/cv.json', '--workspace', ws], { cwd: unrelatedCwd, env });
    const transformedPayload = JSON.parse(atsTransform);
    assert.ok(Array.isArray(transformedPayload.skills));

    const titleCheck = runBin(['cv', 'verify', 'output/cv.json', '--titles', '--workspace', ws], {
      cwd: unrelatedCwd,
      env,
    });
    assert.match(titleCheck, /matched|Grace Hopper|summary|ok/i);

    const structCheck = runBin(['cv', 'verify', 'output/cv.json', '--structure', '--workspace', ws, '--json'], {
      cwd: unrelatedCwd,
      env,
    });
    assert.equal(JSON.parse(structCheck).ok, true);

    const texOut = join(ws, 'output', 'cv.tex');
    const latexRes = runBin(['cv', 'latex', 'output/cv.json', 'output/cv.tex', '--workspace', ws, '--json'], {
      cwd: unrelatedCwd,
      env,
    });
    assert.equal(JSON.parse(latexRes).ok, true);
    assert.ok(existsSync(texOut));
    assert.match(readFileSync(texOut, 'utf8'), /\\resumeSubheading/);

    // 6. jd-similarity & keyword-match
    writeFileSync(join(ws, 'jd1.txt'), 'Senior Systems Engineer TypeScript Python Kubernetes', 'utf8');
    writeFileSync(join(ws, 'jd2.txt'), 'Senior Systems Engineer TypeScript Kubernetes Docker', 'utf8');
    const simOut = runBin(['cv', 'similarity', 'jd1.txt', 'jd2.txt', '--workspace', ws, '--json'], {
      cwd: unrelatedCwd,
      env,
    });
    assert.equal(JSON.parse(simOut).ok, true);

    writeFileSync(
      join(ws, 'reports', '001-acme.md'),
      '# Acme\n\n## Keywords extracted\n- TypeScript\n- Python\n- Kubernetes\n',
      'utf8',
    );
    const kwOut = runBin(['cv', 'keywords', 'reports/001-acme.md', '--cv', 'cv.md', '--workspace', ws, '--json'], {
      cwd: unrelatedCwd,
      env,
    });
    assert.equal(JSON.parse(kwOut).ok, true);

    // 7. attach --dry-run
    writeFileSync(
      join(ws, 'data', 'applications.md'),
      [
        '| # | Date | Company | Role | Score | Status | PDF | Report |',
        '|---|---|---|---|---|---|---|---|',
        '| 1 | 2026-12-09 | Acme | Senior Systems Engineer | 4.5 | Evaluated | — | [001](../reports/001-acme.md) |',
      ].join('\n') + '\n',
      'utf8',
    );
    writeFileSync(join(ws, 'manual.pdf'), '%PDF-1.4\n%%EOF\n', 'utf8');
    const attachOut = runBin(['cv', 'attach', '1', 'manual.pdf', '--dry-run', '--workspace', ws, '--json'], {
      cwd: unrelatedCwd,
      env,
    });
    assert.equal(JSON.parse(attachOut).ok, true);

    // 8. cv text --dry-run and cover --dry-run
    const textDry = runBin(
      ['cv', 'text', '--dry-run', '--agent', 'codex', '--jd', 'Staff Systems Engineer', '--workspace', ws, '--json'],
      { cwd: unrelatedCwd, env },
    );
    const textDryParsed = JSON.parse(textDry);
    assert.equal(textDryParsed.ok, true);
    assert.equal(textDryParsed.mode, 'text');
    assert.match(textDryParsed.prompt, /Source-of-Truth/);

    const coverDry = runBin(
      ['cover', '--dry-run', '--agent', 'codex', '--jd', 'Staff Systems Engineer', '--workspace', ws, '--json'],
      { cwd: unrelatedCwd, env },
    );
    const coverDryParsed = JSON.parse(coverDry);
    assert.equal(coverDryParsed.ok, true);
    assert.equal(coverDryParsed.mode, 'cover');
    assert.match(coverDryParsed.prompt, /Source-of-Truth/);
  } finally {
    rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }
});
