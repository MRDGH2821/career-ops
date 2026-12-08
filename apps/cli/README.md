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
career-ops init /path/to/new-workspace --agent claude --name "Ada Lovelace" --target-roles "Backend Engineer" --yes
career-ops open /path/to/workspace --backup --yes
career-ops agent
career-ops agent check evaluate --agent claude
career-ops deps
career-ops status --json
career-ops status --workspace /path/to/other-workspace --agent codex --json
```
