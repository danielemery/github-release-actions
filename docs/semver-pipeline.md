# Recommended semver consumer pipeline

The [per-action docs](./actions.md) are reference material. This page composes them into the **recommended end-to-end pipeline for a semver consumer that ships a deployable artifact** — the worked examples use a container image. Two production apps run this pipeline; it is the pattern to copy rather than reverse-engineering a consumer.

> [GRA-self](../CONTRIBUTING.md#releasing) is **not** a representative consumer: it ships no artifacts (publishing the release is the deploy), uses the `rc` identifier, and pins its actions to the previous release for bootstrap safety. Use it as a reference for the *actions*, and this page as the reference for an *app consumer*.

## When to use it

Use this when you release with the **semver scheme** and ship a **deployable artifact** (e.g. a container image) that you deploy via **pull-based, exact-version pins** — your infrastructure pulls a pinned `vX.Y.Z` tag. If instead publishing the GitHub release *is* your deployment, with no separate artifact, the simpler shape GRA-self uses is a better fit; see [Releasing](../CONTRIBUTING.md#releasing).

## The shape — five workflows

| Workflow | Trigger | Purpose |
| --- | --- | --- |
| `validate-pr` | `pull_request` (label events) | Gate every PR on having exactly one `semver:*` label. |
| `ci` | `pull_request` | Run your tests. |
| `docker-build` | `pull_request` | Build the image **without pushing**, so Dockerfile breakage surfaces at PR time. |
| `release-candidate` | `pull_request: closed` → `main` (merged) | Build & push the prerelease image, then cut the `vX.Y.Z-unstable.N` prerelease. |
| `release-stable` | `workflow_dispatch` | Promote a chosen prerelease to stable by **retagging** the image and publishing the release. |

Only `validate-pr`, `release-candidate`, and `release-stable` use these actions; `ci` and `docker-build` are conventional scaffolding, described under [Pipeline gating](#pipeline-gating).

## Worked examples

The examples pin the actions to the latest release (`v0.5.1`) — pin to the latest release when you adopt. Images use `ghcr.io` (authenticated with the built-in `GITHUB_TOKEN`); swap the registry and login step for your own if different.

### `validate-pr.yml`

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

### `release-candidate.yml`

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

### `release-stable.yml`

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

## Artifacts & promotion

This is the core of the pipeline; the rest is conventional wiring.

**Tag last.** `create-prerelease` runs only after every artifact has pushed, so a tag never points at a commit whose artifacts failed to publish. With multiple artifacts, the tag job `needs:` all build jobs — again, the invariant is "all artifacts pushed before the tag."

**Promote by retagging — never rebuild.** Promotion ships the bit-for-bit image that was tested as a prerelease. `release-stable` retags the existing prerelease image (`docker buildx imagetools create`, no checkout, no rebuild) as the stable version and `:latest`. The stable version is derived by `perform-pre-release` with `promote-to-stable: true` (`v1.2.3-unstable.4` → `1.2.3`, exposed as `release-version`); strip the leading `v` from the dispatch input to address the prerelease source image. Rebuilding at promotion time would risk base-image or dependency drift and ship something that was never tested.

**Prerelease images are not pruned for you.** `perform-post-release` cleans up the intermediate `-unstable.N` releases and tags, but not the prerelease **images** in your registry. Prune those out of band if you like — but never before promoting them, since promotion retags the existing prerelease image rather than rebuilding it. A registry retention policy that expires prerelease tags too aggressively will break promotion.

**`:latest` is a moving tag.** Retagging to `:latest` is a convenience for self-hosters tracking the newest stable. It assumes monotonic promotion: promoting an older prerelease after a newer stable has shipped regresses `:latest`. Hosted or pinned infrastructure must pin exact `vX.Y.Z` tags and must not rely on `:latest`.

## Reporting the running version inside the app

When images run under `:latest` (or any moving tag) it is otherwise hard to tell which version is live. Every consuming app tends to hit this. `calculate-prerelease-version` exposes both the full `version` and the clean `base-version`, which makes a simple convention possible: bake the clean `base-version` into the image as its default self-reported version, and let a runtime environment override report the exact prerelease version in the environments you control (candidate/staging). Because promotion retags frozen bits, whatever is baked at prerelease time is permanent — so bake the value correct for the widest no-override audience (self-hosters on a stable tag then see a clean `X.Y.Z` with zero configuration), and use the runtime override only where you set it. The variable name and how the app reads it are yours; this is consumer-app convention, not behaviour of these actions.

## Pipeline gating

Conventional CI wiring — adapt it to your project. The first point is the one load-bearing caveat; the rest are defaults these consumers settled on.

- **No merge-commit re-test — only safe with branch protection.** `release-candidate` trusts PR-time CI and does not re-test the merge commit. This is safe **only** if direct pushes to `main` are blocked and `ci`, `docker-build`, and the label gate are *required* status checks. Accepted residual risk: two independently-green PRs can merge into a combined state neither was tested at (mitigate with "require branches to be up to date before merging" if you want it).
- **CI on `pull_request` is sufficient** — the merge event is handled by `release-candidate`, so no `push: main` trigger is needed.
- **`docker-build` builds with `push: false` on `pull_request`** so a broken Dockerfile fails the PR rather than `release-candidate` on merge. It only gates merges if it is a *required* status check — authoring the workflow is not enough.
- **The label-gate triggers include `reopened`** so a reopened PR is re-validated.
- **Concurrency groups** `main` (release-candidate) and `prod-deployment` (release-stable) prevent overlapping releases — see [Race conditions](./actions.md#race-conditions).
