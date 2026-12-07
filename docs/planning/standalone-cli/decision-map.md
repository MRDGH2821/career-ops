# career-ops rearchitecture decision map

## Destination

Give users an installable `career-ops` command and a local workspace that holds their CV, settings, tracker, and reports. Give contributors a checkout with a small root and clear places for commands, runtime modules, agent integrations, the web UI, the dashboard, and docs. Preserve existing workflows and user data during the migration.

The proposed root rule is that implementation scripts live below the root. The root holds repository files that tools expect there and any launchers the release design calls for. Count remaining root implementation scripts to track progress.

## Planning material

- [Architecture review](architecture-review.html) records the code and tests examined before the planning branch was created.
- [Issue comment](issue-7799-comment.md) records the original proposal as posted.
- [Docs PR description](docs-pr-description.md) records the first documentation change in the fork.

## Starting point

Local planning branch: `plan/standalone-cli`, created from upstream `main` at `a93f084f`. Current work is design discussion.

- The fork's `main` had 317 tracked root entries, including 201 `.mjs` files, in the reviewed checkout. A quick inventory found 98 of the scripts invoked from root npm scripts or four entry documents. This is a lower bound on paths that need review, since the updater, UI surfaces, and plugins also consume them.
- The published npm package currently runs an installer that clones a release. The web UI already has its own release configuration. The dashboard is an existing Go module. Keep those facts visible when deciding package ownership.
- The Data Contract already distinguishes replaceable system files and user-owned files. The migration needs to preserve installed data paths, overrides, formats, and backups.
- Architecture scope and prior feedback live in [the rearchitecture issue](https://github.com/career-ops-hq/career-ops/issues/7799). The first docs move is [a separate fork PR](https://github.com/MRDGH2821/career-ops/pull/1). Initial implementation PRs target `MRDGH2821/career-ops:main`.

## Settled requirement

The user explicitly set the User Layer as the preservation boundary. The runtime, source layout, package structure, command surface, and distribution can change. Use the existing Data Contract to determine ownership. A new runtime should open an existing workspace in place, resolve the same tracker and artifacts, and leave user files byte-for-byte intact through install, upgrade, and rollback. Explicitly requested workflows can still write their normal outputs. Existing URLs and pointers may change. Existing user files must remain at their current locations. The supported CLI command surface is still to be designed.

## Agreed design decisions

1. **Workflow owner.** The installed `career-ops` command takes a supported workflow from input to the saved result. It can invoke an installed coding agent for evaluation. An initial evaluation flow is usable from an ordinary terminal.
2. **Existing workspaces.** The user can explicitly select their current workspace directory and use it in place. Use `init` to create a new workspace. Existing data and per-file overrides must resolve to the same locations as before. The exact option spelling remains open.
3. **Agent selection.** Setup detects supported installed coding agents and asks the user to choose one. The choice is remembered, and a command option can override it for one run. If the selected agent is unavailable, the CLI explains how to choose another.
4. **Evaluation input.** An evaluation accepts a job URL directly. Without an argument, the CLI prompts for a URL or pasted job description. Exact command and option names remain open.
5. **First-time setup.** `career-ops init` guides the user through choosing a workspace, selecting an agent, supplying a CV, and setting job targets. Sensible defaults minimize configuration.
6. **Missing information.** Interactive workflows ask the user for required information and resume after the answer. Scripted workflows stop and report what information they need.
7. **Evaluation outputs.** The default evaluation saves a report, generates a tailored CV PDF, adds the role to the tracker, and shows the saved artifact paths.
8. **Workflow coverage.** The finished CLI exposes existing career-ops workflows as named commands, grouping related actions where helpful. Setup and evaluation can be the first implementation slice.
9. **Interactive menu.** Running `career-ops` without arguments presents a menu of common tasks. Named commands remain available for direct use.
10. **Workspace selection.** Setup remembers the selected workspace so commands work from any directory. A workspace option selects another workspace for one command.
11. **Web UI and dashboard.** The CLI launches the existing web UI and terminal dashboard against the selected workspace. Exact command names remain open.
12. **Coding-agent skills.** Users can continue to invoke career-ops modes directly from supported coding agents. The skill and CLI use the same installed runtime and workspace.
13. **Distribution.** Publish an npm package that provides the `career-ops` CLI and its runtime. Workspace setup and selection are separate from the runtime installation.
14. **Running the latest release.** Support `npx career-ops@latest` as a straightforward way to run the latest CLI. Workspaces stay in their existing locations and remain accessible across runtime versions. The package name and publication ownership need verification before release.
15. **Global installation.** Support a global installation that provides the `career-ops` command as well as `npx career-ops@latest`. Both use the same selected workspace.
16. **Existing data discovery.** First setup offers to open an existing workspace, detects supported checkout, external, and plugin layouts where possible, and shows the resolved path for the user to confirm.
17. **Repository structure.** Organize the project as a monorepo with a small root and clear ownership for the CLI, shared runtime, web UI, terminal dashboard, agent skills, documentation, and tests. Select tooling and exact package layout during design.
18. **Scripted use.** Commands provide readable terminal output by default and JSON output when programs need structured results. A scripted command returns a nonzero status when it needs input or fails.
19. **Releases.** Coordinate releases of the CLI, runtime, and agent skills so their versions work together. The web UI and dashboard may retain independent releases where appropriate.
20. **Workflow continuity.** Preserve existing workflow capabilities and results, including evaluation, scanning, CV generation, application tracking, and plugins. Commands, system file paths, and internal interfaces may change.
21. **Existing-user setup.** Interactive setup locates an existing workspace, shows the resolved data paths, and asks the user to confirm the selection. The CLI uses the existing files in place.
22. **Delivery.** Deliver the rearchitecture in focused PRs against the fork's `main`. Check each PR against its relevant existing workflows, and verify the complete install and migration before release.
23. **New workspace layout.** A new workspace contains readable user-owned files, including the CV, configuration, tracker, reports, and generated documents. The installed runtime and source code live outside it. Existing workspace files stay in their current locations.
24. **Multiple workspaces.** Remember one default workspace, provide commands to view or change it, and allow selection of another workspace for one run.
25. **Agent permissions.** If the selected agent cannot run a workflow with its required permissions, stop with a clear explanation and allow the user to select another supported agent. Interactive workflows can still ask the user for input.
26. **Plugins.** Preserve user-owned plugin configuration and data in place while adapting the plugin system to the new runtime. Plugins that depend on old system paths may need updates.
27. **Release acceptance.** Test fresh installation and existing workspaces through setup, evaluation, scanning, CV generation, tracking, web UI, dashboard, skills, and plugins. Migration tests compare user-file locations and contents before and after runtime replacement and rollback.
28. **End-user dependencies.** The published package supplies the career-ops runtime. End users can run it with Node.js and their chosen coding agent without Git or a repository clone. Setup handles workflow-specific dependencies as described below.
29. **Workflow dependencies.** Setup checks optional workflow dependencies, explains what a missing tool enables, and offers installation when needed. Users can continue setting up other workflows.
30. **Agent authentication.** Users authenticate and manage subscriptions or API credentials through their chosen agent. Career-ops detects required agent setup and displays its instructions without storing those credentials itself.
31. **Workspace resolution.** When setup cannot determine the correct existing workspace, it suggests discovered paths and lets the user provide a path. If a required file or override is inaccessible, the affected workflow explains the problem and stops.
32. **Monorepo builds and tests.** Provide root commands for full builds and tests, plus package-specific commands. The Node CLI and web packages can share workspace configuration, and the Go dashboard retains its Go toolchain.
33. **Evaluation progress.** Interactive evaluation shows clear stages, including reading the posting, evaluating fit, generating the CV, and updating the tracker. A quieter mode is available for scripts.
34. **Interrupted evaluations.** Preserve completed artifacts, report the step that failed, and let the user retry without duplicating the tracker entry or overwriting unrelated work.
35. **Remembered workspace.** Keep the selected workspace in a small per-user configuration file outside the downloaded runtime. The npx and globally installed CLI use the same selection across updates.
36. **Concurrent workflows.** Allow independent work to proceed concurrently and use the existing locking and reservation mechanisms for shared files, tracker entries, and report numbers.
37. **Incomplete workspaces.** Show missing profile files and offer guided setup for them while keeping existing files in place.
38. **Low-fit recommendations.** Preserve existing scoring and recommend against applying below 4.0/5. The user may continue for a specific reason.
39. **Supported platforms.** Support Windows, macOS, and Linux in the first release. Release checks cover installation, workspace resolution, and core CLI commands on each platform.
40. **First release scope.** Release the new architecture when it covers the existing workflows and agreed entry points. Merge focused PRs into the user's fork and test the complete migration before publishing.
41. **Monorepo layout.** Organize applications under `apps/cli`, `apps/web`, and `apps/dashboard`; shared workflow logic under `packages/core`; agent skills under `packages/skills`; plugin support and bundled integrations under `packages/plugins`; documentation under `docs`; and cross-package and migration tests under `tests`. Individual packages may also contain tests. Keep the root focused on repository configuration and entry documents.
42. **Monorepo tooling.** Start with npm workspaces for Node packages and Go tooling for the dashboard. Add a task runner only when a concrete build need warrants it.
43. **Web and dashboard distribution.** The CLI provides or installs the matching application when the user first launches it and reuses it later. Setup identifies additional downloads and lets the user choose whether to proceed.
44. **Shared runtime.** The CLI, web UI, dashboard, and skills use the same installed core and selected workspace. Shared workflow rules live in core, while each application retains its own interface.
45. **Existing relative overrides.** When opening an existing workspace, retain the original base directory needed to resolve existing relative overrides to the same files after the runtime moves.
46. **Conflicting data locations.** When setup finds multiple possible data locations, show the paths and the one selected by existing precedence rules, then ask the user to confirm before proceeding.
47. **Earlier versions.** Users can run an explicit npm version with `npx career-ops@<version>`. The CLI shows the corresponding command for a global install. The selected workspace remains discoverable; compatibility with that version must be verified.
48. **Migration backup.** Offer a backup before connecting an existing workspace, keep the original files in place, and report the backup location.

## Design work remaining

- Define the exact command names, package layout, published artifacts, and agent invocation interfaces.
- Record a baseline for the agreed workflows, integrations, and existing data locations on the implementation base.
- Design and test workspace discovery, updates, rollback, and retry behavior across the CLI, web UI, dashboard, and skills.
- Verify ownership and availability of the desired npm package name.

## Verified baseline

On the earlier fork docs branch at `943fc4c9`, the rollback suites passed 104 assertions, the data-root guard passed 22, and all three split-root suites passed. The rollback suites exercise temporary repositories and include byte-for-byte comparisons of protected files. Split-root tests include the CLI, plugin, and web paths. No live install or user data was migrated.

The shared guard deliberately excludes `.career-ops-web` because an open dashboard can write to it while tests run. The migration fixture can include synthetic web state directly alongside the CV, profile, tracker, reports, logs, plugin state, and any per-file override. Compare relative paths and file bytes before and after switching runtimes, and verify the new runtime still reads the existing tracker and reports. Run this against both a checkout-local workspace and a configured external workspace.

## Prototype candidate

Install a local build into a temporary directory. Invoke the new CLI from outside the source checkout, create or open a synthetic workspace, and take one pasted job description through evaluation to a saved report. Compare the saved result and artifact locations with the equivalent existing workflow. Use the result to refine source layout and packaging decisions.

## Implementation handoff

Once the decisions are recorded, use `/to-spec` and `/to-tickets` for mergeable slices. Start with the compatibility baseline and one working command. Move callers and modules in groups as their replacement workflows are verified. Use deterministic checks for root layout and release artifacts to catch drift.

## Not yet specified

The exact command names, package directories, CLI invocation adapter, contents of the release artifact, and the list of supported commands.

## Out of scope

Changes to scores, generated content, or user data formats unless a separate proposal asks for them. The first prototype exercises one workflow and uses fixture data.
