# github-release-actions

Optinionated set of GitHub release actions for tagging and deployments.

Designed to mirror our existing release process where `main` always contains our latest changes but we can promote a specific commit on `main` to production as we see fit.

## The actions

Five composable actions. Full inputs, outputs, and examples are in the [action reference](./docs/actions.md).

| Action | Purpose | Scheme |
| --- | --- | --- |
| [`validate-semver-label`](./docs/actions.md#validate-semver-label) | Fail a PR unless it has exactly one `semver:*` label. | semver only |
| [`calculate-prerelease-version`](./docs/actions.md#calculate-prerelease-version) | Compute the next prerelease version from the label and existing tags. | semver only |
| [`create-prerelease`](./docs/actions.md#create-prerelease) | Create the prerelease tag and GitHub release on the current commit. | both |
| [`perform-pre-release`](./docs/actions.md#perform-pre-release--perform-post-release) | Prepare a release for deployment (draft release, rollback detection, optional promote-to-stable). | both |
| [`perform-post-release`](./docs/actions.md#perform-pre-release--perform-post-release) | Publish the release after deploy and clean up intermediate prereleases. | both |

## Versioning schemes

The actions support two versioning schemes:

- **Date tags** (e.g. `2026-06-12_15_30`): the original and simplest approach. The consuming workflow generates a version string from the current date and passes it to `create-prerelease`.
- **Semver tags** (e.g. `v1.3.0-unstable.0` promoted to `v1.3.0`): the bump type is taken from a `semver:major|minor|patch` label on the PR. Use `validate-semver-label` to gate PRs on having exactly one such label, and `calculate-prerelease-version` to compute the next version from the existing tags.

The core release flow (`create-prerelease`, `perform-pre-release`, `perform-post-release`) works the same with either scheme. `validate-semver-label` and `calculate-prerelease-version` are only relevant for semver tags; if you use date tags they can be ignored.

## Which setup is for me?

- **Date tags** → wire up `create-prerelease`, `perform-pre-release`, and `perform-post-release` using the examples in the [action reference](./docs/actions.md).
- **Semver tags, publish-is-deploy** (no separate artifact — publishing the GitHub release *is* the deployment) → the same three core actions plus the semver pair, with `promote-to-stable` on promotion. This repo releases itself this way; see [Releasing](./CONTRIBUTING.md#releasing) for the worked reference.
- **Semver tags, ships a deployable artifact** (e.g. a container image deployed via pinned `vX.Y.Z`) → follow the [recommended semver consumer pipeline](./docs/semver-pipeline.md). This is the pattern to copy for a real app.

## Prerequisites

- `perform-pre-release` requires an existing GitHub release before its first run (the latest release is used to generate release notes). It's recommended for greenfield projects to push a tag manually for your initial commit and create an auto-generated GitHub release for that tag using the GitHub UI.
- For the semver scheme, create the `semver:major`, `semver:minor` and `semver:patch` labels in your repository so they can be applied to PRs.
- Jobs using `create-prerelease`, `perform-pre-release` or `perform-post-release` need the `contents: write` permission (to write tags and create/update/delete releases). `validate-semver-label` and `calculate-prerelease-version` work with read-only access.
- For the [recommended consumer pipeline](./docs/semver-pipeline.md) there are additional requirements (branch protection, `packages: write`); see its [Pipeline gating](./docs/semver-pipeline.md#pipeline-gating) section.

## Contributing

Local development and how this repository releases itself are documented in [CONTRIBUTING.md](./CONTRIBUTING.md).
