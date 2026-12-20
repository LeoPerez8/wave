# GitHub governance

Run `node scripts/ci/governance.ts` with an authenticated GitHub CLI after changing
repository settings and before signing off a release policy review. The command reads
Wave's Actions defaults and repository security metadata.
It exits nonzero for a missing control or unavailable evidence. An unknown result
requires an administrator to check the setting.

In Settings, choose read-only workflow permissions and disable Actions creating
or approving PRs. Leave the workflows' explicit job permissions in place. Enable
secret scanning and push protection. Record the verification date and results
without credentials.
