# Enable Renovate

Prepare the repository for Renovate (self-hosted, `daniel-renovator`). One slice
at a time: hand off for review before starting the next. Delete this file when
the branch is done.

- [x] 1. CI check that the committed `node_modules/` matches the lockfile.
      Renovate updates `package-lock.json` but not `node_modules/`, so without
      this its PRs could pass CI while shipping old packages.
- [x] 2. `renovate.json`, following the conventions in the operator's other
      repos. Keep `.nvmrc`, `@types/node` and `@tsconfig/node24` on 24 (see
      `AGENTS.md`); Renovate's defaults want to replace `@tsconfig/node24` with
      `@tsconfig/node26`.

Do not merge Renovate's onboarding PR (#10): its config has no rules. It is
superseded once `renovate.json` is on `main`.

Possible follow-up, outside this branch: have Renovate refresh `node_modules/`
itself with `postUpgradeTasks`, which needs the command allowed in the Renovate
server's own config.
