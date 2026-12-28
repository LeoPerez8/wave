import {
  canRecoverTimelineSong,
  latestMissingTimelineRemovals,
  playlistTimelineDays,
  searchTimelineAction,
  formatDate,
  type TimelineAction,
} from "@wave/core";
import {
  Fragment,
  useLayoutEffect,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import type {
  DesktopTimelineRecord,
  DesktopTimelineSong,
  DesktopTimelineVersion,
  TimelineRemovedRow,
  RemovedSongTarget,
} from "../../shared/playlists.ts";
import { language, text, artistName } from "./text.ts";
import { removedSongEvents } from "./removedSongEvents.ts";
import type { MenuItem, MenuPoint } from "./Menu.tsx";
import "./playlists.css";
import { Artwork } from "./VirtualTable.tsx";
import {
  desktopTimelineDays,
  visibleLegacyRows,
  legacyChanges,
  readTimelinePage,
  timelineDayEnd,
  readLegacyPages,
  missingFromPlaylist,
} from "./timelinePresentation.ts";

// Both columns scroll independently. Measure relative to the list, below any version controls.
const rowHeight = 48;
function TimelineRows({
  count,
  render,
  ordered = false,
}: {
  count: number;
  render: (index: number) => ReactNode;
  ordered?: boolean;
}) {
  const host = useRef<HTMLDivElement>(null);
  const [range, setRange] = useState({ start: 0, end: 30 });
  useLayoutEffect(() => {
    const list = host.current!;
    const parent = list.parentElement!;
    parent.scrollTop = 0;
    const update = () => {
      const top = parent.getBoundingClientRect().top - list.getBoundingClientRect().top;
      const start = Math.max(0, Math.floor(top / rowHeight) - 6);
      const end = Math.ceil((top + parent.clientHeight) / rowHeight) + 6;
      setRange((old) => (old.start === start && old.end === end ? old : { start, end }));
    };
    const observer = new ResizeObserver(update);
    observer.observe(parent);
    observer.observe(list);
    parent.addEventListener("scroll", update);
    update();
    return () => {
      observer.disconnect();
      parent.removeEventListener("scroll", update);
    };
  }, []);
  const List = ordered ? "ol" : "div";
  const rows = [];
  for (let i = range.start; i < Math.min(count, range.end); i++) {
    rows.push(<Fragment key={i}>{render(i)}</Fragment>);
  }
  return (
    <div ref={host} style={{ height: count * rowHeight }}>
      <List
        className="timeline-rows"
        style={{ transform: `translateY(${range.start * rowHeight}px)` }}
      >
        {rows}
      </List>
    </div>
  );
}
// Main has already extracted the changed rows, including moves. Match those rows verbatim.
const matchingRows = (record: DesktopTimelineRecord, query: string) =>
  searchTimelineAction({ ...record, kind: "remove", before: record.songs, after: [] }, query);

const dayLabel = (day: string) => {
  const [year, month, date] = day.split("-").map(Number);
  return formatDate(language, new Date(year!, month! - 1, date!).getTime(), {
    weekday: "long",
    month: "long",
    day: "numeric",
  });
};

const loadPage = (playlistId: number, offset: number, active: () => boolean) =>
  readTimelinePage(
    offset,
    (index, songOffset) =>
      window.wave.playlists.timeline(playlistId, index, songOffset === 0 ? 25 : 1, songOffset),
    active,
  );

export function Timeline({
  playlistId,
  viewerId,
  revision,
  changed,
  failed,
  onPlay,
  onSongMenu,
}: {
  readonly playlistId: number;
  readonly viewerId: string | null;
  readonly revision: number;
  readonly changed: () => void;
  readonly failed: () => void;
  readonly onSongMenu: (
    target: RemovedSongTarget,
    title: string,
    at: MenuPoint,
    extra: readonly MenuItem[],
  ) => void;
  readonly onPlay: (start: Promise<unknown>) => void;
}) {
  const report = useRef(failed);
  useEffect(() => {
    report.current = failed;
  });
  const [records, setRecords] = useState<readonly DesktopTimelineRecord[]>([]);
  const [hiddenIds, setHiddenIds] = useState<ReadonlySet<string>>(new Set());
  const [currentIds, setCurrentIds] = useState<readonly string[]>([]);
  const currentIdSet = useMemo(() => new Set(currentIds), [currentIds]);
  const [canRecover, setCanRecover] = useState(false);
  const [held, setHeld] = useState<ReadonlySet<string>>(new Set());
  const [days, setDays] = useState<ReturnType<typeof playlistTimelineDays>>([]);
  const [more, setMore] = useState(false);
  const sentinel = useRef<HTMLDivElement>(null);
  const [nearEnd, setNearEnd] = useState(false);
  const hasLegacy = records.some((row) => row.kind === "legacy");
  const [legacy, setLegacy] = useState<readonly TimelineRemovedRow[]>([]);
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
    const loadCalendar = async () => {
      const headers: TimelineAction[] = [];
      for (let offset = 0; active; offset += 200) {
        const { items: page } = await window.wave.playlists.timelineCalendar(playlistId, offset);
        for (const row of page) {
          if (
            row.kind === "add" ||
            row.kind === "recover" ||
            row.kind === "move" ||
            row.kind === "remove"
          )
            headers.push({ ...row, kind: row.kind, authorId: null, before: [], after: [] });
        }
        if (page.length < 200) break;
      }
      if (!active) return;
      const groups = playlistTimelineDays(headers);
      setDays(groups);
      const last = timelineDayEnd(groups[0]);
      if (last) setChosen((old) => old ?? { actionId: last.id, side: "after" });
    };
    void loadCalendar().catch(() => report.current());
    const loadCurrent = async () => {
      const ids: string[] = [],
        keys: string[] = [];
      for (let offset = 0; active; offset += 200) {
        const page = await window.wave.playlists.timelineCurrent(playlistId, offset);
        ids.push(...page.currentIds);
        keys.push(...page.currentKeys);
        if (page.currentIds.length < 200) break;
      }
      if (active) {
        setCurrentIds(ids);
        setHeld(new Set(keys));
      }
    };
    void Promise.all([loadPage(playlistId, 0, () => active), loadCurrent()])
      .then(([next]) => {
        if (!active) return;
        setRecords(next.records);
        setMore(next.records.length > 0);
        setHiddenIds(new Set(next.hiddenIds));
        setCanRecover(next.canRecover);
      })
      .catch(() => report.current());
    return () => {
      active = false;
    };
  }, [playlistId, revision, viewerId]);
  useEffect(() => {
    const end = sentinel.current;
    if (!end || !more) return;
    const observer = new IntersectionObserver((entries) =>
      setNearEnd(entries.some((entry) => entry.isIntersecting)),
    );
    observer.observe(end);
    return () => observer.disconnect();
  }, [more]);
  const scanAll = view === "removed" || query.trim() !== "" || day !== null;
  useEffect(() => {
    if (!more || (!scanAll && !nearEnd)) return;
    let active = true;
    void loadPage(playlistId, records.length, () => active)
      .then((next) => {
        if (!active) return;
        setRecords((old) => [...old, ...next.records]);
        setHiddenIds((old) => new Set([...old, ...next.hiddenIds]));
        setMore(next.records.length > 0);
      })
      .catch(() => report.current());
    return () => {
      active = false;
    };
  }, [playlistId, records, more, nearEnd, scanAll]);
  useEffect(() => {
    if (!hasLegacy) return;
    let active = true;
    void readLegacyPages(
      (offset, limit) => window.wave.playlists.timelineRemoved(playlistId, offset, limit),
      () => active,
    )
      .then((rows) => {
        if (active) setLegacy(rows);
      })
      .catch(() => report.current());
    return () => {
      active = false;
    };
  }, [playlistId, revision, hasLegacy]);
  useEffect(() => {
    if (chosen === null) return;
    let active = true;
    void window.wave.playlists
      .timelineVersion(playlistId, chosen.actionId, chosen.side, 0, 200)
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
  }, [chosen, playlistId, revision]);
  const versionEnd = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const end = versionEnd.current;
    if (!end || !version || version.songs.length >= version.total) return;
    let active = true;
    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) return;
        observer.disconnect();
        void window.wave.playlists
          .timelineVersion(playlistId, version.actionId, version.side, version.songs.length, 200)
          .then((page) => {
            if (active && page?.songs.length)
              setVersion({ ...version, songs: [...version.songs, ...page.songs] });
          })
          .catch(() => report.current());
      },
      { rootMargin: "500px" },
    );
    observer.observe(end);
    return () => {
      active = false;
      observer.disconnect();
    };
  }, [playlistId, version, chosen]);
  const byId = useMemo(() => new Map(records.map((row) => [row.id, row])), [records]);
  const visibleDays = useMemo(
    () =>
      desktopTimelineDays(days, day, query, (action) => {
        const row = byId.get(action.id);
        return row !== undefined && matchingRows(row, query).length > 0;
      }),
    [days, day, query, byId],
  );
  const removed = useMemo(
    () =>
      latestMissingTimelineRemovals<DesktopTimelineSong>(
        records.flatMap((record) =>
          record.kind === "remove"
            ? [
                {
                  ...record,
                  kind: "remove" as const,
                  before: record.songs.filter((song) => missingFromPlaylist(song, held)),
                  after: [],
                },
              ]
            : [],
        ),
        [],
        hiddenIds,
      ),
    [records, held, hiddenIds],
  );
  const matchesQuery = (song: DesktopTimelineSong) =>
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
  const songEvents = (
    target: RemovedSongTarget | undefined,
    name: string,
    actionId: string,
    primary?: MenuItem,
  ) =>
    target && view === "removed"
      ? removedSongEvents(
          () => onPlay(window.wave.playlists.timelinePlayRemoved(playlistId, target.itemId)),
          (at) =>
            onSongMenu(target, name, at, [
              ...(primary ? [primary] : []),
              ...(viewerId === null
                ? []
                : [{ key: "hide", label: labels.timelineHide, run: () => void hide(actionId) }]),
            ]),
        )
      : {};
  const legacyById = new Map(legacy.map((row) => [row.timelineActionId, row]));
  const legacySource = legacyChanges(records, legacy);
  const legacyRows = visibleLegacyRows(legacySource, byId, hiddenIds, view, day, query).map(
    (row) => {
      const itemId = row.itemId;
      const entry = legacyById.get(row.timelineActionId);
      const target =
        entry &&
        (entry.videoId === undefined
          ? { itemId: entry.itemId, trackId: entry.id }
          : { itemId: entry.itemId, videoId: entry.videoId });
      const restore =
        canRecover && itemId !== null
          ? {
              key: "restore",
              label: labels.restore,
              run: () =>
                void window.wave.playlists
                  .timelineRestoreLegacy(playlistId, itemId)
                  .then(changed)
                  .catch(() => failed()),
            }
          : undefined;
      return () => (
        <div
          className="timeline-song timeline-legacy"
          key={`legacy:${row.timelineActionId}`}
          {...songEvents(target, row.title, row.timelineActionId, restore)}
        >
          <Artwork hash={row.artworkHash} />
          <span>
            {title(row.title)}
            <small>{artistName(row.artist)}</small>
            <small>{labels.timelineLegacy}</small>
          </span>
          {view === "removed" && (
            <>
              {restore && <button onClick={restore.run}>{restore.label}</button>}
              {viewerId !== null && (
                <button onClick={() => void hide(row.timelineActionId)}>
                  {labels.timelineHide}
                </button>
              )}
            </>
          )}
        </div>
      );
    },
  );
  const history: (() => ReactNode)[] = [];
  if (view === "removed") {
    for (const render of removed
      .filter(({ song }) => matchesQuery(song))
      .map(({ song, actionId, at }) => () => (
        <div
          className="timeline-song"
          key={song.id}
          {...songEvents(song.removedTarget, song.title, actionId, {
            key: "before",
            label: labels.timelineBefore,
            run: () => choose(actionId, "before"),
          })}
        >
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
          <button onClick={() => choose(actionId, "before")}>{labels.timelineBefore}</button>
          {viewerId !== null && (
            <button onClick={() => void hide(actionId)}>{labels.timelineHide}</button>
          )}
        </div>
      )))
      history.push(render);
    for (const render of legacyRows) history.push(render);
    const liveLegacyIds = new Set(legacy.map((row) => row.timelineActionId));
    for (const render of [...hiddenIds].map((actionId) => () => {
      const record = byId.get(actionId);
      if (record === undefined || (record.kind === "legacy" && !liveLegacyIds.has(actionId)))
        return null;
      const affected =
        record.songs
          .slice(0, 3)
          .map((song) => song.title)
          .join(", ") + (record.songs.length > 3 ? "…" : "");
      return (
        <article className="timeline-action timeline-hidden-action" key={`hidden:${actionId}`}>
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
    }))
      history.push(render);
  } else {
    for (const group of visibleDays) {
      history.push(() => (
        <section className="timeline-day" key={group.day}>
          <h3>{dayLabel(group.day)}</h3>
          <button className="timeline-end" onClick={() => choose(group.endOfDay.id, "after")}>
            {labels.timelineEndOfDay}
          </button>
        </section>
      ));
      for (const action of group.actions) {
        const record = byId.get(action.id)!;
        const allRows = record.songs;
        history.push(() => (
          <article className="timeline-action" key={action.id}>
            <small>
              {labels.timelineKinds[action.kind]} · {allRows.length} ·{" "}
              {new Intl.DateTimeFormat(language, {
                hour: "numeric",
                minute: "2-digit",
              }).format(action.at)}
              {record.authorName ? ` · ${record.authorName}` : ""}
            </small>
          </article>
        ));
        for (const song of matchingRows(record, query)) {
          history.push(() => (
            <div className="timeline-action">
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
            </div>
          ));
        }
        history.push(() => (
          <div className="timeline-action timeline-footer">
            <div className="timeline-side-buttons">
              <button onClick={() => choose(action.id, "before")}>{labels.timelineBefore}</button>
              <button onClick={() => choose(action.id, "after")}>{labels.timelineAfter}</button>
            </div>
          </div>
        ));
      }
    }
    for (const render of legacyRows) history.push(render);
  }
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
          <TimelineRows
            key={JSON.stringify([view, query, day])}
            count={history.length}
            render={(index) => history[index]!()}
          />
          {more && <div ref={sentinel} />}
          {view === "changes" && !more && history.length === 0 && <p>{labels.timelineNoChanges}</p>}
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
                  · {shownVersion.total}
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
              <TimelineRows
                ordered
                key={shownVersion.actionId + shownVersion.side}
                count={shownVersion.songs.length}
                render={(index) => {
                  const song = shownVersion.songs[index]!;
                  return (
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
                      {canRecover && canRecoverTimelineSong(song, currentIdSet, held) && (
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
                  );
                }}
              />
              <div ref={versionEnd} />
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
