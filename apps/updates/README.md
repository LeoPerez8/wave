# Wave update service

`apps/updates` delivers Wave's over-the-air JS updates: a Cloudflare Worker that answers the
[`expo-updates` protocol](https://docs.expo.dev/technical-specs/expo-updates-1/) from an R2
bucket. It verifies update passes locally with a public key. See "Build and CI" in `docs/spec.md`.

| File                           | What it holds                                                    |
| ------------------------------ | ---------------------------------------------------------------- |
| `src/worker.ts`                | The Worker entry: the service over the bucket in `wrangler.toml` |
| `src/service.ts`               | The routes                                                       |
| `src/limits.ts`                | Each address's daily answers, and the Durable Object that counts |
| `src/layout.ts`                | What R2 holds, which the service and the publish script share    |
| `src/publish.ts`               | Turns `expo export`'s output into a published update             |
| `src/promote.ts`               | Republishes an earlier version as a channel's newest update      |
| `src/release.ts`               | Where both end: signs the update, moves phones, trims R2         |
| `scripts/publish.ts`           | CI's entry to publishing                                         |
| `scripts/publish-notes.ts`     | CI's entry for a release's notes                                 |
| `scripts/publish-apk.ts`       | CI's entry for a release's APK                                   |
| `scripts/promote.ts`           | The rollback workflow's entry to promoting                       |
| `scripts/bucket.ts`            | R2 through wrangler, with the signing key kept from its env      |
| `src/desktopRetention.ts`      | Which desktop installers R2 keeps                                |
| `scripts/desktop-retention.ts` | Applies that to what R2 holds, once, with a dry run first        |
| `scripts/notes-answer.ts`      | Writes each channel's notes answer, or builds its history again  |
| `scripts/notes-cpu.ts`         | Measures what `/v1/notes` costs, cold and warm, at any length    |

## Routes

### `GET /v1/manifest`

The check Wave runs through `expo-updates`, with its headers `expo-protocol-version: 1`,
`expo-platform: android`, `expo-channel-name` (`ti` or `main`), `expo-runtime-version` and
`expo-current-update-id`.

`200`, `multipart/mixed` with the update's manifest and its `expo-signature`, when the channel has an update for that
runtime version and the phone isn't on it. `204` when there's nothing new. `400` for any other
platform, protocol or channel.

An APK with the certificate also sends `expo-expect-signature`, and rejects an answer whose
signature is missing or isn't from CI's key. The publish script signs the manifest with all
bundle and asset URLs at Wave's HTTPS `UPDATES_ORIGIN` (`src/layout.ts`). The Worker serves
the signed bytes as published. Changing the Worker's address takes a new publish and a new APK.

### `GET /v1/assets/<sha256 hex>`

A bundle or asset, named by its content. `404` when there's none. Public responses use immutable
caching. When a pass grants access or enforcement is active, asset responses use `private, no-store`.

### `GET /v1/notes?channel=<ti|main>[&from=<version>][&to=<version>]`

The notes of a channel's releases after `from` and up to `to` (the newest with no `to`), newest
first. With no `from` they're counted from the first release, so with no `to` either it's the
channel's whole history. Settings › Version History asks for that
with `from=0.0.0`, which counts from before every release, so a Worker deployed before the history
existed (one that refuses an ask with no `from`) answers it too, without dates. Versions count on
the sequence both channels share, so `from` may be the other channel's. `400` for any other
channel, or a `from` or `to` that isn't a version. A release that listed no PR isn't there.

Each release's `date` is when its notes were published (in ISO 8601 UTC), so notes published
before the field existed have one without being rewritten.

Every ask is answered from the channel's notes answer, `notes/<channel>.answer.json`, in one R2
read and with no JSON parsed, so what an ask costs doesn't grow with the history. The answer is the
whole history as this route sends it, newest first, one release per line. Version History's ask
(`from=0.0.0`, or no `from`, and no `to`) gets it as it is, streamed from R2. Any other ask reads
only its first 64 KiB (`NOTES_WINDOW` in `src/layout.ts`) and picks the releases in range by the
version that starts each line: What's New's newest few, and about 180 releases at today's length.
A release older than that window isn't in such an answer: a phone further behind gets only the
newest releases' notes, and one running a version that old gets none. A release takes at most
32 KiB of the answer (`RELEASE_LINE_MAX`), so the newest one is always whole in the window; one
longer than that, hundreds of PRs, keeps only the first lines of each section in the answer, so
in Version History too, while the history keeps them all. Without the answer the route answers
`503`, which the app treats as a failed fetch, and logs it.

`publish-notes.ts` keeps both files: it adds each release to the history, `notes/<channel>.json`,
dated at publish time, then writes the answer from it. With `WAVE_EARLIER_NOTES` it first adds the
versions before it that were tagged but never published (`scripts/ci/earlier-notes.sh`), each
dated by its tag and skipped when its notes file is already there. With no history it writes
neither, as one holding a single release would hide the rest.
`node scripts/notes-answer.ts` (from `apps/updates`, wrangler logged in) writes each channel's
answer from its history; run it before deploying a Worker that needs a new answer format. With
`--rebuild` and `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`, it first builds a missing or
unreadable history again from the notes files, one read per release, dated by their upload time.
The Worker itself never builds or writes either file. `node scripts/notes-cpu.ts [releases]` measures
what each kind of ask costs against a history of that length.

```json
{
  "releases": [
    {
      "version": "1.2.4-ti",
      "date": "2026-11-04T18:05:00.000Z",
      "notes": {
        "en": { "new": ["Artist pages"], "fixes": ["Lyrics show again"] },
        "pt-BR": { "new": ["Páginas de artista"], "fixes": ["As letras voltaram"] }
      }
    }
  ]
}
```

A PR with no `pt-BR: …` line has its English title under `pt-BR`.

### `GET /v1/apk?channel=<ti|main>`

The channel's newest APK, which a phone on another runtime version installs. The APK stays on its
GitHub Release, and this tells phones where. `404` before the first release that publishes one;
`400` for any other channel.

```json
{
  "metadata": "<the JSON below, as text>",
  "signature": "<base64 of the RSA-SHA256 signature over metadata's UTF-8 bytes>"
}
```

```json
{
  "version": "1.3.0-ti",
  "runtimeVersion": "<the kept-APK key>",
  "url": "https://github.com/LeoPerez8/wave/releases/download/v1.3.0-ti/wave-1.3.0-ti.apk",
  "size": 123456789,
  "sha256": "<hex of the file's SHA-256>",
  "channel": "ti"
}
```

CI signs it with `UPDATES_SIGNING_KEY`, the key updates are signed with, and the Worker serves the
bytes as they are. A phone checks the signature against the certificate in its APK before it
downloads anything, and the file's SHA-256 before it installs. Holding the Cloudflare token isn't
enough to offer an APK, and once a phone runs a release signed with Wave's release key, Android
itself installs only APKs signed with that key (`docs/spec.md`, APK signing).
Without the key, `publish-apk.ts` logs that it skipped and the release goes on.

## Limits

Requests without a valid update pass use these limits. Each route counts answers per client address
and UTC day.

| Route                 | Answers a day               | Past it                             |
| --------------------- | --------------------------- | ----------------------------------- |
| `/v1/manifest`        | 100                         | `204`, the protocol's "nothing new" |
| `/v1/notes`           | 30                          | `429`                               |
| `/v1/apk`             | 100                         | `429`                               |
| `/v1/assets/<sha256>` | 30, and 3 of the same asset | `429`                               |
| Desktop metadata      | 100                         | `429`                               |
| Desktop files         | 2,000                       | `429`                               |

Desktop metadata shares a counter across `latest.json` and `history.json` for both channels.
Each request under `/v1/desktop/<channel>/files/` counts separately, including range requests.

Every answer past a limit carries `retry-after`, the seconds to the next UTC midnight, when the
counts start over. Paths that aren't a route and methods other than GET aren't counted. The
numbers are `DAILY_LIMITS` and `DAILY_LIMIT_PER_ASSET` in `src/limits.ts`.

- **The manifest answers `204`**, not `429`. `expo-updates` takes a `204` as a finished check that
  found nothing, so the phone stays on the update it runs and asks again at its next check. A
  `429` would reject `checkForUpdateAsync` and record a check error in `expo-updates`. The app
  checks at most once every 15 minutes, 96 times a day, and each check asks the manifest and the
  APK route, so 100 is a phone in use all day.
- **Notes and the APK answer `429`.** The app treats it as any failed fetch: the APK check goes to
  the app log and comes round at a later check, Version History shows the list it kept, and What's
  New tries again later. A check the person asked for at the update button says it failed.
- **Assets** are what one update download fetches at once: the bundle and every file it names that
  the phone doesn't hold yet, a few images at most. A phone keeps a file it has, so it asks for
  each once: an address gets the same asset 3 times a day, which covers the phones sharing it,
  and 30 assets in all, which covers several releases. `expo-updates` drops the whole download
  when one asset fails, so a phone past either number gets that update the next UTC day. The
  route's 30 are counted first, so an address past them leaves nothing more in the counts.

An address is counted as Cloudflare names it in `cf-connecting-ip`: an IPv4 address on its own,
an IPv6 address by its /64. Phones that share one address, behind a carrier's NAT or one home
network, share its answers. The address is kept only as the SHA-256 of that block and never
logged. A request with no `cf-connecting-ip` (only the tests send one) isn't counted.

The counts live in `RequestCounts`, a SQLite-backed Durable Object per address, declared with its
migration in `wrangler.toml`. Workers Free allows it, and `wrangler deploy` creates it, so there's
nothing to set up first. A refused request writes nothing, and each object deletes its counts
when its day ends. An isolate remembers whom it refused today and refuses them again without
asking. When the counts can't be reached, the Worker answers requests that reach the limiter
and logs the failure to its console (`wrangler tail`). Pass checks happen before the limiter.

## Update passes

The sync Worker issues the signed pass to an authenticated Wave session. The pass carries an
expiry of about 30 days and contains no account data. Clients send it in `wave-update-pass`.
Verification uses the sync Worker's Ed25519 public key. A valid pass skips the address limits
on all routes, including the per-asset limit. Android sends the header on the manifest and
asset requests. The manifest extensions contain no pass.

With enforcement off, a missing, invalid or expired pass gets the address limits above. Set
`REQUIRE_UPDATE_PASS` to `true` to require a pass for OTA delivery. Without a valid pass,
`/v1/manifest` answers `204` with no `retry-after`, and `/v1/assets/*` answers `403`.
Notes and compatibility APK metadata still use their public address limits. If enforcement is
requested with missing or invalid verification keys, the Worker logs the configuration problem
and uses the address limits on all four routes. The log contains no pass or key material.

### Rollout

Nothing changes for any phone until step 4, which is the owner's decision. Every installed APK,
old or new, keeps getting updates as before under the address limits; an APK from before the pass
never sends one and needs nothing.

1. **Sync.** Set `UPDATE_PASS_SIGNING_KEY` and deploy it (`pnpm --filter @wave/sync run deploy`).
   How to make the key pair: [the sync README](../sync/README.md#update-pass-key). Check that
   `GET /v1/update-pass` with a session answers a pass, and without one `401`.
2. **Updates.** Set `UPDATE_PASS_PUBLIC_KEYS` (`wrangler secret put`, as there) and deploy it
   (`pnpm --filter @wave/updates run deploy`), leaving `REQUIRE_UPDATE_PASS` unset. Check that
   `/v1/manifest`, `/v1/assets/<hash>`, `/v1/apk` and `/v1/notes` answer as before.
3. **App.** The release from the push to `main` (a full build, as the APK's account module and
   update headers change) is the first APK that asks for a pass and sends it. Once it is
   installed, a signed-in phone's checks skip the limits.
4. **Enforcement, only when the owner says so.** After current phones have a compatible APK,
   `wrangler secret put REQUIRE_UPDATE_PASS` with the value `true`, from `apps/updates`. A phone
   without a pass then gets no over-the-air update (`204` and `403`) but still finds and installs
   new APKs through `/v1/apk`. `wrangler secret delete REQUIRE_UPDATE_PASS` turns it off again.
   Phones keep assets they already downloaded.

`keep_vars` in `wrangler.toml` keeps any of these set as a plain variable in the dashboard across
a deploy as well.

For key rotation, deploy both public keys in `UPDATE_PASS_PUBLIC_KEYS` (comma-separated), then
replace the sync signing key. Keep the old public key until passes issued under it expire (31 days
at most). The private key stays in the sync Worker, out of CI, the APK and the update Worker.

## What R2 holds

```
assets/<sha256 hex>                       a bundle or asset
updates/<channel>/<runtime>/<id>.json     a published update, with its signed manifest
updates/<channel>/<runtime>/latest.json   { "updateId": ... }: what that channel's phones get
notes/<channel>/<version>.json            a release's notes, as `notes` above
notes/<channel>.json                      every release's notes on the channel, with its date
notes/<channel>.answer.json               the same, as `GET /v1/notes` sends it
updates/<channel>/history.json            what the channel keeps, newest first
apks/<channel>/latest.json                the channel's newest APK, as `apk` above
desktop/<channel>/latest.json             the desktop's signed update for each platform
desktop/<channel>/history.json            every desktop release's notes, newest first
desktop/<channel>/versions/<version>.json a desktop version's signed publication
desktop/<channel>/files/<version>/…       its installers and the Windows blockmap
```

A failed upload leaves phones on the previous update: `latest.json` moves after everything the
update needs. wrangler can't list a bucket, so `history.json` is the listing that rollback and
retention read.

Each channel keeps its last 10 updates, promotions included, and a release removes the older
ones. A file stays while an update of either channel names it. An APK whose runtime version has
no update left finds nothing new and stays on the JS it has.

Desktop installers are kept for each channel's 5 newest versions (`KEPT_DESKTOP_VERSIONS` in
`src/desktopRetention.ts`). After a publish, the installers and blockmap of the versions that fell
out are deleted; it looks at the 5 versions past the kept ones, so a deletion that failed is tried
again by the next publishes. Every version keeps its `versions/<version>.json` and its
`history.json` entry, so What's New and the history keep its notes. A desktop rollback goes back
only to one of the 5 kept versions and refuses an older one.

Files from before this rule, or older than what a publish looks at, go with
`node scripts/desktop-retention.ts` from `apps/updates`, wrangler logged in. It prints each key it
would delete and the total bytes and deletes nothing; with `--delete` it deletes exactly those.
With `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` it also lists the bucket, for the
blockmaps' sizes, and leaves out keys that are already gone.

## Rolling back

GitHub › Actions › **Roll back an update** › Run workflow, with the channel and the version to go
back to (`0.46.1-ti`, as in the release's tag). `expo-updates` only moves to a newer `createdAt`,
so this republishes that version's bundle under a new id and time. Phones on the channel with the
same runtime version move to it at their next check, and the next release replaces it. The new
id and time need a new signature, so the workflow takes the `UPDATES_SIGNING_KEY` secret too,
from the channel's Environment. Rolling back `main` waits for the owner's approval.

The run fails and says why when `UPDATES_SIGNING_KEY` isn't set (phones reject an unsigned update,
so it promotes nothing), the channel doesn't keep that version, phones are already on it, or it
was built for another runtime version than the channel's newest update. A bundle can't
cross a native change: release a fix instead. `Constants.expoConfig.version` on the phone reads
the promoted version.

It also fails, before anything is signed, when the version's GitHub Release has no sealed
provenance record for its tag's commit and APK, or when R2's update isn't the export that record
admitted (`docs/release-provenance.md`, Rollback). Each published update keeps the list of its
exported files for this check. A release published before records goes back only with the
`allow_unrecorded` input set, which the owner decides, and then on its runtime version alone.

## What the owner sets up

Nothing here is provisioned yet. Until it is, every release logs `Skipping the over-the-air
update` and is published as usual, and phones find no update. The Worker's URL is already in
`apps/mobile/app.config.ts`, so deploy it under the account whose subdomain is
`leonardolp2424.workers.dev`, or change the URL there (which takes a new APK).

`apps/updates/setup.sh` walks through steps 1 to 4. These are the same steps by hand:

1. Create the bucket: `pnpm --filter @wave/updates exec wrangler r2 bucket create wave-updates`.
   Keep it private: phones reach it only through the Worker.
2. Deploy the Worker: `pnpm --filter @wave/updates run deploy`. Check it answers:
   `curl -i https://wave-updates.leonardolp2424.workers.dev/v1/manifest` gives `400`.
3. Create a Cloudflare API token with **Workers R2 Storage: Edit** on the account. As
   Cloudflare documents it, that covers every bucket in the account and their settings, not
   Workers. This step is setup advice: `docs/verification/1132.md` records what the live token
   was found to hold.
4. Add these secrets to both Environments, `ti` and `main` (GitHub › Settings › Environments;
   `gh secret set <name> --env ti`, then `--env main`), never as repository secrets. "Release
   secrets" in `docs/spec.md` says who sees them:
   - `CLOUDFLARE_API_TOKEN`: that token.
   - `CLOUDFLARE_ACCOUNT_ID`: the account's id, from the Cloudflare dashboard.
   - `UPDATES_SIGNING_KEY`: the signing key, set up as in "Build and CI" in `docs/spec.md`. A
     release and a rollback both sign with it. Do that before step 5, so the first APK holds the
     certificate.
5. Install the first APK with `expo-updates` by hand. Later JS-only releases reach it with no
   install.

A change to this package isn't released with the app. Follow the
[Worker deployment checklist](../sync/README.md#deploying) for the release tag and checks. The
first deploy with `RequestCounts` applies its migration (`v1` in `wrangler.toml`) by itself.
