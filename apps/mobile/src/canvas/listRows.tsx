import { ScrollView } from "react-native";
import type { ComponentProps, ReactNode } from "react";

import { SectionHead } from "@/catalog/CatalogLine";
import { CELL, grid } from "@/catalog/grid";
import { currentLocalisation } from "@/localisation/localisation";
import { PartyRequestsSection } from "@/party/PartyRequests";
import { GeniusLyricResultRow, LyricResultRow } from "@/search/LyricResultRows";
import { FollowArtistRow } from "@/settings/FollowLevelIcons";
import { SongRow } from "@/songs/SongRow";
import { songRowPresentation } from "@/songs/songListModel";

// react-dom ships the runtime; this canvas needs only its root's render operation.
const { createRoot } = require("react-dom/client") as {
  createRoot: (host: HTMLElement) => { render: (children: ReactNode) => void };
};

const noop = () => {};

type LyricHit = ComponentProps<typeof LyricResultRow>["hit"];

// not UI text: a made-up song, its artist and its lyric.
const LYRIC = {
  source: "stream",
  song: { title: "Harbour", artists: ["North Pier"], artworkUrl: null },
  line: "and the harbour lights go out",
  ranges: [{ start: 8, end: 15 }],
  timeMs: 82_000,
} as unknown as LyricHit;
// not UI text: made-up songs and artists.
const GENIUS = [
  { id: 1, title: "Harbour Lights", artist: "Marina Vale", artworkUrl: null },
  { id: 2, title: "Oceano", artist: "The Paper Lanterns", artworkUrl: null },
] as unknown as ComponentProps<typeof GeniusLyricResultRow>["hit"][];
// not UI text: made-up songs, artists and guests.
const REQUESTS = [
  { id: "1", title: "Garden of Small Machines", credit: "Marina Vale", guest: "Ana", more: 0 },
  { id: "2", title: "Tide", credit: "North Pier", guest: "Leo", more: 2 },
] as unknown as ComponentProps<typeof PartyRequestsSection>["waiting"];
// not UI text: made-up artists, then made-up songs.
const ARTISTS = ["The Paper Lanterns", "Marina Vale"];
const SONGS = ["Oceano", "Nothing Between the Two of Us"];

/**
 * Rows of several lists on one page, made up, for judging that they share one type (#2883). A
 * party request takes the [rowHeight] its Queue gives it.
 */
export const showListRows = (rowHeight: number): void => {
  const { libraryHealth, playbackText, settings } = currentLocalisation().strings;
  const host = document.createElement("div");
  host.style.cssText = "position:absolute;inset:0;display:flex;z-index:1";
  document.getElementById("root")!.append(host);
  createRoot(host).render(
    <ScrollView
      className="flex-1 bg-background"
      contentContainerStyle={{ paddingHorizontal: grid.margin, paddingVertical: CELL * 5 }}
    >
      <SectionHead label={playbackText.songs} />
      {SONGS.map((title) => (
        <SongRow
          key={title}
          {...songRowPresentation(
            { kind: "history", id: title, title, artist: "North Pier", durationMs: 200_000 },
            {},
          )}
          onPress={noop}
        />
      ))}
      <SectionHead label={playbackText.lyrics} />
      <LyricResultRow hit={LYRIC} selecting={false} onPress={noop} onPlayFrom={noop} />
      <SectionHead label={playbackText.geniusAnnotations} />
      {GENIUS.map((hit) => (
        <GeniusLyricResultRow
          key={hit.id}
          hit={hit}
          selecting={false}
          pending={false}
          onPress={noop}
        />
      ))}
      <SectionHead label={settings.pages.followedArtists} />
      {ARTISTS.map((name) => (
        <FollowArtistRow
          key={name}
          artist={{ name } as ComponentProps<typeof FollowArtistRow>["artist"]}
          image={{ name } as ComponentProps<typeof FollowArtistRow>["image"]}
          follow={null}
          onOpen={noop}
          line={libraryHealth.plays(31)}
        />
      ))}
      <PartyRequestsSection waiting={REQUESTS} height={rowHeight} />
    </ScrollView>,
  );
};
