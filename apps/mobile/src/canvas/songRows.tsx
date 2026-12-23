import { ScrollView, View } from "react-native";
import { CELL, grid } from "@/catalog/grid";
import { RowInsetContext } from "@/songs/rowInset";
import { SongRow } from "@/songs/SongRow";
import { songRowPresentation } from "@/songs/songListModel";
import type { SongRowState } from "@wave/core";
import type { ReactNode } from "react";

// react-dom ships the runtime; this canvas needs only its root's render operation.
const { createRoot } = require("react-dom/client") as {
  createRoot: (host: HTMLElement) => { render: (children: ReactNode) => void };
};

const noop = () => {};

// not UI text: made-up songs, a name and a note of each length, then what else ends a row.
const SONGS: readonly {
  readonly title: string;
  readonly artist: string;
  readonly minutes?: number;
  readonly state?: SongRowState;
  readonly adder?: string;
}[] = [
  { title: "Oceano", artist: "Marina Vale" },
  { title: "Comfortably Awake (Live In Lisbon)", artist: "The Paper Lanterns" },
  {
    title: "Comfortably Awake (Live In Lisbon)",
    artist: "The Paper Lanterns",
    state: { starred: true },
  },
  { title: "Harbour (Live In Lisbon)", artist: "North Pier" },
  { title: "Garden of Small Machines (Acústico)", artist: "Marina Vale", minutes: 12 },
  { title: "Garden of Small Machines (Live at the Old Harbour Theatre)", artist: "Marina Vale" },
  { title: "Angel (Live)", artist: "Marina Vale" },
  { title: "Tide (Live)", artist: "North Pier", state: { playing: true, starred: true } },
  {
    title: "Nothing Between the Two of Us",
    artist: "The Paper Lanterns",
    state: { starred: true },
  },
  { title: "Nothing Between the Two of Us", artist: "The Paper Lanterns", adder: "M" },
  {
    title: "Nothing Between the Two of Us",
    artist: "North Pier",
    state: { starred: true },
    adder: "J",
  },
  {
    title: "Nothing Between the Two of Us",
    artist: "North Pier",
    state: {
      leading: { kind: "trackNumber", number: 4 },
      album: { credit: "North Pier", compilation: false },
    },
  },
];

/**
 * Made-up song rows (#2741), for judging how a row shares its width: in a list with a letter or
 * date spine ([spine]), the narrowest its rows get, or without one.
 */
export const showSongRows = (selecting: boolean, spine: boolean): void => {
  const inset = spine ? grid.spineHit + grid.spineInset - grid.margin : 0;
  const host = document.createElement("div");
  host.dataset.canvasSongRows = "true";
  host.style.cssText = "position:absolute;inset:0;display:flex;z-index:1";
  document.getElementById("root")!.append(host);
  createRoot(host).render(
    <ScrollView
      className="flex-1 bg-background"
      contentContainerStyle={{
        paddingLeft: grid.margin,
        paddingRight: grid.margin + inset,
        paddingVertical: CELL * 5,
      }}
    >
      <RowInsetContext value={inset}>
        {SONGS.map(({ title, artist, minutes = 3, state, adder }, at) => (
          <View key={at} testID={`song-row-${at}`}>
            <SongRow
              {...songRowPresentation(
                {
                  kind: "history",
                  id: String(at),
                  title,
                  artist,
                  durationMs: (minutes * 60 + 20) * 1000,
                },
                {
                  ...state,
                  ...(selecting ? { selection: at === 1 ? "checked" : "unchecked" } : {}),
                },
              )}
              addedByInitial={adder}
              onPress={noop}
            />
          </View>
        ))}
      </RowInsetContext>
    </ScrollView>,
  );
};
