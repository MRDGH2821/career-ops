import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { runCli } from '../src/cli.mjs';

function makeTempWorkspace() {
  const root = mkdtempSync(join(tmpdir(), 'co-cv-test-'));
  mkdirSync(join(root, 'config'), { recursive: true });
  mkdirSync(join(root, 'data'), { recursive: true });
  mkdirSync(join(root, 'output'), { recursive: true });
  mkdirSync(join(root, 'reports'), { recursive: true });
  writeFileSync(join(root, 'cv.md'), '# Jane Doe\n\n## Experience\n\n### Acme Corp — Remote\nSenior Engineer | 2022 – Present\n- Built distributed pipelines.\n', 'utf8');
  writeFileSync(join(root, 'article-digest.md'), '# Articles\n', 'utf8');
  writeFileSync(join(root, 'config', 'profile.yml'), 'candidate:\n  name: Jane Doe\nlanguage:\n  output: en\n', 'utf8');
  writeFileSync(join(root, 'portals.yml'), 'portals: []\n', 'utf8');
  writeFileSync(join(root, 'data', 'applications.md'), '| # | Date | Company | Role | Score | Status | PDF | Report |\n|---|---|---|---|---|---|---|---|\n', 'utf8');
  return root;
}

function makeIo(extra = {}) {
  let out = '';
  let err = '';
  return {
    io: {
      stdout: { write: (s) => { out += s; } },
      stderr: { write: (s) => { err += s; } },
      ...extra,
    },
    getOut: () => out,
    getErr: () => err,
  };
}

describe('career-ops cv and cover', () => {
  it('prints help for cv and cover', async () => {
    const cvIo = makeIo();
    const cvCode = await runCli(['cv', '--help'], cvIo.io);
    assert.equal(cvCode, 0);
    assert.match(cvIo.getOut(), /career-ops cv <subcommand>/);
    assert.match(cvIo.getOut(), /pdf/);
    assert.match(cvIo.getOut(), /verify/);
    assert.match(cvIo.getOut(), /sync-check/);

    const coverIo = makeIo();
    const coverCode = await runCli(['cover', '--help'], coverIo.io);
    assert.equal(coverCode, 0);
    assert.match(coverIo.getOut(), /career-ops cover/);
    assert.match(coverIo.getOut(), /--payload/);
  });

  it('fails with actionable error when no workspace is configured', async () => {
    const emptyConfig = mkdtempSync(join(tmpdir(), 'co-cv-nocfg-'));
    const emptyCwd = mkdtempSync(join(tmpdir(), 'co-cv-nocwd-'));
    try {
      const { io, getErr } = makeIo({
        cwd: emptyCwd,
        env: { HOME: emptyConfig, XDG_CONFIG_HOME: emptyConfig, PATH: '' },
      });
      const code = await runCli(['cv', 'sync-check', '--json'], io);
      assert.equal(code, 1);
      const parsed = JSON.parse(getErr());
      assert.equal(parsed.ok, false);
      assert.match(parsed.error, /No active workspace configured/i);
    } finally {
      rmSync(emptyConfig, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
      rmSync(emptyCwd, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    }
  });

  it('rejects unknown cv subcommands with exit code 1', async () => {
    const ws = makeTempWorkspace();
    try {
      const { io, getErr } = makeIo({
        cwd: ws,
        env: { ...process.env, CAREER_OPS_DATA_DIR: ws },
      });
      const code = await runCli(['cv', 'bogus', '--json'], io);
      assert.equal(code, 1);
      const parsed = JSON.parse(getErr());
      assert.equal(parsed.ok, false);
      assert.match(parsed.error, /Unknown cv subcommand/i);
    } finally {
      rmSync(ws, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    }
  });

  it('routes cv pdf <html > <pdf> to generate-pdf.mjs with anchored workspace env and wraps --json receipt', async () => {
    const ws = makeTempWorkspace();
    const htmlPath = join(ws, 'output', 'cv.html');
    const pdfPath = join(ws, 'output', 'cv.pdf');
    writeFileSync(htmlPath, '<html><body>Jane Doe</body></html>', 'utf8');

    const calls = [];
    try {
      const { io, getOut } = makeIo({
        cwd: tmpdir(),
        env: { ...process.env, CAREER_OPS_DATA_DIR: ws },
        runCvScript: async (opts) => {
          calls.push(opts);
          return { status: 0, stdout: `Generated ${pdfPath}\n`, stderr: '' };
        },
      });

      const code = await runCli(
        ['cv', 'pdf', 'output/cv.html', 'output/cv.pdf', '--format=a4', '--allow-reorder', '--max-pages=1', '--json'],
        io,
      );
      assert.equal(code, 0);
      assert.equal(calls.length, 1);
      assert.equal(basename(calls[0].scriptPath), 'generate-pdf.mjs');
      assert.equal(calls[0].cwd, ws);
      assert.equal(calls[0].env.CAREER_OPS_DATA_DIR, ws);
      assert.equal(calls[0].env.CAREER_OPS_ROOT, ws);
      assert.equal(calls[0].env.CAREER_OPS_PROFILE, join(ws, 'config', 'profile.yml'));
      assert.ok(calls[0].args.includes('--format=a4'));
      assert.ok(calls[0].args.includes('--allow-reorder'));
      assert.ok(calls[0].args.includes('--max-pages=1'));

      const parsed = JSON.parse(getOut());
      assert.equal(parsed.ok, true);
      assert.equal(parsed.subcommand, 'pdf');
      assert.equal(parsed.workspace.path, ws);
    } finally {
      rmSync(ws, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    }
  });

  it('routes cv pdf --agent openai to openai-tailor.mjs', async () => {
    const ws = makeTempWorkspace();
    const jdPath = join(ws, 'jd.txt');
    const reportPath = join(ws, 'reports', '001-acme.md');
    writeFileSync(jdPath, 'Senior Engineer at Acme', 'utf8');
    writeFileSync(reportPath, '# Report 001', 'utf8');

    const calls = [];
    try {
      const { io } = makeIo({
        cwd: ws,
        env: { ...process.env, CAREER_OPS_DATA_DIR: ws },
        runCvScript: async (opts) => {
          calls.push(opts);
          return { status: 0, stdout: 'Tailored HTML written\n', stderr: '' };
        },
      });

      const code = await runCli(
        ['cv', 'pdf', '--agent', 'openai', '--jd', jdPath, '--report', reportPath],
        io,
      );
      assert.equal(code, 0);
      assert.equal(calls.length, 1);
      assert.equal(basename(calls[0].scriptPath), 'openai-tailor.mjs');
      assert.ok(calls[0].args.includes('--jd'));
      assert.ok(calls[0].args.includes('--report'));
    } finally {
      rmSync(ws, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    }
  });

  it('routes cv pdf --hm-audit to pdf/hm-audit skill mode', async () => {
    const ws = makeTempWorkspace();
    const cfgHome = mkdtempSync(join(tmpdir(), 'co-cv-cfg-'));
    const binDir = join(cfgHome, 'bin');
    mkdirSync(binDir, { recursive: true });
    writeFileSync(join(binDir, 'claude'), '#!/bin/sh\nexit 0\n', { mode: 0o755 });
    const skillCalls = [];
    try {
      const { io, getOut, getErr } = makeIo({
        cwd: ws,
        env: {
          ...process.env,
          PATH: `${binDir}:${process.env.PATH || ''}`,
          CAREER_OPS_DATA_DIR: ws,
          CAREER_OPS_CONFIG_DIR: cfgHome,
        },
        runSkillAgent: async (opts) => {
          skillCalls.push(opts);
          return { output: 'HM Audit complete' };
        },
      });

      const code = await runCli(
        ['cv', 'pdf', '--hm-audit', '--agent', 'claude', '--jd', 'Staff Engineer', '--json'],
        io,
      );
      assert.equal(code, 0, getErr());
      assert.equal(skillCalls.length, 1);
      assert.equal(skillCalls[0].mode, 'pdf/hm-audit');
      const parsed = JSON.parse(getOut());
      assert.equal(parsed.ok, true);
      assert.equal(parsed.mode, 'pdf/hm-audit');
    } finally {
      rmSync(ws, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
      rmSync(cfgHome, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    }
  });

  it('runs verify-ats.mjs after generate-pdf.mjs when cv pdf <html > <pdf> --ats is passed', async () => {
    const ws = makeTempWorkspace();
    writeFileSync(join(ws, 'output', 'cv.html'), '<html><body>Jane Doe</body></html>', 'utf8');
    const calls = [];
    try {
      const { io, getOut } = makeIo({
        cwd: ws,
        env: { ...process.env, CAREER_OPS_DATA_DIR: ws },
        runCvScript: async (opts) => {
          calls.push(opts);
          if (basename(opts.scriptPath) === 'verify-ats.mjs') {
            return { status: 0, stdout: JSON.stringify({ score: 92, grade: 'A', issues: [] }), stderr: '' };
          }
          return { status: 0, stdout: 'Generated PDF\n', stderr: '' };
        },
      });

      const code = await runCli(['cv', 'pdf', 'output/cv.html', 'output/cv.pdf', '--ats', '--json'], io);
      assert.equal(code, 0);
      assert.equal(calls.length, 2);
      assert.equal(basename(calls[0].scriptPath), 'generate-pdf.mjs');
      assert.equal(basename(calls[1].scriptPath), 'verify-ats.mjs');
      const parsed = JSON.parse(getOut());
      assert.equal(parsed.ok, true);
      assert.equal(parsed.ats.score, 92);
    } finally {
      rmSync(ws, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    }
  });

  it('routes cv ats to verify-ats.mjs for HTML and ats-payload.mjs for JSON', async () => {
    const ws = makeTempWorkspace();
    writeFileSync(join(ws, 'output', 'cv.html'), '<html><body>CV</body></html>', 'utf8');
    writeFileSync(join(ws, 'output', 'cv.json'), '{"name":"Jane"}', 'utf8');
    const calls = [];
    try {
      const { io, getOut } = makeIo({
        cwd: ws,
        env: { ...process.env, CAREER_OPS_DATA_DIR: ws },
        runCvScript: async (opts) => {
          calls.push(opts);
          if (basename(opts.scriptPath) === 'verify-ats.mjs') {
            return { status: 0, stdout: JSON.stringify({ score: 88, grade: 'B' }), stderr: '' };
          }
          return { status: 0, stdout: JSON.stringify({ name: 'Jane', skills: [] }), stderr: '' };
        },
      });

      const htmlCode = await runCli(['cv', 'ats', 'output/cv.html', '--min-score', '80', '--json'], io);
      assert.equal(htmlCode, 0);
      assert.equal(basename(calls[0].scriptPath), 'verify-ats.mjs');
      assert.ok(calls[0].args.includes('--json'));

      const jsonCode = await runCli(['cv', 'ats', 'output/cv.json', '--summary'], io);
      assert.equal(jsonCode, 0);
      assert.equal(basename(calls[1].scriptPath), 'ats-payload.mjs');
      assert.ok(calls[1].args.includes('--summary'));
      assert.match(getOut(), /"score": 88/);
    } finally {
      rmSync(ws, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    }
  });

  it('routes cv latex (.json and .tex) and cv latex-tex (--compile-only)', async () => {
    const ws = makeTempWorkspace();
    writeFileSync(join(ws, 'output', 'cv.json'), '{"name":"Jane"}', 'utf8');
    writeFileSync(join(ws, 'output', 'cv.tex'), '\\documentclass{article}', 'utf8');
    const calls = [];
    try {
      const { io } = makeIo({
        cwd: ws,
        env: { ...process.env, CAREER_OPS_DATA_DIR: ws },
        runCvScript: async (opts) => {
          calls.push(opts);
          return { status: 0, stdout: 'ok\n', stderr: '' };
        },
      });

      assert.equal(await runCli(['cv', 'latex', 'output/cv.json', 'output/cv.tex'], io), 0);
      assert.equal(basename(calls[0].scriptPath), 'build-cv-latex.mjs');

      assert.equal(await runCli(['cv', 'latex', 'output/cv.tex', 'output/cv.pdf'], io), 0);
      assert.equal(basename(calls[1].scriptPath), 'generate-latex.mjs');
      assert.ok(!calls[1].args.includes('--compile-only'));

      assert.equal(await runCli(['cv', 'latex-tex', 'output/cv.tex', 'output/cv.pdf'], io), 0);
      assert.equal(basename(calls[2].scriptPath), 'generate-latex.mjs');
      assert.ok(calls[2].args.includes('--compile-only'));
    } finally {
      rmSync(ws, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    }
  });

  it('routes cv verify to verify-all, verify-cv-facts, verify-ats, verify-cv-structure, and cv-title-check', async () => {
    const ws = makeTempWorkspace();
    writeFileSync(join(ws, 'output', 'cv.html'), '<html><body>CV</body></html>', 'utf8');
    writeFileSync(join(ws, 'output', 'cv.json'), '{"experience":[]}', 'utf8');
    const calls = [];
    try {
      const { io } = makeIo({
        cwd: ws,
        env: { ...process.env, CAREER_OPS_DATA_DIR: ws },
        runCvScript: async (opts) => {
          calls.push(opts);
          if (opts.args.includes('--json')) {
            return { status: 0, stdout: JSON.stringify({ ok: true }), stderr: '' };
          }
          return { status: 0, stdout: 'ok\n', stderr: '' };
        },
      });

      assert.equal(await runCli(['cv', 'verify', 'output/cv.html', '--links', '--json'], io), 0);
      assert.equal(basename(calls[0].scriptPath), 'verify-all.mjs');
      assert.ok(calls[0].args.includes('--links'));
      assert.ok(calls[0].args.includes('--json'));

      assert.equal(await runCli(['cv', 'verify', 'output/cv.html', '--facts', '--source', 'cv.md', '--source', 'article-digest.md'], io), 0);
      assert.equal(basename(calls[1].scriptPath), 'verify-cv-facts.mjs');
      assert.equal(calls[1].args.filter((a) => a === '--source').length, 2);

      assert.equal(await runCli(['cv', 'verify', 'output/cv.html', '--ats'], io), 0);
      assert.equal(basename(calls[2].scriptPath), 'verify-ats.mjs');

      assert.equal(await runCli(['cv', 'verify', 'output/cv.json', '--structure'], io), 0);
      assert.equal(basename(calls[3].scriptPath), 'verify-cv-structure.mjs');

      assert.equal(await runCli(['cv', 'verify', 'output/cv.json', '--titles', '--summary'], io), 0);
      assert.equal(basename(calls[4].scriptPath), 'cv-title-check.mjs');
    } finally {
      rmSync(ws, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    }
  });

  it('routes cv sync-check, keywords, similarity, img-to-pdf, and attach', async () => {
    const ws = makeTempWorkspace();
    writeFileSync(join(ws, 'reports', '001-acme.md'), '# Report', 'utf8');
    writeFileSync(join(ws, 'jd1.txt'), 'Python Kubernetes', 'utf8');
    writeFileSync(join(ws, 'jd2.txt'), 'Python Docker', 'utf8');
    writeFileSync(join(ws, 'shot.png'), 'png', 'utf8');
    writeFileSync(join(ws, 'manual.pdf'), '%PDF-1.4', 'utf8');
    const calls = [];
    try {
      const { io } = makeIo({
        cwd: ws,
        env: { ...process.env, CAREER_OPS_DATA_DIR: ws },
        runCvScript: async (opts) => {
          calls.push(opts);
          if (opts.args.includes('--json')) {
            return { status: 0, stdout: JSON.stringify({ coverage: 100 }), stderr: '' };
          }
          return { status: 0, stdout: 'ok\n', stderr: '' };
        },
      });

      assert.equal(await runCli(['cv', 'sync-check'], io), 0);
      assert.equal(basename(calls[0].scriptPath), 'cv-sync-check.mjs');

      assert.equal(await runCli(['cv', 'keywords', 'reports/001-acme.md', '--cv', 'cv.md', '--json'], io), 0);
      assert.equal(basename(calls[1].scriptPath), 'keyword-match.mjs');

      assert.equal(await runCli(['cv', 'similarity', 'jd1.txt', 'jd2.txt'], io), 0);
      assert.equal(basename(calls[2].scriptPath), 'jd-similarity.mjs');

      assert.equal(await runCli(['cv', 'img-to-pdf', 'shot.png', 'output/shot.pdf'], io), 0);
      assert.equal(basename(calls[3].scriptPath), 'img-to-pdf.mjs');

      assert.equal(await runCli(['cv', 'attach', '1', 'manual.pdf', '--kind=cv', '--dry-run'], io), 0);
      assert.equal(basename(calls[4].scriptPath), 'attach-pdf.mjs');
      assert.ok(calls[4].args.includes('--dry-run'));
    } finally {
      rmSync(ws, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    }
  });

  it('routes cover --payload to generate-cover-letter.mjs and cover with JD to cover skill mode', async () => {
    const ws = makeTempWorkspace();
    const cfgHome = mkdtempSync(join(tmpdir(), 'co-cover-cfg-'));
    const binDir = join(cfgHome, 'bin');
    mkdirSync(binDir, { recursive: true });
    writeFileSync(join(binDir, 'claude'), '#!/bin/sh\nexit 0\n', { mode: 0o755 });
    writeFileSync(join(ws, 'output', 'cover.json'), '{"company":"Acme"}', 'utf8');
    const scriptCalls = [];
    const skillCalls = [];
    try {
      const { io, getErr } = makeIo({
        cwd: ws,
        env: {
          ...process.env,
          PATH: `${binDir}:${process.env.PATH || ''}`,
          CAREER_OPS_DATA_DIR: ws,
          CAREER_OPS_CONFIG_DIR: cfgHome,
        },
        runCvScript: async (opts) => {
          scriptCalls.push(opts);
          return { status: 0, stdout: 'Generated cover PDF\n', stderr: '' };
        },
        runSkillAgent: async (opts) => {
          skillCalls.push(opts);
          return { output: 'Drafted cover letter' };
        },
      });

      assert.equal(await runCli(['cover', '--payload', 'output/cover.json', '--out', 'output/cover.pdf'], io), 0, getErr());
      assert.equal(scriptCalls.length, 1);
      assert.equal(basename(scriptCalls[0].scriptPath), 'generate-cover-letter.mjs');
      assert.ok(scriptCalls[0].args.includes('--payload'));

      assert.equal(await runCli(['cover', '--agent', 'claude', '--jd', 'Staff AI Engineer'], io), 0, getErr());
      assert.equal(skillCalls.length, 1);
      assert.equal(skillCalls[0].mode, 'cover');
    } finally {
      rmSync(ws, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
      rmSync(cfgHome, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    }
  });

  it('supports interactive prompts when required inputs are omitted in TTY mode', async () => {
    const ws = makeTempWorkspace();
    writeFileSync(join(ws, 'output', 'cv.html'), '<html><body>CV</body></html>', 'utf8');
    const calls = [];
    try {
      const { io } = makeIo({
        cwd: ws,
        env: { ...process.env, CAREER_OPS_DATA_DIR: ws },
        isTTY: true,
        prompt: async () => 'output/cv.html',
        runCvScript: async (opts) => {
          calls.push(opts);
          return { status: 0, stdout: 'Verified\n', stderr: '' };
        },
      });

      const code = await runCli(['cv', 'verify', '--facts'], io);
      assert.equal(code, 0);
      assert.equal(calls.length, 1);
      assert.equal(basename(calls[0].scriptPath), 'verify-cv-facts.mjs');
      assert.equal(calls[0].args[0], 'output/cv.html');
    } finally {
      rmSync(ws, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    }
  });

  it('keeps --ats as a boolean flag for cv and a value option for scan', async () => {
    const ws = makeTempWorkspace();
    writeFileSync(join(ws, 'output', 'cv.html'), '<html><body>CV</body></html>', 'utf8');
    const cvCalls = [];
    const scanCalls = [];
    try {
      const { io } = makeIo({
        cwd: ws,
        env: { ...process.env, CAREER_OPS_DATA_DIR: ws },
        runCvScript: async (opts) => {
          cvCalls.push(opts);
          if (basename(opts.scriptPath) === 'verify-ats.mjs') {
            return { status: 0, stdout: JSON.stringify({ score: 90 }), stderr: '' };
          }
          return { status: 0, stdout: 'Generated\n', stderr: '' };
        },
        runScan: async (opts) => {
          scanCalls.push(opts);
          return { status: 0, stdout: '{"ok":true}\n', stderr: '' };
        },
      });

      assert.equal(await runCli(['cv', 'pdf', '--ats', 'output/cv.html', 'output/cv.pdf'], io), 0);
      assert.equal(cvCalls.length, 2);
      assert.equal(cvCalls[0].args[0], 'output/cv.html');

      assert.equal(await runCli(['scan', 'full', '--ats', 'greenhouse'], io), 0);
      assert.equal(scanCalls.length, 1);
      assert.deepEqual(scanCalls[0].args, ['--ats', 'greenhouse']);
    } finally {
      rmSync(ws, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    }
  });
});
