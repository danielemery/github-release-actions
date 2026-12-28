# Fix create-prerelease re-runs and 403 (#9)

One slice at a time: hand off for review before starting the next. Delete this
file when the branch is done.

- [x] 1. Make `create-prerelease` safe to re-run: keep a tag already on the same
      commit, create the release if missing, fail if the tag is on a different
      commit.
- [ ] 2. Explain the 403: when creating the tag is refused, fail with a message
      giving the likely cause and fix, plus GitHub's response details
      (`x-accepted-github-permissions`, request id). Document it in the README.

## Findings on the 403

- GitHub documents that creating a release is refused with this 403 when the
  target commit adds or modifies `.github/workflows/` files relative to the
  default branch, unless the token has the "Workflows" permission, which
  `GITHUB_TOKEN` cannot be given. Its permissions data lists "Workflows" as an
  additional permission for creating a ref too.
- So replacing `createRef` with `createRelease`, as #9 suggests, does not avoid
  it. Passing a PAT or GitHub App token with that permission as `github-token`
  should.
- It fits the incident: `quizlord-client` #384 changed workflow files on `main`
  before `rc.5` was tagged. It is not proven: `rc.4` was tagged after that same
  change and succeeded.
- `perform-pre-release` with `promote-to-stable` passes `target_commitish`, so it
  may be affected too.
