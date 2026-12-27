import {
  latestMissingTimelineRemovals,
  playlistTimelineDays,
  searchTimelineAction,
  formatDate,
} from "@wave/core";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type {
  DesktopTimelineRecord,
  DesktopTimelineVersion,
  GraveyardRow,
} from "../../shared/playlists.ts";
import { language, text, artistName } from "./text.ts";
import "./playlists.css";
import { Artwork } from "./VirtualTable.tsx";
import { desktopTimelineDays, timelineDayEnd } from "./timelinePresentation.ts";

const NO_TIMELINE_SONGS: DesktopTimelineRecord["after"] = [];

const dayLabel = (day: string) => {
  const [year, month, date] = day.split("-").map(Number);
  return formatDate(language, new Date(year!, month! - 1, date!).getTime(), {
    weekday: "long",
    month: "long",
    day: "numeric",
  });
};

export function Timeline({
  playlistId,
  viewerId,
  revision,
  changed,
  failed,
  onPlay,
}: {
  readonly playlistId: number;
  readonly viewerId: string | null;
  readonly revision: number;
  readonly changed: () => void;
  readonly failed: () => void;
  readonly onPlay: (start: Promise<unknown>) => void;
}) {
  const report = useRef(failed);
  useEffect(() => {
    report.current = failed;
  });
  const [records, setRecords] = useState<readonly DesktopTimelineRecord[]>([]);
  const [hiddenIds, setHiddenIds] = useState<ReadonlySet<string>>(new Set());
  const [currentIds, setCurrentIds] = useState<readonly string[]>([]);
  const [canRecover, setCanRecover] = useState(false);
  const [authorNames, setAuthorNames] = useState<ReadonlyMap<string, string>>(new Map());
  const [legacy, setLegacy] = useState<readonly GraveyardRow[]>([]);
  const [query, setQuery] = useState("");
  const [view, setView] = useState<"changes" | "removed">("changes");
  const [day, setDay] = useState<string | null>(null);
  const [chosen, setChosen] = useState<{ actionId: string; side: "before" | "after" } | null>(null);
  const [version, setVersion] = useState<DesktopTimelineVersion | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [copyName, setCopyName] = useState("");
  const [hiddenUndo, setHiddenUndo] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    void window.wave.playlists
      .timeline(playlistId, viewerId)
      .then((next) => {
        if (!active) return;
        setRecords(next.records);
        setHiddenIds(new Set(next.hiddenIds));
        setCurrentIds(next.currentIds);
        setCanRecover(next.canRecover);
        setAuthorNames(
          new Map(
            next.records.flatMap((record) =>
              record.authorId !== null && record.authorName !== null
                ? [[record.authorId, record.authorName] as const]
                : [],
            ),
          ),
        );
        const actions = next.records.filter(
          (record) => record.complete && record.kind !== "baseline" && record.kind !== "legacy",
        );
        const last = actions.at(-1);
        if (last !== undefined) {
          setChosen((old) => old ?? { actionId: last.id, side: "after" });
        }
      })
      .catch(() => report.current());
    return () => {
      active = false;
    };
  }, [playlistId, revision, viewerId]);
  useEffect(() => {
    if (view !== "removed") return;
    let active = true;
    void window.wave.playlists
      .graveyard(playlistId, 0, 200)
      .then((page) => {
        if (active) setLegacy(page.items);
      })
      .catch(() => report.current());
    return () => {
      active = false;
    };
  }, [playlistId, revision, view]);
  useEffect(() => {
    if (chosen === null) return;
    let active = true;
    void window.wave.playlists
      .timelineVersion(playlistId, chosen.actionId, chosen.side)
      .then((next) => {
        if (active) {
          setVersion(next);
          setSelected(new Set());
        }
      })
      .catch(() => report.current());
    return () => {
      active = false;
    };
  }, [chosen, playlistId]);
  const actions = useMemo(
    () =>
      records.filter(
        (record) => record.complete && record.kind !== "baseline" && record.kind !== "legacy",
      ),
    [records],
  );
  const days = useMemo(
    () =>
      playlistTimelineDays(
        actions.map((action) => ({
          ...action,
          kind: action.kind as "add" | "remove" | "recover" | "move",
        })),
      ),
    [actions],
  );
  const visibleDays = useMemo(() => desktopTimelineDays(days, day, query), [days, day, query]);
  const current = actions.at(-1)?.after ?? NO_TIMELINE_SONGS;
  const removed = useMemo(
    () =>
      latestMissingTimelineRemovals(
        actions.map((action) => ({
          ...action,
          kind: action.kind as "add" | "remove" | "recover" | "move",
        })),
        current,
        hiddenIds,
      ),
    [actions, current, hiddenIds],
  );
  const completeRemovalIds = useMemo(
    () => new Set(actions.filter((action) => action.kind === "remove").map((action) => action.id)),
    [actions],
  );
  const matchesQuery = (song: DesktopTimelineRecord["before"][number]) =>
    query.trim() === "" ||
    searchTimelineAction(
      {
        id: "removed-search",
        at: 0,
        kind: "remove",
        authorId: null,
        before: [song],
        after: [],
      },
      query,
    ).length > 0;
  const choose = (actionId: string, side: "before" | "after") => {
    setSelected(new Set());
    setChosen({ actionId, side });
  };
  const jumpToDay = (value: string) => {
    setDay(value || null);
    const last = timelineDayEnd(days.find((group) => group.day === value));
    if (last !== undefined) choose(last.id, "after");
  };
  const copy = async () => {
    if (chosen === null || copyName.trim() === "") return;
    try {
      await window.wave.playlists.timelineCopy(
        playlistId,
        chosen.actionId,
        chosen.side,
        copyName.trim(),
      );
      changed();
    } catch {
      failed();
    }
  };
  const recover = async () => {
    if (chosen === null || selected.size === 0) return;
    try {
      const ok = await window.wave.playlists.timelineRecover(
        playlistId,
        chosen.actionId,
        chosen.side,
        [...selected],
        currentIds,
      );
      if (!ok) failed();
      else {
        changed();
        setSelected(new Set());
      }
    } catch {
      failed();
    }
  };
  const hide = async (actionId: string) => {
    try {
      await window.wave.playlists.timelineHide(playlistId, actionId);
      setHiddenIds((old) => new Set(old).add(actionId));
      setHiddenUndo(actionId);
      changed();
    } catch {
      failed();
    }
  };
  const unhide = async () => {
    if (hiddenUndo === null) return;
    try {
      await window.wave.playlists.timelineUnhide(playlistId, hiddenUndo);
      setHiddenIds((old) => {
        const next = new Set(old);
        next.delete(hiddenUndo);
        return next;
      });
      setHiddenUndo(null);
      changed();
    } catch {
      failed();
    }
  };
  const title = (value: string) => {
    const fold = (text: string) =>
      text
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLocaleLowerCase();
    const words = fold(query).match(/[\p{L}\p{N}]+/gu) ?? [];
    if (words.length === 0) return value;
    const parts: ReactNode[] = [];
    let cursor = 0;
    for (const match of value.matchAll(/[\p{L}\p{N}]+/gu)) {
      const start = match.index ?? 0;
      const token = match[0];
      if (start > cursor) parts.push(value.slice(cursor, start));
      parts.push(
        words.some((word) => fold(token).startsWith(word)) ? (
          <mark key={start}>{token}</mark>
        ) : (
          token
        ),
      );
      cursor = start + token.length;
    }
    if (cursor < value.length) parts.push(value.slice(cursor));
    return <>{parts}</>;
  };
  const labels = text.playlists;
  const shownVersion =
    chosen !== null && version?.actionId === chosen.actionId && version.side === chosen.side
      ? version
      : null;
  return (
    <section className="playlist-timeline" aria-label={labels.timeline}>
      <header className="timeline-head">
        <h2>{labels.timeline}</h2>
        <select
          aria-label={labels.timelineCalendar}
          value={day ?? ""}
          onChange={(event) => jumpToDay(event.target.value)}
        >
          <option value="">{labels.timelineAllDays}</option>
          {days.map((group) => (
            <option key={group.day} value={group.day}>
              {dayLabel(group.day)}
            </option>
          ))}
        </select>
      </header>
      <div className="timeline-tools">
        <input
          aria-label={labels.timelineSearch}
          placeholder={labels.timelineSearch}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
        <div role="tablist">
          <button role="tab" aria-selected={view === "changes"} onClick={() => setView("changes")}>
            {labels.timelineChanges}
          </button>
          <button role="tab" aria-selected={view === "removed"} onClick={() => setView("removed")}>
            {labels.timelineRemoved}
          </button>
        </div>
      </div>
      {hiddenUndo !== null && (
        <div className="timeline-undo" role="status">
          <span>{labels.timelineHidden}</span>
          <button onClick={() => void unhide()}>{labels.timelineUnhide}</button>
        </div>
      )}
      <div className="timeline-columns">
        <div className="timeline-history" aria-label={labels.timelineChanges}>
          {view === "removed" ? (
            <>
              {removed
                .filter(({ song }) => matchesQuery(song))
                .map(({ song, actionId, at }) => (
                  <div className="timeline-song" key={song.id}>
                    {song.artworkUri ? (
                      <img className="timeline-cover" src={song.artworkUri} alt="" />
                    ) : (
                      <Artwork hash={song.artworkHash} />
                    )}
                    <span>
                      {title(song.title)}
                      <small>{artistName(song.artists.join(", "))}</small>
                    </span>

                    <small>
                      {new Intl.DateTimeFormat(language, {
                        dateStyle: "medium",
                        timeStyle: "short",
                      }).format(at)}
                    </small>
                    <button onClick={() => choose(actionId, "before")}>
                      {labels.timelineBefore}
                    </button>
                    {viewerId !== null && (
                      <button onClick={() => void hide(actionId)}>{labels.timelineHide}</button>
                    )}
                  </div>
                ))}
              {legacy
                .filter(
                  (row) =>
                    !hiddenIds.has(row.timelineActionId) &&
                    !completeRemovalIds.has(row.timelineActionId) &&
                    (query.trim() === "" ||
                      searchTimelineAction(
                        {
                          id: "legacy-search",
                          at: row.removedAt,
                          kind: "remove",
                          authorId: null,
                          before: [
                            { id: row.timelineActionId, title: row.title, artists: [row.artist] },
                          ],
                          after: [],
                        },
                        query,
                      ).length > 0),
                )
                .map((row) => (
                  <div className="timeline-song" key={`legacy:${row.itemId}`}>
                    <Artwork hash={row.artworkHash} />
                    <span>
                      {title(row.title)}
                      <small>{artistName(row.artist)}</small>
                      <small>{labels.timelineLegacy}</small>
                    </span>
                    {viewerId !== null && row.timelineActionId !== "" && (
                      <>
                        {canRecover && (
                          <button
                            onClick={() =>
                              void window.wave.playlists
                                .restore(playlistId, row.itemId)
                                .then(changed)
                                .catch(() => failed())
                            }
                          >
                            {labels.restore}
                          </button>
                        )}
                        <button onClick={() => void hide(row.timelineActionId)}>
                          {labels.timelineHide}
                        </button>
                      </>
                    )}
                  </div>
                ))}
              {[...hiddenIds].map((actionId) => {
                const record = records.find((item) => item.id === actionId);
                if (record === undefined) return null;
                const legacySong = legacy.find((row) => row.timelineActionId === actionId);
                const affected =
                  record.kind === "legacy"
                    ? (legacySong?.title ?? labels.timelineLegacy)
                    : record.kind === "baseline"
                      ? labels.timelineLegacy
                      : searchTimelineAction(
                          { ...record, kind: record.kind as "add" | "remove" | "recover" | "move" },
                          "",
                        )
                          .map((song) => song.title)
                          .join(", ");
                return (
                  <article
                    className="timeline-action timeline-hidden-action"
                    key={`hidden:${actionId}`}
                  >
                    <small>{labels.timelineHidden}</small>
                    <span>
                      {record.kind === "legacy" || record.kind === "baseline"
                        ? labels.timelineLegacy
                        : `${labels.timelineKinds[record.kind]} · ${affected}`}
                    </span>
                    <button
                      onClick={() =>
                        void window.wave.playlists
                          .timelineUnhide(playlistId, actionId)
                          .then(() => {
                            setHiddenIds((old) => {
                              const next = new Set(old);
                              next.delete(actionId);
                              return next;
                            });
                            changed();
                          })
                          .catch(() => failed())
                      }
                    >
                      {labels.timelineUnhide}
                    </button>
                  </article>
                );
              })}
            </>
          ) : (
            visibleDays.map((group) => (
              <section className="timeline-day" key={group.day}>
                <h3>{dayLabel(group.day)}</h3>
                <button className="timeline-end" onClick={() => choose(group.endOfDay.id, "after")}>
                  {labels.timelineEndOfDay}
                </button>
                {group.actions.map((action) => {
                  const rows = searchTimelineAction(action, query);
                  const allRows = searchTimelineAction(action, "");
                  return (
                    <article className="timeline-action" key={action.id}>
                      <small>
                        {labels.timelineKinds[action.kind]} · {allRows.length} ·{" "}
                        {new Intl.DateTimeFormat(language, {
                          hour: "numeric",
                          minute: "2-digit",
                        }).format(action.at)}
                        {authorNames.get(action.authorId ?? "")
                          ? ` · ${authorNames.get(action.authorId ?? "")}`
                          : ""}
                      </small>
                      {rows.map((song) => (
                        <div className="timeline-song" key={song.id}>
                          {song.artworkUri ? (
                            <img className="timeline-cover" src={song.artworkUri} alt="" />
                          ) : (
                            <Artwork hash={song.artworkHash} />
                          )}
                          <span>
                            {title(song.title)}
                            <small>{title(artistName(song.artists.join(", ")))}</small>
                          </span>
                        </div>
                      ))}
                      <div className="timeline-side-buttons">
                        <button onClick={() => choose(action.id, "before")}>
                          {labels.timelineBefore}
                        </button>
                        <button onClick={() => choose(action.id, "after")}>
                          {labels.timelineAfter}
                        </button>
                      </div>
                    </article>
                  );
                })}
              </section>
            ))
          )}
          {view === "changes" && visibleDays.length === 0 && <p>{labels.timelineNoChanges}</p>}
        </div>
        <div className="timeline-version" aria-label={labels.timeline}>
          {shownVersion && (
            <>
              <header>
                <h3>
                  {new Intl.DateTimeFormat(language, {
                    dateStyle: "medium",
                    timeStyle: "short",
                  }).format(shownVersion.at)}
                </h3>
                <p>
                  {shownVersion.side === "before" ? labels.timelineBefore : labels.timelineAfter}:{" "}
                  {labels.timelineKinds[shownVersion.kind as "add" | "remove" | "recover" | "move"]}{" "}
                  · {shownVersion.songs.length}
                </p>
              </header>
              <div className="timeline-version-actions">
                <button
                  onClick={() =>
                    onPlay(
                      window.wave.playlists.timelinePlay(
                        playlistId,
                        shownVersion.actionId,
                        shownVersion.side,
                      ),
                    )
                  }
                >
                  {text.desktopLayout.play}
                </button>
                <input
                  aria-label={labels.timelineSaveCopy}
                  placeholder={labels.timelineSaveCopy}
                  value={copyName}
                  onChange={(event) => setCopyName(event.target.value)}
                />
                <button onClick={() => void copy()}>{labels.timelineSaveCopy}</button>
              </div>
              <ol>
                {shownVersion.songs.map((song, index) => (
                  <li
                    key={song.id}
                    className={song.source === "unavailable" ? "timeline-unavailable" : ""}
                  >
                    <span>{index + 1}.</span>
                    {song.artworkUri ? (
                      <img className="timeline-cover" src={song.artworkUri} alt="" />
                    ) : (
                      <Artwork hash={song.artworkHash} />
                    )}
                    <span>
                      {song.title}
                      <small>
                        {artistName(song.artists.join(", "))}
                        {song.source === "unavailable" ? ` · ${labels.timelineUnavailable}` : ""}
                      </small>
                    </span>
                    {canRecover &&
                      song.source !== "unavailable" &&
                      !currentIds.includes(song.id) && (
                        <input
                          type="checkbox"
                          aria-label={song.title}
                          checked={selected.has(song.id)}
                          onChange={(event) =>
                            setSelected((old) => {
                              const next = new Set(old);
                              if (event.target.checked) next.add(song.id);
                              else next.delete(song.id);
                              return next;
                            })
                          }
                        />
                      )}
                  </li>
                ))}
              </ol>
              {canRecover && selected.size > 0 && (
                <button onClick={() => void recover()}>{labels.timelineRecoverSelected}</button>
              )}
            </>
          )}
        </div>
      </div>
    </section>
  );
}
