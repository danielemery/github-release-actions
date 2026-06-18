# Action reference

Per-action inputs, outputs, and minimal examples for each of the five actions. For the recommended end-to-end pipeline that composes them, see [the semver consumer pipeline](./semver-pipeline.md).

- [`create-prerelease`](#create-prerelease)
- [`perform-pre-release` & `perform-post-release`](#perform-pre-release--perform-post-release)
- [`validate-semver-label`](#validate-semver-label)
- [`calculate-prerelease-version`](#calculate-prerelease-version)
- [Race conditions](#race-conditions)

## create-prerelease

Every merge to `main` deploys to staging and then cuts a prerelease tag (versioned from `release-version` — e.g. the current UTC date/time), so prereleases pile up as a chain on `main`. Production keeps running the last *promoted* release until [`perform-pre-release`](#perform-pre-release--perform-post-release) promotes one.

```mermaid
flowchart LR
  C1["2024-01-03_12_34<br/><b>latest</b> · on production"]
  C2["2024-01-05_23_34<br/>prerelease"]
  C3["2024-01-06_08_41<br/>prerelease · on staging"]
  C1 -->|merge to main| C2 -->|merge to main| C3
```

### Inputs

| Name              | Required | Description                                                                                       |
| ----------------- | -------- | -------------------------------------------------------------------------------------------------- |
| `release-version` | Yes      | Version string for the release. Used **verbatim** as the tag name.                                 |
| `github-token`    | Yes      | Token used to authenticate with the GitHub API, typically the value of `secrets.GITHUB_TOKEN`.    |

The tag and release are created on the commit the workflow ran on (`github.sha`). Because `release-version` is used verbatim, semver flows must pass the **v-prefixed** `tag`/`base-tag` outputs of `calculate-prerelease-version` — `calculate-prerelease-version` only recognises `v`-prefixed tags, so a bare version here would create a tag invisible to subsequent calculations.

### Example Usage in a job (date tags)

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
        uses: danielemery/github-release-actions/create-prerelease@v0.5.1
        with:
          release-version: ${{ env.RELEASE_VERSION }}
          github-token: ${{ secrets.GITHUB_TOKEN }}
```

### Example Usage in a job (semver tags)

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
        uses: danielemery/github-release-actions/calculate-prerelease-version@v0.5.1
        id: calculate_version
        with:
          github-token: ${{ secrets.GITHUB_TOKEN }}

      - name: Create some artifacts
        run: echo "Some artifacts created using ${{ steps.calculate_version.outputs.version }}"

      - name: Deploy to staging
        run: echo "Created artifacts deployed to staging environment"

      - name: Create release
        uses: danielemery/github-release-actions/create-prerelease@v0.5.1
        with:
          # The v-prefixed tag output, NOT the bare version output.
          release-version: ${{ steps.calculate_version.outputs.tag }}
          github-token: ${{ secrets.GITHUB_TOKEN }}
```

## perform-pre-release & perform-post-release

The two actions wrap a production deployment: run `perform-pre-release` just before deploying the chosen release, and `perform-post-release` just after. In between, your own pipeline deploys to production (gate it with an approval).

```mermaid
flowchart TD
  A["perform-pre-release(target)"] --> B{"does the release<br/>already exist?"}
  B -->|"no — new release"| C["draft a release anchored<br/>to the target's commit"]
  B -->|"yes — rollback / rollforward"| D["nothing to draft, continue"]
  C --> E["deploy the target to production<br/>(your pipeline; gate with approval)"]
  D --> E
  E --> F["perform-post-release(release-id)"]
  F --> G["delete the prereleases bundled<br/>into this release, and their tags"]
  G --> H["point the 'latest' release at the target"]
```

A failed deploy leaves the draft from `perform-pre-release` behind; delete it before retrying.

The three scenarios below all start from the prerelease chain produced above: `latest 2024-01-03_12_34`, with prereleases `2024-01-05_23_34` and `2024-01-06_08_41`. (`latest` = current stable, `rel` = superseded stable, `pre` = prerelease.)

**Example 1 — promote an intermediate prerelease (`2024-01-05_23_34`)**

```mermaid
flowchart LR
  B1["<b>before</b><br/>latest 2024-01-03_12_34<br/>pre 2024-01-05_23_34<br/>pre 2024-01-06_08_41"]
  A1["<b>after</b><br/>rel 2024-01-03_12_34<br/><b>latest 2024-01-05_23_34</b><br/>pre 2024-01-06_08_41"]
  B1 -->|"promote 2024-01-05_23_34 · delete its prerelease"| A1
```

**Example 2 — promote the head prerelease (`2024-01-06_08_41`)**

```mermaid
flowchart LR
  B2["<b>before</b><br/>latest 2024-01-03_12_34<br/>pre 2024-01-05_23_34<br/>pre 2024-01-06_08_41"]
  A2["<b>after</b><br/>rel 2024-01-03_12_34<br/><b>latest 2024-01-06_08_41</b>"]
  B2 -->|"promote 2024-01-06_08_41 · delete prereleases 05_23_34 + 06_08_41 and their tags"| A2
```

The draft's notes cover every prerelease since the last stable — here both `2024-01-05_23_34` and `2024-01-06_08_41`.

**Example 3 — roll back to an existing release (`2024-01-03_12_34`)**

```mermaid
flowchart LR
  B3["<b>before</b><br/>rel 2024-01-03_12_34<br/>latest 2024-01-06_08_41"]
  A3["<b>after</b><br/><b>latest 2024-01-03_12_34</b><br/>rel 2024-01-06_08_41"]
  B3 -->|"re-deploy 2024-01-03_12_34 · already exists, no draft"| A3
```

A rollforward back to `2024-01-06_08_41` uses the exact same steps.

### perform-pre-release inputs

| Name              | Required | Description                                                                                       |
| ----------------- | -------- | -------------------------------------------------------------------------------------------------- |
| `release-version` | Yes      | The tag name of the target release.                                                                |
| `promote-to-stable` | No     | Set to `true` to promote a semver prerelease to its stable release; the stable tag is derived by stripping the prerelease suffix (e.g. `v1.2.3-rc.2` → `v1.2.3`). See [Promoting a semver prerelease](#promoting-a-semver-prerelease-to-a-stable-release). |
| `github-token`    | Yes      | Token used to authenticate with the GitHub API, typically the value of `secrets.GITHUB_TOKEN`.    |

### perform-pre-release outputs

| Name                  | Description                                                                    |
| --------------------- | ------------------------------------------------------------------------------ |
| `release-id`          | The numeric github id of the release to be deployed.                           |
| `is-existing-release` | `true` if this is a rollback/roll forward, `false` if this is a new release.   |
| `release-url`         | The Github URL of the release to be deployed.                                  |
| `release-tag`         | The tag name of the release to be deployed. Equal to the `release-version` input except with `promote-to-stable`, where it is the derived stable tag (e.g. `v1.2.3` for input `v1.2.3-rc.2`). |
| `release-version`     | `release-tag` with any leading `v` stripped (e.g. `1.2.3`), for consumers like Docker image tags. |

### perform-post-release inputs

| Name           | Required | Description                                                                                       |
| -------------- | -------- | -------------------------------------------------------------------------------------------------- |
| `release-id`   | Yes      | The id of the release that has just been deployed.                                                 |
| `github-token` | Yes      | Token used to authenticate with the GitHub API, typically the value of `secrets.GITHUB_TOKEN`.    |

### Example usage in jobs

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
        uses: danielemery/github-release-actions/perform-pre-release@v0.5.1
        id: pre_release
        with:
          github-token: ${{ secrets.GITHUB_TOKEN }}
          release-version: ${{github.ref_name}}

  example-deploy-production:
    runs-on: ubuntu-latest
    needs: example-prepare-production-deployment
    permissions:
      contents: write # Write is required to delete intermediate releases and publish the final release
    environment: production
    steps:
      - name: Deploy to Production
        run: echo "Deployed ${{github.ref_name}} to production"

      - name: Perform post-release actions
        uses: danielemery/github-release-actions/perform-post-release@v0.5.1
        with:
          github-token: ${{ secrets.GITHUB_TOKEN }}
          release-id: ${{ needs.example-prepare-production-deployment.outputs.release-id }}
```

### Promoting a semver prerelease to a stable release

With date tags the production release keeps the tag it was given at prerelease time, so the two actions above are enough. With semver tags the promotion should instead produce a clean `vX.Y.Z` tag: pass the prerelease tag as `release-version` and set `promote-to-stable`, and the stable tag is derived automatically:

```yml
- name: Perform pre-release actions
  uses: danielemery/github-release-actions/perform-pre-release@v0.5.1
  id: pre_release
  with:
    github-token: ${{ secrets.GITHUB_TOKEN }}
    release-version: v1.1.0-rc.2 # typically a workflow_dispatch input
    promote-to-stable: true # releases as v1.1.0
```

The end-user flow this enables: browse the releases page, copy the prerelease version to promote, paste it into a `workflow_dispatch` input, run. The draft release is created with the stable tag name, anchored to the prerelease's commit. The stable tag itself does not exist until `perform-post-release` publishes the draft — GitHub creates it at that moment — so an aborted deployment leaves no stray stable tag behind. `perform-post-release` also cleans up the intermediate `-{identifier}.N` releases and their tags as part of the promotion, and the generated release notes reference the stable tag.

## validate-semver-label

Fails unless the PR has exactly one `semver:major`, `semver:minor`, or `semver:patch` label. Intended as an early gate on pull requests so a missing or ambiguous label is caught before merge rather than at release time.

### Inputs

| Name              | Required | Description                                                                                                                  |
| ----------------- | -------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `github-token`    | Yes      | Token used to construct the API client for the shared action context. The action itself makes no API calls.                 |
| `labels-override` | No       | Override the PR-labels lookup with an explicit list (newline- or comma-separated). When set, event labels are ignored.       |

### Outputs

| Name   | Description                                     |
| ------ | ----------------------------------------------- |
| `bump` | The validated bump type (major, minor, patch). |

### Example Usage in a job

```yml
on:
  pull_request:
    types: [opened, labeled, unlabeled, synchronize]

jobs:
  example-validate-label:
    runs-on: ubuntu-latest
    steps:
      - name: Validate semver label
        uses: danielemery/github-release-actions/validate-semver-label@v0.5.1
        with:
          github-token: ${{ secrets.GITHUB_TOKEN }}
```

## calculate-prerelease-version

Calculates the next prerelease version from the PR's `semver:*` label (or an explicit `bump` input) and the repository's existing tags, producing versions like `v1.2.4-unstable.0`. Tags are listed via the GitHub API, so the consumer's checkout does not need `fetch-depth: 0`.

### Inputs

| Name                    | Required | Description                                                                                                                  |
| ----------------------- | -------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `github-token`          | Yes      | Token used to list repository tags via the GitHub API.                                                                       |
| `bump`                  | No       | Override the PR-label lookup with an explicit bump type (major\|minor\|patch). When set, `semver:*` labels are ignored.      |
| `prerelease-identifier` | No       | Identifier between the base version and counter, producing `v{base}-{id}.N` (e.g. unstable, beta, rc). Defaults to unstable. |

### Outputs

| Name             | Description                                                                |
| ---------------- | -------------------------------------------------------------------------- |
| `version`        | Full prerelease version, bare (e.g. `1.2.3-unstable.0`).                   |
| `tag`            | Full prerelease version, v-prefixed (e.g. `v1.2.3-unstable.0`).            |
| `base-version`   | Base version without prerelease suffix, bare (e.g. `1.2.3`).               |
| `base-tag`       | Base version without prerelease suffix, v-prefixed (e.g. `v1.2.3`).        |
| `bump`           | The bump detected from labels or input (major, minor, patch).              |
| `effective-bump` | The bump the resulting version represents relative to the latest stable release (see below). |

### Clamp-up behaviour and `effective-bump`

If a prerelease line is already in flight with a higher base than the one this PR's bump would produce, the action adopts the in-flight base and continues its sequence rather than starting a divergent lower line (a warning is logged when this happens). For example, with latest stable `v1.2.3` and an in-flight `v1.3.0-unstable.0`, a `semver:patch` PR yields `v1.3.0-unstable.1` — not `v1.2.4-unstable.0`.

`effective-bump` reports the bump the resulting version actually represents relative to the latest stable release. It usually equals `bump`, but is higher when an in-flight base is adopted (in the example above: `bump=patch`, `effective-bump=minor`). A computed base that is higher than the in-flight one (e.g. a major bump) supersedes the in-flight line instead and is not clamped.

### Example Usage in a job

```yml
jobs:
  example-calculate-version:
    runs-on: ubuntu-latest
    steps:
      - name: Calculate prerelease version
        uses: danielemery/github-release-actions/calculate-prerelease-version@v0.5.1
        id: calculate_version
        with:
          github-token: ${{ secrets.GITHUB_TOKEN }}

      - name: Use the calculated version
        run: echo "Next prerelease is ${{ steps.calculate_version.outputs.tag }}"
```

## Race conditions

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
