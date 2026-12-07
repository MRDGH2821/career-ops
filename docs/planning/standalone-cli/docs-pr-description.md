## What does this PR do?

Moves the per-source scan summary guide into `docs/scanning/`. The old URL points to the moved guide, and the provider guide links to its new location.

## Related issue

[career-ops-hq/career-ops#7799](https://github.com/career-ops-hq/career-ops/issues/7799), first documentation change.

## Type of change

- [x] Documentation / translation

## Evidence

- Before, the scan summary guide lived directly under `docs/`. After the move, both the original URL and the provider guide lead to the new location.
- Checked all three links, including the return link to the `providerStats` section, and confirmed the moved text matches the original apart from that relative link.
- The scanner regression suite passed both cases. `git diff --check` passed.
- The updater manifest coverage check passed. The full local suite reported failures in unrelated CLI checks.

## Merge danger

Two-way door. The change is limited to documentation and one test comment.

assisted by GPT-6 via Codex
