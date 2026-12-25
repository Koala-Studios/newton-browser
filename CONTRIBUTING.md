# Development

Read [AGENTS.md](AGENTS.md) first: it holds the rules for changing this product. [How it works](docs/ARCHITECTURE.md)
describes the parts. Discuss a large change in an issue before writing it, and report security problems as
[described here](docs/SECURITY.md).

## Build from source

Node.js 24 or newer and pnpm 10.8.0.

```bash
git clone https://github.com/Koala-Studios/newton-browser.git
cd newton-browser
corepack enable
pnpm install --frozen-lockfile
pnpm build
node apps/mcp-server/dist/index.js doctor --live
```

Point clients at an installed release, not at a checkout: a checkout changes under them with every build. Set
`NEWTON_BROWSER_CONFIG_DIR` to a throwaway folder to try a build without touching your own setup, and do not run `install`,
`adapter setup` or `adapter update` from it: `install` writes to your client's real configuration, and `adapter setup` registers
with your real Chrome.

## Where things are

| | |
| --- | --- |
| `packages/`, `apps/` | The product; see [the parts](docs/ARCHITECTURE.md#parts) |
| `skills/newton-browser` | The guide agents read |
| `test/engine-regressions` | Tests in a real headless browser |
| `test`, `packages/*/test`, `apps/*/test` | The rest; each file is named after what it protects |
| `scripts/qa` | Probes and measurements run by hand |
| `scripts/smoke` | Checks of the packed file, used by a release |
| `test/evidence/bugs.md` | Open defects and lessons |

## Checks

| Command | |
| --- | --- |
| `pnpm lint` | Repository boundary: names that must not appear, retired files, unexpected build output |
| `pnpm typecheck` | Needs `pnpm build` once before |
| `pnpm test` | Everything, one process; needs Chrome and a network connection |
| `node --test --test-isolation=none FILE` | One test file |
| `pnpm pack:check` | Builds, packs, installs into a throwaway folder and lists the tools |
| `pnpm eval:agent-cost` | Tokens an agent pays for the tool list |
| `pnpm qa:foundation-tabs` | The add-on with a real, throwaway Chrome; also `qa:foundation-engine`, `qa:foundation-source` |

A defect fix has a reproduction, the cause, and a test that fails without the fix. The changelog line says what a user saw and
names the test. A defect that stays open goes into `test/evidence/bugs.md`. Wait for the state a test needs, not for a length of
time.

Update the page that answers the question when behaviour, configuration or a command changes: one place for each answer. Files are
written in the present tense, without names of products, clients or people; the changelog and Git hold the history.

## Release

1. Set the version in `package.json` and `apps/mcp-server/package.json`, and give the changelog section its version and date.
2. Run `node scripts/release-three-pass.mjs` on a clean commit: `pnpm release:check` three times on the same source and the same packed
   file, without a skipped required test. It leaves `artifacts/newton-browser-VERSION.tgz` and its SHA-256.
3. If the add-on or anything about your own Chrome changed, try the packed file in a real Chrome with
   `scripts/qa/existing-leftover-sessions.mjs`.
4. With the maintainer's approval, create the GitHub release: the changelog section (`scripts/extract-changelog-section.mjs`), the
   file and its SHA-256.

The `Release` workflow does the same on Linux and Windows, compares both files, and also publishes to npm; releases so far are
GitHub prereleases checked on macOS. npm still holds an old, different product under this name.

## Code from elsewhere

None is copied into this repository. `vercel-labs/agent-browser` (Apache-2.0) was read for behaviour and known defects only. A
change that copies or closely ports outside code records the source commit and file, its license and the notices it requires.
