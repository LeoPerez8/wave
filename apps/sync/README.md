# Wave sync service

`apps/sync` is the backend behind the Wave account: a Cloudflare Worker in front of one Turso
(libSQL) database. Wave's other backend, the update service, is `apps/updates`. It checks Google ID tokens, holds sessions, merges pushed rows by Core's rules
(`mergeRows`, `mergePlays` from `@wave/core`), serves pulls, asks Genius and Ticketmaster for signed-in phones, keeps the app logs phones upload and
deletes accounts. It also keeps each account's public orbit summary and hands it to the other
accounts (Other orbits, spec #1965). See "Wave
account and sync", "Genius About" and "Followed artists" in `docs/spec.md`.

| File                    | What it holds                                                            |
| ----------------------- | ------------------------------------------------------------------------ |
| `src/worker.ts`         | The Worker entry: builds the service from the Worker's secrets and vars  |
| `src/service.ts`        | The routes, sessions, the rate limits and the allowlist                  |
| `src/google.ts`         | Checking a Google ID token (RS256 against Google's JWKS)                 |
| `src/store.ts`          | Push (merge and number changes), pull (pages) and account deletion       |
| `src/collaborations.ts` | A collaborative playlist's record: owner, members, leaving and removal   |
| `src/invites.ts`        | Invites to a collaborative playlist: send, cancel, list, accept, decline |
| `src/accountSearch.ts`  | The invite search: Wave accounts by name                                 |
| `src/orbits.ts`         | The accounts' public orbit summaries: keep, remove, serve                |
| `src/proxy.ts`          | A provider's fixed requests: the cache, the provider call, its failures  |
| `src/tables.ts`         | The synced tables: wire fields, checks and columns                       |
| `src/migrations.ts`     | The schema, as ordered migrations                                        |
| `src/limits.ts`         | `SYNC_LIMITS` and `USAGE_WARNINGS`                                       |
| `src/sessions.ts`       | Session expiry and the hourly deletion of expired sessions               |
| `src/maintenance.ts`    | The hourly maintenance (the Cron Trigger): expired sessions, usage       |
| `src/usage.ts`          | The hourly usage watch                                                   |
| `src/turso.ts`          | The way to Turso: Hrana over HTTP with the Worker's own `fetch`          |
| `src/compatibility.ts`  | The compatibility report: current use against the selected limits        |
| `scripts/migrate.ts`    | Runs pending migrations against `TURSO_DATABASE_URL`                     |
| `scripts/account-id.ts` | Prints an account's id by its email (`scripts/fetch-logs.sh` uses it)    |
| `scripts/cpu-bench.ts`  | Times each kind of request's CPU, cold and warm (CPU per request)        |

## API

Every body is JSON but an app log's (`POST /v1/logs`). Every route but `POST /v1/session` needs
the session token as `Authorization: Bearer <sessionToken>`. Only `POST /v1/session` ever answers a session token,
and nothing logs a session token, an ID token, an address or a password.

### Refused before the database

Some requests are refused before they cost a database query, by the address Cloudflare
names in `CF-Connecting-IP` (kept only as a SHA-256):

- Past `maxRequestsPerAddressPerMinute`, any route answers `429` with
  `{ "error": "limit", "limit": "maxRequestsPerAddressPerMinute" }`. It's sized for a carrier
  that puts many phones behind one address.
- A token that isn't the shape `POST /v1/session` gives (43 base64url characters) answers
  `401 { "error": "unauthorized" }` without a lookup.
- Past `maxFailedLookupsPerAddressPerMinute` lookups that find no session, the address's
  session routes answer
  `429` with
  `{ "error": "limit", "limit": "maxFailedLookupsPerAddressPerMinute" }` for
  `failedLookupBlockSeconds`, valid sessions included. Requests that find their session never
  count toward it, and other addresses aren't affected.

Both counts come from Cloudflare's rate limiting binding (`[[ratelimits]]` in
`wrangler.toml`), which counts locally and approximately: they're a best-effort brake on
heavy traffic, not an exact count per address. At most once a minute, the Worker logs how many requests it
refused and why (`sync service refused requests: unknown_session=20, held_address=140`), with
no token and no address.

### `POST /v1/session`

Signs in. The ID token must carry a valid RS256 signature by one of Google's keys, the
issuer `accounts.google.com`, an audience matching `GOOGLE_CLIENT_ID` (Wave's web client id)
or the optional `GOOGLE_DESKTOP_CLIENT_ID` (Wave's Desktop OAuth client id), an
expiry in the future and a verified email. The first sign-in with a Google account creates
its Wave account (keyed by Google's `sub`).

```json
{ "idToken": "<Google ID token>" }
```

`200`:

```json
{ "sessionToken": "<43 characters>", "email": "ana@example.com", "name": "Ana Souza" }
```

`name` is the name the service keeps for the account, `null` when it has none. Every sign-in
stores the ID token's `name` claim, cleaned and cut to 100 characters by Core's `accountName`
(`packages/core/src/accountName.ts`); a token without the claim leaves the name there is.
Every sign-in also stores the token's `picture` claim as the account's photo when Core's
`accountPhotoUrl` (`packages/core/src/accountPhoto.ts`) accepts it: an `https:` address on a
host ending in `.googleusercontent.com`. A token without one, or with any other address, stores
none, so a photo removed on Google goes, and marks the photo as the sign-ins' for good
(`photo_from_sign_in`): from then on `PUT /v1/account/name` leaves it. The members of a
collaborative playlist see the account by its name and photo, and nothing else of it. Migration
`0020_account_photo` adds the `photo_url` column, empty for the accounts there were until they
sign in or their app sends one, and `photo_from_sign_in`, 0 for them.

`401 { "error": "invalid_id_token" }` when the token doesn't check out,
`403 { "error": "not_allowed" }` when `ALLOWED_EMAILS` is set and the email isn't on it,
`429` past `maxSignInsPerMinute`: attempts from one address (Cloudflare's `CF-Connecting-IP`,
counted before the ID token is checked) or sign-ins to one Google account.

Those counts live in one table that keeps only the current minute and holds at most
`maxSignInKeysPerMinute` addresses and Google accounts together. When it's full, an attempt
from an address or for a Google account not yet counted that minute answers
`429 { "error": "limit", "limit": "maxSignInKeysPerMinute" }`, with `Retry-After` until the
next minute. Keys already counted keep counting toward `maxSignInsPerMinute`, nothing is
evicted or reset, and sessions already made keep working, since a request with a session never
touches the table. The cost: a flood from enough addresses can hold back new sign-ins for the
rest of a minute. That was accepted in #1127 over a table that grows with the flood.

A sign-in that would make a new account is refused, and makes nothing, when the service holds
`maxAccounts` accounts (`403 { "error": "limit", "limit": "maxAccounts" }`) or has made
`maxNewAccountsPerDay` in the last 24 hours (`429 { "error": "limit", "limit":
"maxNewAccountsPerDay" }`, with `Retry-After` until the oldest of them is a day old). Existing
accounts sign in either way. An account is one Google subject, so more phones and repeat
sign-ins take no new place, and a deleted account's place goes to the next new sign-in. The
daily count only sees accounts that still exist, so it isn't a cap on registrations after
deletions.

An account has at most `maxSessionsPerAccount` (10) valid sessions. A sign-in first deletes the
account's sessions that went 90 days without a request, then makes the session only if fewer
than 10 are left, all in one transaction, so sign-ins at the same moment can't pass the limit.
Past it, the sign-in answers `403 { "error": "limit", "limit": "maxSessionsPerAccount" }`,
makes nothing and ends no session: every phone already signed in stays signed in. Signing out
on one phone (`DELETE /v1/session`) frees its place, and Sign Out on All Phones
(`DELETE /v1/sessions`) frees all of the account's places and no other account's. An account
that held more than 10 valid sessions when the limit arrived keeps all of them and gets a new
one only once it is below 10; that excess is counted in the rollout evidence, not reported as
within the limit.

The service keeps only a SHA-256 of the session token. A session lasts until it is ended,
the account is deleted, or it goes 90 days without a request: then it answers
`401 { "error": "unauthorized" }` and is deleted. Every request made with it starts the 90
days again. A session that never comes back is deleted by the account's next sign-in or by the
hourly maintenance ([Hourly maintenance](#hourly-maintenance)), whichever is first.

### `DELETE /v1/session`

Signs this session out. `204`, no body. The account's other sessions stay signed in.

### `DELETE /v1/sessions`

Signs out everywhere: ends every session of the account, this one included. `204`, no body.
Other accounts' sessions stay.

### `GET /v1/update-pass`

A session-authenticated request for an over-the-air update pass. It uses the normal sync
authentication and request limits. The response contains `pass` and `expiresAt` (UTC milliseconds
since the Unix epoch). The Ed25519-signed pass carries only the expiry, rounded to a UTC midnight
about 30 days away. With no usable signing key, the response is `200` with `{"pass":null}`.
Both responses use `Cache-Control: no-store`.

### `POST /v1/push`

Changed rows in, by table. Every table is optional.

```json
{
  "songs": [Song],
  "playlists": [Playlist],
  "playlistEntries": [PlaylistEntry],
  "favorites": [Favorite],
  "preferences": [Preference],
  "playRemovals": [PlayRemoval],
  "plays": [Play],
  "follows": [Follow],
  "hiddenReleases": [HiddenRelease],
  "notifiedShows": [NotifiedShow],
  "dismissedSuggestions": [DismissedSuggestion],
  "dislikes": [Dislike],
  "looks": [Look]
}
```

Each row of every table but `plays` is a Core `SyncRow`, with the table's own fields:

```json
{ "id": "…", "changedAt": 1760443200000, "phoneId": "…", "deleted": false, …fields }
```

A removal is a tombstone: `"deleted": true`, and the table's own fields can be left out.
Each pushed row is merged with the stored one by `mergeRows`: the later `changedAt` wins and
the greater `phoneId` breaks a tie. Plays are merged by `mergePlays`: a play whose `id` is
already held is ignored.

| Table                  | `id`                             | Fields (`?` may be `null`)                                                                                                                                                                                                                                                                                        |
| ---------------------- | -------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `songs`                | recording key                    | `title`, `credit`, `album?`, `albumArtist`, `discNumber?`, `trackNumber?`, `durationMs`, `year?`, `genre?`, `videoId?`, `addedAt`                                                                                                                                                                                 |
| `playlists`            | playlist id                      | `name`, `createdAt`                                                                                                                                                                                                                                                                                               |
| `playlistEntries`      | entry id                         | `playlistId`, `orderKey` (Core's `orderKeyBetween`), `songId?` (recording key), `ytSong?` (the YT Music song as the app stores it, text), `addedAt`, `title?`, `credit?`, `album?`, `durationMs?`, `videoId?` (a Library song's own fields), `addedBy?` (see below). Exactly one of `songId` and `ytSong` is set. |
| `favorites`            | recording key, or `yt:<videoId>` | `addedAt`, `ytSong?` (a favorite without a file: its song as a playlist entry stores it, text; `null` for a Library favorite, whose id is a recording key)                                                                                                                                                        |
| `preferences`          | preference key                   | `value?` (text: what the app's key-value store holds, `null` for nothing)                                                                                                                                                                                                                                         |
| `playRemovals`         | the play's id                    | none (a play removed from Listening History; Undo is a tombstone)                                                                                                                                                                                                                                                 |
| `plays`                | play id (made on the device)     | `songId` (recording key), `startedAt`, `listenedMs`, `durationMs?`, `endReason` (`completed`, `skipped`, `stopped`, `interrupted`), `counted` (boolean), `contextType?`, `contextId?`, `source` (`phone`, `auto`, `desktop`), `importedFrom?` (`blackplayer`)                                                     |
| `follows`              | artist name key                  | `name`, `level` (`releases`, `shows`), `followedAt`, `deezerId?`, `ytBrowseId?`                                                                                                                                                                                                                                   |
| `hiddenReleases`       | release key                      | none                                                                                                                                                                                                                                                                                                              |
| `notifiedShows`        | Ticketmaster event id            | none                                                                                                                                                                                                                                                                                                              |
| `dismissedSuggestions` | artist name key                  | `dismissedAt` (when the follow suggestion was dismissed; Undo is a tombstone)                                                                                                                                                                                                                                     |
| `dislikes`             | recording key, or `yt:<videoId>` | `title`, `artists` (a JSON array of names, as text), `durationMs?`, `dislikedAt` (the song as it was listed when disliked; removing the dislike is a tombstone)                                                                                                                                                   |
| `looks`                | Look id (made on the phone)      | `name`, `snapshot` (the Look's settings as JSON text, Core's `writeLookSnapshot`), `published` (boolean), `updatedAt` (deleting the Look is a tombstone)                                                                                                                                                          |

Times are ms since the epoch; numbers are integers. Ids and text are at most 16,384
characters. The tables and their fields are Core's wire (`SYNC_TABLE_NAMES`, `SYNC_FIELDS` in
`packages/core/src/syncWire.ts`), which the app reads pulls with; `src/tables.ts` builds its
tables from them.

Plays also accept optional, nullable `snapshot` and `videoId` fields. `snapshot` uses
Core's `PlaySnapshot` shape: `{ title: string, artist: string, album: string | null,
artworkPath: string | null, thumbPath: string | null }`. `artist` is the artist credit
as written; the artwork fields hold cover references, not image bytes. `videoId` is a
streamed play's YouTube video id; `songId` stays its recording key. Older clients may
omit both fields, which come back as null. Snapshot text has the same length limit
as other text. Migration `0005_play_snapshots` adds the nullable storage columns.

Migration `0006_follows` adds `follows`, `hidden_releases` and `notified_shows`. A service
from before it refuses a push naming them, so deploy it before an app that sends them. The
app leaves empty tables out of a push (Core's `pushBody`), so only a phone with follows
would be refused.

Migration `0009_dismissed_suggestions` adds `dismissed_suggestions`, the follow suggestions
the owner dismissed. Deploy it before an app that sends them; as with follows, only a phone
with a dismissal would be refused by an older service.

Migration `0014_dislikes` adds `dislikes`, the songs the owner disliked. A dislike's `id` is
the song's recording key, or `yt:<videoId>` for a YT Music song the Library has no file of.
The service merges dislikes and favorites each on their own; a song left with both is settled
by the app (Core's `settleMarks`), which pushes the removal. Deploy it before an app that
sends dislikes: an older service refuses a push naming them, so a phone with a dislike would
push nothing until it's deployed.

Migration `0031_play_removals` adds `play_removals`, the plays the owner removed from Listening
History, by the play's id. The play's row stays in `plays`, which only ever grows, and a removal
may come before it: the service checks neither against the other, and the app leaves the play
out. An app from before it pushes without the table and drops it from a pull, so it keeps showing
the play. A pull from this service always names `playRemovals`, an empty list included, which is
how an app knows it may send them (Core's `takesPlayRemovals`): against an older service, which
would refuse the whole push, it keeps them unpushed and syncs the rest.

Migration `0021_looks` adds `looks`, the Looks the owner saved (docs/spec.md, Looks). The
service keeps a Look's `snapshot` as the text the app sends, so a field a newer Wave adds to it
passes through an older one. Deploy it before an app that sends Looks: an older service
refuses a push naming them, so a phone with a saved Look would push nothing until it's deployed.
An account may have `maxPublishedLooks` (20) Looks published at once: a push that takes it past
that answers `413 { "error": "limit", "limit": "maxPublishedLooks" }` and stores nothing, while
one that doesn't raise the count (a rename, an unpublish) is taken.

Migration `0023_favorites_without_file` adds the `ytSong` field to `favorites`: a favorite
of a song the Library has no file of carries its song, under `yt:<videoId>` for a YT Music song
starred or the recording key of a song that left the Library. A push from a Wave from before it
sends no `ytSong`, and the stored one stays (`keptWhenOmitted`); such a Wave parks a `yt:`
favorite with the rows waiting for a song it lacks, and keeps working. Deploy it before an app
that sends `ytSong`: an older service drops the field, so its favorites without a file would
come back as Library favorites.

`200`, how many rows of each table won (and were stored), and the rows stored with another
change time than the one pushed:

```json
{
  "accepted": {
    "songs": 1,
    "playlists": 0,
    "playlistEntries": 1,
    "favorites": 0,
    "preferences": 1,
    "playRemovals": 0,
    "plays": 1,
    "follows": 0,
    "hiddenReleases": 0,
    "notifiedShows": 0,
    "dismissedSuggestions": 0,
    "dislikes": 0,
    "looks": 0
  },
  "corrected": {
    "playlists": [{ "id": "…", "changedAt": 1760443200000 }]
  }
}
```

A `changedAt` ahead of the service's clock is stored as the service's time (Core's
`withinServiceClock`), before the merge, in every table but `plays`, which carries none.
`corrected` names each such row that was stored, by table, with the time it now has; a table
with none is left out. The app takes that time for its own row (Core's `readPushAnswer`), so
it agrees with the service and doesn't push the row again. An app from before `corrected`
ignores it.

A push is all or nothing. `400 { "error": "bad_request", "detail": "songs[3].durationMs isn't an integer" }`
for a row that isn't valid or a table that doesn't exist.

### `GET /v1/pull?since=<cursor>`

The rows changed after `since`, oldest change first, at most 50 a page. Leave `since` out
(or send `0`) for everything.

```json
{
  "songs": [Song],
  "playlists": [Playlist],
  "playlistEntries": [PlaylistEntry],
  "favorites": [Favorite],
  "preferences": [Preference],
  "playRemovals": [PlayRemoval],
  "plays": [Play],
  "follows": [Follow],
  "hiddenReleases": [HiddenRelease],
  "notifiedShows": [NotifiedShow],
  "dismissedSuggestions": [DismissedSuggestion],
  "dislikes": [Dislike],
  "looks": [Look],
  "cursor": "1234",
  "more": false,
  "collaborations": [Collaboration],
  "endedCollaborations": [{ "playlistId": "…", "reason": "left", "endedAt": 1760443200000 }]
}
```

Rows have the shapes pushed. A tombstone comes as `{ "id", "changedAt", "phoneId", "deleted": true }`.
Keep `cursor` for the next pull (it's opaque: send it back as is), and pull again at once while
`more` is `true`. With nothing new, `cursor` is the one sent.

Each accepted change gets the account's next change number in the transaction that writes
it, and a pull reads every table in one snapshot, so a pull never misses a change pushed
while it runs.

`collaborations` and `endedCollaborations` are not rows and have no cursor: every page states
them whole, as they are when the pull is answered (see
[Collaborative playlists](#collaborative-playlists)). `collaborations` lists each
collaborative playlist the account is in. `endedCollaborations` lists the playlists the
account was in and isn't any more, each with `reason`: `left` when the account left, `ended`
when the owner removed it or ended the collaboration (the answer doesn't say which). An end stays in every pull until the account joins that playlist again.
A playlist the account owned and ended is in neither list. An app from before these two keys
reads the rest of the page as before (Core's `readPullPage` takes the tables it knows).

### Collaborative playlists

A playlist's collaboration record (`docs/spec.md`, Collaborative playlists; `docs/adr/0005`):
the playlist's rows stay in the owner's account, and the record names the owner and the
members with when each joined. The owner is a member too. A playlist id names one
collaboration in the whole service. All five routes need the session.

A `Collaboration`, with the owner first and the others in the order they joined:

```json
{
  "playlistId": "5f0c…",
  "members": [
    {
      "accountId": "0b6e…",
      "name": "Ana Souza",
      "photoUrl": "https://lh3.googleusercontent.com/a/…",
      "joinedAt": 1760443200000,
      "owner": true,
      "self": true
    }
  ]
}
```

`name` is the account's Google account name and `photoUrl` its Google photo, each `null` when
the service has none; no email is ever given. The app reads a member without `photoUrl` (from a
service before photos were kept) as having none. `self` marks the account that asked. `accountId` is the service's id of the
account, the one `DELETE /v1/collaboration/members` takes.

| Route                                                         | Who                          | What it does                                                                                                  |
| ------------------------------------------------------------- | ---------------------------- | ------------------------------------------------------------------------------------------------------------- |
| `POST /v1/collaboration`, body `{ "playlistId": "…" }`        | holder                       | Makes a playlist of the session's account collaborative, with the account as owner. `200` the `Collaboration` |
| `DELETE /v1/collaboration?playlist=<id>`                      | owner                        | Ends it: the record goes, the playlist's rows stay as they are. `204`                                         |
| `GET /v1/collaboration/members?playlist=<id>`                 | a member                     | `200` the `Collaboration`                                                                                     |
| `DELETE /v1/collaboration/members?playlist=<id>&account=<id>` | owner                        | Removes that member. `204`                                                                                    |
| `DELETE /v1/collaboration/membership?playlist=<id>`           | a member who isn't the owner | Leaves. `204`                                                                                                 |

Making a playlist collaborative again answers the collaboration as it is. Nothing here
changes a synced row or a cursor: the owner's and the members' devices learn of a make, a
removal, a leave and an end from their next pull.

Refusals:

- `404 { "error": "not_found" }`: `POST` for a playlist the account doesn't hold (unknown,
  deleted or another account's); removing an account that isn't in the playlist.
- `409 { "error": "taken" }`: `POST` for an id that names another account's collaboration.
- `403 { "error": "not_member" }`: the playlist isn't collaborative or the account isn't in
  it. The two answer the same.
- `403 { "error": "not_owner" }`: ending or removing a member as a member who isn't the owner.
- `403 { "error": "owner_cannot_leave" }`: the owner leaving, or removing itself.
- `400 { "error": "bad_request" }`: no `playlistId`, `playlist` or `account`.

Deleting an account (`DELETE /v1/account`) takes it out of the playlists it is in. Each
playlist it owns passes to the member who joined first, who becomes its owner: the playlist
row and every entry that names its id, Graveyard ones included, move to that account as its
next changes, so its ordinary pull carries them, and they count in its caps from then on,
even past them. A row that account held with the same id is replaced. The other members stay
in it and get no end record. A playlist with no other member goes with the account. An entry
tombstone keeps its playlist id, so it moves with it; one stored before migration
`0019_collaborative_entries` has none and goes with the account. The entries the account
added stay and name no one (`addedBy` becomes `null`).

Migration `0017_collaborations` adds `collaborations`, `collaboration_members` and
`collaboration_ends`, and changes no table there was. Deploy it before an app that calls
these routes.

### Invites

The only way into a collaborative playlist (`docs/spec.md`, Collaborative playlists, Invites).
Any member finds a Wave account by its name and invites it; the account sees the invite with a
preview of the playlist and accepts or declines it. There is one pending invite per playlist
and account, and it never expires on its own. Accepting, declining and cancelling delete it;
so do ending the collaboration, the owner deleting the playlist, deleting the invited account
or the one that sent it, and the invited account joining the playlist. An account invited
again after declining gets a new invite. Every route needs the session.

| Route                                                                            | Who                      | What it does                                                                                                 |
| -------------------------------------------------------------------------------- | ------------------------ | ------------------------------------------------------------------------------------------------------------ |
| `GET /v1/accounts/search?q=<text>`                                               | anyone                   | `200 { "accounts": [{ "accountId": "…", "name": "Bo Lima", "photoUrl": … }] }`: see below                    |
| `POST /v1/collaboration/invites`, body `{ "playlistId": "…", "accountId": "…" }` | a member                 | Invites that account. `204`                                                                                  |
| `DELETE /v1/collaboration/invites?playlist=<id>&account=<id>`                    | its sender, or the owner | Cancels that account's invite. `204`                                                                         |
| `GET /v1/collaboration/invites?playlist=<id>`                                    | a member                 | `200 { "invites": [{ "accountId", "name", "photoUrl", "invitedBy", "createdAt" }] }`, oldest first           |
| `GET /v1/invites`                                                                | anyone                   | The session's account's invites, newest first: see below                                                     |
| `POST /v1/invites/accept`, body `{ "playlistId": "…" }`                          | the invited account      | Joins the playlist as a member, as any member joined; drops its end record for it. `200` the `Collaboration` |
| `POST /v1/invites/decline`, body `{ "playlistId": "…" }`                         | the invited account      | Deletes the invite; no one is told. `204`                                                                    |

"Anyone" is any signed-in account. The search finds other accounts whose Google account name
holds `q` (accents, case and extra spaces aside), at most 10, in name order: never the email, and
never the account searching. A blank `q` finds no one, and one past 200 characters answers
`400`. `invitedBy` is the id of the member who sent the invite.

`GET /v1/invites` answers `{ "invites": [...] }`, each:

```json
{
  "playlistId": "5f0c…",
  "playlistName": "Road trip",
  "songCount": 23,
  "from": { "accountId": "0b6e…", "name": "Ana Souza", "photoUrl": "https://…" },
  "createdAt": 1760443200000,
  "members": [
    {
      "accountId": "0b6e…",
      "name": "Ana Souza",
      "photoUrl": "https://…",
      "joinedAt": 1760443200000,
      "owner": true,
      "self": false
    }
  ],
  "entries": [{ "id": "…", "playlistId": "5f0c…", "orderKey": "a0", "...": "…" }]
}
```

`songCount` counts the entries in the playlist's list, removed ones aside, and `entries` are
those entries in their order, each as a member's `GET /v1/collaboration/pull` gives it.
`members` is the playlist's `Collaboration` members. An invite to a playlist its owner deleted
isn't listed.

The service's account limit (`maxAccounts`) bounds who can join: only an account the service
holds can be found or invited, and accepting makes no account, so it joins even when the
service is full. There's no member limit per playlist beyond it.

Refusals, besides `400 bad_request` (a field or query parameter missing):

- `403 { "error": "not_member" }`: inviting, cancelling or listing a playlist's invites as an
  account that isn't in it, or for a playlist that isn't collaborative.
- `404 { "error": "not_found" }`: inviting an account the service doesn't hold.
- `409 { "error": "already_member" }`: inviting a member, the one inviting included.
- `409 { "error": "already_invited" }`: inviting an account that already has a pending invite to
  the playlist.
- `403 { "error": "not_inviter" }`: cancelling as a member who neither sent the invite nor owns
  the playlist.
- `404 { "error": "no_invite" }`: cancelling, accepting or declining an invite that isn't
  pending (cancelled, answered, or its collaboration ended).

Migration `0027_playlist_invites` adds `playlist_invites` (playlist, invited account, the
member who sent it, created at; one row per playlist and account), and changes no table there
was. The owner deploys `@wave/sync` with it (`pnpm --filter @wave/sync run deploy`) before
the app release that calls these routes.

The invite links that came before (`/v1/collaboration/invite`, `/v1/invite`,
`/v1/invite/join`, the `GET /invite` page and `GET /.well-known/assetlinks.json`) are gone and
answer `404`. Their table, `collaboration_invites` (migration
`0018_collaboration_invites`), stays, unused; deleting an account still deletes the links it
made there.

#### A member's push and pull of one playlist

A member who isn't the owner syncs each collaborative playlist with two requests of its own,
in the same cycle as its account's push and pull. Both write and read the rows in the owner's
account, so the owner's ordinary push and pull carry the members' changes, and both check
membership first. The owner may call them too.

- `POST /v1/collaboration/push?playlist=<id>`: the body and answer of `POST /v1/push`,
  holding only that playlist's row and entries. The rows merge into the owner's as any push
  merges (Core's `mergeTableRows`, a change time ahead of the service's clock corrected) and
  count in the owner's caps. An entry the owner holds in another playlist, or in none (a
  removal stored before entries kept their playlist), is dropped and the rest is stored, so
  the push is still done and the app stops sending it. So is a removal of an entry the service
  never held: nothing says which playlist it was in. The playlist's row takes the member's
  `name` alone; `createdAt` stays as stored.
- `GET /v1/collaboration/pull?playlist=<id>&since=<cursor>`: `{ "playlists": [Playlist],
"playlistEntries": [PlaylistEntry], "cursor": "<n>_<owner>", "more": false }`, every change
  of the playlist's row and entries after the cursor, whoever made it, oldest first and paged
  as `GET /v1/pull`. The cursor is per playlist and opaque to the app; start with none. It names
  the owner whose change numbers it counts, so after the playlist passes to another owner a
  cursor taken before starts from the beginning. Core's `readPullPage` reads it.

Refusals, besides those of `POST /v1/push`:

- `403 { "error": "not_member" }`: the playlist isn't collaborative (never was, or it ended)
  or the account isn't in it.
- `403 { "error": "deleted" }`: a push to a playlist whose row is a tombstone while it is
  still collaborative. The owner deleting the playlist ends its collaboration in the same push,
  as `DELETE /v1/collaboration` does, so members are then refused as `not_member` and their
  account pull says it ended.
- `403 { "error": "not_owner" }`: a push that deletes the playlist.
- `400 { "error": "bad_request", "detail": "…" }`: a push with another table, another
  playlist's row, or an entry that names another playlist; no `playlist`; a cursor that isn't
  one.
- `413 { "error": "limit", "limit": "maxCollaborativeSongs" }` or `"maxCollaborativeEntries"`.

#### Playlist Timeline

The Timeline uses separate playlist-scoped routes so the account's ordinary push and pull keep
their existing wire shape. The client sends one immutable record at a time; an action id is
idempotent, so a dropped response or offline retry cannot duplicate it.

- `GET /v1/timeline?playlist=<id>&since=<cursor>&hiddenSince=<viewerCursor>` returns `{ "actions": [...], "hidden": [...],
"cursor": "<n>", "hiddenCursor": "<v>", "more": false }`. The cursor is per playlist and the page holds at most one
  immutable action, so a retry asks only for the action not yet applied. Every complete action
  carries its ordered `before` and `after` song snapshots. The hidden array is only the signed-in
  account's states, including `hidden: false` reveal tombstones. Once actions catch up, apply
  at most 64 viewer changes per page. Continue while either cursor advances and `more` is true.
  Reset both cursors together on account or membership changes. Since-only clients receive the
  current action's state during replay and the latest 64 changes when caught up.
- `PUT /v1/timeline?playlist=<id>` accepts `{ "action": <record> }`, or a viewer state with
  `actionId`, `hidden`, `changedAt` and `phoneId`. Action records are insert-only. Viewer states
  merge by changed time and then phone id, in the same order on every device.
- For large records, PUT sends ordered slices of the same record as `fragment`, with zero-based
  `part` and total `parts`. The client packs at most 480 KiB of UTF-8 song JSON per request.
  The first 202 returns an `upload` token to repeat on every subsequent part. Restarting at
  zero replaces only that uploader's unfinished copy. The final PUT atomically publishes the
  parts and a single action with one cursor. Any retry of a published action returns 200.
  A page with `parts` instead of song arrays requires GET on the same playlist with
  `&sequence=<n>&part=<index>` for each pair of arrays. Apply the version and advance the
  cursor only after every part arrives. A Worker without fragment support cannot mistake
  a slice for a whole action.
- Access is checked against the live playlist or its collaboration membership for every request.
  Anyone who can see the playlist reads its history; members can add actions. A stranger gets
  the same 404 for a read and a write. Hide and reveal rows are keyed by the authenticated
  account, never by the playlist owner.

Migrations `0032_playlist_timeline`, `0033_playlist_timeline_cursor` and
`0034_playlist_timeline_parts` add history, private viewer state, cursors and bounded song
rows. A staged row belongs to its uploader. Published rows use the empty account key and
follow the playlist through owner transfers and deletion. Migration `0035_timeline_owners`
keys all four tables by playlist owner and id. It rolls back if a legacy history has zero or
multiple candidate owners. Resolve ownership before retrying. The old Worker cannot serve
Timeline or account deletion after this migration, so roll forward on failure. Deploy
`@wave/sync` before releasing a client with Timeline sync. Older clients continue using the
unchanged account push and pull routes; newer clients treat a 404 on the optional Timeline route
as an older Worker and retry on their next sync.

What the service keeps of a collaborative playlist's rows, whoever pushes them, the owner's
ordinary push included:

- **Who added an entry.** `addedBy` is the account id (the `accountId` of the member list) of
  the session that first stored the entry; what an app sends is ignored, and later changes keep
  it. Every new entry of any playlist gets it; making a playlist collaborative names its owner on
  the entries stored before the field. An entry of a deleted account has `null`.
- **A Library song's own fields** (`title`, `credit`, `album`, `durationMs`, `videoId`), for
  the other members to match their Tracks by. An app from before them leaves them out, and a
  row it pushes keeps what's stored; a Library entry it adds to a collaborative playlist, with
  its recording key alone, is filled from the owner's `songs` row.
- **Bounds** (Core's `collaborativeRow`): the playlist's name, an entry's `title`, `credit` and
  `album`, and the title, artists and album inside `ytSong` are cut to 300 characters; a cover
  in `ytSong` (`artworkUrl`) that isn't an https address on YouTube's or Google's image hosts
  (`ytimg.com`, `googleusercontent.com`, `ggpht.com`) becomes `null`. The video a swapped
  entry keeps for Undo (`ytSong.swappedFrom`) gets the same limits, and the app reads it within
  them too.
- **Size.** At most `maxCollaborativeSongs` live entries and `maxCollaborativeEntries` with
  the removed ones, as well as the owner's `maxPlaylistEntries`. A push past one is refused only
  when it raises that count, so a playlist already past it still takes moves and removals.
- **A deleted playlist.** The owner's push that deletes a collaborative playlist ends its
  collaboration (the other members get an `ended` record), and a live entry the same push, or
  a later one while it is still collaborative, sends into it is left out; removals still go in.

Migration `0019_collaborative_entries` adds those entry columns and an index for the
per-playlist pull. Deploy it before an app that sends them.

### `DELETE /v1/account`

Deletes every row and every session of the account and the account.
It leaves the collaborative playlists it is in, and the ones it owns end.
The session isn't enough: the body holds a Google ID token from a fresh sign-in.

```json
{ "idToken": "<Google ID token>" }
```

The token must pass the `POST /v1/session` checks, have been issued (`iat`) within the last
5 minutes and name the session account's Google `sub`. `204`, no body.

`401 { "error": "id_token_required" }` when the body has no ID token (an app from before this
check), `401 { "error": "invalid_id_token" }` when it doesn't check out. Either way nothing is
deleted and the session stays; the app tells these apart from `unauthorized`, which means the
session itself ended.

Its app logs go first ([App logs](#app-logs)): the Worker lists `logs/<account id>/` and
deletes what it finds, a page at a time, then the account. A failure there leaves the account
as it was, so deleting it again finishes the job.

### `PUT /v1/account/name`

Keeps a name and a photo for the session's account, as a sign-in keeps the ID token's: a
signed-in app sends its Google account name and photo each time it starts or signs in, each only
when it has one, so an app that signed in before they were kept fills them in.

```json
{ "name": "Ana Souza", "photoUrl": "https://lh3.googleusercontent.com/a/ACg8oc…=s96-c" }
```

Both fields are optional. The name is stored when Core's `accountName` accepts it (text that
isn't empty once cleaned), cleaned and cut to 100 characters as a sign-in's is. The photo is
accepted when Core's `accountPhotoUrl` accepts it (an `https:` URL on a host ending in
`.googleusercontent.com`), and stored only while the account hasn't signed in since photos were
kept: a sign-in's photo, or its lack of one, is newer than what an older phone holds, so after
the first such sign-in the body's photo is ignored. A photo that isn't accepted is ignored too,
and the photo there was stays. So until that sign-in an app can set any address on that host.
`204`, no body, when it accepted at least one of them, stored or ignored as above.
`400 { "error": "bad_request" }` when it accepts neither, and nothing changes. Deleting the
account deletes the name and the photo with it.

### `GET /v1/genius/search?q=<text>`, `GET /v1/genius/song?id=<id>`, `GET /v1/genius/referents?song=<id>&page=<n>`

Genius's search, song and referents as the Lyrics view asks them, answered with Genius's JSON
as it came. The service asks Genius with its own `GENIUS_ACCESS_TOKEN`; a phone never holds
it. Each route stands for exactly one Genius request, built by Core's `geniusUpstreamUrl`
(`packages/core/src/geniusProxy.ts`) from the functions the phone used to call Genius with:

| Route                                               | Genius request                                                                 |
| --------------------------------------------------- | ------------------------------------------------------------------------------ |
| `search?q=<text>`                                   | `api.genius.com/search?q=<text>`                                               |
| `song?id=<id>`                                      | `api.genius.com/songs/<id>?text_format=plain`                                  |
| `referents?song=<id>&page=<n>&per=10`               | `api.genius.com/referents?song_id=<id>&text_format=plain&per_page=10&page=<n>` |
| `referents?song=<id>&page=<n>` (Waves before #2070) | `api.genius.com/referents?song_id=<id>&text_format=plain&per_page=50&page=<n>` |

Any other parameter, a repeated one, an id that isn't a positive whole number, a page past 100 (20 without `per`)
or an empty search, or one over 1,000 characters, answers `400 { "error": "bad_request" }`
and asks Genius nothing. Redirects aren't followed.

Answers are kept in Cloudflare's cache for a day, keyed by the Genius request alone (a hash
of it), never by the account, so another phone asking the same thing gets it with no Genius
request. Each account may send these routes `maxGeniusRequestsPerMinute` requests, cached
answers included, and make Genius answer `maxGeniusRequestsPerDay` in a UTC day (cached
answers don't count; the counts are in `upstream_usage`). Genius answering anything but `200`
JSON, an answer holding the token, or no answer in 10 s gives
`502 { "error": "upstream_failed" }` with nothing of Genius's answer, and nothing is cached.
The log line says only `genius answered <status>`. A Worker without `GENIUS_ACCESS_TOKEN` or
`GENIUS_LIMITER` answers `503 { "error": "unavailable" }`.

### `GET /v1/ticketmaster/attractions?keyword=<name>`, `GET /v1/ticketmaster/events?attractionId=<id>&countryCode=<cc>`

A show check's attraction search and events, answered with Ticketmaster Discovery's JSON as it
came. The service asks Ticketmaster with its own `TICKETMASTER_API_KEY`; a phone never holds
it. Each route stands for exactly one request, built by Core's `ticketmasterUpstreamUrl`
(`packages/core/src/ticketmasterProxy.ts`), and the service adds `&apikey=<key>`:

| Route                                       | Ticketmaster request (`app.ticketmaster.com/discovery/v2/…`)           |
| ------------------------------------------- | ---------------------------------------------------------------------- |
| `attractions?keyword=<name>`                | `attractions.json?keyword=<name>&classificationName=music&size=20`     |
| `events?attractionId=<id>&countryCode=<cc>` | `events.json?attractionId=<id>&countryCode=<cc>&sort=date,asc&size=30` |

Any other parameter, a repeated one, an empty name or one over 500 characters, an id that
isn't letters, digits, `_` or `-` (64 at most), or a country that isn't two capital letters
answers `400 { "error": "bad_request" }` and asks Ticketmaster nothing.

Answers are kept in Cloudflare's cache for 12 hours, keyed by the request without the key (a
hash of it), never by the account. Ticketmaster takes about 5 requests a second for the key,
from every phone together, so the requests an isolate sends it start at least 250 ms apart; a
request that would wait more than 5 s for its turn answers `503 { "error": "busy" }` and asks
nothing. Each account may send these routes `maxTicketmasterRequestsPerMinute` requests, and
make `maxTicketmasterAttractionSearchesPerDay` attraction searches and
`maxTicketmasterEventLookupsPerDay` event lookups in a UTC day, cached answers included (the
counts are in `upstream_usage`, one row for each). A show check costs at most one of each per
artist, so that's 200 artists a day; the phone stops its own check there without asking.
Failures are Genius's too: `502 { "error": "upstream_failed" }` with nothing of Ticketmaster's
answer (its over-quota error names the key), nothing cached, and a log line that says only
`ticketmaster answered <status>`. A Worker without `TICKETMASTER_API_KEY` or
`TICKETMASTER_LIMITER` answers `503 { "error": "unavailable" }`.

### `GET /v1/shows/calendar`

Home in Brazil reads the weekly calendar in one authenticated, bodyless request
without query parameters. It returns `{ "artistKeys": [...], "shows": [...], "suppressed": [...] }`.
`artistKeys` lists this account's synced, active shows-level follows, including
artists without published dates. A missing key leaves that artist's local tickets
untouched while the follow syncs. The other two lists contain public `FollowShow`
rows. The response is marked `no-store`. An invalid calendar row
fails the entire request so the phone can keep its last good tickets. This read
contacts no provider and spends no artist lookup allowance.

### `GET /v1/shows?artist=<name>&countryCode=<cc>`

This signed-in lookup supplements the existing Ticketmaster routes. The two parameters
are required exactly once, with no extras. The artist must be nonblank and at most 500
characters, the country two uppercase letters. A bad request gets 400. The response
is `{ "shows": [...], "failed": [...] }`, with Core's `FollowShow` rows and the names of
sources that failed or ran out of budget. The phone can retain their previous shows and
combine fresh results with Ticketmaster in local time. Disabled sources are skipped.
Outside Brazil, with none enabled, both lists are empty and no allowance is charged.

**Weekly calendar (#3176).** Deploy migration `0037_weekly_shows` before publishing
the first calendar. For Brazil, this lookup counts toward the account's daily
limit even with all external sources off. It reads the latest publication by
normalized artist name, independently of the account. No provider key is needed.
One row holds the publication week, private research state and two public lists,
updated together by the local publisher. The Worker reads only those lists.
Account deletion removes the account's follows and leaves the shared calendar intact.

Confirmed rows in `shows` have a `weekly:` ID shared by every performer on the
same bill. The HTTPS `ticketUrl` leads to an official announcement when
`announcement` is true. A sold-out show sets `soldOut`. On success, `suppressed`
lists former performances in the same format so the phone can discard stale
provider matches. A failed calendar read sets `weeklyFailed` instead, preserving
the other providers' results. Older phones ignore these additional fields.

**Activation (#3168).** Deploy migration `0036_show_budgets` with this Worker before
the phone release. Each source is off until the owner has permission covering Wave's
use, including ticket links, attribution, storage and which artists may be requested.
Set only approved secrets with `pnpm exec wrangler secret put <name>` from `apps/sync`.

- `BANDSINTOWN_APP_ID` requires permission to request any followed artist, beyond
  access limited to one artist. One [upcoming events request](https://help.artists.bandsintown.com/en/articles/9186477-api-documentation).
- `SONGKICK_API_KEY` requires licensed access. One [artist search](https://www.songkick.com/developer/artist-search),
  then the first page of the matching artist's [calendar](https://www.songkick.com/developer/upcoming-events-for-artist).
- `EVENTIM_BR_ARTISTS` is a JSON map of approved artist names to exact authorized pages,
  for example `{"Example":"https://www.eventim.com.br/artist/example/"}`. Only Brazilian
  lookups use it. The Worker reads JSON-LD from that page alone. No redirects are followed.
- Set `SHOW_LIMITS` last. Include only authorized sources, named `bandsintown`, `songkick`
  or `eventim`. An example shape is `{"songkick":{"perDay":100,"spacingMs":1500,"ttlSeconds":3600}}`.
  Choose values within the grant, including any quota used elsewhere. Leave a source off
  when its terms cannot be met. Removing its entry disables it.

All three numbers must be integers. Wave accepts 1–1,000 outbound requests per UTC day,
1,000–86,400,000 ms minimum spacing after each response and 0–43,200 seconds of shared
cache time (0 disables caching). Songkick needs at least two calls a day and at most
5,000 ms spacing so both calls fit the wait limit. Missing or invalid settings disable
that source. These bounds describe Wave's implementation. Provider terms may be stricter.

Each uncached request, even a failed one, takes a turn in Turso across accounts and
Worker instances. A busy source waits at most five seconds for a turn. All calls and
waits share a 15-second deadline. The phone receives completed results even when another
source times out. Changing a source's cache duration invalidates its old cache keys. A provider's
429 defers further calls until its `Retry-After` (seconds or HTTP date, one hour
without a usable value). The cache holds parsed results only, keyed by a hash without
credentials or account details. The phone receives no upstream errors, credentials or
raw pages. Account limits include cache hits and are independent of Ticketmaster.

### `GET /v1/looks?sort=<popular|new>&cursor=<cursor>`

The community gallery (docs/spec.md, Looks), for anyone: the published, live Looks of every
account, 24 a page. `sort` is `popular` (the default: most different appliers first, then the
newest change) or `new` (newest change first), and `cursor` is the `next` of the page before
(none for the first).

```json
{
  "looks": [
    {
      "id": "3f0c…",
      "name": "Night",
      "snapshot": "{\"appearance\":\"dark\",…}",
      "author": { "name": "Ana Lima", "photoUrl": "https://lh3.googleusercontent.com/…" }
    }
  ],
  "next": "24"
}
```

The author is the account's name and photo, either null when the account has none; never its
email or id. A Look's `id` is a hash of its account and its row, the same each time. A deleted
account's Looks are gone with its rows. Another sort or a cursor that isn't one answers
`400 { "error": "bad_request" }`. Only the address's rate (`maxRequestsPerAddressPerMinute`)
holds the route, and the page's fixed size bounds an answer. An answer may be cached for a minute.

A session is optional. Sent with one, the listing leaves out that account's own Looks (the phone
shows them in Your Looks), so the pages stay 24 long and no account id reaches the phone; the
answer is then `private, no-store`, and the session's `maxRequestsPerMinute` holds it too. Both
answers carry `Vary: Authorization`, so a cache never serves the public page to a session. A
session that isn't one answers `401`, never listing as signed out. Deploy this before an app that
sends the session: an older service ignores it and lists the account's own Looks.

### `POST /v1/looks/apply`

Someone tapped Apply on a gallery Look (a preview doesn't count). The body is
`{ "look": "<gallery id>" }` with the session, or `{ "look": "<gallery id>", "applier": "<id>" }`
without one, where `applier` is a random id (16 to 64 letters, digits, `_` or `-`) the phone
keeps for this alone. Each Look counts each applier once, the account when a session is sent
and the phone's id otherwise, and never its author's own account (Core's `lookApplyCounts`).
Answers `204` whether or not the apply counted: the count is only Popular's sort key and no
answer carries it. A Look the gallery hasn't listed, or that is unpublished or deleted, answers
`404 { "error": "not_found" }`; a body without a gallery id, or signed out without a valid
`applier`, answers `400`. A session that isn't one answers `401`, never counting as signed out.
The address's rate and `maxBodyBytes` hold it, and a session's `maxRequestsPerMinute` too.

Migration `0022_look_applies` adds `look_gallery_ids` (each gallery id's account and row, kept
when the gallery first lists the Look) and `look_applies` (one row per Look and applier).
Deleting an account removes its applies and the applies to its Looks.

### `POST /v1/logs`

A phone's app log, the entries written since its last upload after the log's header
(docs/spec.md, App log, Uploads), gzip-compressed: the body is the gzip bytes, with
`Content-Type: application/gzip` and no `Content-Encoding`, so nothing in front of the Worker
inflates it. Needs a session and counts toward `maxRequestsPerMinute` like every session route.

The Worker never decompresses or parses the body. It checks the session, the declared
`Content-Length` and then the bytes as they arrive, stopping past `maxLogBytesPerRequest`
(`413`), counts them toward the account's UTC day in `log_usage` (one upsert; past
`maxLogBytesPerDay` it answers `429` with `Retry-After` until the next day, and counts nothing),
and writes them to the `LOGS` bucket as they came, under
`logs/<account id>/<UTC date>/<HH-MM-SS.mmm>-<8 hex>.log.gz`. `204`, no body. A body of another
type, with a `Content-Encoding` or empty answers `400`; a Worker without the bucket answers
`503 { "error": "unavailable" }`. The day's count never lists the bucket: a listing is a Class A
operation.

Migration `0025_log_usage` adds `log_usage`: one row per account, its day and that day's bytes.

### Public orbits

Other orbits (spec #1965) lets an account listen through another's taste. The phone builds a
summary of its account's orbit and taste (Core's `orbitSummary`: `at`, the 9 `orbit` songs, the
strongest `taste` scores and the most recent `disliked` keys) and the service keeps it, one per
account, and serves it to the other accounts. The service computes nothing from the history: a
phone sends a summary only while its Public profile is on and it has an orbit, and removes it
otherwise. All three routes need a session and count toward `maxRequestsPerMinute`.

Migration `0026_public_orbits` adds `public_orbits`: one row per account (its id, the summary as
JSON, when it was last put). Deleting the account deletes its row.

#### `PUT /v1/orbit`

The session's account's summary, as the body, replacing the one kept. `204`, no body. A body
past `maxOrbitSummaryBytes` (64 KiB, Core's `ORBIT_SUMMARY_MAX_BYTES`) answers
`413 { "error": "limit", "limit": "maxOrbitSummaryBytes" }` and isn't read past it; one that
isn't JSON, or that Core's `parseOrbitSummary` refuses (not 9 orbit songs, past a cap, a field
of the wrong shape), answers `400 { "error": "bad_request" }`. Either way the summary kept stays.
What's kept is what `parseOrbitSummary` gives back, so a field it doesn't know isn't kept.

#### `DELETE /v1/orbit`

Removes the session's account's summary and its Listening now start (below): Public profile
turned off, or no orbit any more. `204`, no body, whether or not it had them.

#### `GET /v1/orbits`

Every other account's summary put within the last 14 days (Core's `recentWindowStart`), by the
service's clock (`updated_at`), never the phone's `at`, so a phone with a wrong clock neither
stays listed nor drops out early. Each comes with the account's id, name and photo as a
collaborative playlist's members are listed (the photo null when the account has none); an
account without a name isn't served, since nobody could tell it apart. Never the session's own
account, on any of its phones. Few accounts exist (`maxAccounts`), so one answer holds them all, in no
order to rely on; the answer is `no-store`.

```json
{
  "orbits": [
    {
      "accountId": "0b6e…",
      "name": "Bo Lima",
      "photoUrl": "https://lh3.googleusercontent.com/…",
      "summary": { "at": 1792000000000, "orbit": […], "taste": {…}, "disliked": […] }
    }
  ]
}
```

The Worker sends each summary as the JSON it kept, without parsing it, and Turso picks the
fresh ones (`json_extract` on `at`). No answer says who asked for an account's summary, and
nothing counts it.

### Listening now

Orbits shows each public account’s latest shared song (spec #2134). While a phone's Public
profile is on, each song that starts on it goes up the moment it starts, and the service keeps
one start per account, stamped with its own clock, until replaced or cleared. The phone decides
when to send it using Core’s `listeningStart` and `sendsListeningStarts`. A failed start is never
retried. Both routes need a session and count toward
`maxRequestsPerMinute`.

Migration `0028_listening` adds `listening`: one row per account (its id, the start as JSON, when
it reached the service), indexed by `started_at`. Making the profile private clears its row in the same
transaction as the accepted preference. Returning to public clears any start left from a private
profile by an older Worker. `DELETE /v1/orbit` and deleting the account also clear the row.

#### `POST /v1/listening`

The song that just started, as Core's `parseListeningStart` takes it, replacing the one kept,
started at the service's time. `204`, no body.

```json
{
  "recordingKey": "mezzanine\u001fmassive attack\u001fteardrop",
  "videoId": "u7K72X4eo_s",
  "title": "Teardrop",
  "credit": "Massive Attack",
  "album": "Mezzanine",
  "durationMs": 330000
}
```

Keys (`recordingKey`, `videoId`) are up to 1000 characters and text up to 200, the orbit
summary's limits; `videoId`, `album` and `durationMs` may be null. A body that isn't JSON or that
the check refuses answers `400 { "error": "bad_request" }`. While the account's synced Public
profile switch (the `settings.publicProfile` preference) is off, it answers
`403 { "error": "private" }`. A rejected request writes nothing. A valid start takes one statement.

#### `GET /v1/listening`

The latest shared start of each other public account, in account ID order, with no age cutoff.
`now` is the service's time, which the phone counts the time since a start from, so a phone's
wrong clock changes nothing. One query returns at most one row per other account. The answer is `no-store`.

```json
{
  "now": 1792000000000,
  "listening": [
    {
      "accountId": "0b6e…",
      "song": {
        "recordingKey": "…",
        "videoId": null,
        "title": "…",
        "credit": "…",
        "album": null,
        "durationMs": 241000
      },
      "startedAt": 1791999880000
    }
  ]
}
```

### Errors

| Status | Body                                                                                           |
| ------ | ---------------------------------------------------------------------------------------------- |
| 400    | `{ "error": "bad_request", "detail"?: "…" }`                                                   |
| 401    | `{ "error": "unauthorized" }` (no session, or it ended)                                        |
| 401    | `{ "error": "invalid_id_token" }`                                                              |
| 401    | `{ "error": "id_token_required" }`                                                             |
| 403    | `{ "error": "not_allowed" }`                                                                   |
| 403    | `{ "error": "private" }` (`POST /v1/listening` while Public profile is off)                    |
| 403    | `{ "error": "limit", "limit": "maxAccounts" }`                                                 |
| 403    | `{ "error": "limit", "limit": "maxSessionsPerAccount" }`                                       |
| 404    | `{ "error": "not_found" }`                                                                     |
| 413    | `{ "error": "limit", "limit": "<name>" }`                                                      |
| 429    | `{ "error": "limit", "limit": "maxRequestsPerMinute" }`, with `Retry-After`                    |
| 429    | `{ "error": "limit", "limit": "maxSignInsPerMinute" }`, with `Retry-After`                     |
| 429    | `{ "error": "limit", "limit": "maxSignInKeysPerMinute" }`, with `Retry-After`                  |
| 429    | `{ "error": "limit", "limit": "maxNewAccountsPerDay" }`, with `Retry-After`                    |
| 429    | `{ "error": "limit", "limit": "maxRequestsPerAddressPerMinute" }`, with `Retry-After`          |
| 429    | `{ "error": "limit", "limit": "maxFailedLookupsPerAddressPerMinute" }`, with `Retry-After`     |
| 429    | `{ "error": "limit", "limit": "maxGeniusRequestsPerMinute" }`, with `Retry-After`              |
| 429    | `{ "error": "limit", "limit": "maxGeniusRequestsPerDay" }`, with `Retry-After`                 |
| 429    | `{ "error": "limit", "limit": "maxTicketmasterRequestsPerMinute" }`, with `Retry-After`        |
| 429    | `{ "error": "limit", "limit": "maxTicketmasterAttractionSearchesPerDay" }`, with `Retry-After` |
| 429    | `{ "error": "limit", "limit": "maxTicketmasterEventLookupsPerDay" }`, with `Retry-After`       |
| 429    | `{ "error": "limit", "limit": "maxShowLookupsPerDay" }`, with `Retry-After`                    |
| 429    | `{ "error": "limit", "limit": "maxLogBytesPerDay" }`, with `Retry-After`                       |
| 500    | `{ "error": "internal" }`                                                                      |
| 502    | `{ "error": "upstream_failed" }`                                                               |
| 503    | `{ "error": "unavailable" }`                                                                   |
| 503    | `{ "error": "busy" }`                                                                          |

## Limits

`SYNC_LIMITS` in `src/limits.ts`. Past one, the service answers `413` (`429` for a rate,
`403` for `maxAccounts` and `maxSessionsPerAccount`) and names it. Starting values, so a 50,000-song Library with 200,000 plays fits:

| Limit                                     | Value     |                                                      |
| ----------------------------------------- | --------- | ---------------------------------------------------- |
| `maxBodyBytes`                            | 2 MiB     | per request; a large first push goes in batches      |
| `maxPushBytes`                            | 192 KiB   | per push, checked before the session                 |
| `maxSongs`                                | 100,000   | rows per account, tombstones included                |
| `maxPlaylists`                            | 5,000     |                                                      |
| `maxPlaylistEntries`                      | 250,000   |                                                      |
| `maxCollaborativeSongs`                   | 2,000     | live entries of one collaborative playlist           |
| `maxCollaborativeEntries`                 | 10,000    | its entries with the removed ones                    |
| `maxFavorites`                            | 100,000   |                                                      |
| `maxPreferences`                          | 200       |                                                      |
| `maxPlays`                                | 1,000,000 |                                                      |
| `maxPlayRemovals`                         | 50,000    |                                                      |
| `maxFollows`                              | 5,000     |                                                      |
| `maxHiddenReleases`                       | 50,000    |                                                      |
| `maxNotifiedShows`                        | 50,000    |                                                      |
| `maxDismissedSuggestions`                 | 50,000    |                                                      |
| `maxDislikes`                             | 50,000    |                                                      |
| `maxLooks`                                | 2,000     |                                                      |
| `maxPublishedLooks`                       | 20        | published at once                                    |
| `maxRequestsPerMinute`                    | 120       | per session                                          |
| `maxSignInsPerMinute`                     | 10        | `POST /v1/session`, per address and per account      |
| `maxSignInKeysPerMinute`                  | 1,000     | addresses and accounts counted in a minute, together |
| `maxAccounts`                             | 10        | accounts the service holds at once                   |
| `maxNewAccountsPerDay`                    | 10        | new accounts in any 24 hours                         |
| `maxSessionsPerAccount`                   | 10        | valid sessions per account, for a new sign-in        |
| `maxRequestsPerAddressPerMinute`          | 600       | every route, per address                             |
| `maxFailedLookupsPerAddressPerMinute`     | 20        | lookups that find no session, per address            |
| `failedLookupBlockSeconds`                | 300       | how long an address past the line above is held back |
| `maxGeniusRequestsPerMinute`              | 30        | the Genius routes, per account                       |
| `maxGeniusRequestsPerDay`                 | 1,000     | Genius requests the cache didn't answer, per account |
| `maxTicketmasterRequestsPerMinute`        | 300       | the Ticketmaster routes, per account                 |
| `maxTicketmasterAttractionSearchesPerDay` | 200       | attraction searches, cached or not, per account      |
| `maxTicketmasterEventLookupsPerDay`       | 200       | event lookups, cached or not, per account            |
| `maxShowLookupsPerDay`                    | 200       | extra show lookups, cached or not, per account       |
| `maxLogBytesPerRequest`                   | 512 KiB   | an app log upload's gzip body                        |
| `maxLogBytesPerDay`                       | 5 MiB     | app log bytes per account and UTC day                |
| `maxOrbitSummaryBytes`                    | 64 KiB    | a public orbit summary (`PUT /v1/orbit`)             |

A table's row limit counts its tombstones with its live rows, and the service never removes either
to make room. A push is refused whole only when a table it adds an id to would then hold more rows
than its limit; a change to an id the account already holds (an edit, a removal, bringing it back)
always fits, so a table already past its limit keeps its rows and refuses only new ids. A refused
push stores nothing and moves no cursor.

The two per-address rates, `maxGeniusRequestsPerMinute` and `maxTicketmasterRequestsPerMinute`
are also the `simple.limit` of `ADDRESS_LIMITER`, `FAILED_LOOKUP_LIMITER`, `GENIUS_LIMITER` and
`TICKETMASTER_LIMITER` in `wrangler.toml`; a test fails when they differ. Change both, then
deploy. The two per-address rates are best effort (Refused before the database). The phone stops a show check at 200 artists a UTC day, Core's
`TICKETMASTER_ARTISTS_PER_DAY`, checking artists it never checked first and then the oldest
checks, so a longer list is covered over the following days. Ticketmaster allows the key 5,000
requests a day in all, shared by every account.

A push that would take a table past its limit is refused whole.

## Hourly maintenance

Every hour (`[triggers]` in `wrangler.toml`) the Worker runs `src/maintenance.ts`. It deletes
every session that went 90 days without a request, so a phone that never comes back doesn't
keep its place, and runs the usage watch below. Each task runs whatever happens to the other:
missing analytics secrets or a failed Cloudflare request don't stop the session cleanup, and a
failed cleanup logs `maintenance: couldn't delete expired sessions` and still runs the watch.
It deletes nothing else: no valid session, synced row, tombstone or app log (the bucket's
lifecycle rule expires app logs).

The run has Workers Free's 10 ms of CPU, like a request. It reaches Turso through
`src/turso.ts`, one HTTP request per statement (CPU per request, below).

### Every session lost while the account is full

If an account holds 10 valid sessions and none of those phones still has its token (all reset,
lost or reinstalled), a new sign-in is refused until one expires, 90 days after its last
request. Nothing in the service resets this, on purpose: there is no public route to end
sessions without one of them, and no way around the Google sign-in. When the holder can't wait,
the owner ends that account's sessions with the runbook's step for ending sessions, scoped to
that one account, after confirming who is asking through a channel the owner already trusts.
The account's data stays, and the holder signs in again.

## CPU per request

Workers Free gives an invocation 10 ms of CPU, and a Worker that keeps passing it gets error 1102. Requests aim at 5 ms at the P99, and the hourly run stays under the limit, by doing little in JavaScript (#1889, #1984, #2061, #2070):

- `src/turso.ts` speaks Turso's Hrana over HTTP directly: a request to Turso is one
  `JSON.stringify` and its answer one `response.json()`, both the runtime's. The libSQL client
  wrote and read the same JSON in JavaScript and defined a property per column per row, which
  was most of a request's CPU. It stays for the scripts and the tests, which open a database
  file.
- The service is built at an isolate's first request and kept (`src/worker.ts`).
- At an isolate's start, `src/warmup.ts` runs the routes phones call (pull, push of each table,
  invites, the log upload, orbits) against a database that is only its own answers, so
  V8 has compiled their code before the first request. Without it a new isolate's first pull or
  push cost 7–12 ms on Cloudflare; with it, 2–4. Startup has its own limit (1 s); the Worker's
  is about 30 ms.
- A pull is one request to Turso after the session check, and a push two: the held rows, counts
  and change number in one, the writes and the commit in the other.
- Core is side-effect free (`"sideEffects": false`), so the bundle carries only what the Worker
  imports: 151 KiB instead of 551.
- Provider answers are passed on unparsed (checked by type and first character), and asked
  small: 20 Ticketmaster attractions, 30 events, 10 Genius referents a page.
- A pull page's rows come from the database as JSON text (`wireRowSql` in `src/tables.ts`), and
  the Worker joins them into the answer without decoding a field. A member's pull of one
  playlist builds its rows in the Worker (`wireRow`); a test holds the two to the same rows.
- A push's upserts share one statement text per table, sent to Turso once per push.
- A pull page is 50 rows and the app's push batch 25 (at most 64 KB).

`scripts/cpu-bench.ts` times each kind of request in a fresh process against a stand-in for
Turso: the first request (nothing of the service has run, as in a new isolate) and warm ones.

```sh
node apps/sync/scripts/cpu-bench.ts setup /tmp/wave-cpu
node apps/sync/scripts/cpu-bench.ts run /tmp/wave-cpu turso "pull 200 songs"
```

The in-process bench can't price what happens in workerd (a subrequest, a first compile), so
measure on Cloudflare itself. `wrangler tail --format json` gives each invocation's `cpuTime`
(whole ms) with its request: keep the method, the path and the timings, never the headers or
the query. #2070 deployed a copy of this Worker (`wave-sync-bench`, its own `wrangler` config with
its own rate-limit namespaces) on a database of its own, seeded an account through it, sent
each kind of request at it, and redeployed it to time new isolates.

What counts is Workers analytics after a deploy: `wave-sync`'s request CPU by outcome
(`workersInvocationsAdaptive`, `quantiles { cpuTimeP50 cpuTimeP99 }` and `max { cpuTime }`,
grouped by `status`). An app from before #2070 pushes 100 rows at a time, which costs more than
5 ms. One from before #1889 pushes 1,000 (about 320 KB): past `maxPushBytes`, it is refused by its
declared length before the session check (#2222), since one such phone resent a refused batch
every few minutes at 6–10 ms each.

## Usage watch

Every hour but the first of the UTC day, as part of the hourly maintenance, the Worker reads
today's requests to every Worker on the Cloudflare account (Workers Free stops all of them at
100,000 a day, from midnight UTC) and compares them with `USAGE_WARNINGS` in `src/limits.ts`:

| Threshold              | Value  |                                 |
| ---------------------- | ------ | ------------------------------- |
| `workerRequestsPerDay` | 70,000 | of Workers Free's 100,000 a day |

Past it, it logs a line starting `wave usage warning:` with `console.error`, once a UTC day
(the `usage_warnings` table remembers which went out). When it can't read the figures it logs
the same kind of line, once a day. Search the Worker's logs for `wave usage warning` to see
them; a Cloudflare notification on that line emails the owner. Without its secrets the watch
is skipped. The 00:00 UTC run doesn't read them: today has barely begun, and Cloudflare's
analytics have held that run until the 15-second timeout, then warned that they couldn't be
read. Change the threshold in `src/limits.ts` and deploy.

Each run first deletes the `usage_warnings` rows older than today and the 29 UTC days before
it, so with today's two kinds of line the table holds at most 60 rows. That cleanup runs with
or without the secrets and whether or not Cloudflare answers; if it fails, the run logs a note
and still reads the figures. There's no route that runs it.

### Operational tables

The rows the service keeps for itself, apart from the synced Library, and what bounds each:

| Table                   | Bound                                                                                      |
| ----------------------- | ------------------------------------------------------------------------------------------ |
| `usage_warnings`        | today and the 29 UTC days before, deleted by the usage watch                               |
| `upstream_usage`        | one row per account and provider count (four today), reset by the next UTC day's request   |
| `show_budgets`          | one row per additional show source with its daily count and next allowed request           |
| `log_usage`             | one row per account, overwritten by the next UTC day's upload; deleted with the account    |
| `sign_in_windows`       | `maxSignInKeysPerMinute` keys of the current minute; a sign-in deletes older minutes' rows |
| `sessions`              | ended by sign-out, 90 idle days or account deletion (`POST /v1/session`)                   |
| `accounts`              | `maxAccounts`                                                                              |
| `migrations`            | one row per migration                                                                      |
| `collaborations`        | one row per collaborative playlist, a live playlist of its owner when made                 |
| `collaboration_members` | one row per collaborative playlist and account in it, so at most `maxAccounts` a playlist  |
| `collaboration_ends`    | one row per account and playlist it was in and isn't any more; deleted with the account    |
| `public_orbits`         | one row per account, replaced by its next summary; deleted with the account                |
| `listening`             | one row per account, replaced by its next start; deleted with the profile or the account   |

The usage watch deletes `usage_warnings` rows and nothing else. Sessions, sign-in counts,
tombstones and synced rows are bounded by the session, sign-in and table limits above, never by
it; it never resets a provider's count for the day either.

Turso's usage (rows read and written, storage) is checked by hand once a month, in Turso's
dashboard. The Worker holds no Turso Platform token: one can do far more than read usage, and
the Worker already holds the database.

## Compatibility report

Before a limit from the security readiness spec (#1122) is switched on, the compatibility report
checks that it wouldn't interrupt how the service is used now. It only reads and only counts:
accounts are `account-1`, `account-2`… by creation order, and no token, email, Google subject,
key or row leaves the database. It changes nothing, evicts no account and revokes no session.

It compares, against the limits it's checking (`SELECTED_LIMITS` in `src/compatibility.ts`):

- accounts held, against `maxAccounts`;
- per account, valid sessions (used in the last 90 days) against `maxSessionsPerAccount`, and
  expired ones the hourly maintenance hasn't deleted yet apart;
- per account and synced table, rows held with tombstones counted, against the table's limit;
- this minute's sign-in counters against `maxSignInKeysPerMinute`, and older ones apart;
- `usage_warnings` rows against 60, and those older than the 30 days kept;
- `upstream_usage` rows, and the most one account holds, against four.

The result is `compatible`, `incompatible` or `insufficient-evidence`, dated, with the
environment's name, the revision checked and the reasons. Over `maxAccounts`, `maxSessionsPerAccount`
or a table's limit is flagged, and so is being exactly at one: the next phone's sign-in or the
next new row would be refused. A full sign-in counter table is flagged too. Without the database,
or without the owner's checks of the installed app, the result is `insufficient-evidence`, never
`compatible`.

Run it from the owner's machine with a read-only database token, right before activation:

```sh
turso db tokens create wave-sync --read-only --expiration 1h
TURSO_DATABASE_URL=libsql://… TURSO_AUTH_TOKEN=<read-only token> \
  pnpm --filter @wave/sync run compatibility --environment production-sync \
  --revision <commit being switched on> \
  --installed-client sign-in=passed,push-pull=passed,library-preserved=passed,sessions-preserved=passed
```

It prints the report as JSON and exits 0 when compatible, 1 when incompatible and 2 on
insufficient evidence. Pass `--installed-client` only with what you saw on a phone running the
installed Wave against that service: signing in again, a push and a pull, the Library unchanged
after them, and the phone's other sessions still signed in. Leave out a check you didn't see; it
stays pending. `--source fixture` marks a local or test database.

Without access to the database, run it anyway: it prints a dated `insufficient-evidence` report.
Keep that as the pending evidence, and don't switch the limit on. `activationBlockers` in
`src/compatibility.ts` is what decides whether a report can authorize activation: only a
`compatible` report of the live service, for the same revision, taken in the hour before. An
older report, one from a test database or one for another revision doesn't count, so take a new
one each time.

## Configuration

Set on the Worker, never in the repo (`wrangler.toml` holds none of them; it holds only the
rate limiting bindings, which `wrangler deploy` creates and which need Wrangler 4.36 or
later, the usage watch's Cron Trigger and the Workers Logs and Issues settings, with
invocation logs off):

| Name                         | Kind   |                                                                             |
| ---------------------------- | ------ | --------------------------------------------------------------------------- |
| `TURSO_DATABASE_URL`         | secret | `libsql://<db>-<org>.turso.io`                                              |
| `TURSO_AUTH_TOKEN`           | secret | a Turso token for that database                                             |
| `GOOGLE_CLIENT_ID`           | secret | Wave's **web** OAuth client id, the audience of the app's ID tokens         |
| `GOOGLE_DESKTOP_CLIENT_ID`   | secret | optional: Wave's Desktop OAuth client id; unset accepts only the web client |
| `ALLOWED_EMAILS`             | secret | optional: emails that may sign in, separated by commas                      |
| `GENIUS_ACCESS_TOKEN`        | secret | Genius's client access token, for the Genius routes                         |
| `TICKETMASTER_API_KEY`       | secret | Ticketmaster Discovery's API key, for the Ticketmaster routes               |
| `BANDSINTOWN_APP_ID`         | secret | optional authorized Bandsintown app ID                                      |
| `SONGKICK_API_KEY`           | secret | optional licensed Songkick key                                              |
| `EVENTIM_BR_ARTISTS`         | secret | optional authorized artist page map                                         |
| `SHOW_LIMITS`                | secret | optional grants for the extra show sources, see Activation above            |
| `UPDATE_PASS_SIGNING_KEY`    | secret | optional Ed25519 PKCS#8 private key for update passes, as PEM or base64     |
| `CLOUDFLARE_ACCOUNT_ID`      | secret | optional, for the usage watch: the Cloudflare account id                    |
| `CLOUDFLARE_ANALYTICS_TOKEN` | secret | optional, for the usage watch: a token with only Account Analytics Read     |

### Update pass key

The update pass (`GET /v1/update-pass`, `docs/spec.md` › Build and CI) is signed with an Ed25519
key that only this Worker holds, as the secret `UPDATE_PASS_SIGNING_KEY`. The update Worker holds
the matching public key, `UPDATE_PASS_PUBLIC_KEYS`, and never calls this one. Neither key is an
`EXPO_PUBLIC_*` variable, a CI secret or a file in the repo, and CI keeps signing update manifests
and APK metadata with `UPDATES_SIGNING_KEY` as before. Without the secret the route answers
`{"pass":null}`, phones keep no pass, and nothing else changes.

Generate the pair once on the owner's machine, outside the repo, set each half and delete the
private one's file:

```sh
cd "$(mktemp -d)"
node -e "
const { generateKeyPairSync } = require('node:crypto');
const { writeFileSync } = require('node:fs');
const { privateKey, publicKey } = generateKeyPairSync('ed25519');
writeFileSync('signing.txt', privateKey.export({ type: 'pkcs8', format: 'der' }).toString('base64'));
writeFileSync('public.txt', publicKey.export({ type: 'spki', format: 'der' }).toString('base64'));"
pnpm --dir <repo>/apps/sync exec wrangler secret put UPDATE_PASS_SIGNING_KEY < signing.txt
pnpm --dir <repo>/apps/updates exec wrangler secret put UPDATE_PASS_PUBLIC_KEYS < public.txt
rm signing.txt
```

Both take PEM too. The public key isn't secret; it is set with `wrangler secret put` so that a
`wrangler deploy` never drops it. Deploy sync, then updates, then let the app release go out; the
order and the switch that turns enforcement on are in [the update Worker's
rollout](../updates/README.md#rollout).

## Running it locally

The tests run every route against a fresh libSQL database file, reached as the Worker reaches
Turso (`fakeTurso` in `src/testing.ts` answers `src/turso.ts`), with a fake Google that
signs ID tokens with a generated key and serves it as a JWKS:

```sh
pnpm --filter @wave/sync test
pnpm --filter @wave/sync typecheck
```

CI runs them with the rest of the monorepo (`pnpm typecheck`, `pnpm lint`, `pnpm test`).

To run the Worker itself, start a local libSQL server with the
[Turso CLI](https://docs.turso.tech/cli/introduction), migrate it, and put the Worker's
settings in `apps/sync/.dev.vars` (ignored by git):

```sh
turso dev --db-file apps/sync/.wrangler/sync.db   # serves http://127.0.0.1:8080
TURSO_DATABASE_URL=http://127.0.0.1:8080 pnpm --filter @wave/sync migrate
```

```ini
# apps/sync/.dev.vars
TURSO_DATABASE_URL=http://127.0.0.1:8080
GOOGLE_CLIENT_ID=<web client id>.apps.googleusercontent.com
```

```sh
pnpm --filter @wave/sync dev   # wrangler dev, on http://localhost:8787
```

Signing in needs a real Google ID token for that client id; the token is checked against
Google's live keys.

## App logs

Phones with Send logs to Leo on upload their app log (`POST /v1/logs`) to the R2 bucket
`wave-logs`, bound to the Worker as `LOGS` (`[[r2_buckets]]` in `wrangler.toml`). The bucket's
lifecycle rule `expire-logs-30d` deletes every object under `logs/` 30 days after it's written;
both were made on 2026-12-06. To make them again (`wrangler login` first, from `apps/sync`):

```sh
pnpm exec wrangler r2 bucket create wave-logs
pnpm exec wrangler r2 bucket lifecycle add wave-logs expire-logs-30d logs/ --expire-days 30
```

Deploy the Worker with the binding before the app release that uploads: an older Worker
answers the route `404`, and the phone tries again at its next background.

Nothing serves the logs back. The owner reads an account's with
[`scripts/fetch-logs.sh`](../../scripts/fetch-logs.sh), from the repo root:

```sh
scripts/fetch-logs.sh ana@example.com      # the last 7 UTC days, today included
scripts/fetch-logs.sh <account id> 2       # today and yesterday
```

It finds the account by email in the sync database (with `TURSO_DATABASE_URL` and
`TURSO_AUTH_TOKEN` from the shell, or from Windows' Credential Manager as
`wave-sync/TURSO_DATABASE_URL` and `wave-sync/TURSO_DB_TOKEN` through the owner's
`~/.wave/credential.ps1`, or `WAVE_CREDENTIAL_SCRIPT`), lists and downloads the uploads through
Cloudflare's API with wrangler's own login (`wrangler r2 object` can't list), inflates them and
joins them in time order under the newest upload's header: the shape of an Export Logs file. An
account id needs no database. It only reads, and writes `wave-log-<account id>-<date>.txt` in
the current folder.

## Deploying

For #2524, deploy this Worker before publishing the clients. Migration
`0029_legacy_account_cleanup` preserves account erasure while the legacy table exists.
Check that GET and PUT on the retired credential endpoint return the normal 404 with no
body echo. Use synthetic data only. Verify that sign-in, push, pull, sign-out and revoked
sessions still work across client versions. Monitor request counts without payloads.
Record a healthy version without credential handling as the rollback target. Until one
exists, roll forward with a corrected build. Never roll back to a version serving passwords.
Keep the table and existing keys until #2533 verifies the release and rollback gates.

Both Workers (this one and `apps/updates`) are deployed from the owner's machine, never by CI. A
run that changes one deploys it, with the keys there ([The owner's machine](#the-owners-machine)),
and installed apps keep working:

1. Tests, typecheck and `pnpm exec wrangler deploy --dry-run` pass.
2. Note the live version: `pnpm exec wrangler deployments list`.
3. Deploy: `pnpm --filter @wave/<sync|updates> run deploy`.
4. Check the routes phones use (sync, manifest, assets, apk, notes); on a failure,
   `pnpm exec wrangler rollback` at once to a compatible version as described above.
5. Report the versions before and after and what was checked.

The first time, run the setup wizard from the repo root, in Git Bash on Windows or any shell on
Linux:

```sh
bash apps/sync/setup.sh
```

[`setup.sh`](setup.sh) walks through the steps below and checks each one before going on:
the Turso database and a token for it, Google's consent screen and OAuth clients (the web
client the service checks ID tokens against, an Android client for `dev.leoperez.wave` with
the SHA-1 of Expo's template debug keystore, which signs local builds and the releases before
the release key, and one with the release key's SHA-1, which signs every release since), signing in to Cloudflare, the migrations, `wrangler deploy`, the Worker's secrets,
and a check that the live
service answers `401` to requests without a valid sign-in. Last,
it writes `syncUrl` and `googleWebClientId` into `extra` in `apps/mobile/app.config.ts`, for
you to commit. It never prints a secret or writes one to disk; it keeps the web client id
and the Worker's URL in `apps/sync/.env.setup` (ignored by git) for the next run. Running it
again is safe.

By hand, the steps are:

1. Create the database and a token for it:
   `turso db create wave-sync`, `turso db show --url wave-sync`,
   `turso db tokens create wave-sync`.
2. In Google Cloud, find Wave's web OAuth client id (the one the app asks Google for ID
   tokens for).
3. Set the Worker's secrets (`wrangler login` first):

   ```sh
   cd apps/sync
   pnpm exec wrangler secret put TURSO_DATABASE_URL
   pnpm exec wrangler secret put TURSO_AUTH_TOKEN
   pnpm exec wrangler secret put GOOGLE_CLIENT_ID
   pnpm exec wrangler secret put GENIUS_ACCESS_TOKEN
   pnpm exec wrangler secret put TICKETMASTER_API_KEY
   ```

4. Migrate and deploy. The `deploy` script runs the pending migrations against the database
   in your shell's environment, then `wrangler deploy` (it needs `run`: `pnpm deploy` is a
   pnpm command of its own). It stops before `wrangler deploy` when the database holds more
   than `maxAccounts` accounts, and removes none:

   ```sh
   TURSO_DATABASE_URL=libsql://… TURSO_AUTH_TOKEN=… pnpm --filter @wave/sync run deploy
   ```

Before the first deploy with `maxSessionsPerAccount`, count each account's valid sessions in
the live database (read only, counts only; the [compatibility report](#compatibility-report)
does it) and record any account at or above 10 in the rollout evidence. If that count shows the limit would refuse a sign-in someone needs, stop and agree a
plan with the owner first; the limit never ends a session to make room, but it does refuse new
ones.

Deploy play snapshot and video id support before releasing an app that sends those
fields. Existing clients can keep pushing and pulling while the new service runs.

For Playlist Timeline (#3026), deploy migrations through `0035_timeline_owners` and these routes before
the app release. Verify a personal playlist and a collaborative playlist with synthetic accounts:
push/retry an action, read it from another authorized member, reject a stranger, and confirm one
account's hide/reveal does not appear in another account's response. A client skips Timeline
sync on a missing route (404) and retries later. After 0035, use only Workers with owner support.

Before the desktop sign-in ticket ships, the owner must create a Desktop OAuth client,
set `GOOGLE_DESKTOP_CLIENT_ID` on the Worker (for example with
`pnpm exec wrangler secret put GOOGLE_DESKTOP_CLIENT_ID` from `apps/sync`), and deploy
with `pnpm --filter @wave/sync run deploy`. Keep the client id out of the repo.
Deploy this Worker's `desktop` play-source support and ship the phone release that
accepts it before any desktop build sends plays. Existing phones keep their web client.
Deploy `@wave/sync` with the public orbit routes (`PUT`/`DELETE /v1/orbit`, `GET /v1/orbits`,
migration `0026_public_orbits`) before the app release that carries Other orbits: an older
service answers them `404`, and a phone then sends no summary and shows no one.
Deploy it with the Listening now routes (`POST`/`GET /v1/listening`, migration
`0028_listening`) before the app release that sends starts: an older service answers them `404`,
and the phone drops the start.

For removed plays (#2672, migration `0031_play_removals`), deploy before the app release that
sends them. The migration goes first, as the `deploy` script runs it: the Worker from before
works with the table there, while the new one without it answers every pull `500`. After a
rollback, phones keep their new removals until a pull names the table again. The older Worker
also passes over the removals the account holds, so a phone that pulls then misses those until
they change again, and an account deleted then leaves its `play_removals` rows behind. Prefer
rolling forward with a fix.

### The owner's machine

Keys are read there, never asked for or printed: `~/.wave/credential.ps1 get <target>`
(Credential Manager) or `dpapi-get <target>` (`~/.wave/secrets/`, `/` written `_`).

- Deploys, migrations and queries: `wave-sync/TURSO_DATABASE_URL` and `wave-sync/TURSO_DB_TOKEN`,
  the latter passed as `TURSO_AUTH_TOKEN`.
- `wave-sync/TURSO_AUTH_TOKEN` is the Turso platform token: the database answers it `401` by
  design.
- The live `ALLOWED_EMAILS` list is kept in `wave-sync_ALLOWED_EMAILS` (DPAPI). To add someone,
  append, `wrangler secret put ALLOWED_EMAILS`, and seal it back; no deploy.
- Probing the updates Worker: one download per asset a day (three allowed per address, shared
  with the owner's phones).

## Extending it

- **A route:** a handler in `src/service.ts`, wrapped in `withSession` when it needs a
  session, and an entry in `routes` (`"PUT /v1/orbit": …`). Document its shapes here.
- **A synced table or field:** a new migration at the end of `MIGRATIONS` (never edit one
  that's deployed) and the matching entry in `SYNC_TABLES`. Push and pull pick it up.
- **A setting:** add it to `Env` in `src/worker.ts` and the table above, and set it with
  `wrangler secret put`.

### Credential retirement checklist (#2533)

Ordinary deploys stop short of this migration. Keep #2524 and #2533 open through the final
audit. For each environment record the operator, UTC time, client releases, Worker version,
database alias, checks and outcomes in #2533. Use aggregates and secret names only. Never
attach payloads, tokens, identity records or raw logs.

1. Deploy the compatible Worker first. Verify sign-in, push, pull, session revocation and
   account deletion with disposable accounts. Check GET and PUT on the former
   `/v1/soulseek` endpoint return the ordinary 404 using only dummy data. Verify no adapter,
   request-body capture, storage access or repeated retry loop. Check affected Android and
   desktop releases after publication, including supported older clients offline and then
   online, mixed devices, and a skipped release. Compare playlists, favorites, plays,
   downloads, settings and session continuity. Stop on any unrelated regression.
2. Establish that no service, job or deployment still reads or writes the dedicated table.
   Test a rollback Worker that tolerates the missing table and route, including account
   deletion, on an isolated database. Confirm the isolated migration tests pass
   (`node --test src/legacyUpgrade.test.ts` in this directory). Record the review and
   compatibility evidence before authorizing the irreversible step.
3. Check the target against the approved database inventory. From this directory run
   `node scripts/retire-legacy-accounts.ts --confirm-2533 <approved-database-hostname>`
   using the usual migration credentials. Migration 0030 drops the account-deletion trigger
   and dedicated table together. The command verifies both are absent. After an interruption
   rerun against the same target. Check sessions, sync and unrelated row counts again.
   Roll forward on failure. Never redeploy a credential-serving build.
4. Inventory names only in each Worker environment, repository and environment CI secrets,
   deployment tooling, Credential Manager and local helper configuration. Confirm ownership
   before deleting Wave-specific `SOULSEEK_KEY` and every numbered version, plus dedicated
   `SOULSEEK_USERNAME` and `SOULSEEK_PASSWORD` entries. Retire any dedicated bindings,
   routes, jobs and caches. Preserve shared keys, infrastructure and third-party accounts.
   Verify absence by name, review artifact and log scans for leaks, then repeat route and
   sync checks. Old binaries can still use their own local credentials until upgraded.
5. Record backup coverage, retention and expiry dates. Restrict old backups until expiry.
   Restore only in isolation, apply normal migrations and the explicit retirement command
   before enabling traffic, verify absence even when migration history reports completion,
   and never restore retired keys. Record residual risks and close only after every
   environment passes the audit. Repeat the explicit step on newly provisioned databases.
