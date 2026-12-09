/**
 * lib/update-manifest.mjs — the system layer the updater ships (#5554).
 *
 * `node update-system.mjs apply` checks out exactly these paths from upstream
 * and nothing else. A PR that adds a file every install should receive (a
 * script, a mode, a provider, a doc) must add that file's entry here. A
 * trailing `/` makes an entry a directory prefix; every other entry names one
 * file.
 *
 * The updater READS this file; it does not import it. update-system.mjs must
 * stay self-loading (#1706): a pre-#1245 client re-execs the new updater with
 * only update-system.mjs checked out, so a static import of this module would
 * crash that upgrade before it starts. Instead the updater extracts the array
 * below from source with extractArrayFromSource(), the same parser it uses on
 * the TARGET release's manifest and on a rollback's backup ref. Keep the
 * declaration in that shape:
 *
 *   - one exported SYSTEM_PATHS array literal, closed by a bracket and a
 *     semicolon, holding quoted string literals only: no spread, no template
 *     literals, no computed entries, and no bracket-semicolon inside an entry;
 *   - comments anywhere (the parser blanks them first);
 *   - no imports in this file, so it loads wherever it is read.
 *
 * tests/update-manifest.test.mjs fails when the parsed list and the imported
 * one disagree, which is what an unparseable entry would look like.
 *
 * The user layer stays in update-system.mjs (USER_PATHS, LOCAL_PATHS_FILE and
 * MANIFEST_USER_PATH_OVERLAPS). Every entry here is checked against it at run
 * time — canonical form before any checkout, then rejectUserLayerPaths() per
 * entry in apply() and isSafeManifestPath() in rollback() — so an entry that
 * names user data is refused rather than shipped. Those checks cover the user
 * layer only. Some system files must stay out of this list for other reasons
 * (.gitignore, SIGNATURES.md: see their notes below and in update-system.mjs),
 * and the order matters for one entry (.gitattributes, first).
 */
export const SYSTEM_PATHS = [
  // .gitattributes governs how every other path below is written to disk, and
  // `apply` checks paths out one at a time in this order: if it landed later,
  // everything before it would be written under the old core.autocrlf setting
  // on an existing install, silently (once text=auto is live, git status stays
  // clean and only a second update would repair it).
  '.gitattributes',
  'packages/core/dead-boards.mjs',
  'packages/core/empty-boards.mjs',
  'packages/core/provider-id-cache.mjs',
  'packages/skills/modes/README.md',
  'packages/skills/modes/_shared.md',
  'packages/skills/modes/_writing.md',
  'packages/skills/modes/_profile.template.md',
  'packages/skills/modes/_custom.template.md',
  'packages/skills/modes/_brief.template.md',
  'packages/skills/modes/_community-asks.md',
  'packages/skills/modes/_files.md',
  'packages/skills/modes/_headless.md',
  'packages/skills/modes/_markets.md',
  'packages/skills/modes/_onboarding.md',
  'packages/skills/modes/_tracker-tsv.md',
  'packages/core/voice-dna.template.md',
  'packages/skills/modes/oferta.md',
  'packages/skills/modes/oferta-signals/',
  'packages/skills/modes/master-profile.md',
  'packages/skills/modes/pdf.md',
  'packages/skills/modes/ats.md',
  'packages/skills/modes/text.md',
  'packages/skills/modes/pdf/',
  'packages/skills/modes/cover.md',
  'packages/skills/modes/email.md',
  'packages/skills/modes/proposal.md',
  'packages/skills/modes/add.md',
  'packages/skills/modes/expand.md',
  'packages/skills/modes/scan.md',
  'packages/skills/modes/discover.md',
  'packages/skills/modes/batch.md',
  'packages/skills/modes/apply.md',
  'packages/skills/modes/auto-pipeline.md',
  'packages/skills/modes/capture.md',
  'packages/skills/modes/contacto.md',
  'packages/skills/modes/deep.md',
  'packages/skills/modes/gambit.md',
  'packages/skills/modes/ofertas.md',
  'packages/skills/modes/pipeline.md',
  'packages/skills/modes/triage.md',
  'packages/skills/modes/project.md',
  'packages/skills/modes/ideas.md',
  'packages/skills/modes/tracker.md',
  'packages/skills/modes/training.md',
  'packages/skills/modes/interview.md',
  'packages/skills/modes/interview-redflag.md',
  'packages/skills/modes/latex.md',
  'packages/skills/modes/latex-tex.md',
  'packages/skills/modes/followup.md',
  'packages/skills/modes/offer-prep.md',
  'packages/skills/modes/interview-prep.md',
  'packages/skills/modes/interview/',
  'interview-prep/sessions/.gitkeep',
  'interview-prep/sessions/README.md',
  'packages/skills/modes/patterns.md',
  'packages/skills/modes/calibrate.md',
  'packages/skills/modes/titles.md',
  'packages/skills/modes/upskill.md',
  'packages/skills/modes/intake.md',
  'packages/skills/modes/retro.md',
  'documents/.gitkeep',
  // Empty scaffolds are system-owned exceptions inside otherwise user-owned
  // directories. Ship only these exact files; the data they sit beside stays
  // in USER_PATHS and is never checked out by the updater.
  'data/.gitkeep',
  'data/offers/.gitkeep',
  'data/parser-output/.gitkeep',
  'jds/.gitkeep',
  'output/.gitkeep',
  'reports/.gitkeep',
  'documents/README.md',
  'packages/skills/modes/update.md',
  'packages/skills/modes/agent-inbox.md',
  'packages/skills/modes/reply-watch.md',
  'packages/skills/modes/outcome.md',
  'packages/skills/modes/ar/',
  'packages/skills/modes/at/',
  'packages/skills/modes/da/',
  'packages/skills/modes/de/',
  'packages/skills/modes/de/interview/',
  'packages/skills/modes/fr/',
  'packages/skills/modes/fr/interview/',
  'packages/skills/modes/hi/',
  'packages/skills/modes/es/',
  'packages/skills/modes/es/interview/',
  'packages/skills/modes/id/',
  'packages/skills/modes/id/interview/',
  'packages/skills/modes/in/',
  'packages/skills/modes/it/',
  'packages/skills/modes/it/interview/',
  'packages/skills/modes/ja/',
  'packages/skills/modes/ja/interview/',
  'packages/skills/modes/ko/',
  'packages/skills/modes/ko/interview/',
  'packages/skills/modes/nb/',
  'packages/skills/modes/nl/',
  'packages/skills/modes/pl/',
  'packages/skills/modes/pl/interview/',
  'packages/skills/modes/pt/',
  'packages/skills/modes/pt/interview/',
  'packages/skills/modes/ru/',
  'packages/skills/modes/ru/interview/',
  'packages/skills/modes/sg/',
  'packages/skills/modes/tr/',
  'packages/skills/modes/ua/',
  'packages/skills/modes/ua/interview/',
  'packages/skills/modes/vi/',
  'packages/skills/modes/heuristics/',
  'packages/skills/modes/regional/',
  'packages/skills/modes/zh/',
  'packages/skills/modes/zh/interview/',
  'packages/skills/modes/zh-TW/',
  'CLAUDE.md',
  'CODEX.md',
  'OPENCODE.md',
  'AGENTS.md',
  'GEMINI.md',
  'KIMI.md',
  'packages/core/build-dashboard.mjs',
  'packages/core/clean-markers.mjs',
  'packages/core/cv-experience-order.mjs',
  'packages/core/generate-pdf.mjs',
  'packages/core/hired-share.mjs',
  'packages/core/community-asks.mjs',
  'packages/core/hired-wall-build.mjs',
  'HIRED.md',
  'packages/core/theme-style.mjs',
  'packages/core/generate-latex.mjs',
  'packages/core/install-latex-engine.mjs',
  'packages/core/extract-latex-content.mjs',
  'packages/core/patch-latex-content.mjs',
  'packages/core/lib/ascii-fold.mjs',
  'packages/core/lib/staffing-agency-filter.mjs',
  'packages/core/lib/output-names.mjs',
  'packages/core/lib/github-evidence-paths.mjs',
  // The recruiter-facing CV name (#6399, #7417): generate-pdf.mjs --upload-copy.
  'packages/core/lib/upload-name.mjs',
  'packages/core/lib/cli-flags.mjs',
  'packages/core/lib/invite-evidence.mjs',
  'packages/core/lib/cli-launch.mjs',
  'packages/core/lib/failure-excerpt.mjs',
  'packages/core/lib/endpoint-headers.mjs',
  'packages/core/lib/redact-key.mjs',
  'packages/core/lib/entry-response-cap.mjs',
  // The data-not-instructions envelope every evaluator prompt spreads in.
  'packages/core/lib/untrusted-input.mjs',
  'packages/core/lib/entry-timeout.mjs',
  // Imported by scan.mjs: the one reading of the providers partial-read signal.
  'packages/core/lib/board-truncation.mjs',
  // Imported by scan.mjs: the deferred retry of rate-limited boards.
  'packages/core/lib/deferred-board-retry.mjs',
  'packages/core/lib/jd-page-fetch.mjs',
  'packages/core/lib/jd-parse.mjs',
  'packages/core/lib/inbox-rank.mjs',
  'packages/core/lib/inbox-skip.mjs',
  'packages/core/lib/node-floor.mjs',
  'packages/core/lib/chromium-launch-error.mjs',
  // The NixOS-aware advice for a missing Chromium: doctor, check-liveness, scan
  // and scan-ats-full import it.
  'packages/core/lib/playwright-install-hint.mjs',
  // Shared by every browser-backed command and imported by doctor.mjs.
  'packages/core/lib/browser-launch.mjs',
  'packages/core/lib/remote-page-browser-check.mjs',
  // The browser egress filter: every scanner imports hardened-chromium, which
  // imports egress-proxy; liveness-browser imports egress-proxy too, and
  // batch/batch-runner.sh runs egress-pin. A missing one breaks those imports.
  'packages/core/lib/egress-proxy.mjs',
  'packages/core/lib/hardened-chromium.mjs',
  'packages/core/lib/egress-pin.mjs',
  'packages/core/lib/local-today.mjs',
  'packages/core/lib/jd-archive-section.mjs',
  'packages/core/lib/role-change-compare.mjs',
  'packages/core/lib/comp-fields.mjs',
  'packages/core/lib/pay-record.mjs',
  'packages/core/lib/machine-summary-section.mjs',
  'packages/core/lib/parse-date.mjs',
  'packages/core/lib/personalization.mjs',
  'packages/core/lib/reply-proposals.mjs',
  'packages/core/lib/placeholder-cell.mjs',
  'packages/core/lib/tracker-addition.mjs',
  'packages/core/lib/scan-summary-marker.mjs',
  'packages/core/lib/scan-exit.mjs',
  'packages/core/lib/scan-history-columns.mjs',
  'packages/core/lib/posting-close.mjs',
  'packages/core/lib/posting-facts.mjs',
  'packages/core/lib/pipeline-sections.mjs',
  'packages/core/lib/eval-evidence.mjs',
  'packages/core/lib/score-action.mjs',
  'packages/core/lib/small-board.mjs',
  // Canonical ATS board URLs: imported by discover-ats.mjs and by the employer
  // registry validator in seeds/.
  'packages/core/lib/ats-board-url.mjs',
  'packages/core/lib/admission-gate.mjs',
  'packages/core/lib/tsv-formula-escape.mjs',
  'packages/core/lib/is-main-module.mjs',
  'packages/core/lib/templates-registry.mjs',
  // The lock path rule both pipeline-lock.mjs and portal-health-lock.mjs resolve
  // through, so an existing install receives it with the next update.
  'packages/core/lib/lock-path.mjs',
  // scan.mjs imports the first, which imports the second.
  'packages/core/lib/location-normalize.mjs',
  'packages/core/lib/us-metros.mjs',
  // This file. update-system.mjs reads it at run time (see the header), so it
  // ships like any other system file.
  'packages/core/lib/update-manifest.mjs',
  'packages/core/lib/mjs-files.mjs',
  'packages/core/lib/syntax-check.mjs',
  'packages/core/lib/syntax-check-child.mjs',
  'packages/core/lib/walk-tree.mjs',
  // Which modes/ subdirectories are translations and which are market sets.
  // i18n-drift.mjs and validate-untrusted-content-coverage.mjs both import it.
  'packages/core/lib/mode-sets.mjs',
  'packages/core/lib/js-lexer.mjs',
  'packages/core/lib/dir-lock.mjs',
  // The Windows rename retry, with no dependencies. tracker-utils.mjs
  // re-exports it; the write-tmp-then-rename sites and plugins/_lock.mjs
  // import it directly.
  'packages/core/lib/rename-retry.mjs',
  // The shared PDF painter. generate-pdf.mjs imports it when a batch opts in.
  'packages/core/lib/pdf-server.mjs',
  // Ships alongside test-all.mjs, which imports it.
  'packages/core/lib/test-queue.mjs',
  'packages/core/lib/run-bounded.mjs',
  'packages/core/lib/status-hooks.mjs',
  'packages/core/lib/scratch-dirs.mjs',
  'packages/core/lib/story-bank.mjs',
  'packages/core/lib/outcome-dir.mjs',
  'packages/core/lib/outcome-types.mjs',
  'packages/core/lib/latex-escape.mjs',
  'packages/core/lib/cv-payload-schema.mjs',
  'packages/core/lib/cv-payload-facts.mjs',
  'packages/core/lib/career-profile.mjs',
  'packages/core/lib/profile-cv-selection.mjs',
  'packages/core/lib/cv-markdown.mjs',
  'packages/core/lib/cv-section-aliases.mjs',
  'packages/core/lib/page-format.mjs',
  'packages/core/lib/template-manifest.mjs',
  'packages/core/lib/agent-cli.mjs',
  'packages/core/lib/agent-launch.mjs',
  'packages/core/remember-cli.mjs',
  'packages/core/lib/yaml-document.mjs',
  'packages/core/scan-hn.mjs',
  'scripts/check-syntax.mjs',
  'scripts/claude-plugin-session-start.mjs',
  'scripts/export-ats-text.mjs',
  'scripts/followup-sweep.sh',
  'scripts/ui-server.mjs',
  'packages/core/story-provenance-check.mjs',
  'packages/core/lib/latex-content.mjs',
  'packages/core/lib/context-budget.mjs',
  'packages/core/lib/contacts-rekey.mjs',
  // Ship alongside linkedin-watch.mjs and the scan schedule.
  'packages/core/lib/linkedin-mail-drop.mjs',
  'packages/core/lib/linkedin-auto.mjs',
  // Ships alongside doctor.mjs, which imports it: an upgraded install whose
  // updater had no entry for it would check out a doctor that cannot load.
  'packages/core/lib/title-filter-conflicts.mjs',
  // Ships alongside liveness-api.mjs, which imports it.
  'packages/core/lib/linkedin-url.mjs',
  // Ships alongside linkedin-import.mjs, which imports it.
  'packages/core/lib/linkedin-import.mjs',
  // Retired 2026-09-05: the suite moved to tests/context-budget.test.mjs. The
  // entry stays so staleSystemFiles() prunes the orphan on an upgraded install;
  // drop it once a release has shipped past that move.
  'packages/core/lib/context-budget.test.mjs',
  'packages/core/lib/golden-budget-analysis.mjs',
  'packages/core/lib/privacy-guard.mjs',
  'packages/core/lib/llm-outbound.mjs',
  'packages/core/lib/pii-interceptor.mjs',
  'packages/core/img-to-pdf.mjs',
  'packages/core/apply-scope.mjs',
  'packages/core/archive-posting.mjs',
  'packages/core/capture-jd.mjs',
  'packages/core/capture-server.mjs',
  'packages/core/backup.mjs',
  'packages/core/jd-capture.mjs',
  'packages/core/application-answers.mjs',
  'packages/core/generate-cover-letter.mjs',
  'packages/core/merge-tracker.mjs',
  'packages/core/persist-evaluation-report.mjs',
  'packages/core/url-key.mjs',
  'packages/core/sync-pdf-flags.mjs',
  'packages/core/tracker-links.mjs',
  'packages/core/tracker.mjs',
  'packages/core/find.mjs',
  'packages/core/attach-pdf.mjs',
  'packages/core/verify-pipeline.mjs',
  'packages/core/verify-tracker-url-match.mjs',
  'packages/core/discard-analytics.mjs',
  'packages/core/sync-batch-input.mjs',
  'packages/core/inbox-skip.mjs',
  'packages/core/reconcile-pipeline.mjs',
  'packages/core/dedup-tracker.mjs',
  'packages/core/precheck-duplicate.mjs',
  'packages/core/add-entry.mjs',
  'packages/core/github-evidence.mjs',
  'packages/core/evidence-freshness.mjs',
  'packages/core/role-matcher.mjs',
  'packages/core/tracker-utils.mjs',
  'packages/core/tracker-parse.mjs',
  'packages/core/tracker-aliases.json',
  'packages/core/session-activity.mjs',
  'packages/core/set-status.mjs',
  'packages/core/onboard-write.mjs',
  'packages/core/mark-pdf-ready.mjs',
  'packages/core/normalize-statuses.mjs',
  'packages/core/fix-report-links.mjs',
  'packages/core/cv-sync-check.mjs',
  'packages/core/i18n-drift.mjs',
  'packages/core/verify-cv-facts.mjs',
  'packages/core/cv-voice.mjs',
  'packages/core/verify-cv-structure.mjs',
  'packages/core/verify-ats.mjs',
  'packages/core/verify-all.mjs',
  'packages/core/ats-payload.mjs',
  'packages/core/update-system.mjs',
  'packages/core/path-resolver.mjs',
  'packages/core/ats-vendor.mjs',
  'packages/core/history-ats-seeds.mjs',
  'packages/core/branded-successfactors.mjs',

  'packages/core/reserve-report-num.mjs',
  'packages/core/scan.mjs',
  'packages/core/migrate-scan-runs.mjs',
  'packages/core/pipeline-lock.mjs',
  'packages/core/portal-health-lock.mjs',
  'packages/core/classify-tier.mjs',
  'packages/core/scan-ats-full.mjs',
  'packages/core/scan-interamt.mjs',
  'packages/core/scan-dayforce.mjs',
  'packages/core/scan-topdev.mjs',
  'packages/core/scan-seek.mjs',
  'packages/core/scan-local-lib.mjs',
  'packages/core/company-funded.mjs',
  'packages/core/match-star.mjs',
  'packages/core/jd-skill-gap.mjs',
  'packages/core/prescore.mjs',
  'packages/core/role-clarity.mjs',
  'packages/core/role-change-radar.mjs',
  'packages/core/career-profile.mjs',
  'packages/core/cv-title-check.mjs',
  'packages/core/filter-audit.mjs',
  'packages/core/interview-jd-terms.mjs',
  'packages/core/prepare-application.mjs',
  'packages/core/application-artifacts.mjs',
  'packages/core/evaluation-cache.mjs',
  'packages/core/batch-evaluate-gemini.mjs',
  'packages/core/providers/',
  'packages/core/data-static/',
  'packages/core/seeds/',
  // The employer registry ships with each release, so employers-gap.mjs can tell
  // a user which of their boards the registry lacks. Its attribution travels with
  // it: the contribution manifests carry the `attribution` lines some sources
  // require (CC BY, Common Crawl terms), and LICENSE and THIRD_PARTY_NOTICES.md
  // state them. inbox/ is where a pull request stages rows; it stays in the repo.
  'packages/core/employers/boards/',
  'packages/core/employers/contributions/',
  'packages/core/employers/LICENSE',
  'packages/core/employers/THIRD_PARTY_NOTICES.md',
  'packages/core/employers/README.md',
  'packages/core/employers/CHANGELOG.md',
  'packages/core/employers/schema.json',
  'packages/core/employers/OWN_DOMAIN_CONTRIBUTORS',
  'tests/',

  // ── Retired paths ─────────────────────────────────────────────────────────
  // These files no longer exist upstream: #3765 moved four root suites into
  // tests/, and #4758 moved tracker-columns-tests.mjs once it no longer
  // needed its own timeout. They
  // stay in the manifest anyway, because SYSTEM_PATHS is what `apply()` prunes
  // AGAINST — `staleSystemFiles` (see pathMatchesManifest) only deletes a local
  // file that is gone from the remote tree AND matches an entry here. Drop the
  // entry and an upgrading install keeps its copy of the old root file forever,
  // where tests/root-tests-registration.test.mjs then reports it as an
  // unregistered suite and turns `node test-all.mjs` red on a healthy install.
  //
  // Probe on this list vs. the pre-#3765 one, with a local tree holding the
  // four and a remote tree without them: without these entries the prune
  // returns nothing at all; with them it returns all four.
  //
  // NB: keep square brackets out of every comment in this array. Several
  // assertions in test-all.mjs extract the manifest with a NON-GREEDY regex
  // that ends at the first closing bracket, so one inside a comment truncates
  // the parsed list and every entry below it reads as missing. That is not
  // hypothetical: the first draft of this block wrote the probe result as an
  // empty-array literal and turned the check-table-freshness assertion red.
  //
  // They are therefore expected to be ABSENT from the working tree, which is
  // why updater-migration-tests.mjs lists them in ALLOWED_MISSING_ENTRIES.
  // Safe to delete once no supported install can still be carrying them.
  'agent-inbox-tests.mjs',
  'followup-seed-tests.mjs',
  'paste-reply-tests.mjs',
  'set-status-tests.mjs',
  'tracker-columns-tests.mjs',
  // ── end retired paths ─────────────────────────────────────────────────────
  'packages/core/user-agent.mjs',
  'packages/core/doctor.mjs',
  'packages/core/jsonc-parse.mjs',
  'packages/core/check-liveness.mjs',
  'packages/core/liveness-core.mjs',
  'packages/core/liveness-api.mjs',
  'packages/core/liveness-browser.mjs',
  'packages/core/robots-check.mjs',
  'packages/core/browser-extract.mjs',
  'packages/core/fetch-jd.mjs',
  'packages/core/read-known-jd.mjs',
  'packages/core/confirm-at-employer.mjs',
  'packages/core/himalayas-posting.mjs',
  'packages/core/jd-years.mjs',
  'packages/core/posting-guard.mjs',
  'packages/core/analyze-patterns.mjs',
  'packages/core/keyword-match.mjs',
  'packages/core/calibrate.mjs',
  'packages/core/upskill.mjs',
  'packages/core/skill-extract.mjs',
  'packages/core/skill-proof.mjs',
  'packages/core/skill-proof-core.mjs',
  'packages/core/skip-blockers.mjs',
  'packages/core/intake.mjs',
  'packages/core/learn.mjs',
  'packages/core/stats.mjs',
  'packages/core/funnel-stages.mjs',
  'packages/core/detect-reposts.mjs',
  'packages/core/rank-pipeline.mjs',
  'packages/core/discover-ats.mjs',
  'packages/core/employers-gap.mjs',
  'packages/core/harvest-buildlist.mjs',
  'packages/core/discover-new-companies.mjs',
  'packages/core/check-table-freshness.mjs',
  'packages/core/check-jd-archive.mjs',
  'packages/core/check-output-names.mjs',
  'packages/core/fingerprint-core.mjs',
  'packages/core/listing-fingerprint.mjs',
  'packages/core/process-quality.mjs',
  'packages/core/company-history.mjs',
  'packages/core/rejection-latency.mjs',
  'packages/core/closing-soon.mjs',
  'packages/core/close-stale.mjs',
  'packages/core/import-tracker.mjs',
  'packages/core/reeval-candidates.mjs',
  'packages/core/salary-gap.mjs',
  'packages/core/negotiation-roi.mjs',
  'packages/core/funnel-velocity.mjs',
  'packages/core/assessment-log.mjs',
  'packages/core/contacts.mjs',
  'packages/core/contact-lookup.mjs',
  'packages/core/linkedin-join.mjs',
  'packages/core/linkedin-import.mjs',
  'packages/core/sponsor-check.mjs',
  'packages/core/weekly-digest.mjs',
  'packages/core/writing-profile.mjs',
  'packages/core/linkedin-watch.mjs',
  'packages/core/tracker-sync-check.mjs',
  'packages/core/followup-cadence.mjs',
  'packages/core/invite-match.mjs',
  'packages/core/ics-interview.mjs',
  'packages/core/panelist-roles.mjs',
  'packages/core/plan-ics.mjs',
  'packages/core/coverage-check.mjs',
  'packages/core/agent-inbox.mjs',
  'packages/core/followup-seed.mjs',
  'packages/core/debrief-sync.mjs',
  'packages/core/profile-language.mjs',
  'packages/core/title-keywords.mjs',
  'packages/core/gemini-eval.mjs',
  'packages/core/ollama-eval.mjs',
  'packages/core/openai-eval.mjs',
  'packages/core/openai-tailor.mjs',
  'packages/core/eval-golden.mjs',
  'packages/core/evals/',
  'packages/core/openrouter-runner.mjs',
  'packages/core/privacy-status.mjs',
  'packages/core/pii-workspace.mjs',
  'packages/core/jd-similarity.mjs',
  // Retired 2026-10-04: the suite moved to tests/tracker-writer-lock.test.mjs
  // (#4759). The entry stays so staleSystemFiles() prunes the orphan on an
  // upgraded install; drop it once a release has shipped past that move.
  'packages/core/tracker-writer-lock-tests.mjs',
  'packages/core/validate-portals.mjs',
  'packages/core/validate-profile.mjs',
  'packages/core/verify-portals.mjs',
  'packages/core/audit-portals.mjs',
  'packages/core/fix-slugs.mjs',
  'packages/core/validate-system-paths-coverage.mjs',
  'packages/core/validate-untrusted-content-coverage.mjs',
  'packages/core/reply-matcher.mjs',
  'packages/core/reply-watch.mjs',
  'packages/core/paste-reply.mjs',
  'packages/core/contact-extract.mjs',
  // Retired 2026-10-04: the suite moved to tests/contact-extract.test.mjs. The
  // entry stays so staleSystemFiles() prunes the orphan on an upgraded install;
  // drop it once a release has shipped past that move.
  'packages/core/contact-extract-tests.mjs',
  'packages/core/outcome.mjs',
  'packages/core/batch/batch-prompt.md',
  'packages/core/batch/batch-prompt-match.md',
  'packages/core/batch/batch-runner.sh',
  'packages/core/batch/company-scope.mjs',
  'packages/core/batch/jd-rescue.mjs',
  'packages/core/batch/aggregate-tokens.mjs',
  'packages/core/batch/README.md',
  'packages/core/utils/privacy-filter.mjs',
  'packages/core/utils/token-tracker.mjs',
  'packages/core/batch-tailor.mjs',
  'apps/dashboard/',
  'packages/core/templates/',
  'config/cv-facts.example.json',
  'packages/core/fonts/',
  'examples/',
  'config/profile.example.yml',
  'config/privacy.example.yml',
  'config/local-paths.example.txt',
  '.env.example',
  '.editorconfig',
  '.agents/',
  '.claude/skills/',
  '.opencode/skills/',
  '.opencode/commands/',
  '.claude-plugin/',
  '.codex-plugin/',
  'gemini-extension.json',
  'gemini-extension/',
  'claude-directory/',
  'openai-directory/',
  '.cursor-plugin/',
  'cursor-directory/',
  'antigravity-directory/',
  'hooks/hooks.json',
  '.qwen/',
  '.antigravitycli/skills/',
  '.grok/skills/',
  '.kimi/skills/',
  '.omp/AGENTS.md',
  'docs/',
  'writing-samples/README.md',
  'VERSION',
  'DATA_CONTRACT.md',
  'MANIFESTO.md',
  'packages/core/manifesto.mjs',
  // SIGNATURES.md cannot join SYSTEM_PATHS: unlike every other system file it
  // is a pure append-only ledger of who signed the manifesto, and it churns
  // far faster than the code it would ship beside (49 commits in the 30 days
  // before this was written). Nothing on an install reads it — manifesto.mjs
  // parses MANIFESTO.md and never opens it — so shipping it buys an install
  // nothing, while listing it here puts it in the pathspec check() diffs via
  // systemTreeDiffers, which turns every new signature into a
  // system-files-changed report on every install in the world that no apply
  // can clear for long (#4062). That is one cause of the #3149 class of
  // permanent update-available, beside the SHA-vs-content bug of #2630, the
  // ignore-rule route of #2756, and the symlinked skill entrypoints that a
  // core.symlinks=false checkout materialises into regular files. Do not fix
  // that last one the way this entry was fixed: the entrypoints must stay in
  // SYSTEM_PATHS and be excluded from the drift comparison instead, because
  // ensureSkillEntrypoints only refreshes an entry that still holds the
  // pointer, so an entrypoint dropped from the manifest silently freezes.
  // The SIGNATURES.md repo-only coverage is declared in
  // validate-system-paths-coverage.mjs, and the behaviour is pinned by
  // tests/updater-signature-ledger-drift.test.mjs.
  //
  // Keep this comment free of straight quotes: updater-migration-tests.mjs
  // parses this array with a comment-blind regex, so an apostrophe here
  // becomes a phantom manifest entry.
  'CONTRIBUTING.md',
  'MAINTAINERS.md',
  'ARCHITECTURE.md',
  'README.md',
  'README.ar.md',
  'README.cn.md',
  'README.da.md',
  'README.de.md',
  'README.es.md',
  'README.fr.md',
  'README.hi.md',
  'README.ja.md',
  'README.ko-KR.md',
  'README.pl.md',
  'README.pt-BR.md',
  'README.ru.md',
  'README.ta.md',
  'README.ua.md',
  'README.zh-TW.md',
  'README.tr.md',
  'README.vi.md',
  'README.id.md',
  'README.nb.md',
  'CHANGELOG.md',
  'CODE_OF_CONDUCT.md',
  'CONTRIBUTORS.md',
  '.all-contributorsrc',
  'GOVERNANCE.md',
  'LEGAL_DISCLAIMER.md',
  'SECURITY.md',
  'SUPPORT.md',
  'TRADEMARK.md',
  'LICENSE',
  'CITATION.cff',
  'funding.json',
  '.well-known/',
  '.editorconfig',
  '.github/',
  'package.json',
  'packages/core/build-cv-latex.mjs',
  'packages/core/build-cv-html.mjs',
  'packages/core/cv-sections-core.mjs',
  'packages/core/cv-templates.mjs',
  'packages/core/validate-template-pack.mjs',
  'playwright.cv.config.mjs',
  'packages/core/scaffolder/',
  'Dockerfile',
  'docker-compose.yml',
  '.dockerignore',
  '.codexignore',
  'cops',
  'DOCKER.md',
  'packages/plugins/',
  'packages/core/plugins.mjs',
  'packages/plugins/plugins-registry/',
  'packages/core/plugin-install.mjs',
  'packages/core/plugin-audit.mjs',
  'packages/core/validate-plugin-registry.mjs',
  'packages/core/templates-registry/',
  'packages/core/validate-template-registry.mjs',
  'config/plugins.example.yml',
  'opencode.example.json',
  'packages/core/seed-fixture.mjs',
  'tests/test-fixtures/',
  'apps/cli/',
  'packages/core/package.json',
  'packages/skills/package.json',
];

// Frozen after the literal, not with `Object.freeze([...])` around it, so the
// declaration keeps the `const NAME = [ ... ];` shape the parser matches.
Object.freeze(SYSTEM_PATHS);
