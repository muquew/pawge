# Contributing to Pawge

Thanks for wanting to help. Pawge welcomes bug reports, fixes, documentation, new pets and new kit backends. Issues and pull requests are welcome in English or Chinese (中文也可以).

## Before you start

- **The specification is the source of truth.** Behaviour, contracts, numbers and names come from [`docs/BLUEPRINT_0_TO_1.md`](docs/BLUEPRINT_0_TO_1.md). If a change needs the spec to change, say so in the issue first.
- **Open an issue for anything larger than a small fix**, so we can agree on the approach before you write code.
- **Security problems** go through [SECURITY.md](SECURITY.md), never a public issue.

## Setting up

You need Node 22.12+ and pnpm 10.

```sh
npm install -g pnpm@10
pnpm install
pnpm exec playwright install   # once: the browsers the tests run in
pnpm check
```

`pnpm check` runs everything CI runs: types, lint, lint fixtures, the dependency graph check, unit tests, build, i18n check and the Playwright end-to-end suites. Locally you can limit all browser tests, unit and end-to-end, to one engine with `PAWGE_E2E_BROWSERS=chromium`.

Useful while working:

```sh
pnpm --filter @pawge/studio dev        # Pet Studio
pnpm test --project <name>             # one package's unit tests (name is in its vitest.config.mjs, e.g. core)
pnpm --filter <package> e2e            # end-to-end tests (only stage, storage and the apps have them)
```

## Ground rules the tooling enforces

These are checked in CI. A pull request that breaks them won't be merged.

- **Dependency graph.** Packages may only depend on what [`tools/dag/dag.mjs`](tools/dag/dag.mjs) allows. Kits never import each other, and pets never import the kernel.
- **Pawge's own lint rules** (`tools/eslint-plugin`): no reading host page text, no network calls, no reading tab URLs or titles, no browser globals at module top level, no `unload` listeners, no unsafe HTML.
- **Strict TypeScript** with `exactOptionalPropertyTypes` and `isolatedDeclarations`.
- **Zero residue.** Anything that touches the host page goes through the DOM sandbox and must roll back completely.
- **Every user-facing string** has both `en` and `zh` entries.

## Pull requests

1. Branch from `main` and target `main`.
2. Keep each pull request to one change, with tests for it. Never skip or loosen a test to get green; fix the cause.
3. If a published package changes, add a changeset with `pnpm changeset`.
4. Fill in the pull request template, including how you verified the change.
5. If you only change wording in the docs or in `apps/`, start the title with `copy:` (or `文案：`). CI then skips the browser tests on the pull request and runs them on `main` after the merge, so look at the changed pages in the preview first.

## Releasing

For maintainers. Every public package and the extension share one version number.

1. In a pull request: write a section for the new version in [`CHANGELOG.md`](CHANGELOG.md) from the pending files in `.changeset/`, run `pnpm changeset version`, and set the same version in each official pet's `src/character.ts`. For a new major version, also raise `templateRanges.pawge` in `tools/create-pawge-pet/package.json`. `pnpm test` fails if anything was missed.
2. Merge it and wait for CI on `main`.
3. Run the **发布** workflow (`release.yml`) on `main`. It publishes to npm through Trusted Publishing, waits until every package can be installed, and creates the GitHub Release. If it stops halfway, run it again: versions already on npm are skipped.

A new package needs two steps by hand before its first release, because npm only accepts a Trusted Publisher for a package that already exists:

1. In an empty folder, write a `package.json` with the new package's name, its `repository` and the version `0.0.0-placeholder.0`, then run `npm stage publish --access public --tag placeholder` (npm 12). npm creates the package and puts up a public `0.0.0-stage` of its own, which takes a few minutes. Don't approve the staged version.
2. Add this repository and `release.yml` as its Trusted Publisher, and allow direct publishing (npm 11.15 or later): `npm trust github <package> --repo muquew/pawge --file release.yml --allow-publish`. This asks for your security key; with several packages, tick “Do not challenge…” on that page. Run the release within 48 hours, or the unused Trusted Publisher expires.

## Making a pet

Start with the [pet creation guide](docs/CREATE_A_PET.md). Your pet should pass every suite in `@pawge/testkit`.

## Code of conduct

Everyone taking part is expected to follow the [Code of Conduct](CODE_OF_CONDUCT.md).

## License

By contributing, you agree that your contributions are licensed under the [Apache-2.0 License](LICENSE).
