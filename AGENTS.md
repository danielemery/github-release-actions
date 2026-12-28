# AGENTS.md

Project facts for agents working in this repository. See `README.md` for usage,
development and release steps.

## Node version

Stay on Node 24, even though newer LTS versions exist. The actions run on the
Node version set by `using: 'node24'` in each `action.yml`, and `node24` is the
newest runtime the GitHub Actions runner accepts (checked 2026-12-28). A newer
value would be rejected and break the actions for every consumer.

Development tooling stays on the same major version, so that tests and types
match the runtime the actions actually use.

Once the runner supports a newer version, move all of these in one commit:

- `using:` in every `*/action.yml`
- `.nvmrc`
- `nodejs_24` in `flake.nix`
- `@types/node` and `@tsconfig/node24` in `package.json`, and the `extends` path
  in `tsconfig.json`
- the `node` rules in `renovate.json`, which hold updates on 24

To check support, look for the accepted `node*` values in
`src/Runner.Worker/ActionManifestManager.cs` in the `actions/runner` repository.
