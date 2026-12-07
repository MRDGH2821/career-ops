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

## First design round

1. **Workflow owner.** The recommendation is for the installed `career-ops` command to take a supported workflow from input to the saved result. It can invoke an installed coding agent for evaluation. An initial evaluation flow should be usable from an ordinary terminal.
2. **Existing workspaces.** The recommendation is to let the user explicitly select their current workspace directory and use it in place. Use `init` to create a new workspace. Existing data and per-file overrides must resolve to the same locations as before.

Both recommendations are open for discussion.

## Decisions to resolve

| Decision | Proposed starting point | Depends on |
| --- | --- | --- |
| CLI command surface | Decide which workflows the installed CLI runs directly, and how it uses an agent. Existing source paths, command entry points, and docs links may change. | None |
| First-run experience | Install the CLI, create or open a workspace, and evaluate one pasted job description with a supported coding agent already installed. Use a synthetic CV and JD for the prototype. | None |
| Compatibility baseline | Record workflow results, existing data paths, split-root use, skill discovery, integrations, and install, update, and rollback. Compare results through the agreed entry points. Record existing failures on the fork base so the migration can be compared against it. | CLI command surface |
| Runtime and data ownership | Keep the installed runtime replaceable. Keep the workspace user-owned. Decide how the CLI, agent integrations, and UI surfaces locate the same runtime and workspace. | First-run experience, CLI command surface |
| Source and release layout | Give each group of files a clear owner. Start with the existing Node, web, and Go toolchains. Choose workspace tooling and release grouping when the prototype exposes a concrete need. | Runtime and data ownership |
| Upgrade and rollback | Check a fresh install and an existing workspace. Verify artifact paths and user-file hashes before and after replacing or rolling back the runtime. | Compatibility baseline, Runtime and data ownership |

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
