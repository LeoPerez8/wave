import {
  latestMissingTimelineSongs,
  playlistTimelineDays,
  searchTimelineAction,
  formatDate,
} from "@wave/core";
import { useEffect, useMemo, useRef, useState } from "react";
import type {
  DesktopTimelineRecord,
  DesktopTimelineVersion,
  GraveyardRow,
} from "../../shared/playlists.ts";
import { language, text, artistName } from "./text.ts";
import "./playlists.css";
import { Artwork } from "./VirtualTable.tsx";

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
          const latestDate = new Date(last.at);
          setDay(
            `${latestDate.getFullYear()}-${String(latestDate.getMonth() + 1).padStart(2, "0")}-${String(latestDate.getDate()).padStart(2, "0")}`,
          );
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
  const current = actions.at(-1)?.after ?? NO_TIMELINE_SONGS;
  const removed = useMemo(
    () =>
      latestMissingTimelineSongs(
        actions.map((action) => ({
          ...action,
          kind: action.kind as "add" | "remove" | "recover" | "move",
        })),
        current,
      ),
    [actions, current],
  );
  const choose = (actionId: string, side: "before" | "after") => setChosen({ actionId, side });
  const jumpToDay = (value: string) => {
    setDay(value || null);
    const last = days.find((group) => group.day === value)?.actions.at(-1);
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
        current.map((song) => song.id),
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
      setHiddenUndo(null);
      changed();
    } catch {
      failed();
    }
  };
  const title = (value: string) => {
    const words = query.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
    if (!words.some((word) => value.toLocaleLowerCase().includes(word))) return value;
    const pattern = new RegExp(
      `(${words.map((word) => word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})`,
      "ig",
    );
    return (
      <>
        {value
          .split(pattern)
          .map((part, index) =>
            words.some((word) => part.toLocaleLowerCase().includes(word)) ? (
              <mark key={index}>{part}</mark>
            ) : (
              part
            ),
          )}
      </>
    );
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
        <input
          aria-label={labels.timelineCalendar}
          type="date"
          value={day ?? ""}
          onChange={(event) => jumpToDay(event.target.value)}
        />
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
              {removed.map((song) => (
                <div className="timeline-song" key={song.id}>
                  {song.artworkUri ? (
                    <img className="timeline-cover" src={song.artworkUri} alt="" />
                  ) : (
                    <span className="timeline-cover" />
                  )}
                  <span>
                    {title(song.title)}
                    <small>{artistName(song.artists.join(", "))}</small>
                  </span>
                </div>
              ))}
              {legacy
                .filter(
                  (row) =>
                    !removed.some(
                      (song) => song.title === row.title && song.artists.join(", ") === row.artist,
                    ),
                )
                .map((row) => (
                  <div className="timeline-song" key={`legacy:${row.itemId}`}>
                    <Artwork hash={row.artworkHash} />
                    <span>
                      {title(row.title)}
                      <small>{artistName(row.artist)}</small>
                    </span>
                  </div>
                ))}
            </>
          ) : (
            days
              .filter((group) => day === null || group.day === day)
              .map((group) => (
                <section className="timeline-day" key={group.day}>
                  <h3>{dayLabel(group.day)}</h3>
                  <button
                    className="timeline-end"
                    onClick={() => {
                      const last = group.actions.at(-1);
                      if (last) choose(last.id, "after");
                    }}
                  >
                    {labels.timelineEndOfDay}
                  </button>
                  {group.actions.map((action) => {
                    const rows = searchTimelineAction(action, query);
                    if (query && rows.length === 0) return null;
                    return (
                      <article className="timeline-action" key={action.id}>
                        <small>
                          {labels.timelineKinds[action.kind]} · {rows.length} ·{" "}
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
                          {viewerId !== null && (
                            <button onClick={() => void hide(action.id)}>
                              {labels.timelineHide}
                            </button>
                          )}
                        </div>
                      </article>
                    );
                  })}
                </section>
              ))
          )}
          {view === "changes" && days.length === 0 && <p>{labels.timelineNoChanges}</p>}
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
                    {song.source !== "unavailable" &&
                      current.every((held) => held.id !== song.id) && (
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
              {selected.size > 0 && (
                <button onClick={() => void recover()}>{labels.timelineRecoverSelected}</button>
              )}
            </>
          )}
        </div>
      </div>
    </section>
  );
}
