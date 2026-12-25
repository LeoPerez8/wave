/**
 * Library › Genres' rows (#2857), as the phone's `GenreBarRow` shows them: the name with what is
 * beside it, the count, a family's chevron, and a bar under them split by genre in shades of the
 * primary colour. An open family's Play and Shuffle are a row of their own.
 */
import type { BrowseRow, ListedGenreRow } from "../../shared/browse.ts";
import { Icon } from "./Icon.tsx";
import { labels, text } from "./text.ts";
import "./genres.css";

/** The row's class: a genre under its open family is stepped in, its bar thin. */
export const genreRowClass = (listed: ListedGenreRow): string =>
  listed.kind === "familyGenre" ? "genre-row genre-in-family" : "genre-row";

/** The row's place in the tree, and whether a family that unfolds is open. */
export const genreRowTree = ({ kind, open }: ListedGenreRow) => ({
  "aria-level": kind === "family" || kind === "genre" ? 1 : 2,
  ...(typeof open === "boolean" ? { "aria-expanded": open } : {}),
});

export function GenreName({ row }: { readonly row: BrowseRow }) {
  return (
    <span className="genre-name">
      <span className="truncate">{row.title}</span>
      {row.listed?.line != null && (
        <span className="genre-line truncate secondary">{row.listed.line}</span>
      )}
    </span>
  );
}

export function GenreCount({
  count,
  listed,
}: {
  readonly count: number;
  readonly listed: ListedGenreRow;
}) {
  return (
    <>
      <div role="gridcell" className="genre-count secondary" aria-label={labels.songCount(count)}>
        {text.library.figure(count)}
        {/* Left empty where nothing unfolds, so the counts line up. */}
        {listed.open !== undefined && (
          <span className={`genre-chevron ${listed.open === true ? "open" : ""}`}>
            {listed.open !== null && <Icon name="down" size={16} />}
          </span>
        )}
      </div>
      <span className="genre-bar" aria-hidden="true">
        <span style={{ width: `${(listed.share * 100).toFixed(2)}%` }}>
          {listed.parts.map(({ songs, shade }, index) => (
            <span key={index} style={{ flexGrow: songs, opacity: shade }} />
          ))}
        </span>
      </span>
    </>
  );
}

export function FamilyPlay({ onPlay }: { readonly onPlay: (shuffle: boolean) => void }) {
  return (
    <div role="gridcell" className="genre-play">
      <button onClick={() => onPlay(false)}>
        <Icon name="play" size={16} />
        {labels.play}
      </button>
      <button onClick={() => onPlay(true)}>
        <Icon name="shuffle" size={16} />
        {labels.shuffle}
      </button>
    </div>
  );
}
