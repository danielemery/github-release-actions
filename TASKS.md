# Bump packages

Bring every dependency up to date before Renovate takes over. Safe updates share
one commit; each breaking update gets its own. One slice at a time: hand off for
review before starting the next. Delete this file when the branch is done.

`node_modules` (production only) and `dist` are committed. For each npm slice:
`npm ci`, make the change, `npm test`, `npm run build`, `npm ci --omit dev`.

- [x] 1. Safe updates: in-range npm packages, `.nvmrc`, `flake.lock`, own action
      pins to v0.5.1
- [x] 2. `actions/checkout` v4 -> v7 (needs runner >= 2.327.1; v7 blocks fork PR
      checkout under `pull_request_target`/`workflow_run`, neither used here)
- [x] 3. `actions/setup-node` v4 -> v7 (automatic npm caching only applies with a
      `packageManager` field, which is not set here)
- [x] 4. `vitest` 4 -> 5
- [x] 5. `@actions/core` 2 -> 3 and `@actions/github` 7 -> 9. Both are ESM-only
      with no `require` export, so the project must move to ESM: `"type":
      "module"` and `.js` extensions on relative imports. One commit, as the
      migration is shared. Clears the `undici`/`@fastify/busboy` audit findings.
- [x] 6. `typescript` 5.9 -> 7.1. Check the emitted `dist` diff.

Held back: `@types/node` stays on 24.x to match the `node24` action runtime. The
Renovate config should restrict it, `.nvmrc` and `nodejs_24` likewise.
