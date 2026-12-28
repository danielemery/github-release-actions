// src/semver.ts
export const SEMVER_LABEL_PREFIX = "semver:";
export const VALID_BUMPS = ["major", "minor", "patch"];
/** Type guard narrowing an arbitrary string to a valid bump. */
export function isBump(value) {
    return VALID_BUMPS.includes(value);
}
//# sourceMappingURL=semver.js.map