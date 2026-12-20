# GitHub governance

Run `node scripts/ci/governance.ts` with an authenticated GitHub CLI after changing
repository settings and before signing off a release policy review. The command reads
Wave's effective rules on main, Actions defaults and repository security metadata.
It exits nonzero for a missing control or unavailable evidence. An unknown result
requires an administrator to check the setting. Separately inspect the ruleset's
bypass list and the release identities. Effective branch rules omit those details.

In Settings, choose read-only workflow permissions and disable Actions creating
or approving PRs. Leave the workflows' explicit job permissions in place. Enable
secret scanning and push protection. Record the verification date and results
without credentials.

## Stage branch protection

`scripts/ci/main-ruleset.json` is a **disabled** [ruleset template](https://docs.github.com/en/rest/repos/rules).
It requires a PR and the aggregate `PR checks` from GitHub Actions (App 15368).
Keep the maintainer review and base verification in AGENTS.md. The template
does not require a second maintainer.

1. Review existing rules and edit a single Wave main ruleset. Keep it disabled
   while `ci.yml` Version and `promote.yml` Promotion use the workflow token
   to push a version commit and tag. Enabling it now would stop releases.
2. Test both writers in an isolated repository. Give a dedicated GitHub App
   access only to that repository with contents write. Restrict its credential
   to protected release environments. Mint a short-lived installation token only
   for the atomic version push in each writer. Keep PR autofix separate.
3. App pushes can start workflows. Before switching credentials, make the
   release workflows handle each version exactly once, including the tag trigger
   and promotion dispatch. Verify one prerelease, one approved promotion and a
   retry. Confirm no duplicate runs publish and no PR gets the credential.
4. After reviewing and deploying both migrations, install the release App for Wave
   only. Allow only that App to bypass the PR and check rules. Keep deletion and
   force-push restrictions in a separate ruleset with no bypass. Never grant a
   blanket exemption to Actions or maintainers.
5. Enable the rules, rerun the verifier and record the first successful PR,
   prerelease and approved promotion. If a release blocks, pause publication
   and correct the writer or its scoped permissions before retrying.
