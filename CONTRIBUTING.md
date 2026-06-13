# Contributing

## Development

Since the node modules need to be commited to the repo the usual process is:

1. Run `npm ci` to install prod and dev dependencies
2. Make your changes to the ts code in src, including tests
3. Run `npm test` to run the unit tests
4. Run `npm run build` to compile the ts code to js
5. Run `npm ci --omit dev` to remove the dev dependencies
6. Commit the changes to the repo

CI fails if the committed `dist/` does not match a fresh build, so a forgotten build step is caught on the PR.

## Releasing

This repository releases itself using its own actions via the workflows below. The release workflows pin to the **previous** release tag rather than using the local versions, so a broken change cannot break its own release path. `validate-pr.yml` does the opposite deliberately: it runs the local build of `validate-semver-label`, so every PR also smoke-tests the freshly built `dist/`.

GRA-self's own workflows are a working reference for the **actions** and for the **publish-is-deploy** case — there are no build artifacts, so publishing the GitHub release *is* the deployment:

- [`validate-pr.yml`](./.github/workflows/validate-pr.yml) gates every PR on having exactly one `semver:*` label.
- [`release-candidate.yml`](./.github/workflows/release-candidate.yml) cuts a `vX.Y.Z-rc.N` prerelease on every merge to `main`.
- [`release-stable.yml`](./.github/workflows/release-stable.yml) promotes a chosen prerelease to a stable `vX.Y.Z` release via manual dispatch.

> **GRA-self is not a representative consumer.** It deliberately diverges from the [recommended consumer pipeline](./docs/semver-pipeline.md): it uses the `rc` identifier, ships no artifacts (publishing the release is the deployment), and pins to the previous release for bootstrap safety. Don't treat these workflows as the consumer template — they are the reference for the *actions* and the publish-is-deploy case. If you ship and promote a deployable artifact (e.g. a container image), follow the [recommended semver consumer pipeline](./docs/semver-pipeline.md) instead.

The process:

1. Label the PR with `semver:major`, `semver:minor` or `semver:patch` (enforced by the Validate PR workflow).
2. Merge the PR: the Release Candidate workflow cuts the next `vX.Y.Z-rc.N` tag and prerelease automatically.
3. Test the prerelease tag in a downstream project.
4. Run the Release Stable workflow (from any branch), pasting the prerelease version to promote (e.g. `v0.5.0-rc.1`). The stable tag is derived automatically and created on the prerelease's commit, the release is published, and the intermediate rc releases and tags are cleaned up.
5. In a follow-up PR, bump the pinned action versions in the release workflows to the new release.
