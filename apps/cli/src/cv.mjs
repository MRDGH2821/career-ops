import { existsSync, readFileSync } from 'node:fs';
import { isAbsolute, join, resolve } from 'node:path';
import {
  buildWorkspaceChildEnv,
  emitScriptError,
  emitScriptJsonFailure,
  resolveRuntimeRoot,
  runRuntimeScript,
} from './runtime-script.mjs';
import { executeSkillMode } from './skill.mjs';
import { resolveActiveWorkspace } from './workspace.mjs';

const CV_SUBCOMMANDS = [
  'pdf',
  'ats',
  'text',
  'latex',
  'latex-tex',
  'verify',
  'sync-check',
  'keywords',
  'similarity',
  'img-to-pdf',
  'attach',
];

const CV_SUBCOMMAND_SET = new Set(CV_SUBCOMMANDS);

function parseJsonValue(text) {
  const trimmed = String(text || '').trim();
  if (!trimmed) return null;
  try {
    return JSON.parse(trimmed);
  } catch {
    return null;
  }
}

function resolveFileArg(arg, workspacePath, cwd) {
  if (!arg || arg === '-' || isAbsolute(arg)) return arg;
  if (existsSync(resolve(workspacePath, arg))) return arg;
  const fromCwd = resolve(cwd, arg);
  if (existsSync(fromCwd)) return fromCwd;
  return arg;
}

function buildInputText(extraArgs, flags, workspacePath, cwd) {
  const parts = [...extraArgs];
  if (flags.url) parts.push(`URL: ${flags.url}`);
  if (flags.report) parts.push(`Report: ${resolveFileArg(flags.report, workspacePath, cwd)}`);
  if (flags.jd) parts.push(flags.jd);
  if (flags.jdFile) {
    const resolvedJdFile = resolve(cwd, flags.jdFile);
    if (existsSync(resolvedJdFile)) {
      parts.push(readFileSync(resolvedJdFile, 'utf8'));
    } else {
      parts.push(`JD file: ${flags.jdFile}`);
    }
  }
  return parts.join('\n').trim();
}

function resolveScript(runtimeRoot, scriptName, stderr, json) {
  const scriptPath = join(runtimeRoot, scriptName);
  if (!existsSync(scriptPath)) {
    emitScriptError(stderr, `CV/document script not found: ${scriptPath}`, json);
    return null;
  }
  return scriptPath;
}

function resolveActiveOrError(cwd, env, flags, stderr) {
  let active;
  try {
    active = resolveActiveWorkspace(cwd, env, flags.workspace);
  } catch (err) {
    emitScriptError(stderr, err.message, flags.json);
    return null;
  }

  if (!active.workspace.exists) {
    emitScriptError(
      stderr,
      'No active workspace configured. Run "career-ops init <path>" or pass "--workspace <path>".',
      flags.json,
    );
    return null;
  }

  return active;
}

function formatWorkspaceMeta(active) {
  return {
    workspace: {
      path: active.workspace.path,
      source: active.workspace.source,
    },
    resolved: {
      cv: active.resolved.cv,
      profile: active.resolved.profile,
      tracker: active.resolved.tracker,
      dataRoot: active.resolved.dataRoot,
      reportsDir: active.resolved.reportsDir,
    },
  };
}

function emitScriptOutcome({
  subcommand,
  scriptName,
  result,
  nativeJson,
  flags,
  active,
  stdout,
  stderr,
  extraPayload = {},
}) {
  const exitCode = typeof result.status === 'number' ? result.status : 1;
  const stdoutText = String(result.stdout || '');
  const stderrText = String(result.stderr || '');

  if (!flags.json) {
    if (stdoutText) stdout.write(stdoutText);
    if (stderrText) stderr.write(stderrText);
    return exitCode;
  }

  const meta = formatWorkspaceMeta(active);

  if (nativeJson) {
    const parsed = parseJsonValue(stdoutText);
    if (exitCode === 0 && parsed !== null) {
      stdout.write(`${JSON.stringify({
        ok: true,
        subcommand,
        script: scriptName,
        exitCode: 0,
        ...meta,
        data: parsed,
        ...extraPayload,
      }, null, 2)}\n`);
      return 0;
    }

    if (exitCode === 0) {
      stdout.write(`${JSON.stringify({
        ok: true,
        subcommand,
        script: scriptName,
        exitCode: 0,
        ...meta,
        stdout: stdoutText.trim(),
        stderr: stderrText.trim(),
        ...extraPayload,
      }, null, 2)}\n`);
      return 0;
    }

    return emitScriptJsonFailure(stderr, {
      subcommand,
      script: scriptName,
      exitCode,
      ...meta,
      error: stderrText.trim() || `${scriptName} exited with code ${exitCode}`,
      data: parsed,
      stdout: parsed === null ? stdoutText.trim() : undefined,
      stderr: stderrText.trim(),
    });
  }

  if (exitCode === 0) {
    stdout.write(`${JSON.stringify({
      ok: true,
      subcommand,
      script: scriptName,
      exitCode: 0,
      ...meta,
      stdout: stdoutText.trim(),
      stderr: stderrText.trim(),
      ...extraPayload,
    }, null, 2)}\n`);
    return 0;
  }

  return emitScriptJsonFailure(stderr, {
    subcommand,
    script: scriptName,
    exitCode,
    ...meta,
    error: stderrText.trim() || `${scriptName} exited with code ${exitCode}`,
    stdout: stdoutText.trim(),
    stderr: stderrText.trim(),
  });
}

async function runAnchoredScript({
  subcommand,
  scriptName,
  args,
  nativeJson = false,
  runtimeRoot,
  active,
  flags,
  ctx,
}) {
  const { env, stdout, stderr } = ctx;
  const scriptPath = resolveScript(runtimeRoot, scriptName, stderr, flags.json);
  if (!scriptPath) return null;

  const childEnv = buildWorkspaceChildEnv(env, active);
  const childArgs = [...args];
  if (flags.json && nativeJson && !childArgs.includes('--json')) {
    childArgs.push('--json');
  }

  const runner = ctx.runCvScript ?? runRuntimeScript;
  const result = await runner({
    subcommand,
    scriptPath,
    args: childArgs,
    cwd: active.workspace.path,
    env: childEnv,
  });

  return {
    result,
    exitCode: typeof result.status === 'number' ? result.status : 1,
    stdoutText: String(result.stdout || ''),
    stderrText: String(result.stderr || ''),
    scriptName,
  };
}

/**
 * Format help text for `career-ops cv --help`.
 *
 * @returns {string}
 */
export function formatCvHelp() {
  return [
    'Usage:',
    '  career-ops cv <subcommand> [args...] [options]',
    '',
    'Subcommands:',
    '  pdf [<in.html> <out.pdf> | --batch <manifest.json>]  Render CV HTML to PDF or tailor via agent',
    '  ats [<cv.html|cv.json>]                              Run ATS verification or payload transform',
    '  text [input...]                                      Generate a tailored plain/markdown CV',
    '  latex [<cv.json|cv.tex> [out]]                       Build or compile a LaTeX CV',
    '  latex-tex [<cv.tex> [out.pdf]]                       Compile a user-owned .tex CV (--compile-only)',
    '  verify <file> [--facts|--ats|--structure|--titles]   Run pre-send verification gates',
    '  sync-check                                           Verify cv.md, profile.yml, and prompt sync',
    '  keywords <report|--url <u|--jd-text <f>>             Check ATS keyword coverage against CV',
    '  similarity <new-jd> <prev-jd-or-cv>                  Compare JD/CV similarity for CV reuse',
    '  img-to-pdf <image> [output.pdf]                      Convert an image/screenshot to a 1-page PDF',
    '  attach <tracker#> <file.pdf> | --missing             Attach an external PDF to a tracker row',
    '',
    'Options:',
    '  -w, --workspace <path>       Use a specific workspace for this run only',
    '  -a, --agent <id>             Agent runtime (e.g. claude, codex, openai)',
    '      --hm-audit               Run hiring-manager CV audit mode (with cv pdf)',
    '      --ats                    Run ATS verification (with cv pdf or cv verify)',
    '      --facts                  Run fact-check gate (with cv verify)',
    '      --structure              Run structure check (with cv verify)',
    '      --titles                 Run job-title consistency check (with cv verify)',
    '      --links                  Check http(s) URLs (with cv verify)',
    '      --source <path>          Extra fact-gate source file (repeatable)',
    '      --format <letter|a4>     Page format for PDF rendering',
    '      --country <XX>           Country code for page format inference',
    '      --report <path|num>      Report file or number for PDF/tailoring',
    '      --template <name>        Template name or path',
    '      --dry-run                Preview without writing or invoking agent',
    '      --json                   Output structured JSON',
    '  -h, --help                   Show this help message',
  ].join('\n');
}

/**
 * Format help text for `career-ops cover --help`.
 *
 * @returns {string}
 */
export function formatCoverHelp() {
  return [
    'Usage:',
    '  career-ops cover [input...] [options]',
    '  career-ops cover --payload <payload.json> [--out <output.pdf>] [options]',
    '',
    'Options:',
    '  -w, --workspace <path>       Use a specific workspace for this run only',
    '  -a, --agent <id>             Coding agent to draft the cover letter',
    '      --payload <file.json>    Render a structured cover letter JSON payload to PDF',
    '      --out <file.pdf>         Output PDF path (with --payload)',
    '      --format <letter|a4>     Page format for PDF rendering',
    '      --country <XX>           Country code for page format inference',
    '      --report <path|num>      Evaluation report path or number',
    '      --url <url>              Job posting URL',
    '      --jd <text>              Job description text',
    '      --jd-file <path>         File containing job description text',
    '      --dry-run                Preview execution plan without launching agent',
    '      --json                   Output structured JSON',
    '  -h, --help                   Show this help message',
  ].join('\n');
}

/**
 * Execute `career-ops cv <subcommand> [args...] [options]`.
 *
 * @param {string[]} positionals
 * @param {Record<string, any>} flags
 * @param {Record<string, any>} ctx
 * @returns {Promise<number>}
 */
export async function handleCv(positionals, flags, ctx) {
  const { cwd, env, stdout, stderr, promptFn } = ctx;
  const subcommand = positionals[1] ?? null;

  if (!subcommand) {
    if (flags.json) {
      return emitScriptError(
        stderr,
        `Missing cv subcommand. Expected one of: ${CV_SUBCOMMANDS.join(', ')}.`,
        true,
      );
    }
    stdout.write(`${formatCvHelp()}\n`);
    return 0;
  }

  if (!CV_SUBCOMMAND_SET.has(subcommand)) {
    return emitScriptError(
      stderr,
      `Unknown cv subcommand: "${subcommand}". Expected one of: ${CV_SUBCOMMANDS.join(', ')}.`,
      flags.json,
    );
  }

  let runtimeRoot;
  try {
    runtimeRoot = resolveRuntimeRoot(env, 'generate-pdf.mjs');
  } catch (err) {
    return emitScriptError(stderr, err.message, flags.json);
  }

  const active = resolveActiveOrError(cwd, env, flags, stderr);
  if (!active) return 1;

  const extraPositionals = positionals.slice(2);
  const cvArgs = [...(ctx.cvArgs ?? [])];

  if (subcommand === 'sync-check') {
    const run = await runAnchoredScript({
      subcommand,
      scriptName: 'cv-sync-check.mjs',
      args: [...extraPositionals, ...cvArgs],
      nativeJson: false,
      runtimeRoot,
      active,
      flags,
      ctx,
    });
    if (!run) return 1;
    return emitScriptOutcome({
      subcommand,
      scriptName: run.scriptName,
      result: run.result,
      nativeJson: false,
      flags,
      active,
      stdout,
      stderr,
    });
  }

  if (subcommand === 'pdf') {
    if (flags.agent === 'openai') {
      const tailorArgs = [...extraPositionals, ...cvArgs];
      if (flags.jd && !tailorArgs.includes('--jd')) {
        tailorArgs.push('--jd', resolveFileArg(flags.jd, active.workspace.path, cwd));
      }
      if (flags.report && !tailorArgs.includes('--report')) {
        tailorArgs.push('--report', resolveFileArg(flags.report, active.workspace.path, cwd));
      }
      if (flags.url && !tailorArgs.includes('--url')) {
        tailorArgs.push('--url', flags.url);
      }
      const run = await runAnchoredScript({
        subcommand,
        scriptName: 'openai-tailor.mjs',
        args: tailorArgs,
        nativeJson: false,
        runtimeRoot,
        active,
        flags,
        ctx,
      });
      if (!run) return 1;
      return emitScriptOutcome({
        subcommand,
        scriptName: run.scriptName,
        result: run.result,
        nativeJson: false,
        flags,
        active,
        stdout,
        stderr,
      });
    }

    if (flags.hmAudit) {
      const inputText = buildInputText(extraPositionals, flags, active.workspace.path, cwd);
      return executeSkillMode('pdf/hm-audit', inputText, flags, ctx);
    }

    let htmlTarget = extraPositionals[0] ?? null;
    const hasBatch = cvArgs.some((a) => a === '--batch' || a.startsWith('--batch='));

    if (!htmlTarget && !hasBatch && !flags.url && !flags.jd && !flags.jdFile && !flags.report && !flags.dryRun) {
      if (promptFn) {
        const answer = (await promptFn('CV HTML path (or job URL/description): ')).trim();
        if (!answer) {
          return emitScriptError(stderr, 'Missing CV HTML path or job input.', flags.json);
        }
        if (/\.html?$/i.test(answer)) {
          htmlTarget = answer;
          extraPositionals.unshift(answer);
        } else if (/^https?:\/\//i.test(answer)) {
          flags = { ...flags, url: answer };
        } else {
          flags = { ...flags, jd: answer };
        }
      } else {
        return emitScriptError(
          stderr,
          'Missing CV input. Pass "<input.html> <output.pdf>", "--batch <manifest.json>", or "--url/--jd/--report".',
          flags.json,
        );
      }
    }

    if (htmlTarget && /\.html?$/i.test(htmlTarget) || hasBatch) {
      const resolvedPositionals = extraPositionals.map((arg, idx) => (
        idx <= 1 ? resolveFileArg(arg, active.workspace.path, cwd) : arg
      ));
      const pdfArgs = [
        ...resolvedPositionals,
        ...cvArgs.filter((a) => a !== '--ats'),
      ];
      const run = await runAnchoredScript({
        subcommand,
        scriptName: 'generate-pdf.mjs',
        args: pdfArgs,
        nativeJson: false,
        runtimeRoot,
        active,
        flags,
        ctx,
      });
      if (!run) return 1;

      let atsPayload = null;
      if (run.exitCode === 0 && flags.ats && htmlTarget) {
        const atsRun = await runAnchoredScript({
          subcommand: 'ats',
          scriptName: 'verify-ats.mjs',
          args: [resolveFileArg(htmlTarget, active.workspace.path, cwd)],
          nativeJson: true,
          runtimeRoot,
          active,
          flags,
          ctx,
        });
        if (!atsRun) return 1;
        if (atsRun.exitCode !== 0 && !flags.json) {
          stdout.write(run.stdoutText);
          stderr.write(run.stderrText);
          stdout.write(atsRun.stdoutText);
          stderr.write(atsRun.stderrText);
          return atsRun.exitCode;
        }
        atsPayload = parseJsonValue(atsRun.stdoutText);
        if (atsRun.exitCode !== 0 && flags.json) {
          return emitScriptJsonFailure(stderr, {
            subcommand,
            script: 'verify-ats.mjs',
            exitCode: atsRun.exitCode,
            ...formatWorkspaceMeta(active),
            error: atsRun.stderrText.trim() || `verify-ats.mjs exited with code ${atsRun.exitCode}`,
            ats: atsPayload,
          });
        }
      }

      return emitScriptOutcome({
        subcommand,
        scriptName: run.scriptName,
        result: run.result,
        nativeJson: false,
        flags,
        active,
        stdout,
        stderr,
        extraPayload: atsPayload ? { ats: atsPayload } : {},
      });
    }

    const baseInput = buildInputText(extraPositionals, flags, active.workspace.path, cwd);
    const inputText = flags.ats
      ? [baseInput, 'Option: --ats (produce ATS-parseable copy per Step 21a)'].filter(Boolean).join('\n')
      : baseInput;
    return executeSkillMode('pdf', inputText, flags, ctx);
  }

  if (subcommand === 'ats') {
    let target = extraPositionals[0] ?? null;
    if (!target && !flags.url && !flags.jd && !flags.jdFile && !flags.dryRun && !cvArgs.includes('--self-test')) {
      if (promptFn) {
        const answer = (await promptFn('CV HTML or JSON payload path: ')).trim();
        if (!answer) {
          return emitScriptError(stderr, 'Missing CV HTML or JSON path.', flags.json);
        }
        target = answer;
        extraPositionals.unshift(answer);
      } else {
        return emitScriptError(
          stderr,
          'Missing CV input. Pass "<cv.html>" or "<cv.json>" (or "--url/--jd" for agent mode).',
          flags.json,
        );
      }
    }

    if (target && (target === '-' || /\.json$/i.test(target))) {
      const resolvedArgs = [
        resolveFileArg(target, active.workspace.path, cwd),
        ...extraPositionals.slice(1),
        ...cvArgs,
      ];
      const run = await runAnchoredScript({
        subcommand,
        scriptName: 'ats-payload.mjs',
        args: resolvedArgs,
        nativeJson: false,
        runtimeRoot,
        active,
        flags,
        ctx,
      });
      if (!run) return 1;
      return emitScriptOutcome({
        subcommand,
        scriptName: run.scriptName,
        result: run.result,
        nativeJson: false,
        flags,
        active,
        stdout,
        stderr,
      });
    }

    if (target || cvArgs.includes('--self-test')) {
      const resolvedArgs = [
        ...(target ? [resolveFileArg(target, active.workspace.path, cwd)] : []),
        ...extraPositionals.slice(1),
        ...cvArgs,
      ];
      const run = await runAnchoredScript({
        subcommand,
        scriptName: 'verify-ats.mjs',
        args: resolvedArgs,
        nativeJson: true,
        runtimeRoot,
        active,
        flags,
        ctx,
      });
      if (!run) return 1;
      return emitScriptOutcome({
        subcommand,
        scriptName: run.scriptName,
        result: run.result,
        nativeJson: true,
        flags,
        active,
        stdout,
        stderr,
      });
    }

    const inputText = buildInputText(extraPositionals, flags, active.workspace.path, cwd);
    return executeSkillMode('ats', inputText, flags, ctx);
  }

  if (subcommand === 'text') {
    let inputText = buildInputText(extraPositionals, flags, active.workspace.path, cwd);
    if (!inputText && !flags.dryRun) {
      if (promptFn) {
        inputText = (await promptFn('Job URL, description, or report path: ')).trim();
      }
      if (!inputText) {
        return emitScriptError(stderr, 'Missing job input. Pass a URL, "--jd", "--jd-file", or "--report".', flags.json);
      }
    }
    return executeSkillMode('text', inputText, flags, ctx);
  }

  if (subcommand === 'latex') {
    let target = extraPositionals[0] ?? null;
    if (!target && !flags.url && !flags.jd && !flags.jdFile && !flags.report && !flags.dryRun) {
      if (promptFn) {
        const answer = (await promptFn('CV JSON/TeX path (or job URL/description): ')).trim();
        if (!answer) {
          return emitScriptError(stderr, 'Missing LaTeX input.', flags.json);
        }
        if (/\.(json|tex)$/i.test(answer)) {
          target = answer;
          extraPositionals.unshift(answer);
        } else {
          flags = { ...flags, jd: answer };
        }
      } else {
        return emitScriptError(
          stderr,
          'Missing LaTeX input. Pass "<cv.json>", "<cv.tex>", or "--url/--jd/--report".',
          flags.json,
        );
      }
    }

    if (target && /\.json$/i.test(target)) {
      const resolvedArgs = [
        resolveFileArg(target, active.workspace.path, cwd),
        ...extraPositionals.slice(1).map((a) => resolveFileArg(a, active.workspace.path, cwd)),
        ...cvArgs,
      ];
      const run = await runAnchoredScript({
        subcommand,
        scriptName: 'build-cv-latex.mjs',
        args: resolvedArgs,
        nativeJson: false,
        runtimeRoot,
        active,
        flags,
        ctx,
      });
      if (!run) return 1;
      return emitScriptOutcome({
        subcommand,
        scriptName: run.scriptName,
        result: run.result,
        nativeJson: false,
        flags,
        active,
        stdout,
        stderr,
      });
    }

    if (target && /\.tex$/i.test(target)) {
      const resolvedArgs = [
        resolveFileArg(target, active.workspace.path, cwd),
        ...extraPositionals.slice(1).map((a) => resolveFileArg(a, active.workspace.path, cwd)),
        ...cvArgs,
      ];
      const run = await runAnchoredScript({
        subcommand,
        scriptName: 'generate-latex.mjs',
        args: resolvedArgs,
        nativeJson: false,
        runtimeRoot,
        active,
        flags,
        ctx,
      });
      if (!run) return 1;
      return emitScriptOutcome({
        subcommand,
        scriptName: run.scriptName,
        result: run.result,
        nativeJson: false,
        flags,
        active,
        stdout,
        stderr,
      });
    }

    const inputText = buildInputText(extraPositionals, flags, active.workspace.path, cwd);
    return executeSkillMode('latex', inputText, flags, ctx);
  }

  if (subcommand === 'latex-tex') {
    let target = extraPositionals[0] ?? null;
    if (!target && !flags.url && !flags.jd && !flags.jdFile && !flags.report && !flags.dryRun) {
      if (promptFn) {
        const answer = (await promptFn('User .tex CV path: ')).trim();
        if (!answer) {
          return emitScriptError(stderr, 'Missing .tex file path.', flags.json);
        }
        if (/\.tex$/i.test(answer)) {
          target = answer;
          extraPositionals.unshift(answer);
        } else {
          flags = { ...flags, jd: answer };
        }
      } else {
        return emitScriptError(
          stderr,
          'Missing .tex input. Pass "<cv.tex> [output.pdf]" or "--url/--jd/--report".',
          flags.json,
        );
      }
    }

    if (target && /\.tex$/i.test(target)) {
      const resolvedArgs = [
        resolveFileArg(target, active.workspace.path, cwd),
        ...extraPositionals.slice(1).map((a) => resolveFileArg(a, active.workspace.path, cwd)),
        ...cvArgs,
      ];
      if (!resolvedArgs.includes('--compile-only')) {
        resolvedArgs.push('--compile-only');
      }
      const run = await runAnchoredScript({
        subcommand,
        scriptName: 'generate-latex.mjs',
        args: resolvedArgs,
        nativeJson: false,
        runtimeRoot,
        active,
        flags,
        ctx,
      });
      if (!run) return 1;
      return emitScriptOutcome({
        subcommand,
        scriptName: run.scriptName,
        result: run.result,
        nativeJson: false,
        flags,
        active,
        stdout,
        stderr,
      });
    }

    const inputText = buildInputText(extraPositionals, flags, active.workspace.path, cwd);
    return executeSkillMode('latex-tex', inputText, flags, ctx);
  }

  if (subcommand === 'verify') {
    let scriptName = 'verify-all.mjs';
    let nativeJson = true;
    let stripFlags = new Set();

    if (flags.facts) {
      scriptName = 'verify-cv-facts.mjs';
      nativeJson = true;
      stripFlags = new Set(['--facts']);
    } else if (flags.ats) {
      scriptName = 'verify-ats.mjs';
      nativeJson = true;
      stripFlags = new Set(['--ats']);
    } else if (flags.structure) {
      scriptName = 'verify-cv-structure.mjs';
      nativeJson = false;
      stripFlags = new Set(['--structure']);
    } else if (flags.titles) {
      scriptName = 'cv-title-check.mjs';
      nativeJson = false;
      stripFlags = new Set(['--titles']);
    } else {
      stripFlags = new Set(['--all']);
    }

    let target = extraPositionals[0] ?? null;
    if (!target && !cvArgs.includes('--self-test')) {
      if (promptFn) {
        const answer = (await promptFn('CV file path to verify: ')).trim();
        if (!answer) {
          return emitScriptError(stderr, 'Missing CV file path to verify.', flags.json);
        }
        target = answer;
        extraPositionals.unshift(answer);
      } else {
        return emitScriptError(
          stderr,
          'Missing target file. Usage: career-ops cv verify <file> [--facts|--ats|--structure|--titles]',
          flags.json,
        );
      }
    }

    const resolvedArgs = [
      ...(target ? [resolveFileArg(target, active.workspace.path, cwd)] : []),
      ...extraPositionals.slice(1),
      ...cvArgs.filter((a) => !stripFlags.has(a)),
    ];

    const run = await runAnchoredScript({
      subcommand,
      scriptName,
      args: resolvedArgs,
      nativeJson,
      runtimeRoot,
      active,
      flags,
      ctx,
    });
    if (!run) return 1;
    return emitScriptOutcome({
      subcommand,
      scriptName: run.scriptName,
      result: run.result,
      nativeJson,
      flags,
      active,
      stdout,
      stderr,
    });
  }

  if (subcommand === 'keywords') {
    const hasSource = Boolean(
      extraPositionals[0] ||
      flags.url ||
      flags.jdText ||
      cvArgs.includes('--self-test'),
    );
    if (!hasSource) {
      if (promptFn) {
        const answer = (await promptFn('Report file path (or job URL): ')).trim();
        if (!answer) {
          return emitScriptError(stderr, 'Missing report file or URL for keyword check.', flags.json);
        }
        if (/^https?:\/\//i.test(answer)) {
          cvArgs.push('--url', answer);
        } else {
          extraPositionals.unshift(answer);
        }
      } else {
        return emitScriptError(
          stderr,
          'Missing JD source. Usage: career-ops cv keywords <report-file> | --url <url> | --jd-text <file>',
          flags.json,
        );
      }
    }

    const resolvedArgs = [
      ...extraPositionals.map((a) => resolveFileArg(a, active.workspace.path, cwd)),
      ...cvArgs,
    ];
    const run = await runAnchoredScript({
      subcommand,
      scriptName: 'keyword-match.mjs',
      args: resolvedArgs,
      nativeJson: true,
      runtimeRoot,
      active,
      flags,
      ctx,
    });
    if (!run) return 1;
    return emitScriptOutcome({
      subcommand,
      scriptName: run.scriptName,
      result: run.result,
      nativeJson: true,
      flags,
      active,
      stdout,
      stderr,
    });
  }

  if (subcommand === 'similarity') {
    if (extraPositionals.length < 2 && !cvArgs.includes('--self-test')) {
      if (promptFn) {
        const left = extraPositionals[0] ?? (await promptFn('New JD file path: ')).trim();
        const right = extraPositionals[1] ?? (await promptFn('Previous JD or CV file path: ')).trim();
        if (!left || !right) {
          return emitScriptError(stderr, 'Two file paths are required for similarity comparison.', flags.json);
        }
        extraPositionals.splice(0, extraPositionals.length, left, right);
      } else {
        return emitScriptError(
          stderr,
          'Missing files. Usage: career-ops cv similarity <new-jd.txt> <previous-jd-or-cv.txt>',
          flags.json,
        );
      }
    }

    const resolvedArgs = [
      ...extraPositionals.map((a) => resolveFileArg(a, active.workspace.path, cwd)),
      ...cvArgs,
    ];
    const run = await runAnchoredScript({
      subcommand,
      scriptName: 'jd-similarity.mjs',
      args: resolvedArgs,
      nativeJson: false,
      runtimeRoot,
      active,
      flags,
      ctx,
    });
    if (!run) return 1;
    return emitScriptOutcome({
      subcommand,
      scriptName: run.scriptName,
      result: run.result,
      nativeJson: false,
      flags,
      active,
      stdout,
      stderr,
    });
  }

  if (subcommand === 'img-to-pdf') {
    if (!extraPositionals[0] && !cvArgs.includes('--self-test')) {
      if (promptFn) {
        const img = (await promptFn('Image file path: ')).trim();
        if (!img) {
          return emitScriptError(stderr, 'Missing image file path.', flags.json);
        }
        extraPositionals.unshift(img);
      } else {
        return emitScriptError(
          stderr,
          'Missing image path. Usage: career-ops cv img-to-pdf <image> [output.pdf]',
          flags.json,
        );
      }
    }

    const resolvedArgs = [
      ...extraPositionals.map((a) => resolveFileArg(a, active.workspace.path, cwd)),
      ...cvArgs,
    ];
    const run = await runAnchoredScript({
      subcommand,
      scriptName: 'img-to-pdf.mjs',
      args: resolvedArgs,
      nativeJson: false,
      runtimeRoot,
      active,
      flags,
      ctx,
    });
    if (!run) return 1;
    return emitScriptOutcome({
      subcommand,
      scriptName: run.scriptName,
      result: run.result,
      nativeJson: false,
      flags,
      active,
      stdout,
      stderr,
    });
  }

  if (subcommand === 'attach') {
    const hasMissingFlag = cvArgs.includes('--missing');
    if (!hasMissingFlag && extraPositionals.length < 2) {
      if (promptFn) {
        const rowNum = extraPositionals[0] ?? (await promptFn('Tracker number (#): ')).trim();
        const pdfFile = extraPositionals[1] ?? (await promptFn('PDF file path: ')).trim();
        if (!rowNum || !pdfFile) {
          return emitScriptError(stderr, 'Tracker number and PDF file path are required.', flags.json);
        }
        extraPositionals.splice(0, extraPositionals.length, rowNum, pdfFile);
      } else {
        return emitScriptError(
          stderr,
          'Missing arguments. Usage: career-ops cv attach <tracker#> <file.pdf> | --missing',
          flags.json,
        );
      }
    }

    const resolvedArgs = [
      ...extraPositionals.map((a, idx) => (idx === 1 ? resolveFileArg(a, active.workspace.path, cwd) : a)),
      ...cvArgs,
    ];
    const run = await runAnchoredScript({
      subcommand,
      scriptName: 'attach-pdf.mjs',
      args: resolvedArgs,
      nativeJson: false,
      runtimeRoot,
      active,
      flags,
      ctx,
    });
    if (!run) return 1;
    return emitScriptOutcome({
      subcommand,
      scriptName: run.scriptName,
      result: run.result,
      nativeJson: false,
      flags,
      active,
      stdout,
      stderr,
    });
  }

  return emitScriptError(stderr, `Unhandled cv subcommand: ${subcommand}`, flags.json);
}

/**
 * Execute `career-ops cover [args...] [options]`.
 *
 * @param {string[]} positionals
 * @param {Record<string, any>} flags
 * @param {Record<string, any>} ctx
 * @returns {Promise<number>}
 */
export async function handleCover(positionals, flags, ctx) {
  const { cwd, env, stdout, stderr, promptFn } = ctx;

  let runtimeRoot;
  try {
    runtimeRoot = resolveRuntimeRoot(env, 'generate-cover-letter.mjs');
  } catch (err) {
    return emitScriptError(stderr, err.message, flags.json);
  }

  const active = resolveActiveOrError(cwd, env, flags, stderr);
  if (!active) return 1;

  const extraPositionals = positionals.slice(1);
  const cvArgs = [...(ctx.cvArgs ?? [])];
  const payloadArg = flags.payload ?? (extraPositionals[0] && /\.json$/i.test(extraPositionals[0]) ? extraPositionals[0] : null);

  if (payloadArg) {
    const resolvedPayload = resolveFileArg(payloadArg, active.workspace.path, cwd);
    const scriptArgs = [];
    if (!cvArgs.includes('--payload')) {
      scriptArgs.push('--payload', resolvedPayload, ...cvArgs);
    } else {
      for (let i = 0; i < cvArgs.length; i += 1) {
        if (cvArgs[i] === '--payload' && i + 1 < cvArgs.length) {
          scriptArgs.push('--payload', resolveFileArg(cvArgs[i + 1], active.workspace.path, cwd));
          i += 1;
        } else {
          scriptArgs.push(cvArgs[i]);
        }
      }
    }
    const run = await runAnchoredScript({
      subcommand: 'cover',
      scriptName: 'generate-cover-letter.mjs',
      args: scriptArgs,
      nativeJson: false,
      runtimeRoot,
      active,
      flags,
      ctx,
    });
    if (!run) return 1;
    return emitScriptOutcome({
      subcommand: 'cover',
      scriptName: run.scriptName,
      result: run.result,
      nativeJson: false,
      flags,
      active,
      stdout,
      stderr,
    });
  }

  let inputText = buildInputText(extraPositionals, flags, active.workspace.path, cwd);
  if (!inputText && !flags.dryRun) {
    if (promptFn) {
      const answer = (await promptFn('Job URL, description, report, or payload JSON path: ')).trim();
      if (!answer) {
        return emitScriptError(stderr, 'Missing cover letter input.', flags.json);
      }
      if (/\.json$/i.test(answer)) {
        return handleCover(['cover', answer], { ...flags, payload: answer }, ctx);
      }
      inputText = answer;
    } else {
      return emitScriptError(
        stderr,
        'Missing cover letter input. Pass "--payload <file.json>" or "--url/--jd/--report".',
        flags.json,
      );
    }
  }

  return executeSkillMode('cover', inputText, flags, ctx);
}
