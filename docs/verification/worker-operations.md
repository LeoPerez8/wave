# Worker release and recovery checks

The release operator keeps a private record of the date in UTC, operator, expected values,
observations and outstanding decisions. Keep provider output, identifiers, tokens, account data
and restore contents out of issues and build logs. Missing access means the check is pending.

## Before and after a Worker release

Follow [Deploying](../../apps/sync/README.md#deploying) from a clean checkout of the reviewed
commit. Append `--tag "$(git rev-parse HEAD)"` to the relevant `pnpm ... run deploy` command
in Git Bash. Keep the deploy log linking that commit and the returned version ID. Repeat for
each changed Worker. The Workers can run different commits.

From the repository root run the applicable read-only check with the full commit recorded for
that deployment. Select the expected mode from the approved [pass rollout](../../apps/updates/README.md#update-passes).

```sh
node scripts/ci/worker-release.ts sync "$SYNC_COMMIT"
node scripts/ci/worker-release.ts updates "$UPDATES_COMMIT" optional
```

Use `required` only for an approved enforcement rollout. The check requires a single version at
100% traffic, a matching tag and, for updates, a public key binding and the expected pass mode.
An absent flag means optional. The check cannot verify key contents or prove the running bundle
matches its tag. Compare the deploy record with the version ID in Wrangler and complete the
route checks. For older untagged versions recover the original deployment record or leave
provenance open until the next planned deployment. Do not redeploy to fill in a tag.

In Cloudflare, check sync's Cron Trigger against `apps/sync/wrangler.toml` and confirm the last
two completed hourly invocations succeeded in the scheduled event history. Record any missed
run and verify subsequent recovery. Check the R2 lifecycle rule for the logs prefix is enabled
and deletes objects at 30 days. Avoid opening individual log objects.

## Publishing access

At rotation and before renewal, the account administrator checks the policies for the tokens used
by both release environments in Cloudflare. Confirm R2 publishing access, the account and bucket
scope, no Worker deployment permissions, expiration and the next rotation owner and date. Record
whether the account-wide R2 permission also covers unrelated buckets. Treat that as a separate
approval decision. The operator's Wrangler login cannot attest to a CI token's policy.
[Previous review](1132.md) documents the distinction.

For a replacement, validate compatibility with the existing publishing commands in an isolated
bucket before scheduling a release. Update the environment secrets through the owner-controlled
secret store, verify the intended publication and revoke the superseded token. Record completion
without copying values.

## Recovery rehearsal

After a plan or migration change, the database owner verifies the live Turso recovery window
against the [security decision](../spec.md#security). In an isolated database on the same plan,
apply the reviewed migrations, write synthetic accounts and sync rows and record counts and UTC
time. After a recoverable point is available, add a marker row. Restore the earlier point into
a new isolated database without any production Worker binding. Check migration IDs, expected
counts, absence of the later marker and a synthetic sync round trip. Record the requested and
actual restore points, duration and result, then remove the disposable resources. This tests
the procedure and cannot establish availability of a particular production backup.
