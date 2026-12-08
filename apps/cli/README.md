# career-ops

Standalone CLI package for career-ops.

## Local Installation & Usage

From the repository root:

```bash
npm run build --workspace=apps/cli
npm test --workspace=apps/cli
```

To pack and install locally without Git or a repository clone:

```bash
npm pack --workspace=apps/cli
npm install -g ./career-ops-*.tgz
career-ops --help
career-ops status --json
```
