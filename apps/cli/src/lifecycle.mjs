import { emitScriptError, executeWorkspaceScript } from './runtime-script.mjs';
import { handleSkill } from './skill.mjs';
import { resolveActiveWorkspace } from './workspace.mjs';

export function formatFollowupHelp() {
  return [
    'Usage:',
    '  career-ops followup [cadence|seed] [options]',
    '',
    'Actions:',
    '  cadence (default)             Check due/overdue follow-ups across active applications',
    '  seed <appNum | --backfill>    Seed follow-up schedule entries in data/follow-ups.md',
    '',
    'Options:',
    '  -w, --workspace <path>        Use a specific workspace for this run only',
    '      --overdue-only            Show only overdue follow-ups (cadence)',
    '      --applied-days <n>        Override waiting window in days (cadence)',
    '      --date <YYYY-MM-DD>       Override applied date (seed)',
    '      --backfill                Backfill all Applied rows without follow-ups (seed)',
    '      --force                   Overwrite existing follow-up entry (seed)',
    '      --dry-run                 Preview without writing data/follow-ups.md (seed)',
    '      --summary                 Render human-readable summary',
    '      --json                    Output structured JSON',
    '  -h, --help                    Show this help message',
  ].join('\n');
}

export function formatReplyWatchHelp() {
  return [
    'Usage:',
    '  career-ops reply-watch [action] [args] [options]',
    '',
    'Actions:',
    '  review [candidates.json]      Classify replies and review suggested tracker updates (default)',
    '  paste [--file <path>]         Normalize and append a raw email reply to reply-candidates.json',
    '  invite-match [options]        Match calendar/interview invites against tracked applications',
    '',
    'Options:',
    '  -w, --workspace <path>        Use a specific workspace for this run only',
    '      --file <path>             Input email/invite text file (paste, invite-match)',
    '      --apply                   Apply matched invite update via set-status.mjs (invite-match)',
    '      --id <n>                  Explicit tracker row ID (invite-match)',
    '      --no-clarification-draft  Suppress clarification draft output (invite-match)',
    '      --summary                 Render human-readable summary (invite-match)',
    '      --json                    Output structured JSON',
    '  -h, --help                    Show this help message',
  ].join('\n');
}

export function formatOutcomeHelp() {
  return [
    'Usage:',
    '  career-ops outcome <tracker#|company> <outcome_type> [options]',
    '  career-ops outcome share [options]',
    '',
    'Outcome types:',
    '  interview_progress | offer_received | hired | offer_declined | rejected | no_response | interview_only',
    '',
    'Options:',
    '  -w, --workspace <path>        Use a specific workspace for this run only',
    '      --stage <text>            Interview stage reached',
    '      --feedback <text>         Verbatim feedback from recruiter or interviewer',
    '      --note <text>             Note to append to the tracker row',
    '      --role <text>             Disambiguate when multiple applications share a company',
    '      --cv <path>               Custom CV file path to archive',
    '      --cover <path>            Custom cover letter file path to archive',
    '      --url <url>               Job posting URL override',
    '      --clean-output            Verify archive sha256 then remove generated output/ PDF/HTML',
    '      --dry-run                 Preview outcome logging and archival without writing',
    '      --json                    Output structured JSON',
    '  -h, --help                    Show this help message',
  ].join('\n');
}

export function formatRetroHelp() {
  return [
    'Usage:',
    '  career-ops retro [check|apply] [args] [options]',
    '',
    'Actions:',
    '  (default)                     Run interactive session retro (requires interactive confirmation)',
    '  check <candidates.json>       Validate proposed rule candidates into data/learning/pending/',
    '  apply <pending.json>          Apply explicitly accepted rule IDs to modes/_custom.md or _profile.md',
    '',
    'Options:',
    '  -w, --workspace <path>        Use a specific workspace for this run only',
    '  -a, --agent <id>              Coding agent for interactive retro mode',
    '      --accept <ids>            Comma-separated candidate IDs to accept (apply)',
    '      --reject <ids>            Comma-separated candidate IDs to reject (apply)',
    '      --reply <text>            Verbatim user reply confirming accepted rules (apply)',
    '      --reply-file <path>       File containing verbatim user reply (apply)',
    '      --summary                 Render human-readable summary (check)',
    '      --dry-run                 Build skill execution plan without invoking agent',
    '      --json                    Output structured JSON',
    '  -h, --help                    Show this help message',
  ].join('\n');
}

export function formatRegionalHelp() {
  return [
    'Usage:',
    '  career-ops regional <region> [input...] [options]',
    '',
    'Regions:',
    '  eu-swe                        European SWE application calibration (modes/regional/eu-swe.md)',
    '',
    'Options:',
    '  -w, --workspace <path>        Use a specific workspace for this run only',
    '  -a, --agent <id>              Coding agent to run the regional mode',
    '      --url <url>               Job posting URL input',
    '      --jd <text>               Job description text input',
    '      --dry-run                 Build skill execution plan without invoking agent',
    '      --json                    Output structured JSON',
    '  -h, --help                    Show this help message',
  ].join('\n');
}

export async function handleFollowup(positionals, flags, ctx) {
  const sub = positionals[1] ?? 'cadence';

  if (sub === 'cadence' || sub === 'status') {
    const args = [];
    if (flags.overdueOnly) args.push('--overdue-only');
    if (flags.appliedDays) args.push('--applied-days', flags.appliedDays);
    if (flags.summary) args.push('--summary');
    return executeWorkspaceScript({
      command: 'followup',
      action: 'cadence',
      scriptName: 'followup-cadence.mjs',
      args,
      flags,
      ctx,
      jsonMode: 'json-default',
    });
  }

  if (sub === 'seed') {
    const args = [...positionals.slice(2)];
    if (flags.backfill) args.push('--backfill');
    if (flags.date) args.push('--date', flags.date);
    if (flags.force) args.push('--force');
    if (flags.dryRun) args.push('--dry-run');
    return executeWorkspaceScript({
      command: 'followup',
      action: 'seed',
      scriptName: 'followup-seed.mjs',
      args,
      flags,
      ctx,
      jsonMode: 'native-json',
    });
  }

  return emitScriptError(
    ctx.stderr,
    `Unknown followup action: "${sub}". Expected one of: cadence, seed.`,
    flags.json,
  );
}

export async function handleReplyWatch(positionals, flags, ctx) {
  const rawSub = positionals[1] ?? null;

  if (rawSub === 'paste') {
    const args = [...positionals.slice(2)];
    if (flags.file) args.push('--file', flags.file);
    return executeWorkspaceScript({
      command: 'reply-watch',
      action: 'paste',
      scriptName: 'paste-reply.mjs',
      args,
      flags,
      ctx,
      jsonMode: 'text-only',
    });
  }

  if (rawSub === 'invite-match') {
    const args = [...positionals.slice(2)];
    if (flags.file) args.push('--file', flags.file);
    if (flags.apply) args.push('--apply');
    if (flags.trackerId) args.push('--id', flags.trackerId);
    if (flags.noClarificationDraft) args.push('--no-clarification-draft');
    if (flags.summary) args.push('--summary');
    return executeWorkspaceScript({
      command: 'reply-watch',
      action: 'invite-match',
      scriptName: 'invite-match.mjs',
      args,
      flags,
      ctx,
      jsonMode: 'json-default',
    });
  }

  const candidateArgs = rawSub === 'review'
    ? positionals.slice(2)
    : rawSub
      ? positionals.slice(1)
      : [];

  return executeWorkspaceScript({
    command: 'reply-watch',
    action: 'review',
    scriptName: 'reply-watch.mjs',
    args: candidateArgs,
    flags,
    ctx,
    jsonMode: 'text-only',
    interactive: Boolean(ctx.promptFn),
  });
}

export async function handleOutcome(positionals, flags, ctx) {
  const first = positionals[1] ?? null;
  if (!first) {
    return emitScriptError(
      ctx.stderr,
      'Missing selector and outcome type. Usage: career-ops outcome <tracker#|company> <outcome_type>',
      flags.json,
    );
  }

  if (first === 'share') {
    const args = [...positionals.slice(2)];
    if (flags.trackerReport) args.push('--report', flags.trackerReport);
    if (flags.anonymity) args.push('--anonymity', flags.anonymity);
    if (flags.story) args.push('--story', flags.story);
    if (flags.weeks) args.push('--weeks', flags.weeks);
    if (flags.feature) args.push('--feature', flags.feature);
    if (flags.root) args.push('--root', flags.root);
    if (flags.openFlag) args.push('--open');
    if (flags.dryRun) args.push('--dry-run');
    if (flags.mark) args.push('--mark');
    return executeWorkspaceScript({
      command: 'outcome',
      action: 'share',
      scriptName: 'hired-share.mjs',
      args,
      flags,
      ctx,
      jsonMode: 'text-only',
    });
  }

  const args = [...positionals.slice(1)];
  if (flags.stage) args.push('--stage', flags.stage);
  if (flags.feedback) args.push('--feedback', flags.feedback);
  if (flags.trackerNote) args.push('--note', flags.trackerNote);
  if (flags.trackerRole) args.push('--role', flags.trackerRole);
  if (flags.cv) args.push('--cv', flags.cv);
  if (flags.cover) args.push('--cover', flags.cover);
  if (flags.url) args.push('--url', flags.url);
  if (flags.cleanOutput) args.push('--clean-output');
  if (flags.dryRun) args.push('--dry-run');

  return executeWorkspaceScript({
    command: 'outcome',
    action: 'record',
    scriptName: 'outcome.mjs',
    args,
    flags,
    ctx,
    jsonMode: 'native-json',
  });
}

export async function handleRetro(positionals, flags, ctx) {
  const sub = positionals[1] ?? null;

  if (sub === 'check') {
    const args = ['check', ...positionals.slice(2)];
    if (flags.summary) args.push('--summary');
    return executeWorkspaceScript({
      command: 'retro',
      action: 'check',
      scriptName: 'learn.mjs',
      args,
      flags,
      ctx,
      jsonMode: 'text-only',
    });
  }

  if (sub === 'apply') {
    const args = ['apply', ...positionals.slice(2)];
    if (flags.accept) args.push('--accept', flags.accept);
    if (flags.reject) args.push('--reject', flags.reject);
    if (flags.reply) args.push('--reply', flags.reply);
    if (flags.replyFile) args.push('--reply-file', flags.replyFile);
    return executeWorkspaceScript({
      command: 'retro',
      action: 'apply',
      scriptName: 'learn.mjs',
      args,
      flags,
      ctx,
      jsonMode: 'text-only',
    });
  }

  const isUnattended = !ctx.promptFn || Boolean(ctx.env.CAREER_OPS_HEADLESS) || Boolean(ctx.env.CAREER_OPS_BATCH_STATE);
  if (isUnattended && !flags.dryRun) {
    let active;
    try {
      active = resolveActiveWorkspace(ctx.cwd, ctx.env, flags.workspace);
    } catch (err) {
      return emitScriptError(ctx.stderr, err.message, flags.json);
    }
    if (!active.workspace.exists) {
      return emitScriptError(
        ctx.stderr,
        'No active workspace configured. Run "career-ops init <path>" or pass "--workspace <path>".',
        flags.json,
      );
    }
    const line = 'needs_confirmation: retro session review - run /career-ops retro in an interactive session';
    if (flags.json) {
      ctx.stdout.write(`${JSON.stringify({
        ok: false,
        command: 'retro',
        needsConfirmation: true,
        workspace: active.workspace,
        message: line,
      }, null, 2)}\n`);
    } else {
      ctx.stdout.write(`${line}\n`);
    }
    return 1;
  }

  return handleSkill(['skill', 'run', 'retro', ...positionals.slice(1)], flags, ctx);
}

export async function handleRegional(positionals, flags, ctx) {
  const region = positionals[1] ?? null;
  if (!region || region === 'list') {
    const regions = [{ id: 'eu-swe', mode: 'regional/eu-swe', description: 'European SWE application calibration' }];
    if (flags.json) {
      ctx.stdout.write(`${JSON.stringify({ ok: true, command: 'regional', regions }, null, 2)}\n`);
    } else {
      ctx.stdout.write([
        'Available regional modes:',
        '  eu-swe    European SWE application calibration (career-ops regional eu-swe)',
      ].join('\n') + '\n');
    }
    return 0;
  }

  if (region !== 'eu-swe' && region !== 'regional/eu-swe') {
    return emitScriptError(
      ctx.stderr,
      `Unknown regional mode: "${region}". Expected: eu-swe.`,
      flags.json,
    );
  }

  return handleSkill(['skill', 'run', 'regional/eu-swe', ...positionals.slice(2)], flags, ctx);
}
