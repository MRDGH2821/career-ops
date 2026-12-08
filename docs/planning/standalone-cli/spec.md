# Standalone CLI and monorepo specification

Status: draft for design review. Source: [agreed decisions](decision-map.md) and [issue #7799](https://github.com/career-ops-hq/career-ops/issues/7799). Implementation PRs target the user's fork and its `main` branch first.

## Problem

The checkout has hundreds of root entries and the current npm installer creates a source checkout for the user. Users need a CLI they can run from any directory and a workspace that contains their career data. Contributors need a repository that groups applications and shared code by responsibility.

## Desired experience

A user runs the latest CLI with `npx career-ops@latest` or installs it globally. Setup detects supported coding agents, lets the user choose one, and creates a workspace or opens an existing one. It offers discovered paths and accepts a path from the user. It displays the resolved data locations for confirmation and offers a backup.

The CLI remembers a default workspace in per-user configuration outside the runtime. A command can select another workspace or agent for one run. Running the CLI with no arguments opens a menu. Named commands support direct use. Commands expose structured JSON where useful and return nonzero status for failure or missing input in scripted runs.

An evaluation accepts a job URL or prompts for a URL or pasted description. Interactive runs request required information and resume. The default flow saves an evaluation report, generates a tailored PDF, and adds the role to the tracker. It reports progress and artifact paths. A failed run preserves completed artifacts and supports retry without duplicate tracker entries or unrelated overwrites.

Setup explains optional dependencies and offers installation. Users manage credentials through their chosen agent. When an agent cannot perform a workflow with its required permissions, the CLI explains the problem and lets the user choose another supported agent.

Users can launch the web UI and terminal dashboard from the CLI. The CLI offers any additional download needed on first use and reuses the application later. Coding-agent skills remain available and use the shared core and workspace. Plugin configuration and data are preserved. Plugins using old system paths may require changes.

## Repository and distribution

The agreed starting layout has `apps/cli`, `apps/web`, and `apps/dashboard`, plus `packages/core`, `packages/skills`, `packages/plugins`, `docs`, and cross-package `tests`. Packages can hold their own tests. Keep repository configuration and entry documents at the root.

Use npm workspaces for Node packages and the Go toolchain for the dashboard. Provide root build and test commands and package-specific commands. Coordinate compatible releases of the CLI, core, and skills. The web UI and dashboard may release independently. Release acceptance covers Windows, macOS, and Linux.

The published package supplies the runtime without requiring Git or a checkout. `npx career-ops@<version>` selects an earlier release. Verify npm package ownership and availability before publication. Verify older-version workspace compatibility before promising a rollback.

## Data and behavior contract

- Preserve user-owned files, their locations, and the tracker and artifact paths resolved by existing settings. Existing relative overrides retain their original resolution base.
- Install, upgrade, and rollback preserve user-owned content byte-for-byte. A user-requested workflow may write its normal outputs under the existing contract.
- Support checkout-local, configured external, and Claude plugin data layouts. Show conflicting paths and the existing precedence result before confirmation. Report inaccessible files and stop the affected workflow.
- Preserve workflow capabilities and results, including scoring, scanning, generation, tracking, plugin behavior, and the existing low-fit recommendation. Source paths, commands, URLs, and internal interfaces may change.
- Keep the source-of-truth, posting-safety, and human-review rules in AGENTS.md. An application is submitted only after the user reviews it.
- Protect shared tracker and report operations with existing locking and reservation mechanisms. Preserve partial outputs and make retry safe.

## Verification

Use fixture data and disposable workspaces. Establish the current base's results before moving code, including known failures. Test through these proposed interfaces:

1. **Installed CLI** — package installation, first run, workspace and agent selection, interactive and JSON commands, evaluation results, progress, retry, and error exits.
2. **Workspace and release migration** — checkout-local, external, plugin, relative override, conflicting and inaccessible paths. Compare paths and contents before and after install, update, and rollback. Include synthetic web state, plugin configuration, and files excluded from the existing shared snapshot guard.
3. **Existing entry points** — web UI, dashboard, coding-agent skills, and plugins resolve the same workspace and exercise representative shared workflows.
4. **Concurrent workflows** — shared tracker and report operations retain correct state and unique reservations across overlapping runs.
5. **Release matrix** — fresh install and existing workspace flows across Windows, macOS, and Linux. Verify the complete workflow inventory before publishing.

Use existing tests and fixtures where they cover these behaviors. Add integration checks for gaps the migration exposes. Run checks relevant to each PR and the full release matrix before publication.

## Delivery

Produce focused PRs against the fork's `main`. Establish baseline and packaging early, then migrate complete workflows and their callers in reviewable slices. Track dependencies between slices. Test the combined release and migration before publishing.

## Open design details

- Exact commands, interactive presentation, npm artifact contents, and cross-package interfaces.
- How agent adapters safely support interactive questions, cancellation, and retry.
- How the runtime and downloaded applications locate compatible versions across npx and global installs.
- How the original base for relative paths is stored and recovered.
- Availability and ownership of the desired npm package name.

Changes to scoring policy, generated-content rules, or user data formats require a separate decision.
