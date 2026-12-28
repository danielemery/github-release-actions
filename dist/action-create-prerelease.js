import * as github from "@actions/github";
import * as core from "@actions/core";
import { createContext } from "./context.js";
import { createPrerelease } from "./create-prerelease.js";
const githubToken = core.getInput("github-token");
const tag = core.getInput("release-version");
const octokit = github.getOctokit(githubToken);
createPrerelease(createContext(octokit, github.context), tag).catch((e) => {
    core.setFailed(e);
});
//# sourceMappingURL=action-create-prerelease.js.map