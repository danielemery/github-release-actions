/**
 * Resolve the commit sha a tag points at, dereferencing annotated tags.
 * Returns null if the tag does not exist.
 */
export async function resolveTagCommit({ octokit, context }, tagName) {
    const { owner, repo } = context.repo;
    try {
        const ref = await octokit.rest.git.getRef({
            owner,
            repo,
            ref: `tags/${tagName}`,
        });
        let { sha, type } = ref.data.object;
        while (type === "tag") {
            const tagObject = await octokit.rest.git.getTag({
                owner,
                repo,
                tag_sha: sha,
            });
            sha = tagObject.data.object.sha;
            type = tagObject.data.object.type;
        }
        return sha;
    }
    catch (e) {
        if (e.status === 404) {
            return null;
        }
        throw e;
    }
}
//# sourceMappingURL=resolve-tag-commit.js.map