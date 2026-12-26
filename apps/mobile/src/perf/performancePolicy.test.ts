import assert from "node:assert/strict";
import { test } from "node:test";

import { isRow, WHOLE_SET_HOOKS, WHOLE_STORES } from "./performancePolicy.ts";
import { auditSources, rowSubscriptions } from "./sourceAudit.mjs";

// Performance rule 3 (docs/spec/performance.md): no row follows a whole set. The list may, once
// for all its rows.
test("a part of the song row can't follow a whole set, whatever its name, and the list can", () => {
  const audit = auditSources(
    {
      "playback/hooks.ts": `export const useCurrentPlayingIds = () => new Set<string>();`,
      "songs/SongRow.tsx": `import { useCurrentPlayingIds } from '../playback/hooks';
        const PlayingMark = ({ id }: { id: string }) =>
          useCurrentPlayingIds().has(id) ? 'playing' : null;
        export const SongRow = ({ id }: { id: string }) => <PlayingMark id={id} />;`,
      "songs/SongList.tsx": `import { useCurrentPlayingIds } from '../playback/hooks';
        import { SongRow } from './SongRow';
        export const SongList = ({ ids }: { ids: string[] }) => {
          const playing = useCurrentPlayingIds();
          return ids.map((id) => <SongRow key={id} id={playing.has(id) ? id : ''} />);
        };`,
    },
    { librarySeeds: [], networkSeeds: [], roots: [] },
  );
  assert.deepEqual(
    rowSubscriptions(audit, { isRow, hooks: WHOLE_SET_HOOKS, stores: WHOLE_STORES }).map(
      (use) => use.via,
    ),
    [["songs/SongRow.tsx#PlayingMark", "playback/hooks.ts#useCurrentPlayingIds"]],
  );
});
