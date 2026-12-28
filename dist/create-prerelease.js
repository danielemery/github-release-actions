import { findRelease } from "./find-release.js";
import { resolveTagCommit } from "./resolve-tag-commit.js";
/**
 * Create a tag and prerelease on the commit the workflow ran on.
 *
 * Safe to re-run after a partial failure: an existing tag on the same commit
 * and an existing release are kept. A tag on a different commit is an error.
 */
export async function createPrerelease({ octokit, context, logger }, tag) {
    const { owner, repo } = context.repo;
    const existingCommit = await resolveTagCommit({ octokit, context, logger }, tag);
    if (existingCommit && existingCommit !== context.sha) {
        throw new Error(`Tag ${tag} already exists and points at ${existingCommit}, ` +
            `not the commit being released (${context.sha}).`);
    }
    if (existingCommit) {
        logger.info(`Tag ${tag} already exists on ${context.sha}, keeping it`);
        const existingRelease = await findRelease({ octokit, context, logger }, tag);
        if (existingRelease && !existingRelease.draft) {
            logger.info(`Release already exists: ${existingRelease.html_url}`);
            return;
        }
    }
    else {
        await octokit.rest.git.createRef({
            owner,
            repo,
            ref: `refs/tags/${tag}`,
            sha: context.sha,
        });
    }
    const newRelease = await octokit.rest.repos.createRelease({
        owner,
        repo,
        prerelease: true,
        tag_name: tag,
        name: tag,
        generate_release_notes: true,
    });
    logger.info(`Created prerelease: ${newRelease.data.html_url}`);
}
//# sourceMappingURL=create-prerelease.js.map