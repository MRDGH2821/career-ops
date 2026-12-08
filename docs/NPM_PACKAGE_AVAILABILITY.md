# npm Package Name Ownership and Availability

Recorded for Issue #5 ("Install and run the CLI from a package"). No package was published as part of this investigation.

## Investigation Results (2026-12-08)

| Package / Scope | Registry Check | Status | Notes |
| --- | --- | --- | --- |
| `career-ops` | `npm view career-ops --json` & `GET https://registry.npmjs.org/career-ops` | **Available (HTTP 404 / E404)** | No published package exists on the npm registry under `career-ops`. |
| `@career-ops/cli` | `npm view @career-ops/cli --json` | **Not found (HTTP 404 / E404)** | No published package exists at `@career-ops/cli`. Note: npm web org/user pages (`www.npmjs.com/org/career-ops`, `www.npmjs.com/~career-ops`) returned HTTP 403 to non-browser requests, so org-scope reservation on npmjs.com should be confirmed in a logged-in browser before publishing under `@career-ops/*`. |
| Existing scaffolder (`scaffolder/package.json`) | `npm view <scaffolder-name> version` | **Published (`1.41.0`)** | Maintained upstream as the legacy release-cloning scaffolder. |

## Packaging Decision

- `apps/cli/package.json` uses `"name": "career-ops"` and exposes `"bin": { "career-ops": "./bin/career-ops.mjs" }` so local tarball installation (`npm pack --workspace=apps/cli` + `npm install -g ./career-ops-*.tgz`) and future `npx career-ops@latest` invocations resolve the `career-ops` command directly.
- Root `package.json` uses `"name": "career-ops-monorepo"` with `"private": true` and `"workspaces": ["apps/*", "packages/*"]` to avoid an npm workspace name collision with `apps/cli`.
- **Pre-publish action required:** Claim and configure `career-ops` (and optionally the `@career-ops` npm org, 2FA/trusted publishing) on npmjs.com from the maintainer account before the first release publish.
