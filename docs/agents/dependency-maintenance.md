# Dependency maintenance

Each week the maintainer on release duty checks the Dependabot job results for all four
ecosystems in [the configuration](../../.github/dependabot.yml). Check for failed runs,
unsupported manifests and PR limits before interpreting an empty queue. Route each proposal
to the owner below. Review security updates as they arrive, including updates to dependencies
that need manual coordination. Version update groups and limits keep routine work manageable.

| Owner                           | Scope                                                     | Evidence to record on the PR                                                                                                                                                                                                                                 |
| ------------------------------- | --------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| CI maintainer                   | GitHub Actions                                            | Check the upstream release against the new SHA and version comment. Run the action pin and untrusted code checks.                                                                                                                                            |
| Workspace maintainer            | Root pnpm workspace, apps and shared packages             | Inspect the CI lockfile update, including catalog versions. Run affected tests and each changed package's typecheck. Keep Core free of runtime dependencies.                                                                                                 |
| Mobile maintainer               | Mobile SDK group                                          | Check the Expo SDK and React Native pairing with `pnpm --filter @wave/mobile exec expo install --check`. Rebase the versioned expo-updates patch and its pnpm workspace entry together when its target changes. Require the Android bundle and native tests. |
| Desktop maintainer              | Cargo workspace including engine, media and Node bindings | Inspect Cargo.lock and confirm desktop checks on Linux and Windows, including native tests.                                                                                                                                                                  |
| Android and desktop maintainers | Android modules and shared Kotlin including stdio         | Check the Android native tests and desktop JVM build against the same Kotlin version. Check JitPack dependencies manually when the job cannot resolve them.                                                                                                  |

Keep SDK proposals together for review. Resolve incompatible versions with Expo's installer
and follow the normal CI lockfile process. If a group needs to split, record the deferred
versions, owner and next review date. Keep major upgrades separate from routine updates
outside the SDK group.

The Rust signature fixture generator under `packages/kotlin-shared/src/testFixtures` copies
an upstream lockfile. The shared Kotlin maintainer checks its pins against that source when
regenerating the fixtures. Generated Expo Android projects are rebuilt from the SDK and plugins.
