# Wave

A local music player for Android with BlackPlayer-grade features and an interface of its
own, inspired by Apple Music. Personal project, sideloaded — see the
[v1 spec](docs/spec.md) and the [Wave v1 tracking issue](https://github.com/LeoPerez8/wave/issues/2).

## Layout

| Path            | What                                                                                    |
| --------------- | --------------------------------------------------------------------------------------- |
| `apps/mobile`   | The Expo / React Native app (Expo Router, uniwind, Inter)                               |
| `apps/sync`     | The sync service: a Cloudflare Worker in front of Turso ([README](apps/sync/README.md)) |
| `packages/core` | Domain logic in pure TypeScript with **zero runtime dependencies**                      |
| `scripts/ci`    | Helpers used by GitHub Actions                                                          |
| `docs`          | Spec and design decisions                                                               |

## Getting the app on a phone

Every push to `main` and every promotion builds a release APK (arm64). PRs build none: test a
change on the `ti` channel once it's merged, or build it locally (below).

- **Latest on the `main` channel** — <https://github.com/LeoPerez8/wave/releases/download/latest/wave-latest.apk>, moved by each promotion
- **Latest on the `ti` channel** — <https://github.com/LeoPerez8/wave/releases/download/ti-latest/wave-ti.apk>, moved by each push to `main`

Open the link on the phone and install (allow installs from the browser once). Builds
share a signing key, so each one updates the previous install in place.

## Local development

Requirements: Node 24 (`.node-version`), pnpm 10, JDK 17 and the Android SDK.

```bash
pnpm install
pnpm android        # prebuild + build + install on a connected device
pnpm dev            # Metro, for an already-installed dev build
```

A local debug build is signed with the debug key, so on a phone that has a release installed,
uninstall Wave first, which deletes its data there.

Checks (the same ones CI runs):

```bash
pnpm typecheck
pnpm lint
pnpm fmt:check      # `pnpm fmt` to fix
pnpm test           # Core tests run with plain `node --test`
pnpm test:react-doctor # Validate Doctor report handling
pnpm react-doctor   # Full mobile diagnostics, including existing findings
pnpm react-doctor:check --base origin/main # Fail on new React errors only
```

See the [lint policy](docs/lint.md) for TypeScript and React Hooks rules, native
exceptions, and excluded generated files.

Prettier formats supported authored files with a 100-column print width. Run `pnpm fmt`
to write changes or `pnpm fmt:check` to check them; CI and PR autofix use those same commands.
The project pins Prettier's version so local and CI results match. `.prettierignore`
excludes generated native projects, dependencies, lockfiles, captured third-party responses,
and local scratch directories and worktrees. Prettier also respects `.gitignore`.
Text files use LF line endings in every checkout through `.gitattributes`.

React Doctor scans the Expo / React Native app. Fetch the target branch before
running `react-doctor:check`, and use that branch as `--base` when the pull request
targets a branch other than `main`. The local check also includes untracked source.
The full scan reports the existing backlog without failing on findings. Both
commands fail when a scan cannot complete or the baseline comparison degrades.
Native JSON reports are saved in `.cache/react-doctor/full.json` and
`.cache/react-doctor/baseline.json`.

The React Doctor workflow prints full diagnostics on every run and compares pull
requests with their actual base commit using full git history. New errors fail the
check; warnings stay advisory. Same-repository pull requests receive a
sticky comment with diagnostics and any failed step's logs. JSON reports are also
uploaded as run artifacts. Fork pull requests get the same scan and gate in the
Actions logs. React Doctor's score API and dependency supply-chain network checks
are disabled so these code checks work offline. Oxlint remains the authority for
the project's lint rules and native import exceptions.

## Agent skills

The agent instructions live in `AGENTS.md`, for every harness: Codex reads it directly, Claude
Code through `CLAUDE.md` (a one-line `@AGENTS.md` import) and Gemini CLI through
`.gemini/settings.json`. Skills live in `.agents/skills/`, which Codex and Gemini CLI read; Claude
Code reads them through `.claude/skills`, a symlink to that folder (on Windows, clone with
`core.symlinks=true`). Two skill packs live there, vendored so every account gets the same copy.

| Pack          | Source                                                          | Use it for                                                                                                  | Refresh                  |
| ------------- | --------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- | ------------------------ |
| Matt Pocock's | [mattpocock/skills](https://github.com/mattpocock/skills) (MIT) | Engineering flow: `/grill-me`, `/to-spec`, `/to-tickets`, `/tdd`, `/matt-code-review`, `/diagnosing-bugs` … | `pnpm mattpocock:update` |
| `impeccable`  | [pbakaus/impeccable](https://github.com/pbakaus/impeccable)     | Design quality: `/impeccable critique`, `/impeccable audit`, `/impeccable polish` and anti-pattern checks   | `pnpm impeccable:update` |

`pnpm mattpocock:update` copies the skills upstream's plugin ships, without
`disable-model-invocation`, so agents reach for them on their own. Upstream's `code-review`
becomes `matt-code-review`, leaving Claude Code's own `/code-review` in place, and the repo keeps
its own `implement-spec`. `.agents/skills/mattpocock.json` records the upstream commit. A
personal skill with the same name (`~/.claude/skills/<name>`, `~/.agents/skills/<name>` or
`~/.gemini/skills/<name>`) can win over the repo's, so don't keep personal copies of these.

`pnpm impeccable:update` installs impeccable's build for `.agents/skills` (Codex's subagents
ride in the skill's `agents/` folder) and Claude Code's impeccable subagents in `.claude/agents`.
Gemini CLI has no subagents for it, so the skill runs its `reference/degraded/` steps inline there.

Issues live on GitHub; ready tickets carry the `ready-for-agent` label; docs live in `docs/`.

## Licence

Wave is free software under the GNU General Public License version 3 only (`GPL-3.0-only`), from
2026-11-18. The licence text is in [LICENSE](LICENSE). [NOTICE.md](NOTICE.md) holds the copyright
line, an additional permission under GPLv3 section 7 for linking Google Play services, the paths
that stay in the repository but aren't covered by the grant, and the files under other licences.
Third-party components and their notices are listed in
[docs/licensing/rights-inventory.md](docs/licensing/rights-inventory.md), and
[docs/release-source.md](docs/release-source.md) says how to get and build a release's source.
