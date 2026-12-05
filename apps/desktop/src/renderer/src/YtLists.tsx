import { checkedTableRow, type TableSelection } from "@wave/core";
import { useState, type MouseEvent, type ReactNode } from "react";
import type { BrowseRow } from "../../shared/browse.ts";
import type { YtStatus } from "../../shared/yt.ts";
import { songRowMark } from "../../shared/songState.ts";
import { Icon } from "./Icon.tsx";
import { itemMenuEvents } from "./Menu.tsx";
import { listRowDrag, songDragProps } from "./songDrag.ts";
import { markClass, SongMark, useSongStates } from "./SongMark.tsx";
import { labels, albumName, artistName, text } from "./text.ts";
import { Artwork, time } from "./VirtualTable.tsx";
import { useTableSelection } from "./useTableSelection.ts";

/**
 * The lists YouTube Music's pages share: the quiet line a page becomes offline or after a
 * failure, a list of song rows and a shelf of tiles.
 */

/** Offline or after a failure, one quiet line; nothing for YT Music off or a read that went well. */
export function YtQuiet({
  status,
  children,
}: {
  readonly status: YtStatus;
  readonly children?: ReactNode;
}) {
  if (status === "ok" || status === "disabled") return null;
  return (
    <p className="yt-quiet secondary" role="status" data-testid="yt-status">
      {status === "offline" ? labels.ytOffline : labels.ytFailed}
      {children}
    </p>
  );
}

/**
 * A song row's cells under the list's columns: [picture], its title, artist, album, an empty
 * star column and its length.
 */
export function YtRowCells({
  row,
  picture,
  lead,
}: {
  readonly row: Pick<BrowseRow, "title" | "artist" | "album" | "durationMs">;
  readonly picture: ReactNode;
  /** What stands before the picture: a selectable list's checkbox. */
  readonly lead?: ReactNode;
}) {
  return (
    <>
      <span className="title-cell">
        {lead}
        <span className="row-picture">{picture}</span>
        <span className="truncate">{row.title}</span>
      </span>
      <span className="truncate secondary">{artistName(row.artist)}</span>
      <span className="album-column truncate secondary">{albumName(row.album)}</span>
      <span className="star-column" />
      <span className="time-column secondary">
        {row.durationMs > 0 ? time(row.durationMs) : ""}
      </span>
    </>
  );
}

/** Song rows: a click selects, a double click or Enter plays; [accessory] sits on the right. */
export function YtSongList({
  songs,
  label,
  onPlay,
  onMenu,
  accessory,
  ranked = 0,
  numbered = false,
  selection,
  onSelection,
  onError,
}: {
  readonly songs: readonly BrowseRow[];
  readonly label: string;
  readonly onPlay: (index: number) => void;
  readonly onMenu?: (row: BrowseRow, event: MouseEvent<HTMLElement>) => void;
  readonly accessory?: (row: BrowseRow) => ReactNode;
  /** How many of the first songs lead with their rank (1, 2, 3…) in place of the cover. */
  readonly ranked?: number;
  /** Each song leads with its track number in place of the cover (an album's tracklist). */
  readonly numbered?: boolean;
  /** Selection, when this list is backed by a page that offers the desktop song selection bar. */
  readonly selection?: TableSelection;
  readonly onSelection?: (selection: TableSelection | undefined) => void;
  readonly onError?: () => void;
}) {
  const [selected, setSelected] = useState<number>();
  const rows = useTableSelection({
    selection,
    onSelection,
    total: songs.length,
    order: songs.map((row) => row.id).join(","),
    revision: 0,
    read: (start, end) => songs.slice(start, end + 1).map((row) => row.id),
    onError: onError ?? (() => {}),
  });
  return (
    <div role="list" aria-label={label} className="yt-list">
      {songs.map((row, index) => (
        <div key={`${row.videoId ?? row.id}-${index}`} className="yt-list-item">
          <button
            role="listitem"
            className="table-row table-columns yt-row"
            aria-selected={
              selection === undefined ? selected === index : checkedTableRow(selection, row.id)
            }
            aria-label={[row.title, artistName(row.artist)].filter(Boolean).join(", ")}
            {...songDragProps(() => listRowDrag(row))}
            onClick={(event) => {
              rows.click(index, row.id, event);
              setSelected(index);
            }}
            onDoubleClick={() => {
              if (!selection?.checkboxes) onPlay(index);
            }}
            onContextMenu={
              onMenu &&
              ((event) => {
                event.preventDefault();
                setSelected(index);
                onMenu(row, event);
              })
            }
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                onPlay(index);
              }
            }}
          >
            <YtRowCells
              row={row}
              lead={
                selection?.checkboxes && (
                  <span
                    className="row-check"
                    role="checkbox"
                    aria-checked={checkedTableRow(selection, row.id)}
                    aria-label={text.desktopLibrary.checkSong(row.title)}
                  />
                )
              }
              picture={
                <>
                  {numbered ? (
                    <span className="track-number">{row.trackNumber}</span>
                  ) : index < ranked ? (
                    <span className="row-rank secondary">{index + 1}</span>
                  ) : (
                    <Artwork hash={row.artworkHash} url={row.artworkUrl} />
                  )}
                  <span className="row-play">
                    <Icon name="play" size={16} />
                  </span>
                </>
              }
            />
          </button>
          {accessory?.(row)}
        </div>
      ))}
    </div>
  );
}

export interface TileItem {
  readonly key: string;
  readonly title: string;
  readonly caption?: string | null;
  readonly artworkUrl?: string | null;
  readonly artworkHash?: string | null;
  readonly artworkKind?: "song" | "album" | "artist" | undefined;
  readonly artworkId?: number | undefined;
  /** What a screen reader says, when the title alone doesn't say what a click does. */
  readonly label?: string;
  /** A song's tile names its song: it then shows the song's state, as its row does. */
  readonly song?: Pick<BrowseRow, "id" | "path" | "unavailable" | "videoId">;
}

/** A row of tiles that scrolls sideways; artists' tiles are round. */
export function Shelf({
  title,
  items,
  artists = false,
  hideTitle = false,
  onOpen,
  onMenu,
  onSeeAll,
  onPlay,
}: {
  readonly title: string;
  readonly items: readonly TileItem[];
  readonly artists?: boolean;
  /**
   * The section around it already names the row with its heading (Home's Magic Queue and Artist
   * mixes): the shelf shows no heading and isn't a region of its own.
   */
  readonly hideTitle?: boolean;
  readonly onOpen: (index: number) => void;
  readonly onMenu?: (index: number, at: { readonly x: number; readonly y: number }) => void;
  /** Its heading's See all, opening the whole list (Home's shelves). */
  readonly onSeeAll?: () => void;
  /** A tile that opens a page gets a play glyph on its cover, which plays it without opening. */
  readonly onPlay?: (index: number) => void;
}) {
  const states = useSongStates(items.flatMap((item) => (item.song ? [item.song.id] : [])));
  if (items.length === 0) return null;
  const marks = items.map((item) =>
    item.song ? songRowMark(item.song, states.get(item.song.id)) : undefined,
  );
  return (
    <section className="shelf" aria-label={hideTitle ? undefined : title}>
      {hideTitle ? null : onSeeAll ? (
        <div className="stats-section-heading">
          <h2>{title}</h2>
          <button onClick={onSeeAll}>{text.home.seeAll}</button>
        </div>
      ) : (
        <h2>{title}</h2>
      )}
      <div className="shelf-row" role="list">
        {items.map((item, index) => (
          <div key={item.key} role="listitem" className={onPlay ? "tile-playable" : undefined}>
            <button
              className={`tile ${marks[index] ? markClass(marks[index]) : ""}`.trimEnd()}
              aria-label={item.label ?? item.title}
              title={item.title}
              onClick={() => onOpen(index)}
              {...(onMenu && itemMenuEvents((at) => onMenu(index, at)))}
            >
              <Artwork
                kind={item.artworkKind}
                id={item.artworkId}
                hash={item.artworkHash}
                url={item.artworkUrl}
                artist={artists}
                large
              />
              {marks[index] && marks[index].kind !== "play" && (
                <span className="tile-mark" data-testid="tile-mark">
                  <SongMark mark={marks[index]} title={item.title} />
                </span>
              )}
              <span className="tile-title truncate">{item.title}</span>
              {item.caption && (
                <span className="tile-caption truncate secondary">{item.caption}</span>
              )}
            </button>
            {onPlay && (
              <span className="tile-play-area">
                <button
                  className="tile-play"
                  aria-label={text.playbackText.playValue(item.title)}
                  title={text.playbackText.playValue(item.title)}
                  onClick={() => onPlay(index)}
                >
                  <Icon name="play" size={16} />
                </button>
              </span>
            )}
          </div>
        ))}
      </div>
    </section>
  );
}
