# github-release-actions

Optinionated set of GitHub release actions for tagging and deployments.

Designed to mirror our existing release process where `main` always contains our latest changes but we can promote a specific commit on `main` to production as we see fit.

## Versioning schemes

The actions support two versioning schemes:

- **Date tags** (e.g. `2026-06-12_15_30`): the original and simplest approach. The consuming workflow generates a version string from the current date and passes it to `create-prerelease`.
- **Semver tags** (e.g. `v1.3.0-unstable.0` promoted to `v1.3.0`): the bump type is taken from a `semver:major|minor|patch` label on the PR. Use `validate-semver-label` to gate PRs on having exactly one such label, and `calculate-prerelease-version` to compute the next version from the existing tags.

The core release flow (`create-prerelease`, `perform-pre-release`, `perform-post-release`) works the same with either scheme. `validate-semver-label` and `calculate-prerelease-version` are only relevant for semver tags; if you use date tags they can be ignored.

This repository uses the semver scheme to release itself. Its own workflows are a working reference for the **actions** and for the **publish-is-deploy** case — there are no build artifacts, so publishing the GitHub release *is* the deployment. If you ship and promote a deployable artifact (e.g. a container image), follow the [Recommended semver consumer pipeline](#recommended-semver-consumer-pipeline) instead. GRA-self's own workflows are:

- [`validate-pr.yml`](./.github/workflows/validate-pr.yml) gates every PR on having exactly one `semver:*` label.
- [`release-candidate.yml`](./.github/workflows/release-candidate.yml) cuts a `vX.Y.Z-rc.N` prerelease on every merge to `main`.
- [`release-stable.yml`](./.github/workflows/release-stable.yml) promotes a chosen prerelease to a stable `vX.Y.Z` release via manual dispatch.

## Overview

### /create-prerelease

![Diagram explaining the create-prerelease action](./docs/create-prerelease.png)

#### Inputs

| Name              | Required | Description                                                                                       |
| ----------------- | -------- | -------------------------------------------------------------------------------------------------- |
| `release-version` | Yes      | Version string for the release. Used **verbatim** as the tag name.                                 |
| `github-token`    | Yes      | Token used to authenticate with the GitHub API, typically the value of `secrets.GITHUB_TOKEN`.    |

The tag and release are created on the commit the workflow ran on (`github.sha`). Because `release-version` is used verbatim, semver flows must pass the **v-prefixed** `tag`/`base-tag` outputs of `calculate-prerelease-version` — `calculate-prerelease-version` only recognises `v`-prefixed tags, so a bare version here would create a tag invisible to subsequent calculations.

#### Example Usage in a job (date tags)

```yml
jobs:
  example-main:
    runs-on: ubuntu-latest
    permissions:
      contents: write # Write is required to create/update releases AND to write tags
    environment: staging
    steps:
      - name: Generate version based on date
        run: echo "RELEASE_VERSION=$(date '+%Y-%m-%d_%H_%M')" >> $GITHUB_ENV

      - name: Create some artifacts
        run: echo "Some artifacts created using ${{ env.RELEASE_VERSION }}"

      - name: Deploy to staging
        run: echo "Created artifacts deployed to staging environment"

      - name: Create release
        uses: danielemery/github-release-actions/create-prerelease@v0.5.0
        with:
          release-version: ${{ env.RELEASE_VERSION }}
          github-token: ${{ secrets.GITHUB_TOKEN }}
```

#### Example Usage in a job (semver tags)

The same flow, but the version comes from `calculate-prerelease-version` (driven by the merged PR's `semver:*` label) instead of the date.

```yml
on:
  pull_request:
    types: [closed]

jobs:
  example-main:
    if: github.event.pull_request.merged == true
    runs-on: ubuntu-latest
    permissions:
      contents: write # Write is required to create/update releases AND to write tags
    environment: staging
    steps:
      - name: Calculate prerelease version
        uses: danielemery/github-release-actions/calculate-prerelease-version@v0.5.0
        id: calculate_version
        with:
          github-token: ${{ secrets.GITHUB_TOKEN }}

      - name: Create some artifacts
        run: echo "Some artifacts created using ${{ steps.calculate_version.outputs.version }}"

      - name: Deploy to staging
        run: echo "Created artifacts deployed to staging environment"

      - name: Create release
        uses: danielemery/github-release-actions/create-prerelease@v0.5.0
        with:
          # The v-prefixed tag output, NOT the bare version output.
          release-version: ${{ steps.calculate_version.outputs.tag }}
          github-token: ${{ secrets.GITHUB_TOKEN }}
```

### /perform-pre-release & /perform-post-release

![Diagram explaining the perform-pre-release and perform-post-release actions](./docs/perform-pre-post-release.png)

#### perform-pre-release inputs

| Name              | Required | Description                                                                                       |
| ----------------- | -------- | -------------------------------------------------------------------------------------------------- |
| `release-version` | Yes      | The tag name of the target release.                                                                |
| `promote-to-stable` | No     | Set to `true` to promote a semver prerelease to its stable release; the stable tag is derived by stripping the prerelease suffix (e.g. `v1.2.3-rc.2` → `v1.2.3`). See [Promoting a semver prerelease](#promoting-a-semver-prerelease-to-a-stable-release). |
| `github-token`    | Yes      | Token used to authenticate with the GitHub API, typically the value of `secrets.GITHUB_TOKEN`.    |

#### perform-pre-release outputs

| Name                  | Description                                                                    |
| --------------------- | ------------------------------------------------------------------------------ |
| `release-id`          | The numeric github id of the release to be deployed.                           |
| `is-existing-release` | `true` if this is a rollback/roll forward, `false` if this is a new release.   |
| `release-url`         | The Github URL of the release to be deployed.                                  |
| `release-tag`         | The tag name of the release to be deployed. Equal to the `release-version` input except with `promote-to-stable`, where it is the derived stable tag (e.g. `v1.2.3` for input `v1.2.3-rc.2`). |
| `release-version`     | `release-tag` with any leading `v` stripped (e.g. `1.2.3`), for consumers like Docker image tags. |

#### perform-post-release inputs

| Name           | Required | Description                                                                                       |
| -------------- | -------- | -------------------------------------------------------------------------------------------------- |
| `release-id`   | Yes      | The id of the release that has just been deployed.                                                 |
| `github-token` | Yes      | Token used to authenticate with the GitHub API, typically the value of `secrets.GITHUB_TOKEN`.    |

#### Example usage in jobs

```yml
jobs:
  example-prepare-production-deployment:
    runs-on: ubuntu-latest
    permissions:
      contents: write # Write is required to create a draft release
    outputs:
      release-id: ${{ steps.pre_release.outputs.release-id }}
      is-existing-release: ${{ steps.pre_release.outputs.is-existing-release }}
    steps:
      - name: Perform pre-release actions
        uses: danielemery/github-release-actions/perform-pre-release@v0.5.0
        id: pre_release
        with:
          github-token: ${{ secrets.GITHUB_TOKEN }}
          release-version: ${{github.ref_name}}

  example-deploy-production:
    runs-on: ubuntu-latest
    needs: prepare-production-deployment
    permissions:
      contents: write # Write is required to delete intermediate releases and publish the final release
    environment: production
    steps:
      - name: Deploy to Production
        run: echo "Deployed ${{github.ref_name}} to production"

      - name: Perform post-release actions
        uses: danielemery/github-release-actions/perform-post-release@v0.5.0
        with:
          github-token: ${{ secrets.GITHUB_TOKEN }}
          release-id: ${{ needs.prepare-production-deployment.outputs.release-id }}
```

#### Promoting a semver prerelease to a stable release

With date tags the production release keeps the tag it was given at prerelease time, so the two actions above are enough. With semver tags the promotion should instead produce a clean `vX.Y.Z` tag: pass the prerelease tag as `release-version` and set `promote-to-stable`, and the stable tag is derived automatically:

```yml
- name: Perform pre-release actions
  uses: danielemery/github-release-actions/perform-pre-release@v0.5.0
  id: pre_release
  with:
    github-token: ${{ secrets.GITHUB_TOKEN }}
    release-version: v1.1.0-rc.2 # typically a workflow_dispatch input
    promote-to-stable: true # releases as v1.1.0
```

The end-user flow this enables: browse the releases page, copy the prerelease version to promote, paste it into a `workflow_dispatch` input, run. The draft release is created with the stable tag name, anchored to the prerelease's commit. The stable tag itself does not exist until `perform-post-release` publishes the draft — GitHub creates it at that moment — so an aborted deployment leaves no stray stable tag behind. `perform-post-release` also cleans up the intermediate `-{identifier}.N` releases and their tags as part of the promotion, and the generated release notes reference the stable tag.

### /validate-semver-label

Fails unless the PR has exactly one `semver:major`, `semver:minor`, or `semver:patch` label. Intended as an early gate on pull requests so a missing or ambiguous label is caught before merge rather than at release time.

#### Inputs

| Name              | Required | Description                                                                                                                  |
| ----------------- | -------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `github-token`    | Yes      | Token used to construct the API client for the shared action context. The action itself makes no API calls.                 |
| `labels-override` | No       | Override the PR-labels lookup with an explicit list (newline- or comma-separated). When set, event labels are ignored.       |

#### Outputs

| Name   | Description                                     |
| ------ | ----------------------------------------------- |
| `bump` | The validated bump type (major, minor, patch). |

#### Example Usage in a job

```yml
on:
  pull_request:
    types: [opened, labeled, unlabeled, synchronize]

jobs:
  example-validate-label:
    runs-on: ubuntu-latest
    steps:
      - name: Validate semver label
        uses: danielemery/github-release-actions/validate-semver-label@v0.5.0
        with:
          github-token: ${{ secrets.GITHUB_TOKEN }}
```

### /calculate-prerelease-version

Calculates the next prerelease version from the PR's `semver:*` label (or an explicit `bump` input) and the repository's existing tags, producing versions like `v1.2.4-unstable.0`. Tags are listed via the GitHub API, so the consumer's checkout does not need `fetch-depth: 0`.

#### Inputs

| Name                    | Required | Description                                                                                                                  |
| ----------------------- | -------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `github-token`          | Yes      | Token used to list repository tags via the GitHub API.                                                                       |
| `bump`                  | No       | Override the PR-label lookup with an explicit bump type (major\|minor\|patch). When set, `semver:*` labels are ignored.      |
| `prerelease-identifier` | No       | Identifier between the base version and counter, producing `v{base}-{id}.N` (e.g. unstable, beta, rc). Defaults to unstable. |

#### Outputs

| Name             | Description                                                                |
| ---------------- | -------------------------------------------------------------------------- |
| `version`        | Full prerelease version, bare (e.g. `1.2.3-unstable.0`).                   |
| `tag`            | Full prerelease version, v-prefixed (e.g. `v1.2.3-unstable.0`).            |
| `base-version`   | Base version without prerelease suffix, bare (e.g. `1.2.3`).               |
| `base-tag`       | Base version without prerelease suffix, v-prefixed (e.g. `v1.2.3`).        |
| `bump`           | The bump detected from labels or input (major, minor, patch).              |
| `effective-bump` | The bump the resulting version represents relative to the latest stable release (see below). |

#### Clamp-up behaviour and `effective-bump`

If a prerelease line is already in flight with a higher base than the one this PR's bump would produce, the action adopts the in-flight base and continues its sequence rather than starting a divergent lower line (a warning is logged when this happens). For example, with latest stable `v1.2.3` and an in-flight `v1.3.0-unstable.0`, a `semver:patch` PR yields `v1.3.0-unstable.1` — not `v1.2.4-unstable.0`.

`effective-bump` reports the bump the resulting version actually represents relative to the latest stable release. It usually equals `bump`, but is higher when an in-flight base is adopted (in the example above: `bump=patch`, `effective-bump=minor`). A computed base that is higher than the in-flight one (e.g. a major bump) supersedes the in-flight line instead and is not clamped.

#### Example Usage in a job

```yml
jobs:
  example-calculate-version:
    runs-on: ubuntu-latest
    steps:
      - name: Calculate prerelease version
        uses: danielemery/github-release-actions/calculate-prerelease-version@v0.5.0
        id: calculate_version
        with:
          github-token: ${{ secrets.GITHUB_TOKEN }}

      - name: Use the calculated version
        run: echo "Next prerelease is ${{ steps.calculate_version.outputs.tag }}"
```

## Recommended semver consumer pipeline

The per-action docs above are reference material. This section composes them into the **recommended end-to-end pipeline for a semver consumer that ships a deployable artifact** — the worked examples use a container image. Two production apps run this pipeline; it is the pattern to copy rather than reverse-engineering a consumer.

GRA-self is **not** a representative consumer: it ships no artifacts (publishing the release is the deploy), uses the `rc` identifier, and pins its actions to the previous release for bootstrap safety. Use it as a reference for the *actions*, and this section as the reference for an *app consumer* — see [Releasing](#releasing).

### When to use it

Use this when you release with the **semver scheme** and ship a **deployable artifact** (e.g. a container image) that you deploy via **pull-based, exact-version pins** — your infrastructure pulls a pinned `vX.Y.Z` tag. If instead publishing the GitHub release *is* your deployment, with no separate artifact, the simpler shape GRA-self uses is a better fit; see [Releasing](#releasing).

### The shape — five workflows

| Workflow | Trigger | Purpose |
| --- | --- | --- |
| `validate-pr` | `pull_request` (label events) | Gate every PR on having exactly one `semver:*` label. |
| `ci` | `pull_request` | Run your tests. |
| `docker-build` | `pull_request` | Build the image **without pushing**, so Dockerfile breakage surfaces at PR time. |
| `release-candidate` | `pull_request: closed` → `main` (merged) | Build & push the prerelease image, then cut the `vX.Y.Z-unstable.N` prerelease. |
| `release-stable` | `workflow_dispatch` | Promote a chosen prerelease to stable by **retagging** the image and publishing the release. |

Only `validate-pr`, `release-candidate`, and `release-stable` use these actions; `ci` and `docker-build` are conventional scaffolding, described under [Pipeline gating](#pipeline-gating).

### Worked examples

The examples pin the actions to the latest release (`v0.5.1`) — pin to the latest release when you adopt. Images use `ghcr.io` (authenticated with the built-in `GITHUB_TOKEN`); swap the registry and login step for your own if different.

#### `validate-pr.yml`

```yml
name: Validate PR

on:
  pull_request:
    types: [opened, reopened, labeled, unlabeled, synchronize]

jobs:
  validate-semver-label:
    runs-on: ubuntu-latest
    steps:
      - name: Validate semver label
        uses: danielemery/github-release-actions/validate-semver-label@v0.5.1
        with:
          github-token: ${{ secrets.GITHUB_TOKEN }}
```

#### `release-candidate.yml`

```yml
name: Release Candidate

on:
  pull_request:
    types: [closed]
    branches: [main]

concurrency:
  group: "main"

jobs:
  release:
    if: github.event.pull_request.merged == true
    runs-on: ubuntu-latest
    permissions:
      contents: write
      packages: write
    steps:
      - uses: actions/checkout@v6

      - name: Calculate prerelease version
        id: version
        uses: danielemery/github-release-actions/calculate-prerelease-version@v0.5.1
        with:
          prerelease-identifier: unstable
          github-token: ${{ secrets.GITHUB_TOKEN }}

      - name: Log in to GHCR
        uses: docker/login-action@v4
        with:
          registry: ghcr.io
          username: ${{ github.actor }}
          password: ${{ secrets.GITHUB_TOKEN }}

      # Tagged with the FULL prerelease version (outputs.version).
      - name: Build and push Docker image
        uses: docker/build-push-action@v7
        with:
          context: .
          push: true
          tags: ghcr.io/${{ github.repository }}:${{ steps.version.outputs.version }}

      # LAST: the tag is created only after the image has pushed.
      - name: Create prerelease
        uses: danielemery/github-release-actions/create-prerelease@v0.5.1
        with:
          release-version: ${{ steps.version.outputs.tag }}
          github-token: ${{ secrets.GITHUB_TOKEN }}
```

> **Multiple artifacts:** each artifact becomes its own build/push job, and the `create-prerelease` job `needs:` all of them. The invariant is "every artifact is pushed before the tag exists," not a fixed job count.

#### `release-stable.yml`

```yml
name: Release Stable

on:
  workflow_dispatch:
    inputs:
      prerelease_version:
        description: 'Prerelease version to promote (e.g., v1.2.3-unstable.2)'
        required: true
        type: string

concurrency:
  group: "prod-deployment"

jobs:
  release-stable:
    runs-on: ubuntu-latest
    permissions:
      contents: write
      packages: write
    steps:
      # Derives the stable tag (v1.2.3-unstable.2 -> v1.2.3) and exposes it as
      # release-version (bare, no leading v).
      - name: Perform pre-release actions
        id: pre_release
        uses: danielemery/github-release-actions/perform-pre-release@v0.5.1
        with:
          release-version: ${{ inputs.prerelease_version }}
          promote-to-stable: 'true'
          github-token: ${{ secrets.GITHUB_TOKEN }}

      - name: Log in to GHCR
        uses: docker/login-action@v4
        with:
          registry: ghcr.io
          username: ${{ github.actor }}
          password: ${{ secrets.GITHUB_TOKEN }}

      # Retag the bit-for-bit prerelease image as the stable version and :latest.
      # No checkout, no rebuild.
      - name: Retag image with the stable version
        env:
          RC_TAG: ${{ inputs.prerelease_version }}
          STABLE: ${{ steps.pre_release.outputs.release-version }}
        run: |
          RC="${RC_TAG#v}"
          docker buildx imagetools create \
            --tag "ghcr.io/${{ github.repository }}:${STABLE}" \
            --tag "ghcr.io/${{ github.repository }}:latest" \
            "ghcr.io/${{ github.repository }}:${RC}"

      - name: Perform post-release actions
        uses: danielemery/github-release-actions/perform-post-release@v0.5.1
        with:
          release-id: ${{ steps.pre_release.outputs.release-id }}
          github-token: ${{ secrets.GITHUB_TOKEN }}
```

The workflow itself does not deploy: it promotes the image and publishes the release. Your infrastructure rolls out the new stable version by pulling the pinned `vX.Y.Z` (or `:latest`) tag — publishing the GitHub release is the promotion signal, not the deployment.

### Artifacts & promotion

This is the core of the pipeline; the rest is conventional wiring.

**Tag last.** `create-prerelease` runs only after every artifact has pushed, so a tag never points at a commit whose artifacts failed to publish. With multiple artifacts, the tag job `needs:` all build jobs — again, the invariant is "all artifacts pushed before the tag."

**Promote by retagging — never rebuild.** Promotion ships the bit-for-bit image that was tested as a prerelease. `release-stable` retags the existing prerelease image (`docker buildx imagetools create`, no checkout, no rebuild) as the stable version and `:latest`. The stable version is derived by `perform-pre-release` with `promote-to-stable: true` (`v1.2.3-unstable.4` → `1.2.3`, exposed as `release-version`); strip the leading `v` from the dispatch input to address the prerelease source image. Rebuilding at promotion time would risk base-image or dependency drift and ship something that was never tested.

**Prerelease images are not pruned for you.** `perform-post-release` cleans up the intermediate `-unstable.N` releases and tags, but not the prerelease **images** in your registry. Prune those out of band if you like — but never before promoting them, since promotion retags the existing prerelease image rather than rebuilding it. A registry retention policy that expires prerelease tags too aggressively will break promotion.

**`:latest` is a moving tag.** Retagging to `:latest` is a convenience for self-hosters tracking the newest stable. It assumes monotonic promotion: promoting an older prerelease after a newer stable has shipped regresses `:latest`. Hosted or pinned infrastructure must pin exact `vX.Y.Z` tags and must not rely on `:latest`.

> **Optional — report the running version inside the app.** When images run under `:latest` (or any moving tag) it is otherwise hard to tell which version is live. `calculate-prerelease-version` exposes both the full `version` and the clean `base-version`, which makes a simple convention possible: bake the clean `base-version` into the image as its default self-reported version, and let a runtime environment override report the exact prerelease version in the environments you control (candidate/staging). Because promotion retags frozen bits, whatever is baked at prerelease time is permanent — so bake the value correct for the widest no-override audience (self-hosters on a stable tag then see a clean `X.Y.Z` with zero configuration), and use the runtime override only where you set it. The variable name and how the app reads it are yours; this is consumer-app convention, not behaviour of these actions.

### Pipeline gating

Conventional CI wiring — adapt it to your project. The first point is the one load-bearing caveat; the rest are defaults these consumers settled on.

- **No merge-commit re-test — only safe with branch protection.** `release-candidate` trusts PR-time CI and does not re-test the merge commit. This is safe **only** if direct pushes to `main` are blocked and `ci`, `docker-build`, and the label gate are *required* status checks. Accepted residual risk: two independently-green PRs can merge into a combined state neither was tested at (mitigate with "require branches to be up to date before merging" if you want it).
- **CI on `pull_request` is sufficient** — the merge event is handled by `release-candidate`, so no `push: main` trigger is needed.
- **`docker-build` builds with `push: false` on `pull_request`** so a broken Dockerfile fails the PR rather than `release-candidate` on merge. It only gates merges if it is a *required* status check — authoring the workflow is not enough.
- **The label-gate triggers include `reopened`** so a reopened PR is re-validated.
- **Concurrency groups** `main` (release-candidate) and `prod-deployment` (release-stable) prevent overlapping releases — see [Race Conditions](#race-conditions).

## Implementation notes

### Race Conditions

In order to prevent race conditions when either two PRs are merged to main at the same time or two people trigger a release at the same time it's recommended to use the `concurrency` flag in your workflows. Note that github only allows 1 pending and one active job per concurrency group so if 3 jobs are run concurrently the middle job will be "failed".

For the merge to main case you can use the below.

```yml
concurrency:
  group: "main"
```

For the release trigger case you can use the below.

```yml
concurrency:
  group: "prod-deployment"
```

## Prerequisites

- `perform-pre-release` requires an existing GitHub release before its first run (the latest release is used to generate release notes). It's recommended for greenfield projects to push a tag manually for your initial commit and create an auto-generated GitHub release for that tag using the GitHub UI.
- For the semver scheme, create the `semver:major`, `semver:minor` and `semver:patch` labels in your repository so they can be applied to PRs.
- Jobs using `create-prerelease`, `perform-pre-release` or `perform-post-release` need the `contents: write` permission (to write tags and create/update/delete releases). `validate-semver-label` and `calculate-prerelease-version` work with read-only access.
- For the [recommended consumer pipeline](#recommended-semver-consumer-pipeline): protect `main` — block direct pushes and require `ci`, `docker-build`, and the label gate as status checks. This is what makes the "no merge-commit re-test" model safe. Jobs that push images additionally need `packages: write`. Optionally, have Renovate auto-label its PRs `semver:patch` so dependency PRs pass the label gate without manual labelling.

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

This repository releases itself using its own actions via the workflows linked in [Versioning schemes](#versioning-schemes). The release workflows pin to the **previous** release tag rather than using the local versions, so a broken change cannot break its own release path. `validate-pr.yml` does the opposite deliberately: it runs the local build of `validate-semver-label`, so every PR also smoke-tests the freshly built `dist/`.

GRA-self deliberately diverges from the [recommended consumer pipeline](#recommended-semver-consumer-pipeline): it uses the `rc` identifier, ships no artifacts (publishing the release is the deployment), and pins to the previous release for bootstrap safety. Don't treat these workflows as the consumer template — they are the reference for the *actions* and the publish-is-deploy case.

The process:

1. Label the PR with `semver:major`, `semver:minor` or `semver:patch` (enforced by the Validate PR workflow).
2. Merge the PR: the Release Candidate workflow cuts the next `vX.Y.Z-rc.N` tag and prerelease automatically.
3. Test the prerelease tag in a downstream project.
4. Run the Release Stable workflow (from any branch), pasting the prerelease version to promote (e.g. `v0.5.0-rc.1`). The stable tag is derived automatically and created on the prerelease's commit, the release is published, and the intermediate rc releases and tags are cleaned up.
5. In a follow-up PR, bump the pinned action versions in the release workflows to the new release.
