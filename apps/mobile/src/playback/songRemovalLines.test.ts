import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { act, create } from "react-test-renderer";
import { catalogueOf } from "@wave/core";
import { loadWithStubs, stubModule } from "../perf/renderHarness.ts";
import type { TrackItem } from "./actionTargets.ts";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true, removalStrings: catalogueOf("pt-BR") });
const [{ useSongRemovalLines }] = await loadWithStubs<[typeof import("./songRemovalLines.ts")]>(
  [import.meta.resolve("./songRemovalLines.ts")],
  {
    "@/library/playlists": stubModule(
      'export const knownPlaylists=()=>undefined, currentPlaylists=async()=>[{id:4,name:"Evening"}]',
    ),
    "@/library/songDetailsAhead": stubModule(
      "export const preparedFileSize=async id=>id===7 ? 8400000 : undefined",
    ),
    "@/localisation/localisation": stubModule(
      'export const useLocalisation=()=>({language:"pt-BR",strings:globalThis.removalStrings})',
    ),
  },
);

test("playlist removal names its destination for local and streamed songs, and deletion names the file size only when known", async () => {
  for (const source of [{ song: { id: 7 } }, { song: { id: 8 } }, { ytSong: { videoId: "abc" } }]) {
    const item = { ...source, playlistItem: { playlistId: 4, itemId: 10 } } as TrackItem;
    function Menu() {
      const entries = useSongRemovalLines(
        [{ action: "removeFromPlaylist" }, ...("song" in item ? [{ action: "delete" }] : [])],
        item,
      );
      return createElement("menu", { entries });
    }
    let view!: ReturnType<typeof create>;
    await act(async () => {
      view = create(createElement(Menu));
    });
    const rows = view.root.findByType("menu" as never).props.entries as readonly {
      label?: string;
      line?: string;
    }[];
    assert.equal(rows[0]?.line, "Evening");
    if ("song" in item) {
      assert.equal(rows[1]?.label, catalogueOf("pt-BR").itemActions.deleteFromDevice);
      assert.equal(rows[1]?.line, item.song.id === 7 ? "8,4 MB" : undefined);
    }
    await act(async () => view.unmount());
  }
});
