/**
 * Migration `0098_play_removals` (#2632, #2671): the owner can remove a play from Listening
 * History. `play_removals` says which plays are removed, by the play's id on every phone, and
 * `play_events.removed` repeats it on the play's row, where every total and list leaves the play
 * out. Triggers keep the two equal whichever comes first, the removal or the play's id; a play
 * inserted after its removal is written as removed (`isRemovedPlay`).
 *
 * It reads no play and rewrites none: the column's default is kept in the schema, and the totals
 * kept so far stand, since no play is removed yet.
 *
 * Removals sync from here on, and a Wave from before them read past those other phones had sent:
 * the account is pulled from the start once, as in `0064_pull_dislikes`.
 */
import { mKeptTotalsWithRemovals } from "./keptTotalsMigration.ts";
import { mSongTotalsWithRemovals } from "./songsMigration.ts";

/** Whether the play with the id [playId] (an expression) is removed, as SQL (0 or 1). */
const removedPlaySql = (playId: string) =>
  `EXISTS (SELECT 1 FROM play_removals WHERE play_id = ${playId} AND NOT deleted)`;

/** Writes on the play [playId] whether it is removed now, when that changed. */
const markPlay = (playId: string) => `
  UPDATE play_events SET removed = ${removedPlaySql(playId)}
    WHERE sync_id = ${playId} AND removed <> ${removedPlaySql(playId)};`;

export const mPlayRemovals = `CREATE TABLE \`play_removals\` (
	\`play_id\` text PRIMARY KEY NOT NULL,
	\`changed_at\` integer NOT NULL,
	\`phone_id\` text NOT NULL,
	\`deleted\` integer DEFAULT false NOT NULL,
	\`pushed\` integer DEFAULT false NOT NULL
);
--> statement-breakpoint
CREATE INDEX \`play_removals_pushed_idx\` ON \`play_removals\` (\`pushed\`);
--> statement-breakpoint
ALTER TABLE \`play_events\` ADD \`removed\` integer DEFAULT false NOT NULL;
--> statement-breakpoint
${mSongTotalsWithRemovals}
--> statement-breakpoint
${mKeptTotalsWithRemovals}
--> statement-breakpoint
CREATE TRIGGER play_removal_insert AFTER INSERT ON play_removals BEGIN
${markPlay("new.play_id")}
END;
--> statement-breakpoint
CREATE TRIGGER play_removal_change AFTER UPDATE OF deleted ON play_removals
WHEN old.deleted <> new.deleted BEGIN
${markPlay("new.play_id")}
END;
--> statement-breakpoint
CREATE TRIGGER play_removal_delete AFTER DELETE ON play_removals WHEN NOT old.deleted BEGIN
${markPlay("old.play_id")}
END;
--> statement-breakpoint
CREATE TRIGGER play_removal_play AFTER UPDATE OF sync_id ON play_events
WHEN new.sync_id IS NOT old.sync_id BEGIN
${markPlay("new.sync_id")}
END;
--> statement-breakpoint
UPDATE sync_state SET cursor = NULL;`;
