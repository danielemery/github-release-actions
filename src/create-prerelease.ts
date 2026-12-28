import { ContextArgument } from "./context.js";
import { findRelease } from "./find-release.js";
import { resolveTagCommit } from "./resolve-tag-commit.js";

/**
 * Add the likely causes and GitHub's response details to a refused write.
 * GitHub reports missing token permissions as either a 403 or a 404. Any other
 * error is returned unchanged.
 */
function explainRefusal(error: unknown, action: string): unknown {
  const { status, message, response } = error as {
    status?: number;
    message?: string;
    response?: { headers?: Record<string, string | undefined> };
  };
  const isRefusal =
    status === 404 ||
    (status === 403 && /not accessible by/i.test(message ?? ""));
  if (!isRefusal) {
    return error;
  }
  const headers = response?.headers ?? {};
  return new Error(
    `GitHub refused to ${action} (${status}): ${message}\n` +
      `Likely causes:\n` +
      `- The job is missing the 'contents: write' permission.\n` +
      `- Files under .github/workflows/ differ between this commit and the default branch. ` +
      `GITHUB_TOKEN cannot be allowed to do this; pass a personal access token or ` +
      `GitHub App token with the 'Workflows' write permission as github-token.\n` +
      `Accepted permissions: ${headers["x-accepted-github-permissions"] ?? "not reported"}, ` +
      `request id: ${headers["x-github-request-id"] ?? "not reported"}`,
    { cause: error }
  );
}

/**
 * Create a tag and prerelease on the commit the workflow ran on.
 *
 * Safe to re-run after a partial failure: an existing tag on the same commit
 * and an existing release are kept. A tag on a different commit is an error.
 */
export async function createPrerelease(
  { octokit, context, logger }: ContextArgument,
  tag: string
) {
  const { owner, repo } = context.repo;

  const existingCommit = await resolveTagCommit(
    { octokit, context, logger },
    tag
  );
  if (existingCommit && existingCommit !== context.sha) {
    throw new Error(
      `Tag ${tag} already exists and points at ${existingCommit}, ` +
        `not the commit being released (${context.sha}).`
    );
  }

  if (existingCommit) {
    logger.info(`Tag ${tag} already exists on ${context.sha}, keeping it`);
    const existingRelease = await findRelease({ octokit, context, logger }, tag);
    if (existingRelease && !existingRelease.draft) {
      logger.info(`Release already exists: ${existingRelease.html_url}`);
      return;
    }
  } else {
    await octokit.rest.git
      .createRef({
        owner,
        repo,
        ref: `refs/tags/${tag}`,
        sha: context.sha,
      })
      .catch((e: unknown) => {
        throw explainRefusal(e, `create tag ${tag}`);
      });
  }

  const newRelease = await octokit.rest.repos
    .createRelease({
      owner,
      repo,
      prerelease: true,
      tag_name: tag,
      name: tag,
      generate_release_notes: true,
    })
    .catch((e: unknown) => {
      throw explainRefusal(e, `create release ${tag}`);
    });

  logger.info(`Created prerelease: ${newRelease.data.html_url}`);
}
