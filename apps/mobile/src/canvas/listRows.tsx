import { ScrollView } from "react-native";
import type { ComponentProps, ReactNode } from "react";

import { SectionHead } from "@/catalog/CatalogLine";
import { CELL, grid } from "@/catalog/grid";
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

// not UI text: made-up songs and artists.
const LYRIC = {
  source: "stream",
  song: { title: "Harbour", artists: ["North Pier"], artworkUrl: null },
  line: "and the harbour lights go out",
  ranges: [{ start: 8, end: 15 }],
  timeMs: 82_000,
} as unknown as LyricHit;
const GENIUS = [
  { id: 1, title: "Harbour Lights", artist: "Marina Vale", artworkUrl: null },
  { id: 2, title: "Oceano", artist: "The Paper Lanterns", artworkUrl: null },
] as unknown as ComponentProps<typeof GeniusLyricResultRow>["hit"][];
const REQUESTS = [
  { id: "1", title: "Garden of Small Machines", credit: "Marina Vale", guest: "Ana", more: 0 },
  { id: "2", title: "Tide", credit: "North Pier", guest: "Leo", more: 2 },
] as unknown as ComponentProps<typeof PartyRequestsSection>["waiting"];
const ARTISTS = ["The Paper Lanterns", "Marina Vale"];

/** Rows of several lists on one page, made up, for judging that they share one type (#2883). */
export const showListRows = (fontScale: number, rowHeight: number): void => {
  const host = document.createElement("div");
  host.style.cssText = "position:absolute;inset:0;display:flex;z-index:1";
  document.getElementById("root")!.append(host);
  createRoot(host).render(
    <ScrollView
      className="flex-1 bg-background"
      contentContainerStyle={{ paddingHorizontal: grid.margin, paddingVertical: CELL * 5 }}
    >
      <SectionHead label="Songs" />
      {["Oceano", "Nothing Between the Two of Us"].map((title) => (
        <SongRow
          key={title}
          {...songRowPresentation(
            { kind: "history", id: title, title, artist: "North Pier", durationMs: 200_000 },
            {},
          )}
          onPress={noop}
        />
      ))}
      <SectionHead label="Lyrics" />
      <LyricResultRow hit={LYRIC} selecting={false} onPress={noop} onPlayFrom={noop} />
      <SectionHead label="Lyrics on Genius" />
      {GENIUS.map((hit) => (
        <GeniusLyricResultRow
          key={hit.id}
          hit={hit}
          selecting={false}
          pending={false}
          onPress={noop}
        />
      ))}
      <SectionHead label="Followed artists" />
      {ARTISTS.map((name) => (
        <FollowArtistRow
          key={`${name} ${fontScale}`}
          artist={{ name } as ComponentProps<typeof FollowArtistRow>["artist"]}
          image={{ name } as ComponentProps<typeof FollowArtistRow>["image"]}
          follow={null}
          onOpen={noop}
          line="Made for you"
        />
      ))}
      <PartyRequestsSection waiting={REQUESTS} height={rowHeight} />
    </ScrollView>,
  );
};
