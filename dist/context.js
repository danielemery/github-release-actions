import * as core from "@actions/core";
/**
 * Create a context object containing everything each action needs to run.
 *
 * @param octokit The Octokit instance
 * @param githubContext The context object from the GitHub action
 * @returns Fully initialized context object
 */
export function createContext(octokit, 
/*
 * A partial is used here to make mocking easier.
 * Additonal fields can be added as needed.
 */
githubContext) {
    return {
        octokit,
        context: {
            repo: githubContext.repo,
            sha: githubContext.sha,
            payload: githubContext.payload,
        },
        logger: {
            debug: core.debug,
            info: core.info,
            warning: core.warning,
            error: core.error,
        },
    };
}
//# sourceMappingURL=context.js.map