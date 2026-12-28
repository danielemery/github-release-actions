// src/create-prerelease.test.ts
import { describe, it, expect } from "vitest";
import { ContextArgument } from "./context.js";
import { createPrerelease } from "./create-prerelease.js";

const TAG = "v1.1.0-rc.0";

/** Stateful fake, so a second call sees what the first one created. */
function fakeContext({ sha = "abc123" }: { sha?: string } = {}) {
  const tags = new Map<string, string>();
  const releases = new Map<string, Record<string, unknown>>();
  const failOnce: { createRef?: unknown; createRelease?: unknown } = {};
  const calls: string[] = [];
  const ctx = {
    octokit: {
      paginate: {
        iterator: () =>
          (async function* () {
            yield { data: [...releases.values()] };
          })(),
      },
      rest: {
        git: {
          getRef: async ({ ref }: { ref: string }) => {
            const existing = tags.get(ref.replace(/^tags\//, ""));
            if (!existing) throw { status: 404 };
            return { data: { object: { sha: existing, type: "commit" } } };
          },
          createRef: async (args: { ref: string; sha: string }) => {
            calls.push("createRef");
            if (failOnce.createRef) {
              const error = failOnce.createRef;
              failOnce.createRef = undefined;
              throw error;
            }
            const name = args.ref.replace(/^refs\/tags\//, "");
            if (tags.has(name)) throw { status: 422 };
            tags.set(name, args.sha);
          },
        },
        repos: {
          listReleases: () => undefined,
          getReleaseByTag: async ({ tag }: { tag: string }) => {
            const release = releases.get(tag);
            if (!release || release.draft) throw { status: 404 };
            return { data: release };
          },
          createRelease: async (args: { tag_name: string }) => {
            calls.push("createRelease");
            if (failOnce.createRelease) {
              const error = failOnce.createRelease;
              failOnce.createRelease = undefined;
              throw error;
            }
            const release = { ...args, html_url: "http://release/1" };
            releases.set(args.tag_name, release);
            return { data: release };
          },
        },
      },
    },
    context: { repo: { owner: "o", repo: "r" }, sha, payload: {} },
    logger: {
      debug: () => {},
      info: () => {},
      warning: () => {},
      error: () => {},
    },
  } as unknown as ContextArgument;
  return { ctx, tags, releases, failOnce, calls };
}

describe("createPrerelease", () => {
  it("creates the tag on the workflow commit and a prerelease", async () => {
    const { ctx, tags, releases } = fakeContext();
    await createPrerelease(ctx, TAG);
    expect(tags.get(TAG)).toBe("abc123");
    expect(releases.get(TAG)).toMatchObject({
      tag_name: TAG,
      name: TAG,
      prerelease: true,
      generate_release_notes: true,
    });
  });

  it("creates only the release when re-run after release creation failed", async () => {
    const { ctx, tags, releases, failOnce, calls } = fakeContext();
    failOnce.createRelease = { status: 500 };
    await expect(createPrerelease(ctx, TAG)).rejects.toMatchObject({
      status: 500,
    });
    expect(tags.get(TAG)).toBe("abc123");
    expect(releases.size).toBe(0);

    calls.length = 0;
    await createPrerelease(ctx, TAG);
    expect(calls).toEqual(["createRelease"]);
    expect(releases.has(TAG)).toBe(true);
  });

  it("changes nothing when the tag and release already exist", async () => {
    const { ctx, calls } = fakeContext();
    await createPrerelease(ctx, TAG);
    calls.length = 0;
    await createPrerelease(ctx, TAG);
    expect(calls).toEqual([]);
  });

  it("fails without changes when the tag is on a different commit", async () => {
    const { ctx, tags, calls } = fakeContext();
    tags.set(TAG, "fff999");
    await expect(createPrerelease(ctx, TAG)).rejects.toThrow(
      /already exists and points at fff999/
    );
    expect(calls).toEqual([]);
    expect(tags.get(TAG)).toBe("fff999");
  });

  it("explains a refused tag with the likely causes and response details", async () => {
    const { ctx, failOnce, calls } = fakeContext();
    const refusal = Object.assign(
      new Error("Resource not accessible by integration"),
      {
        status: 403,
        response: {
          headers: {
            "x-accepted-github-permissions": "contents=write; workflows=write",
            "x-github-request-id": "ABCD:1234",
          },
        },
      }
    );
    failOnce.createRef = refusal;
    const error = await createPrerelease(ctx, TAG).catch((e) => e);
    expect(error.message).toContain(`refused to create tag ${TAG} (403)`);
    expect(error.message).toContain("Resource not accessible by integration");
    expect(error.message).toContain("contents: write");
    expect(error.message).toContain(".github/workflows/");
    expect(error.message).toContain("contents=write; workflows=write");
    expect(error.message).toContain("ABCD:1234");
    expect(error.cause).toBe(refusal);
    expect(calls).toEqual(["createRef"]);
  });

  it("explains a refused release reported as a 404", async () => {
    const { ctx, failOnce } = fakeContext();
    failOnce.createRelease = Object.assign(new Error("Not Found"), {
      status: 404,
    });
    await expect(createPrerelease(ctx, TAG)).rejects.toThrow(
      /refused to create release .*404.*Not Found[^]*not reported/
    );
  });

  it("passes other 403s through unchanged", async () => {
    const { ctx, failOnce } = fakeContext();
    const rateLimit = Object.assign(
      new Error("You have exceeded a secondary rate limit"),
      { status: 403 }
    );
    failOnce.createRef = rateLimit;
    await expect(createPrerelease(ctx, TAG)).rejects.toBe(rateLimit);
  });

  it("does not treat a draft as the existing prerelease", async () => {
    const { ctx, tags, releases, calls } = fakeContext();
    tags.set(TAG, "abc123");
    releases.set(TAG, { tag_name: TAG, draft: true });
    await createPrerelease(ctx, TAG);
    expect(calls).toEqual(["createRelease"]);
  });
});
