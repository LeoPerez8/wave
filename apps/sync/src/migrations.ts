/**
 * The database's schema, as ordered migrations. `migrate` runs those not run
 * yet; `pnpm --filter @wave/sync deploy` runs it before `wrangler deploy`,
 * and the tests run it on a fresh database. A migration, once deployed, never
 * changes: a schema change is a new one at the end.
 */

import type { Client } from "@libsql/client";

interface Migration {
  readonly id: string;
  readonly statements: readonly string[];
}

/**
 * What keeps `row_counts` for [table], as 0024_row_counts made it: the triggers, and the
 * backfill. Deployed, so it never changes: a later change is a new migration. No statement in a
 * trigger names a conflict clause, as the one of the statement that fires it would replace it.
 */
const rowCountTriggers = (table: string): string[] => {
  const add = (account: string) => `
    INSERT INTO row_counts (account_id, table_name, n) SELECT ${account}, '${table}', 0
      WHERE NOT EXISTS (SELECT 1 FROM row_counts
                        WHERE account_id = ${account} AND table_name = '${table}');
    UPDATE row_counts SET n = n + 1 WHERE account_id = ${account} AND table_name = '${table}';`;
  const remove = (account: string) => `
    UPDATE row_counts SET n = n - 1 WHERE account_id = ${account} AND table_name = '${table}';`;
  return [
    `CREATE TRIGGER ${table}_counted_insert AFTER INSERT ON ${table}
      BEGIN ${add("NEW.account_id")} END`,
    `CREATE TRIGGER ${table}_counted_delete AFTER DELETE ON ${table}
      BEGIN ${remove("OLD.account_id")} END`,
    `CREATE TRIGGER ${table}_counted_move AFTER UPDATE OF account_id ON ${table}
      WHEN OLD.account_id <> NEW.account_id
      BEGIN ${remove("OLD.account_id")} ${add("NEW.account_id")} END`,
    `INSERT INTO row_counts (account_id, table_name, n)
      SELECT account_id, '${table}', count(*) FROM ${table} GROUP BY account_id`,
  ];
};

const MIGRATIONS: readonly Migration[] = [
  {
    id: "0001_accounts_and_sessions",
    statements: [
      `CREATE TABLE accounts (
        id TEXT PRIMARY KEY,
        google_sub TEXT NOT NULL UNIQUE,
        email TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        change_seq INTEGER NOT NULL DEFAULT 0
      )`,
      // The token is never stored, only its SHA-256 (hex).
      `CREATE TABLE sessions (
        token_hash TEXT PRIMARY KEY,
        account_id TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        window_start INTEGER NOT NULL DEFAULT 0,
        window_count INTEGER NOT NULL DEFAULT 0
      )`,
      `CREATE INDEX sessions_account_idx ON sessions (account_id)`,
    ],
  },
  {
    // Every row: the account, its id and the account's change number when it last changed.
    // Rows that can be removed also have Core's SyncRow fields; a tombstone's own fields are null.
    id: "0002_synced_rows",
    statements: [
      `CREATE TABLE songs (
        account_id TEXT NOT NULL,
        id TEXT NOT NULL,
        change_no INTEGER NOT NULL,
        changed_at INTEGER NOT NULL,
        phone_id TEXT NOT NULL,
        deleted INTEGER NOT NULL,
        title TEXT,
        credit TEXT,
        album TEXT,
        album_artist TEXT,
        disc_number INTEGER,
        track_number INTEGER,
        duration_ms INTEGER,
        year INTEGER,
        genre TEXT,
        video_id TEXT,
        added_at INTEGER,
        PRIMARY KEY (account_id, id)
      )`,
      `CREATE INDEX songs_change_idx ON songs (account_id, change_no)`,
      `CREATE TABLE playlists (
        account_id TEXT NOT NULL,
        id TEXT NOT NULL,
        change_no INTEGER NOT NULL,
        changed_at INTEGER NOT NULL,
        phone_id TEXT NOT NULL,
        deleted INTEGER NOT NULL,
        name TEXT,
        created_at INTEGER,
        PRIMARY KEY (account_id, id)
      )`,
      `CREATE INDEX playlists_change_idx ON playlists (account_id, change_no)`,
      `CREATE TABLE playlist_entries (
        account_id TEXT NOT NULL,
        id TEXT NOT NULL,
        change_no INTEGER NOT NULL,
        changed_at INTEGER NOT NULL,
        phone_id TEXT NOT NULL,
        deleted INTEGER NOT NULL,
        playlist_id TEXT,
        order_key TEXT,
        song_id TEXT,
        yt_song TEXT,
        added_at INTEGER,
        PRIMARY KEY (account_id, id)
      )`,
      `CREATE INDEX playlist_entries_change_idx ON playlist_entries (account_id, change_no)`,
      `CREATE TABLE favorites (
        account_id TEXT NOT NULL,
        id TEXT NOT NULL,
        change_no INTEGER NOT NULL,
        changed_at INTEGER NOT NULL,
        phone_id TEXT NOT NULL,
        deleted INTEGER NOT NULL,
        added_at INTEGER,
        PRIMARY KEY (account_id, id)
      )`,
      `CREATE INDEX favorites_change_idx ON favorites (account_id, change_no)`,
      `CREATE TABLE preferences (
        account_id TEXT NOT NULL,
        id TEXT NOT NULL,
        change_no INTEGER NOT NULL,
        changed_at INTEGER NOT NULL,
        phone_id TEXT NOT NULL,
        deleted INTEGER NOT NULL,
        value TEXT,
        PRIMARY KEY (account_id, id)
      )`,
      `CREATE INDEX preferences_change_idx ON preferences (account_id, change_no)`,
      `CREATE TABLE plays (
        account_id TEXT NOT NULL,
        id TEXT NOT NULL,
        change_no INTEGER NOT NULL,
        song_id TEXT NOT NULL,
        started_at INTEGER NOT NULL,
        listened_ms INTEGER NOT NULL,
        duration_ms INTEGER,
        end_reason TEXT NOT NULL,
        counted INTEGER NOT NULL,
        context_type TEXT,
        context_id TEXT,
        source TEXT NOT NULL,
        imported_from TEXT,
        PRIMARY KEY (account_id, id)
      )`,
      `CREATE INDEX plays_change_idx ON plays (account_id, change_no)`,
    ],
  },
  {
    // The account's Soulseek account (src/soulseek.ts). `password` is base64 of the AES-GCM
    // IV and ciphertext under SOULSEEK_KEY, never the password itself.
    id: "0003_soulseek_accounts",
    statements: [
      `CREATE TABLE soulseek_accounts (
        account_id TEXT PRIMARY KEY,
        username TEXT NOT NULL,
        password TEXT NOT NULL,
        changed_at INTEGER NOT NULL
      )`,
    ],
  },
  {
    // `POST /v1/session`'s rate (`maxSignInsPerMinute`), counted per minute for each key:
    // `ip:` and the SHA-256 (hex) of an address, or `sub:` and a Google account's subject.
    // Only the current minute's rows are kept.
    id: "0004_sign_in_windows",
    statements: [
      `CREATE TABLE sign_in_windows (
        key TEXT PRIMARY KEY,
        window_start INTEGER NOT NULL,
        window_count INTEGER NOT NULL
      )`,
    ],
  },
  {
    id: "0005_play_snapshots",
    statements: [
      "ALTER TABLE plays ADD COLUMN snapshot TEXT",
      "ALTER TABLE plays ADD COLUMN video_id TEXT",
    ],
  },
  {
    // Followed artists: a follow by its name key, and the releases hidden and shows
    // notified, by their release key and Ticketmaster event id.
    id: "0006_follows",
    statements: [
      `CREATE TABLE follows (
        account_id TEXT NOT NULL,
        id TEXT NOT NULL,
        change_no INTEGER NOT NULL,
        changed_at INTEGER NOT NULL,
        phone_id TEXT NOT NULL,
        deleted INTEGER NOT NULL,
        name TEXT,
        level TEXT,
        followed_at INTEGER,
        deezer_id INTEGER,
        yt_browse_id TEXT,
        PRIMARY KEY (account_id, id)
      )`,
      `CREATE INDEX follows_change_idx ON follows (account_id, change_no)`,
      `CREATE TABLE hidden_releases (
        account_id TEXT NOT NULL,
        id TEXT NOT NULL,
        change_no INTEGER NOT NULL,
        changed_at INTEGER NOT NULL,
        phone_id TEXT NOT NULL,
        deleted INTEGER NOT NULL,
        PRIMARY KEY (account_id, id)
      )`,
      `CREATE INDEX hidden_releases_change_idx ON hidden_releases (account_id, change_no)`,
      `CREATE TABLE notified_shows (
        account_id TEXT NOT NULL,
        id TEXT NOT NULL,
        change_no INTEGER NOT NULL,
        changed_at INTEGER NOT NULL,
        phone_id TEXT NOT NULL,
        deleted INTEGER NOT NULL,
        PRIMARY KEY (account_id, id)
      )`,
      `CREATE INDEX notified_shows_change_idx ON notified_shows (account_id, change_no)`,
    ],
  },
  { id: "0007_release_date", statements: ["ALTER TABLE songs ADD COLUMN release_date TEXT"] },
  {
    id: "0008_playlist_graveyard",
    statements: ["ALTER TABLE playlist_entries ADD COLUMN removed_at INTEGER"],
  },
  {
    // Follow suggestions the owner dismissed, by the artist's name key, with when.
    id: "0009_dismissed_suggestions",
    statements: [
      `CREATE TABLE dismissed_suggestions (
        account_id TEXT NOT NULL,
        id TEXT NOT NULL,
        change_no INTEGER NOT NULL,
        changed_at INTEGER NOT NULL,
        phone_id TEXT NOT NULL,
        deleted INTEGER NOT NULL,
        dismissed_at INTEGER,
        PRIMARY KEY (account_id, id)
      )`,
      `CREATE INDEX dismissed_suggestions_change_idx ON dismissed_suggestions (account_id, change_no)`,
    ],
  },
  {
    // When each session last authenticated a request (ms since the epoch); a session unused
    // for 90 days ends. Sessions made before this start their 90 days when it runs.
    id: "0010_session_last_used",
    statements: [
      "ALTER TABLE sessions ADD COLUMN last_used_at INTEGER NOT NULL DEFAULT 0",
      "UPDATE sessions SET last_used_at = CAST(strftime('%s', 'now') AS INTEGER) * 1000",
    ],
  },
  {
    // Which Soulseek key a password is kept under (src/soulseek.ts). Every password kept so far
    // is under SOULSEEK_KEY, version 1.
    id: "0011_soulseek_key_version",
    statements: ["ALTER TABLE soulseek_accounts ADD COLUMN key_version INTEGER NOT NULL DEFAULT 1"],
  },
  {
    // How many requests each account made a provider answer (the cache's answers don't count)
    // on one UTC day, by provider ("genius"). Only the day's count is kept.
    id: "0012_upstream_usage",
    statements: [
      `CREATE TABLE upstream_usage (
        account_id TEXT NOT NULL,
        upstream TEXT NOT NULL,
        day INTEGER NOT NULL,
        count INTEGER NOT NULL,
        PRIMARY KEY (account_id, upstream)
      )`,
    ],
  },
  {
    // The usage warnings already written (src/usage.ts), by threshold and period (a UTC day
    // or month), so each is written once.
    id: "0013_usage_warnings",
    statements: [
      `CREATE TABLE usage_warnings (
        name TEXT NOT NULL,
        period TEXT NOT NULL,
        warned_at INTEGER NOT NULL,
        PRIMARY KEY (name, period)
      )`,
    ],
  },
  {
    // Disliked songs, by recording key or, for a YT Music song, `yt:<video>`, with the song
    // as it was listed when disliked and when that was.
    id: "0014_dislikes",
    statements: [
      `CREATE TABLE dislikes (
        account_id TEXT NOT NULL,
        id TEXT NOT NULL,
        change_no INTEGER NOT NULL,
        changed_at INTEGER NOT NULL,
        phone_id TEXT NOT NULL,
        deleted INTEGER NOT NULL,
        title TEXT,
        artists TEXT,
        duration_ms INTEGER,
        disliked_at INTEGER,
        PRIMARY KEY (account_id, id)
      )`,
      `CREATE INDEX dislikes_change_idx ON dislikes (account_id, change_no)`,
    ],
  },
  {
    // A playlist play's playlist by its sync id: `context_id` holds the number the playlist
    // has on the device that recorded the play, which is another playlist's elsewhere.
    id: "0014_play_context_playlist",
    statements: ["ALTER TABLE plays ADD COLUMN context_playlist_id TEXT"],
  },
  {
    // When Restore or Undo last brought an entry back (Core's `mergePlaylistEntries`).
    id: "0015_playlist_entry_restores",
    statements: ["ALTER TABLE playlist_entries ADD COLUMN restored_at INTEGER"],
  },
  {
    // The Google account's name, as the members of a collaborative playlist see the account
    // (`@wave/core`'s `accountName`); null until a sign-in or `PUT /v1/account/name` gives one.
    id: "0016_account_name",
    statements: ["ALTER TABLE accounts ADD COLUMN name TEXT"],
  },
  {
    // A collaborative playlist's record (src/collaborations.ts): its owner, in whose account
    // the playlist's rows stay, its members with when each joined (the owner is one), and, for
    // an account that left or for which it ended, why and when.
    id: "0017_collaborations",
    statements: [
      `CREATE TABLE collaborations (
        playlist_id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL,
        created_at INTEGER NOT NULL
      )`,
      `CREATE INDEX collaborations_owner_idx ON collaborations (owner_id)`,
      `CREATE TABLE collaboration_members (
        playlist_id TEXT NOT NULL,
        account_id TEXT NOT NULL,
        joined_at INTEGER NOT NULL,
        PRIMARY KEY (playlist_id, account_id)
      )`,
      `CREATE INDEX collaboration_members_account_idx ON collaboration_members (account_id)`,
      `CREATE TABLE collaboration_ends (
        account_id TEXT NOT NULL,
        playlist_id TEXT NOT NULL,
        reason TEXT NOT NULL,
        ended_at INTEGER NOT NULL,
        PRIMARY KEY (account_id, playlist_id)
      )`,
    ],
  },
  {
    // A collaborative playlist's invite links, unused since 0027_playlist_invites replaced them:
    // a hash of each token, never the token, with its owner, expiry and state (`active`, `off`,
    // `replaced`, or `ended` by a member's removal). A playlist had at most one active link.
    id: "0018_collaboration_invites",
    statements: [
      `CREATE TABLE collaboration_invites (
        token_hash TEXT PRIMARY KEY,
        playlist_id TEXT NOT NULL,
        owner_id TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        expires_at INTEGER NOT NULL,
        state TEXT NOT NULL
      )`,
      `CREATE UNIQUE INDEX collaboration_invites_active_idx
        ON collaboration_invites (playlist_id) WHERE state = 'active'`,
      `CREATE INDEX collaboration_invites_playlist_idx ON collaboration_invites (playlist_id)`,
      `CREATE INDEX collaboration_invites_owner_idx ON collaboration_invites (owner_id)`,
    ],
  },
  {
    // A collaborative playlist's entries (Core's `SyncPlaylistEntry`): a Library song's own
    // fields, which other members match their Tracks by, and the account that added it. The
    // index serves a member's pull of one playlist.
    id: "0019_collaborative_entries",
    statements: [
      "ALTER TABLE playlist_entries ADD COLUMN title TEXT",
      "ALTER TABLE playlist_entries ADD COLUMN credit TEXT",
      "ALTER TABLE playlist_entries ADD COLUMN album TEXT",
      "ALTER TABLE playlist_entries ADD COLUMN duration_ms INTEGER",
      "ALTER TABLE playlist_entries ADD COLUMN video_id TEXT",
      "ALTER TABLE playlist_entries ADD COLUMN added_by TEXT",
      `CREATE INDEX playlist_entries_playlist_idx
        ON playlist_entries (account_id, playlist_id, change_no)`,
    ],
  },
  {
    // The Google account's photo, as the members of a collaborative playlist see the account
    // (`@wave/core`'s `accountPhotoUrl`): each sign-in stores the token's, null when it has none,
    // and sets `photo_from_sign_in`. Until then the photo an app sends is kept instead.
    id: "0020_account_photo",
    statements: [
      "ALTER TABLE accounts ADD COLUMN photo_url TEXT",
      "ALTER TABLE accounts ADD COLUMN photo_from_sign_in INTEGER NOT NULL DEFAULT 0",
    ],
  },
  {
    // Saved Looks, by the id the phone that saved one made: its name, its settings as the JSON
    // text the app sends, whether it's published, and when it was last saved.
    id: "0021_looks",
    statements: [
      `CREATE TABLE looks (
        account_id TEXT NOT NULL,
        id TEXT NOT NULL,
        change_no INTEGER NOT NULL,
        changed_at INTEGER NOT NULL,
        phone_id TEXT NOT NULL,
        deleted INTEGER NOT NULL,
        name TEXT,
        snapshot TEXT,
        published INTEGER,
        updated_at INTEGER,
        PRIMARY KEY (account_id, id)
      )`,
      `CREATE INDEX looks_change_idx ON looks (account_id, change_no)`,
    ],
  },
  {
    // Community Looks' applies (src/looksGallery.ts): which account's Look each gallery id is,
    // kept as the gallery lists it, and one row per Look and applier (Core's `lookApplierKey`),
    // whose count sorts Popular.
    id: "0022_look_applies",
    statements: [
      `CREATE TABLE look_gallery_ids (
        gallery_id TEXT PRIMARY KEY,
        account_id TEXT NOT NULL,
        look_id TEXT NOT NULL
      )`,
      `CREATE INDEX look_gallery_ids_account_idx ON look_gallery_ids (account_id, look_id)`,
      `CREATE TABLE look_applies (
        account_id TEXT NOT NULL,
        look_id TEXT NOT NULL,
        applier TEXT NOT NULL,
        applied_at INTEGER NOT NULL,
        PRIMARY KEY (account_id, look_id, applier)
      )`,
      `CREATE INDEX look_applies_applier_idx ON look_applies (applier)`,
    ],
  },
  {
    // Favorites without a file (Core's `SyncFavorite.ytSong`): a favorite's song, as a
    // playlist entry stores one, for a song the Library has no file of. Null for a Library
    // favorite, so every favorite stored before it stays one.
    id: "0023_favorites_without_file",
    statements: ["ALTER TABLE favorites ADD COLUMN yt_song TEXT"],
  },
  {
    // How many rows each account holds in each synced table, deletion records included, which a
    // push checks the limits against instead of counting the table (src/store.ts). Triggers keep
    // it in the transaction that adds, deletes or moves a row; a synced table added later needs
    // its own. Backfilled once from the rows held.
    id: "0024_row_counts",
    statements: [
      `CREATE TABLE row_counts (
        account_id TEXT NOT NULL,
        table_name TEXT NOT NULL,
        n INTEGER NOT NULL,
        PRIMARY KEY (account_id, table_name)
      )`,
      ...[
        "songs",
        "playlists",
        "playlist_entries",
        "favorites",
        "preferences",
        "plays",
        "follows",
        "hidden_releases",
        "notified_shows",
        "dismissed_suggestions",
        "dislikes",
        "looks",
      ].flatMap(rowCountTriggers),
    ],
  },
  {
    // App log bytes each account uploaded on one UTC day (`POST /v1/logs`,
    // `maxLogBytesPerDay`): one row per account, its day's count only, so `maxAccounts` rows
    // at most; the next day's upload overwrites it and deleting the account deletes it.
    id: "0025_log_usage",
    statements: [
      `CREATE TABLE log_usage (
        account_id TEXT PRIMARY KEY,
        day INTEGER NOT NULL,
        bytes INTEGER NOT NULL
      )`,
    ],
  },
  {
    // Public orbit summaries (`PUT /v1/orbit`, src/orbits.ts): one row per account, the summary
    // a phone built as Core's `parseOrbitSummary` keeps it, so `maxAccounts` rows at most;
    // turning Public profile off or deleting the account deletes it.
    id: "0026_public_orbits",
    statements: [
      `CREATE TABLE public_orbits (
        account_id TEXT PRIMARY KEY,
        summary TEXT NOT NULL,
        updated_at INTEGER NOT NULL
      )`,
    ],
  },
  {
    // Invites to collaborative playlists by account (docs/spec.md, Collaborative playlists,
    // Invites): one pending invite per playlist and invited account, with the member who sent
    // it. Answering or cancelling one deletes its row. The link invites of
    // `collaboration_invites` (0018) are no longer read; that table stays, unused.
    id: "0027_playlist_invites",
    statements: [
      `CREATE TABLE playlist_invites (
        playlist_id TEXT NOT NULL,
        account_id TEXT NOT NULL,
        invited_by TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        PRIMARY KEY (playlist_id, account_id)
      )`,
      "CREATE INDEX playlist_invites_account_idx ON playlist_invites (account_id)",
      "CREATE INDEX playlist_invites_invited_by_idx ON playlist_invites (invited_by)",
    ],
  },
  {
    // Listening now (`POST /v1/listening`, src/listening.ts): one row per account, the song
    // that last started on one of its phones (Core's `parseListeningStart`) and when it reached
    // the service, so `maxAccounts` rows at most. Each start overwrites the row. Turning
    // Public profile off or deleting the account clears it.
    id: "0028_listening",
    statements: [
      `CREATE TABLE listening (
        account_id TEXT PRIMARY KEY,
        song TEXT NOT NULL,
        started_at INTEGER NOT NULL
      )`,
      "CREATE INDEX listening_started_idx ON listening (started_at)",
    ],
  },
  {
    // The legacy table has no foreign key. Keep account deletion complete until
    // the gated cleanup drops this trigger and the table together (#2533).
    id: "0029_legacy_account_cleanup",
    statements: [
      `CREATE TRIGGER forget_legacy_account AFTER DELETE ON accounts
        BEGIN
          DELETE FROM soulseek_accounts WHERE account_id = OLD.id;
        END`,
    ],
  },
  {
    // Plays removed from Listening History (Core's `SyncPlayRemoval`), by the play's id, with
    // their row count. 0030 is `retireLegacyAccounts`' below.
    id: "0031_play_removals",
    statements: [
      `CREATE TABLE play_removals (
        account_id TEXT NOT NULL,
        id TEXT NOT NULL,
        change_no INTEGER NOT NULL,
        changed_at INTEGER NOT NULL,
        phone_id TEXT NOT NULL,
        deleted INTEGER NOT NULL,
        PRIMARY KEY (account_id, id)
      )`,
      `CREATE INDEX play_removals_change_idx ON play_removals (account_id, change_no)`,
      ...rowCountTriggers("play_removals"),
    ],
  },
  {
    // Immutable Playlist Timeline records are addressed by the playlist's sync id, not by an
    // account. Membership is checked on every request, so collaborators share the history while
    // private hide state remains scoped to the viewing account.
    id: "0032_playlist_timeline",
    statements: [
      `CREATE TABLE playlist_timeline_actions (
        playlist_id TEXT NOT NULL,
        id TEXT NOT NULL,
        action TEXT NOT NULL,
        PRIMARY KEY (playlist_id, id)
      )`,
      `CREATE TABLE playlist_timeline_hidden (
        playlist_id TEXT NOT NULL,
        action_id TEXT NOT NULL,
        account_id TEXT NOT NULL,
        hidden INTEGER NOT NULL,
        changed_at INTEGER NOT NULL,
        phone_id TEXT NOT NULL,
        PRIMARY KEY (playlist_id, action_id, account_id),
        FOREIGN KEY (playlist_id, action_id)
          REFERENCES playlist_timeline_actions(playlist_id, id) ON DELETE CASCADE
      )`,
      "CREATE INDEX playlist_timeline_playlist_idx ON playlist_timeline_actions (playlist_id, id)",
    ],
  },
  {
    // A per-playlist cursor keeps later syncs to new actions only. Backfill order is stable for
    // histories already accepted by 0032, and retries continue to use action ids.
    id: "0033_playlist_timeline_cursor",
    statements: [
      "ALTER TABLE playlist_timeline_actions ADD COLUMN change_no INTEGER NOT NULL DEFAULT 0",
      `CREATE TABLE playlist_timeline_sequences (
        playlist_id TEXT PRIMARY KEY NOT NULL,
        change_no INTEGER NOT NULL
      )`,
      `WITH ranked AS (
        SELECT playlist_id, id, row_number() OVER (PARTITION BY playlist_id ORDER BY id) AS n
        FROM playlist_timeline_actions
      ) UPDATE playlist_timeline_actions SET change_no =
        (SELECT n FROM ranked WHERE ranked.playlist_id = playlist_timeline_actions.playlist_id
          AND ranked.id = playlist_timeline_actions.id)`,
      `INSERT INTO playlist_timeline_sequences (playlist_id, change_no)
        SELECT playlist_id, max(change_no) FROM playlist_timeline_actions GROUP BY playlist_id`,
      "CREATE INDEX playlist_timeline_change_idx ON playlist_timeline_actions (playlist_id, change_no)",
    ],
  },
  {
    id: "0034_playlist_timeline_parts",
    statements: [
      `CREATE TABLE playlist_timeline_parts (
        playlist_id TEXT NOT NULL, action_id TEXT NOT NULL, account_id TEXT NOT NULL,
        part INTEGER NOT NULL, upload TEXT NOT NULL, header TEXT NOT NULL,
        before_count INTEGER NOT NULL, after_count INTEGER NOT NULL, songs TEXT NOT NULL,
        PRIMARY KEY (playlist_id, action_id, account_id, part)
      )`,
    ],
  },
  {
    id: "0035_timeline_owners",
    statements: [
      // A legacy manifest has an author, but no owner. Never infer ownership from authorship.
      // Fail the entire transaction on missing or ambiguous ownership, retaining the old data.
      `CREATE TABLE timeline_owners (playlist_id TEXT PRIMARY KEY, owner_id TEXT NOT NULL)`,
      `INSERT INTO timeline_owners
        SELECT legacy.playlist_id, CASE WHEN count(p.account_id)=1 THEN min(p.account_id) END
        FROM (SELECT playlist_id FROM playlist_timeline_sequences
              UNION SELECT playlist_id FROM playlist_timeline_actions
              UNION SELECT playlist_id FROM playlist_timeline_parts
              UNION SELECT playlist_id FROM playlist_timeline_hidden) legacy
        LEFT JOIN playlists p ON p.id=legacy.playlist_id GROUP BY legacy.playlist_id`,
      `CREATE TABLE timeline_actions (
        owner_id TEXT NOT NULL, playlist_id TEXT NOT NULL, id TEXT NOT NULL,
        action TEXT NOT NULL, change_no INTEGER NOT NULL,
        PRIMARY KEY (owner_id, playlist_id, id),
        UNIQUE (owner_id, playlist_id, change_no),
        FOREIGN KEY (owner_id, playlist_id) REFERENCES playlists(account_id,id)
          ON UPDATE CASCADE ON DELETE CASCADE
      )`,
      `CREATE TABLE timeline_sequences (
        owner_id TEXT NOT NULL, playlist_id TEXT NOT NULL, change_no INTEGER NOT NULL,
        PRIMARY KEY (owner_id, playlist_id),
        FOREIGN KEY (owner_id, playlist_id) REFERENCES playlists(account_id,id)
          ON UPDATE CASCADE ON DELETE CASCADE
      )`,
      `CREATE TABLE timeline_parts (
        owner_id TEXT NOT NULL, playlist_id TEXT NOT NULL, action_id TEXT NOT NULL,
        account_id TEXT NOT NULL, part INTEGER NOT NULL, upload TEXT NOT NULL, header TEXT NOT NULL,
        before_count INTEGER NOT NULL, after_count INTEGER NOT NULL, songs TEXT NOT NULL,
        PRIMARY KEY (owner_id, playlist_id, action_id, account_id, part),
        FOREIGN KEY (owner_id, playlist_id) REFERENCES playlists(account_id,id)
          ON UPDATE CASCADE ON DELETE CASCADE
      )`,
      `CREATE TABLE timeline_hidden (
        owner_id TEXT NOT NULL, playlist_id TEXT NOT NULL, action_id TEXT NOT NULL,
        account_id TEXT NOT NULL, hidden INTEGER NOT NULL, changed_at INTEGER NOT NULL,
        phone_id TEXT NOT NULL, change_no INTEGER NOT NULL,
        PRIMARY KEY (owner_id, playlist_id, action_id, account_id),
        UNIQUE (owner_id, playlist_id, account_id, change_no),
        FOREIGN KEY (owner_id, playlist_id, action_id) REFERENCES timeline_actions(owner_id, playlist_id, id)
          ON UPDATE CASCADE ON DELETE CASCADE
      )`,
      `INSERT INTO timeline_actions SELECT owner_id, a.* FROM playlist_timeline_actions a JOIN timeline_owners USING(playlist_id)`,
      `INSERT INTO timeline_sequences SELECT owner_id, s.* FROM playlist_timeline_sequences s JOIN timeline_owners USING(playlist_id)`,
      `INSERT INTO timeline_parts SELECT owner_id, p.* FROM playlist_timeline_parts p JOIN timeline_owners USING(playlist_id)`,
      `INSERT INTO timeline_hidden SELECT owner_id, h.*,
        row_number() OVER (PARTITION BY playlist_id, account_id ORDER BY action_id)
        FROM playlist_timeline_hidden h JOIN timeline_owners USING(playlist_id)`,
      "DROP TABLE playlist_timeline_hidden",
      "DROP TABLE playlist_timeline_parts",
      "DROP TABLE playlist_timeline_sequences",
      "DROP TABLE playlist_timeline_actions",
      "DROP TABLE timeline_owners",
    ],
  },
  {
    id: "0036_show_budgets",
    statements: [
      `CREATE TABLE show_budgets (
        source TEXT PRIMARY KEY, day INTEGER NOT NULL, count INTEGER NOT NULL, next_at INTEGER NOT NULL
      )`,
    ],
  },
  {
    id: "0037_weekly_shows",
    statements: [
      `CREATE TABLE weekly_shows (
        artist_key TEXT PRIMARY KEY NOT NULL,
        week TEXT NOT NULL,
        state TEXT NOT NULL,
        shows TEXT NOT NULL,
        suppressed TEXT NOT NULL
      )`,
    ],
  },
];

/**
 * Runs the migrations [db] hasn't run yet, each in its own transaction. Gives
 * the ids it ran. With [until], it stops after that one (the tests use it).
 */
export const migrate = async (
  db: Client,
  { until }: { readonly until?: string } = {},
): Promise<string[]> => {
  await db.execute(
    "CREATE TABLE IF NOT EXISTS migrations (id TEXT PRIMARY KEY, applied_at INTEGER NOT NULL)",
  );
  const done = new Set((await db.execute("SELECT id FROM migrations")).rows.map((row) => row.id));
  const ran: string[] = [];
  for (const migration of MIGRATIONS) {
    if (!done.has(migration.id)) {
      await db.batch(
        [
          ...migration.statements,
          {
            sql: "INSERT INTO migrations (id, applied_at) VALUES (?, ?)",
            args: [migration.id, Date.now()],
          },
        ],
        "write",
      );
      ran.push(migration.id);
    }
    if (migration.id === until) break;
  }
  return ran;
};

/** Separately authorized forward migration (#2533). Never part of an ordinary deployment. */
export const retireLegacyAccounts = async (db: Client): Promise<boolean> => {
  const id = "0030_retire_legacy_accounts";
  const done = new Set((await db.execute("SELECT id FROM migrations")).rows.map((row) => row.id));
  if (!done.has("0029_legacy_account_cleanup"))
    throw new Error("Deploy the compatible Worker first.");
  if (done.has(id)) return false;
  await db.batch(
    [
      "DROP TRIGGER IF EXISTS forget_legacy_account",
      "DROP TABLE IF EXISTS soulseek_accounts",
      { sql: "INSERT INTO migrations (id, applied_at) VALUES (?, ?)", args: [id, Date.now()] },
    ],
    "write",
  );
  return true;
};
