# Career-Ops CLI Workflow Inventory

Tracks every supported mode, market-mode overlay, and `package.json` entry point for the standalone CLI migration (parent issue `#3`, inventory issue `#12`).

The machine-checkable source of truth lives in [apps/cli/src/workflow-inventory.mjs](../apps/cli/src/workflow-inventory.mjs) and is enforced by:

- `apps/cli/tests/workflow-inventory.test.mjs` (`npm run test:workspaces`)
- `tests/cli-workflow-inventory.test.mjs` (`node test-all.mjs`)

## Workflow Families

| Family | Scope | Status | Tracking Issue |
|--------|-------|--------|----------------|
| `core-cli` | Workspace setup (`init`, `open`), agent selection, deps, status, menu | Implemented | #5, #6, #7 |
| `evaluation` | Single-role evaluation (`evaluate`, `auto-pipeline`, `oferta`) & safe resume | Implemented | #8, #9 |
| `scanning` | Portal and ATS scanning (`scan [target]`) | Implemented | #10 |
| `tracker-core` | Core application tracker queries and updates (`tracker`) | Implemented | #11 |
| `ui-dashboard` | Web UI (`ui`) and terminal dashboard (`dashboard`) launchers | Implemented | #13 |
| `skills-plugins` | Coding-agent skills, plugins, market overlays, and provider runtimes | Planned | #14 |
| `release-updates` | Installation, updates, rollback, and full release verification | Planned | #16 |
| `cv-docs` | CV generation, ATS/fact verification, LaTeX, and cover letters | Implemented | #26 |
| `pipeline-discovery` | Inbox/pipeline processing, capture, triage, batch, and portal discovery | Implemented | #27 |
| `outreach-apply` | Application assistant, draft-only emails/proposals, outreach, and gambit | Implemented | #28 |
| `profile-skills` | Profile onboarding/intake, portfolio additions, upskilling, and ideas | Implemented | #29 |
| `interview-offers` | Company research, interview prep/practice/debrief, red flags, and offers | Implemented | #30 |
| `analytics-lifecycle` | Patterns, calibration, follow-up, reply-watch, outcome, retro, privacy, backup | Implemented | #31 |

## Mode Mapping

| Mode | Aliases | CLI Command | Family | Status | Issue |
|------|---------|-------------|--------|--------|-------|
| `discovery` | — | `career-ops` | `core-cli` | Implemented | #5 |
| `_onboarding` | — | `career-ops init` | `core-cli` | Implemented | #7 |
| `auto-pipeline` | — | `career-ops evaluate` | `evaluation` | Implemented | #8 |
| `oferta` | — | `career-ops evaluate --no-pdf` | `evaluation` | Implemented | #8 |
| `scan` | — | `career-ops scan` | `scanning` | Implemented | #10 |
| `tracker` | — | `career-ops tracker` | `tracker-core` | Implemented | #11 |
| `update` | — | `career-ops update` | `release-updates` | Planned | #16 |
| `pdf` | — | `career-ops cv pdf` | `cv-docs` | Implemented | #26 |
| `pdf/hm-audit` | — | `career-ops cv pdf --hm-audit` | `cv-docs` | Implemented | #26 |
| `ats` | — | `career-ops cv ats` | `cv-docs` | Implemented | #26 |
| `text` | — | `career-ops cv text` | `cv-docs` | Implemented | #26 |
| `latex` | — | `career-ops cv latex` | `cv-docs` | Implemented | #26 |
| `latex-tex` | — | `career-ops cv latex-tex` | `cv-docs` | Implemented | #26 |
| `cover` | — | `career-ops cover` | `cv-docs` | Implemented | #26 |
| `pipeline` | — | `career-ops pipeline` | `pipeline-discovery` | Implemented | #27 |
| `capture` | — | `career-ops capture` | `pipeline-discovery` | Implemented | #27 |
| `triage` | — | `career-ops triage` | `pipeline-discovery` | Implemented | #27 |
| `batch` | — | `career-ops batch` | `pipeline-discovery` | Implemented | #27 |
| `discover` | — | `career-ops discover` | `pipeline-discovery` | Implemented | #27 |
| `agent-inbox` | `inbox` | `career-ops inbox` | `pipeline-discovery` | Implemented | #27 |
| `apply` | — | `career-ops apply` | `outreach-apply` | Implemented | #28 |
| `email` | — | `career-ops email` | `outreach-apply` | Implemented | #28 |
| `proposal` | — | `career-ops proposal` | `outreach-apply` | Implemented | #28 |
| `contacto` | — | `career-ops outreach` | `outreach-apply` | Implemented | #28 |
| `gambit` | — | `career-ops gambit` | `outreach-apply` | Implemented | #28 |
| `interview` | — | `career-ops profile interview` | `profile-skills` | Implemented | #29 |
| `master-profile` | — | `career-ops profile master` | `profile-skills` | Implemented | #29 |
| `intake` | — | `career-ops profile intake` | `profile-skills` | Implemented | #29 |
| `add` | — | `career-ops profile add` | `profile-skills` | Implemented | #29 |
| `expand` | — | `career-ops profile expand` | `profile-skills` | Implemented | #29 |
| `training` | — | `career-ops training` | `profile-skills` | Implemented | #29 |
| `project` | — | `career-ops project` | `profile-skills` | Implemented | #29 |
| `ideas` | — | `career-ops ideas` | `profile-skills` | Implemented | #29 |
| `titles` | — | `career-ops titles` | `profile-skills` | Implemented | #29 |
| `upskill` | — | `career-ops upskill` | `profile-skills` | Implemented | #29 |
| `deep` | — | `career-ops research` | `interview-offers` | Implemented | #30 |
| `interview-prep` | — | `career-ops interview prep` | `interview-offers` | Implemented | #30 |
| `interview/plan` | — | `career-ops interview plan` | `interview-offers` | Implemented | #30 |
| `interview/practice` | — | `career-ops interview practice` | `interview-offers` | Implemented | #30 |
| `interview/debrief` | — | `career-ops interview debrief` | `interview-offers` | Implemented | #30 |
| `interview-redflag` | — | `career-ops interview redflag` | `interview-offers` | Implemented | #30 |
| `ofertas` | — | `career-ops compare` | `interview-offers` | Implemented | #30 |
| `offer-prep` | — | `career-ops offer-prep` | `interview-offers` | Implemented | #30 |
| `patterns` | — | `career-ops patterns` | `analytics-lifecycle` | Implemented | #31 |
| `calibrate` | — | `career-ops calibrate` | `analytics-lifecycle` | Implemented | #31 |
| `followup` | — | `career-ops followup` | `analytics-lifecycle` | Implemented | #31 |
| `reply-watch` | — | `career-ops reply-watch` | `analytics-lifecycle` | Implemented | #31 |
| `outcome` | — | `career-ops outcome` | `analytics-lifecycle` | Implemented | #31 |
| `retro` | — | `career-ops retro` | `analytics-lifecycle` | Implemented | #31 |
| `regional/eu-swe` | `eu-swe` | `career-ops regional eu-swe` | `analytics-lifecycle` | Implemented | #31 |

## Market Mode Overlays

The 23 localized market directories under `modes/` (`ar`, `at`, `da`, `de`, `es`, `fr`, `hi`, `id`, `in`, `it`, `ja`, `ko`, `nb`, `nl`, `pl`, `pt`, `ru`, `sg`, `tr`, `ua`, `vi`, `zh`, `zh-TW`) are market-context overlays configured via `language.modes_dir` in `config/profile.yml` (tracked under `#14`) rather than separate top-level CLI commands.

## Package Script Entry Points

All root `package.json` scripts are tracked in `SCRIPT_INVENTORY` inside [apps/cli/src/workflow-inventory.mjs](../apps/cli/src/workflow-inventory.mjs) and checked by `tests/cli-workflow-inventory.test.mjs` so new scripts or modes cannot drift from the CLI migration gate.
