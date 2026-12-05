/**
 * One of Home's independent Magic Queue and Artist mixes sections (docs/spec.md, Editable Home;
 * story 74). Each shows one heading, its own, with Adjust recommendations beside it; one change
 * there reads both sections again (Home keeps their revision). A section with
 * nothing to show isn't drawn; Artist mixes shows still tiles while its first mixes build. With
 * YT Music off or offline the section is gone, with no error.
 */
import type { MixRowId } from "@wave/core";

import type { DiscoverMixesView } from "../../shared/ytPages.ts";
import { MagicQueueRow, mixTitle, playMix, useMagicQueuePicks, useMixes } from "./Discover.tsx";
import { DiscoverSettingsButton } from "./DiscoverSettings.tsx";
import { text } from "./text.ts";
import { useOnline } from "./useOnline.ts";
import { Shelf } from "./YtLists.tsx";
import "./discover.css";

type Run = (action: Promise<unknown>) => void;

/** Still tiles in the shape of a mix row, while its first mixes build. */
function MixRowSkeleton() {
  return (
    <section className="shelf" aria-busy="true">
      <div className="shelf-row" aria-hidden="true">
        {[0, 1, 2, 3].map((place) => (
          <div key={place} className="discover-skeleton" />
        ))}
      </div>
    </section>
  );
}

/**
 * A mix row: a tile per mix, named after its seed over its lead artists; a click opens the mix's
 * page, its cover's play glyph plays it.
 */
function MixRow({
  row,
  mixes,
  run,
  onMix,
}: {
  readonly row: MixRowId;
  readonly mixes: DiscoverMixesView["mixes"];
  readonly run: Run;
  readonly onMix: (id: string) => void;
}) {
  return (
    <Shelf
      title={text.discover.rows[row]}
      hideTitle
      items={mixes.map((mix) => {
        const title = mixTitle(mix);
        const line = text.discover.songs(mix.songs.total);
        const first = mix.songs.items[0];
        return {
          key: mix.id,
          title,
          caption: mix.artists || line,
          artworkUrl: mix.artworkUrl ?? first?.artworkUrl ?? null,
          artworkHash: mix.artworkUrl === null ? (first?.artworkHash ?? null) : null,
          label: [title, mix.artists, line].filter(Boolean).join(", "),
        };
      })}
      onOpen={(index) => onMix(mixes[index]!.id)}
      onPlay={(index) => playMix(run, mixes[index]!.id, 0)}
    />
  );
}

/** Mounted only with YT Music on: Home leaves it out otherwise. */
export function HomeDiscover({
  row,
  run,
  onMix,
  revision,
  onChanged,
}: {
  readonly row: "magic-queue" | "artist-mixes";
  readonly run: Run;
  /** Shared by Home's Discover sections so one settings change refreshes both. */
  readonly revision: number;
  readonly onChanged: () => void;
  /** Opens mix [id]'s page. */
  readonly onMix: (id: string) => void;
}) {
  const online = useOnline();
  // Each section reads only its own row.
  const mixes = useMixes(revision, online, row === "artist-mixes");
  const picks = useMagicQueuePicks(revision, row === "magic-queue");
  if (!online) return null;
  const shown =
    row === "magic-queue"
      ? picks.length > 0
      : mixes === undefined || mixes.mixes.some((mix) => mix.row === row);
  if (!shown) return null;
  return (
    <section className="home-discover-section" aria-label={text.discover.rows[row]}>
      <header className="home-discover-header">
        <h2>{text.discover.rows[row]}</h2>
        <DiscoverSettingsButton onChanged={onChanged} />
      </header>
      {row === "magic-queue" ? (
        <MagicQueueRow picks={picks} run={run} hideTitle />
      ) : mixes === undefined ? (
        <MixRowSkeleton />
      ) : (
        <MixRow
          row={row}
          mixes={mixes.mixes.filter((mix) => mix.row === row)}
          run={run}
          onMix={onMix}
        />
      )}
    </section>
  );
}
