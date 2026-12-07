# Migration baseline

This baseline records behavior at fork commit `3d27151a222700ce6ba848615512a9a24a85702c` for [issue #4](https://github.com/MRDGH2821/career-ops/issues/4). All workspace content in these checks is synthetic.

## Workspace paths and content

Run `node --test tests/migration-baseline.test.mjs`. The fixture copies the current path resolver into disposable checkout-local, external, and Claude plugin layouts. It verifies the resolved data root and tracker, including a relative marker and relative root and tracker overrides. It checks the user-file paths and SHA-256 values in [migration-baseline-hashes.json](fixtures/migration-baseline-hashes.json) before and after resolving the paths.

The fixture includes the CV, profile, CV facts, plugin configuration and lock, tracker, pending tracker addition, evaluation report, private plugin file, and web chat, CV draft, and run state. The shared [data-root guard](data-root-guard.mjs) supplies the snapshot for its guarded paths. The fixture also hashes the remaining fixture files, including web state, which the shared guard excludes during normal test runs.

## Representative workflow results

These existing suites passed on the baseline commit. Run each through `node test-all.mjs --only <name>` to reproduce the result.

| Suite | Baseline behavior |
| --- | --- |
| `split-root.test.mjs` | An evaluation uses the external workspace CV and profile, reads system modes from the checkout, and writes the next report in the external workspace. The same selection applies to other tested entry points. |
| `persist-evaluation-exclusive.test.mjs` | An evaluation save writes its report and tracker addition. Existing artifacts, symlinks, and partial writes are handled without overwriting unrelated files. |
| `scan-workplace-filter-source-row.test.mjs` | The scan counts the fixture's on-site posting in the appropriate filter column and preserves the per-source total. |
| `generate-pdf-fact-gate-workspace.test.mjs` | PDF generation checks the CV against the workspace selected by the tracker. The fixture uses a Playwright stub. |
| `merge-tracker-cli-roots.test.mjs` | The tracker merge uses system code from the checkout and PDF data from the external workspace. Help does not alter tracker data. |

The existing `tests/updater-rollback-target-manifest.test.mjs` exercises real rollback in disposable Git repositories and compares protected user bytes. `tests/data-root-guard.test.mjs` covers snapshot behavior. Neither replaces a future end-to-end migration test against the new distribution.

## Full-suite result

The full quick suite was run on the baseline checkout using Node.js 26.14.0 with `node test-all.mjs --quick --jobs 4`. It reported 29,483 passed, one failed, and 28 warnings. The command skips the dashboard build. The new migration fixture was run separately because it was added after this run began.

The web unit-suite check reported two failures. A separate rerun identified `web/tests/lib/apply-rerun-keeps-edits.test.mjs` and `web/tests/lib/apply-unlabeled-radios.test.mjs`. Both require Google Chrome at `/opt/google/chrome/chrome`, which was absent in this environment.
