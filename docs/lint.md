# Lint policy

Run `pnpm lint` from the repository root. GitHub Actions runs the same command.
Oxlint checks the app, Core, tests, Expo config plugins and utility scripts. Every
finding fails it: a rule is an error or it is off, a rule set to warn fails too
(`denyWarnings`), and so does a disable comment that silences nothing
(`reportUnusedDisableDirectives`). The desktop's own `lint` and the pre-commit hook
read the same `.oxlintrc.json`.

The hook lints only the staged files, in one pass that also removes unused imports
(`no-unused-vars` with `fix.imports`). It runs the promise rules too, which need the
types of the package a file is in: about 0.6 s for a Core file and 2.4 s for a mobile one.

## TypeScript

Correctness rules are errors. The selected TypeScript rules also reject explicit
`any`, empty object types, boxed primitive types and the unsafe `Function` type.
Use `unknown` at external boundaries and narrow it before reading values. Do not
use `@ts-ignore` or `@ts-nocheck`; a necessary `@ts-expect-error` needs a description.
Type checking remains a separate required check (`pnpm typecheck`).
Effect's `TaggedError` uses an empty generic payload for tag-only errors; those
two declarations have local `no-empty-object-type` exceptions.

## Promises

`typescript/no-floating-promises` and `typescript/no-misused-promises` are errors
outside tests. They need types, so oxlint runs in type-aware mode (`typeAware`) through
`oxlint-tsgolint`. Its version follows TypeScript's: `7.0.2009` is built on 7.0.2. The
root and the desktop both list it, because CI's desktop jobs install without the root;
without it oxlint fails instead of skipping the rules. In `*.test.*` and `*.spec.ts`
files both rules are off: `node:test`'s `test()` returns a promise nobody awaits.

Fix a finding by what the promise means:

- Wait for it when what follows depends on it having worked.
- Handle its rejection when nothing else reports it.
- Mark it with `void` only when it can't reject, or its failure is already handled where
  it's made (the playback actions report theirs, `showError` only settles once dismissed).
  Never use `void` to quiet a failure nobody sees, and don't make a tap wait for work it
  didn't wait for before.

The other type-aware rules in oxlint's correctness and suspicious groups are off. They
came with the mode, not from a bug here. Most of their findings are type assertions at
boundaries, returns TypeScript already checks and style.

## React Hooks

`react/rules-of-hooks` and `react/exhaustive-deps` are errors. Call Hooks at the
top level of components or custom Hooks, and include the reactive values used by
effects and memoized callbacks in their dependency arrays. Expo Router focus
effects use `useCallback` so the dependency rule checks their closures too.

Fix missing dependencies rather than disabling the rule for a component or
directory. A suppression must name the rule on one line and explain why the
specific dependency or native behavior is intentional. Stats callbacks include
version tokens that trigger a new read after play-history or Library changes;
the callbacks intentionally do not read those tokens.

Oxlint also identifies Effect's `Service.use` methods as React's `use` Hook.
Those service calls have local `rules-of-hooks` exceptions. They resolve Effect
services and do not participate in React's render or Hook lifecycle.

Native worklet code still follows the Hooks rules; there is no directory-wide
Reanimated exemption.

## Rules turned off

| Rule                                                              | Why                                                                                                                                                                                                                                          |
| ----------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `consistent-function-scoping`                                     | A helper stays beside the code that uses it. Moving it out fixes nothing.                                                                                                                                                                    |
| `no-shadow`                                                       | Reusing a short name in an inner scope is common here, and types catch most mix-ups.                                                                                                                                                         |
| `no-array-sort`, `no-array-reverse`                               | They ask for `toSorted` and `toReversed`, which Hermes doesn't have. Sort or reverse a fresh array, never one that is shared.                                                                                                                |
| `no-underscore-dangle`                                            | The names belong to others: Effect's `_tag`, React Native's globals, Ticketmaster's `_embedded`.                                                                                                                                             |
| `no-unmodified-loop-condition`                                    | It misses a change made in a callback while the loop awaits, and flags a fixed guard beside a counter.                                                                                                                                       |
| `no-unassigned-import`                                            | Stylesheets and modules that register themselves are imported for their effect.                                                                                                                                                              |
| `react/exhaustive-effect-dependencies`, `react/memo-dependencies` | They reject a dependency the callback doesn't read. Ours are there to run it again: a revision, a retry, a new song. The few missing ones they named are functions that only touch refs and state setters. `react/exhaustive-deps` stays on. |
| `react/hooks`                                                     | The same check as `react/rules-of-hooks`, which stays on. It took the text `useYTMusic` for a Hook.                                                                                                                                          |
| `react/style-prop-object`                                         | `StatusBar` and Skia's shapes take a string, and TypeScript checks the prop.                                                                                                                                                                 |
| `no-instanceof-builtins`                                          | The app log looks for boxed primitives on purpose, as `JSON.stringify` does.                                                                                                                                                                 |
| `prefer-add-event-listener`                                       | One handler on an element the code just made is fine as a property.                                                                                                                                                                          |
| `require-post-message-target-origin`                              | Electron's process ports take no target origin.                                                                                                                                                                                              |

`react/no-unstable-nested-components` is an error with `allowAsProps`, since lists and
frames take functions that render a part.

## Android Back handling

Screens register Back handlers through `addScreenBackHandler`. Direct imports of
React Native's `BackHandler` are forbidden outside the overlay module so an open
card receives Back before a screen handler. The overlay module owns that exception.

## Excluded files

Oxlint ignores dependencies, generated native projects and build output, Expo
declarations and caches, coverage, scratch files, and local worktree directories
(`.worktrees`, `worktrees`, and `.claude/worktrees`). Keep worktrees in one of those
directories or beside the checkout. Authored TypeScript under the native module,
Expo config plugins and scripts remains in scope.
