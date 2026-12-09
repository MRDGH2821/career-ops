// tests/cli-interview-offers.test.mjs — Synthetic-workspace E2E tests for
// Issue #30: research (deep), interview (<prep|plan|practice|debrief|redflag|
// digest|ics|panelists|process-quality|provenance>), compare (ofertas), and
// offer-prep (including salary-gap and negotiation-roi).

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fail, pass, ROOT } from './helpers.mjs';

const BIN_PATH = join(ROOT, 'apps', 'cli', 'bin', 'career-ops.mjs');

function runBin(args, { cwd, env }) {
  return execFileSync(process.execPath, [BIN_PATH, ...args], {
    cwd,
    env,
    encoding: 'utf8',
    maxBuffer: 16 * 1024 * 1024,
  });
}

console.log('\nCLI interview, research, compare & offer-prep E2E (#30)');

const base = mkdtempSync(join(tmpdir(), 'co-e2e-io-'));
try {
  const ws = join(base, 'workspace');
  mkdirSync(join(ws, 'config'), { recursive: true });
  mkdirSync(join(ws, 'data'), { recursive: true });
  mkdirSync(join(ws, 'jds'), { recursive: true });
  mkdirSync(join(ws, 'reports'), { recursive: true });
  mkdirSync(join(ws, 'interview-prep', 'sessions'), { recursive: true });

  writeFileSync(
    join(ws, 'cv.md'),
    [
      '# Candidate',
      '- Cut CI pipeline runtime from 8 hours to 2 hours across 40 microservices.',
      '- Built automated regression suite.',
    ].join('\n'),
  );
  writeFileSync(
    join(ws, 'config', 'profile.yml'),
    [
      'language:',
      '  output: en',
      'location:',
      '  timezone: UTC',
      'compensation:',
      '  currency: USD',
      '  target_range: "130000-160000"',
    ].join('\n'),
  );
  writeFileSync(
    join(ws, 'data', 'applications.md'),
    [
      '| # | Date | Company | Role | Score | Status | PDF | Report | Notes |',
      '|---|---|---|---|---|---|---|---|---|',
      '| 1 | 2026-07-10 | Acme | Staff Engineer | 4.5 | Interview | — | — | — |',
    ].join('\n'),
  );
  writeFileSync(join(ws, 'portals.yml'), 'companies: []\n');

  const storyBankPath = join(ws, 'interview-prep', 'story-bank.md');
  const storyBankContent = [
    '# Story Bank',
    '',
    '### CI Pipeline Speedup',
    '**S:** Slow CI builds delayed releases.',
    '**T:** Cut build times without reducing coverage.',
    '**A (Action):** Cut CI pipeline runtime from 8 hours to 2 hours weekly ($50/hr engineer time).',
    '**R:** Faster daily merges.',
    '',
    '### Unverified Scaling Claim',
    '**S:** High traffic.',
    '**T:** Handle load.',
    '**A (Action):** Scaled cluster to 99999 requests per second.',
    '**R:** Zero downtime.',
    '**Provenance:** derived-unverified',
    '',
  ].join('\n');
  writeFileSync(storyBankPath, storyBankContent);

  writeFileSync(
    join(ws, 'interview-prep', 'sessions', 'acme-staff-engineer-screen-2026-07-14.md'),
    [
      '---',
      'company: Acme',
      'role: Staff Engineer',
      'round: screen',
      'date: 2026-07-14',
      'source: debrief',
      '---',
      '',
      '<!-- competency: system-design, ci-cd -->',
      '**Interviewer:** Walk me through your CI optimization.',
    ].join('\n'),
  );

  writeFileSync(
    join(ws, 'data', 'active-interviews.md'),
    [
      '| Company | Role | Round | Date/Time | Interviewer | Status | Notes |',
      '|---|---|---|---|---|---|---|',
      '| Acme | Staff Engineer | Screen | 2026-07-14 10:00 UTC | Alice | Done | Smooth call |',
      '| Beta | Staff Engineer | Screen | 2026-07-15 10:00 UTC | Bob | Done | [process-friction: rescheduled twice] |',
      '| Beta | Staff Engineer | Tech | 2026-07-16 10:00 UTC | Carol | Done | [process-friction: repeated prescreen questions] |',
    ].join('\n'),
  );

  writeFileSync(
    join(ws, 'jds', 'acme-staff.md'),
    [
      '# Staff Engineer — Acme',
      'Reports to the VP of Engineering in Platform.',
      'Scope: own CI/CD and developer productivity across 40 services.',
      'Deliverables: architecture RFCs and quarterly reliability targets.',
    ].join('\n'),
  );

  const icsPath = join(base, 'invite.ics');
  writeFileSync(
    icsPath,
    [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'BEGIN:VEVENT',
      'DTSTART:20260720T140000Z',
      'DTEND:20260720T150000Z',
      'SUMMARY:Acme Staff Engineer Technical Screen',
      'LOCATION:https://meet.example.com/acme-123',
      'ORGANIZER;CN=Alice Recruiter:mailto:alice@example.com',
      'ATTENDEE;CN=Bob Staff Engineer:mailto:bob@example.com',
      'END:VEVENT',
      'END:VCALENDAR',
    ].join('\r\n'),
  );

  const inviteTxtPath = join(base, 'invite.txt');
  writeFileSync(
    inviteTxtPath,
    [
      'Interview panel:',
      'Alice Smith - Technical Recruiter',
      'Bob Jones - Staff Software Engineer',
    ].join('\n'),
  );

  const planJsonPath = join(base, 'plan.json');
  writeFileSync(
    planJsonPath,
    JSON.stringify({
      company: 'Acme',
      role: 'Staff Engineer',
      interview: { start: '2026-07-20T14:00', minutes: 60 },
      blocks: [
        { start: '2026-07-19T09:00', minutes: 60, title: 'Review CI story', notes: 'Focus on metrics' },
      ],
    }),
  );

  const env = {
    ...process.env,
    CAREER_OPS_CONFIG_DIR: join(base, 'cfg'),
    CAREER_OPS_RUNTIME_DIR: ROOT,
  };
  delete env.CAREER_OPS_ROOT;
  delete env.CAREER_OPS_DATA_DIR;

  // 1. research clarity
  const clarityOut = JSON.parse(
    runBin(['research', 'clarity', 'jds/acme-staff.md', '--workspace', ws, '--json'], { cwd: base, env }),
  );
  assert.equal(clarityOut.ok, true);
  assert.equal(clarityOut.subcommand, 'clarity');
  assert.ok(clarityOut.result && clarityOut.result.counts && typeof clarityOut.result.counts.missing === 'number');
  pass('research clarity executes role-clarity.mjs against synthetic workspace');

  // 2. interview digest
  const digestOut = JSON.parse(
    runBin(['interview', 'digest', '--from', '2026-07-13', '--to', '2026-07-19', '--workspace', ws, '--json'], {
      cwd: base,
      env,
    }),
  );
  assert.equal(digestOut.ok, true);
  assert.equal(digestOut.subcommand, 'digest');
  assert.equal(digestOut.result.metadata.sessionsInRange, 1);
  pass('interview digest aggregates sessions in synthetic workspace');

  // 3. interview ics
  const icsOut = JSON.parse(
    runBin(['interview', 'ics', icsPath, '--tz', 'UTC', '--workspace', ws, '--json'], { cwd: base, env }),
  );
  assert.equal(icsOut.ok, true);
  assert.equal(icsOut.result.event.durationMinutes, 60);
  pass('interview ics parses .ics invite');

  // 4. interview panelists
  const panelistsOut = JSON.parse(
    runBin(['interview', 'panelists', inviteTxtPath, '--workspace', ws, '--json'], { cwd: base, env }),
  );
  assert.equal(panelistsOut.ok, true);
  assert.ok(Array.isArray(panelistsOut.result.panelists) && panelistsOut.result.panelists.length >= 2);
  pass('interview panelists classifies invite panelists');

  // 5. interview plan --ics
  const outIcs = join(ws, 'interview-prep', 'acme-plan.ics');
  const planIcsOut = JSON.parse(
    runBin(['interview', 'plan', '--ics', planJsonPath, '--out', outIcs, '--tz', 'UTC', '--workspace', ws, '--json'], {
      cwd: base,
      env,
    }),
  );
  assert.equal(planIcsOut.ok, true);
  assert.equal(planIcsOut.subcommand, 'plan-ics');
  assert.ok(existsSync(outIcs), 'plan-ics should write .ics file');
  pass('interview plan --ics generates calendar file via plan-ics.mjs');

  // 6. interview process-quality
  const pqOut = JSON.parse(
    runBin(['interview', 'process-quality', '--min-threshold', '2', '--workspace', ws, '--json'], { cwd: base, env }),
  );
  assert.equal(pqOut.ok, true);
  assert.ok(Array.isArray(pqOut.result.signals));
  pass('interview process-quality aggregates recruiting friction');

  // 7. interview provenance
  const provOut = JSON.parse(
    runBin(['interview', 'provenance', '--workspace', ws, '--json'], { cwd: base, env }),
  );
  assert.equal(provOut.ok, true);
  assert.ok(provOut.result && Array.isArray(provOut.result.derivedUnverified));
  pass('interview provenance checks story-bank.md against cv.md');

  // 8. interview prep --dry-run preserves story-bank.md and runs provenance check
  const prepOut = JSON.parse(
    runBin(['interview', 'prep', 'Acme', '--workspace', ws, '--agent', 'codex', '--dry-run', '--json'], {
      cwd: base,
      env,
    }),
  );
  assert.equal(prepOut.ok, true);
  assert.equal(prepOut.mode, 'interview-prep');
  assert.ok(prepOut.provenanceCheck, 'interview prep should include provenanceCheck');
  assert.equal(readFileSync(storyBankPath, 'utf8'), storyBankContent);
  pass('interview prep --dry-run runs provenance check and preserves user-owned story-bank.md');

  // 9. compare (ofertas) --dry-run
  const compareOut = JSON.parse(
    runBin(['compare', 'Acme vs Beta', '--workspace', ws, '--agent', 'codex', '--dry-run', '--json'], {
      cwd: base,
      env,
    }),
  );
  assert.equal(compareOut.ok, true);
  assert.equal(compareOut.mode, 'ofertas');
  pass('compare (ofertas) --dry-run builds workspace-anchored prompt');

  // 10. offer-prep salary-gap, negotiation-roi, and --dry-run non-legal-advice framing
  const sgOut = JSON.parse(
    runBin(['offer-prep', 'salary-gap', '--workspace', ws, '--json'], { cwd: base, env }),
  );
  assert.equal(sgOut.ok, true);
  assert.equal(sgOut.subcommand, 'salary-gap');

  const roiOut = JSON.parse(
    runBin(['offer-prep', 'negotiation-roi', '--workspace', ws, '--json'], { cwd: base, env }),
  );
  assert.equal(roiOut.ok, true);
  assert.equal(roiOut.subcommand, 'negotiation-roi');

  const offerPrepOut = JSON.parse(
    runBin(['offer-prep', 'Acme offer', '--workspace', ws, '--agent', 'codex', '--dry-run', '--json'], {
      cwd: base,
      env,
    }),
  );
  assert.equal(offerPrepOut.ok, true);
  assert.equal(offerPrepOut.nonLegalAdvice, true);
  assert.match(offerPrepOut.disclaimer, /not legal advice/i);
  pass('offer-prep preserves non-legal-advice framing and routes salary-gap + negotiation-roi');
} catch (err) {
  fail(`cli-interview-offers e2e failed: ${err?.message || err}`);
} finally {
  rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
}
