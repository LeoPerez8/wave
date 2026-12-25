/**
 * Fans might also like and About on the Library's artist page (docs/spec.md,
 * "Artist page"): the artist's YouTube Music page, found by name once and kept
 * with their saved answer (`yt_artists`). Core says when a lookup is due and
 * what shows (`artistPageLookupDue`, `artistPageKept`); this asks, saves and
 * remembers a lookup that got no answer. Both artist pages' Awards are looked up
 * here too, on Wikidata, and kept with the page they belong to.
 */
import type { ArtistRow } from "@wave/client";
import { artistOpeningRequest } from "@wave/client/ytArtistFetch";
import {
  artistAwardsLookupDue,
  ytArtistAwardsLookupDue,
  artistAwardsLookupLine,
  artistPageKept,
  artistPageLookupDue,
  artistPageLookupFailedAt,
  artistPageLookupLine,
  artistPageLookupReads,
  identityKey,
  parseArtistPageLookupFailures,
  storedArtistPageLookupFailures,
  lookUpArtistAwards,
  withArtistAwards,
  withArtistPageLookupEnded,
  type ArtistAwardsLookupEnd,
  type ArtistPageLookupEnd,
  type ArtistPageLookupFailures,
  type SimilarArtistLink,
  type WikidataAwardsKept,
  type YtArtistAbout,
  type YtArtistSaved,
} from "@wave/core";
import * as Effect from "effect/Effect";
import * as Result from "effect/Result";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";

import { persistedSetting } from "@/lib/persistedSetting";
import { useScreenSight } from "@/lib/screenSight";
import { useScreenSettled, useSettledOnce } from "@/lib/screenTiming";
import { isScreenSettled } from "@/lib/timing";
import { appRuntime } from "@/library/runtime";
import { appLog } from "@/log/appLog";
import { online, subscribeConnectivity } from "@/native/waveNative";
import type { NativeYtSong } from "@/native/waveYtMusic";
import { useYtMusicEnabled, ytMusicEnabled } from "@/settings/ytMusic";

import { useSimilarArtists } from "./artistPage";
import { fetchArtist, saveYtArtistAnswer } from "./artistSection";
import { keptYtArtist } from "./knownYtArtists";
import { askWikidata, askWikipedia, WikidataRequestError } from "./wikidata";
import { YtMusicError } from "./YtMusic";

type Saved = YtArtistSaved<NativeYtSong>;

/** The app log's tag for the lookups; the allowance and native code log their side. */
const TAG = "WaveArtistPage";

/** The lookups that got no answer, kept on this phone so a restart doesn't try them again early. */
const failures = persistedSetting<ArtistPageLookupFailures>({
  key: "ytmusic.artistPageLookupFailures",
  read: parseArtistPageLookupFailures,
  write: storedArtistPageLookupFailures,
  persistDelayMs: 1000,
});

/**
 * Logs a lookup's [line] and, in [kept], remembers its failure, or forgets it once it got an
 * answer ([end]: found or no match).
 */
const ended = (
  kept: typeof failures,
  name: string,
  end: ArtistPageLookupEnd,
  line: string,
): void => {
  const answered = end === "found" || end === "unmatched";
  appLog(answered ? "info" : "warn", TAG, line);
  kept.set(withArtistPageLookupEnded(kept.get(), name, answered ? null : end, Date.now()));
};

/** Logs how [name]'s lookup ended and remembers, or forgets, its failure. */
const lookupEnded = (name: string, end: ArtistPageLookupEnd): void =>
  ended(failures, name, end, artistPageLookupLine(name, end));

/** The awards lookups that got no answer, kept apart from the page's: each has its own day. */
const awardFailures = persistedSetting<ArtistPageLookupFailures>({
  key: "ytmusic.artistAwardsLookupFailures",
  read: parseArtistPageLookupFailures,
  write: storedArtistPageLookupFailures,
  persistDelayMs: 1000,
});

/** Where an awards lookup runs: the Library artist's page or a YouTube Music artist's. */
type AwardsPage = "library" | "ytMusic";

/** Logs how [name]'s awards lookup on [page] ended and remembers, or forgets, its failure. */
const awardsLookupEnded = (name: string, end: ArtistAwardsLookupEnd, page: AwardsPage): void =>
  ended(awardFailures, name, end.outcome, artistAwardsLookupLine(name, end, page));

/** When [name]'s last awards lookup got no answer, if one did. */
const awardsFailedAt = (name: string): number | undefined =>
  artistPageLookupFailedAt(awardFailures.get(), name);

/** Whether a request can go out now: in sight, settled, YT Music on and online, not stopped. */
const sendable = (signal: AbortSignal, sight: { readonly visible: () => boolean }) => () =>
  !signal.aborted && sight.visible() && isScreenSettled() && ytMusicEnabled() && online();

/**
 * The artist's awards, looked up for the page saved under [key] once per artist per opening, when
 * [due] says so given when the last one got no answer (Core's `artistAwardsLookupDue`,
 * `ytArtistAwardsLookupDue`): their Wikidata item by the page's browse id and the artist's own
 * channel id, else by [name] and the page's own name, then their English Wikipedia awards list by
 * its title, else Wikidata's awards (`lookUpArtistAwards`). Each request checks sight, settlement, YT
 * Music's switch and Android's connectivity as it runs; leaving the page stops it with nothing
 * saved. The answer, "no match" included, joins what's saved for the artist by then
 * (`withArtistAwards`), is saved and given to [onAnswer], and is logged with [page]'s line.
 */
const useAwardsLookup = (
  key: string,
  name: string,
  page: AwardsPage,
  saved: Saved | null | undefined,
  due: (failedAt: number | undefined) => boolean,
  onAnswer: (saved: Saved) => void,
): void => {
  const sight = useScreenSight();
  const leaving = useRef<AbortController | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    leaving.current = controller;
    return () => controller.abort();
  }, [key]);
  const asked = useRef<string | null>(null);
  useEffect(() => {
    const signal = leaving.current?.signal;
    if (saved?.outcome !== "found" || signal === undefined || asked.current === key) return;
    if (!due(awardsFailedAt(name))) return;
    asked.current = key;
    const { browseId } = saved;
    const { channelId } = saved.page;
    const ask = askWikidata(sendable(signal, sight), signal);
    const askList = askWikipedia(sendable(signal, sight), signal);
    // The page's own name too: the Library's tags may write it with other capitals than Wikidata.
    const pageName = saved.page.name;
    void lookUpArtistAwards({ browseId, channelId, name, pageName }, ask, askList, Date.now).then(
      (awards) => {
        if (signal.aborted) return;
        awardsLookupEnded(
          name,
          awards.outcome === "found"
            ? { outcome: "found", count: awards.wins.length }
            : { outcome: "unmatched" },
          page,
        );
        // Onto what's saved by now, so a page read again meanwhile isn't undone.
        const withAwards = withArtistAwards(
          keptYtArtist<NativeYtSong>(key) ?? saved,
          browseId,
          awards,
        );
        if (withAwards === null) return;
        onAnswer(withAwards);
        void appRuntime.runPromise(saveYtArtistAnswer(key, withAwards).pipe(Effect.ignore));
      },
      (error: unknown) => {
        if (signal.aborted) return;
        const reason = error instanceof WikidataRequestError ? error.reason : "failed";
        // Nothing was sent: it's tried again once it can be.
        if (reason === "offline") asked.current = null;
        awardsLookupEnded(name, { outcome: reason }, page);
      },
    );
  }, [key, name, page, saved, due, onAnswer, sight]);
};

/** The newer of two answers saved for an artist. */
const newer = (a: Saved | null | undefined, b: Saved | null | undefined) =>
  a == null ? b : b == null ? a : a.checkedAt >= b.checkedAt ? a : b;

export interface ArtistKeptPageShown {
  /** Fans might also like: the kept page's similar artists, each with the page a tap opens. */
  readonly similar: readonly SimilarArtistLink<ArtistRow>[];
  /** About: the kept page's description and counts, or null without one. */
  readonly about: YtArtistAbout | null;
  /** About's Awards: the awards kept with the page (`artistAwards` lists them), if any. */
  readonly awards: WikidataAwardsKept | undefined;
}

/**
 * What the Library artist [name]'s page shows of their YouTube Music page,
 * and the lookup that keeps it. [section] is the page's YT Music section
 * (`useYtArtistSection`), which reads what's saved for the artist and whose
 * own answers count here too. Nothing is asked until the page's content is
 * read ([contentReady]) and the screen has settled, and then only when Core
 * says a lookup is due (`artistPageLookupDue`), once per opening: the Artists
 * search takes its turn in the shared allowance (as "an artist page"), each
 * request checks sight, settlement, YT Music's switch and Android's
 * connectivity as it runs, and leaving the page stops it with nothing saved.
 * The lookup waits while the page is out of sight, unsettled or offline, and
 * one that couldn't be sent (offline, YT Music off) is tried again once it
 * can be. While the section itself asks, its answer is the lookup; one that
 * fails leaves the lookup to run. Only the artist's
 * name, their browse id and, for a page kept with every song of theirs, their
 * songs playlist's id are sent.
 *
 * Once a page is kept and its own lookup isn't due, the artist's awards are looked up on Wikidata
 * when Core says so (`artistAwardsLookupDue`), under the same conditions and once per opening:
 * by the page's YouTube channel ids, else by the name, then on Wikipedia
 * (`lookUpArtistAwards`). The
 * answer, "no match" included, is saved with the page (`withArtistAwards`) and logged with the
 * page's lookup line.
 */
export const useArtistKeptPage = (
  name: string,
  contentReady: boolean,
  section: {
    readonly saved: Saved | null | undefined;
    readonly asking: () => boolean;
    readonly loading: boolean;
  },
): ArtistKeptPageShown => {
  const key = identityKey(name);
  const enabled = useYtMusicEnabled();
  const settled = useSettledOnce(key);
  // Live, unlike [settled]: a lookup due while the page is covered waits for it to come back.
  const settledNow = useScreenSettled();
  const isOnline = useSyncExternalStore(subscribeConnectivity, online);
  const sight = useScreenSight();
  // The lookup's own answer this opening, beside what the section restored or was answered.
  const [answer, setAnswer] = useState<{ readonly key: string; readonly saved: Saved } | null>(
    null,
  );
  const { saved: restored, asking, loading } = section;
  const saved =
    restored === undefined ? undefined : newer(answer?.key === key ? answer.saved : null, restored);

  // One lookup per artist per opening, marked once it's sent; leaving the page, or another artist on it, stops it.
  const asked = useRef<string | null>(null);
  const leaving = useRef<AbortController | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    leaving.current = controller;
    return () => controller.abort();
  }, [key]);

  useEffect(() => {
    const signal = leaving.current?.signal;
    if (saved === undefined || signal === undefined || asked.current === key) return;
    const due = artistPageLookupDue({
      name,
      enabled,
      online: isOnline,
      settled: settledNow,
      contentReady,
      saved,
      failedAt: artistPageLookupFailedAt(failures.get(), name),
      now: Date.now(),
    });
    // The section's own request reads the same page and saves it; once it ends
    // (`loading`), its answer is in [saved] or the lookup runs.
    if (!due || asking()) return;
    asked.current = key;
    const canSend = sendable(signal, sight);
    const lookup = artistOpeningRequest(
      canSend,
      fetchArtist(name, key, saved, {
        ...artistPageLookupReads(saved),
        canSend,
        asker: "artistPage",
      }),
    ).pipe(Effect.mapError((error) => new YtMusicError({ reason: error.reason })));
    void appRuntime.runPromise(Effect.result(lookup), { signal }).then(
      (result) => {
        if (signal.aborted) return;
        if (Result.isFailure(result)) {
          const { reason } = result.failure;
          // Nothing was sent: it's tried again once it can be.
          if (reason === "offline" || reason === "disabled") asked.current = null;
          return lookupEnded(name, reason);
        }
        lookupEnded(name, result.success.outcome);
        setAnswer({ key, saved: result.success });
      },
      // Interrupted: the page is gone, and nothing was saved.
      () => {},
    );
  }, [key, name, enabled, isOnline, settledNow, contentReady, saved, asking, loading, sight]);

  // The awards, once per artist per opening, after the page's own lookup.
  const awardsDue = useCallback(
    (failedAt: number | undefined) =>
      saved !== undefined &&
      // The section's own ask reads the page first; once it ends (`loading`), this runs.
      !loading &&
      !asking() &&
      artistAwardsLookupDue({
        name,
        enabled,
        online: isOnline,
        settled: settledNow,
        contentReady,
        saved,
        failedAt,
        now: Date.now(),
      }),
    [name, enabled, isOnline, settledNow, contentReady, saved, asking, loading],
  );
  const awardsAnswer = useCallback(
    (withAwards: Saved) => setAnswer({ key, saved: withAwards }),
    [key],
  );
  useAwardsLookup(key, name, "library", saved, awardsDue, awardsAnswer);

  const kept = useMemo(() => artistPageKept(saved ?? null, enabled), [saved, enabled]);
  const similar = useSimilarArtists(kept.similar, settled);
  return useMemo(
    () => ({ similar, about: kept.about, awards: kept.awards }),
    [similar, kept.about, kept.awards],
  );
};

/**
 * The YouTube Music artist page's Awards (docs/spec.md › YT Music artist page): the page saved
 * under [key] ([read], undefined while it's read or asked for) of the artist [name]. As on the
 * Library's page, they're looked up once per opening when Core says so
 * (`ytArtistAwardsLookupDue`: the page read, the screen settled, online, YT Music on, and the
 * awards' own schedule), with the same checks before each request, and saved with the page
 * (`yt_artists`). Gives the awards kept with the page, this opening's answer once it comes
 * (`artistPageKept`); none with YT Music off.
 */
export const useYtArtistAwards = (
  key: string,
  name: string,
  read: Saved | null | undefined,
): WikidataAwardsKept | undefined => {
  const enabled = useYtMusicEnabled();
  const settledNow = useScreenSettled();
  const isOnline = useSyncExternalStore(subscribeConnectivity, online);
  const [answer, setAnswer] = useState<{ readonly key: string; readonly saved: Saved } | null>(
    null,
  );
  const due = useCallback(
    (failedAt: number | undefined) =>
      ytArtistAwardsLookupDue({
        enabled,
        online: isOnline,
        settled: settledNow,
        contentReady: read !== undefined,
        saved: read ?? null,
        failedAt,
        now: Date.now(),
      }),
    [enabled, isOnline, settledNow, read],
  );
  const onAnswer = useCallback((saved: Saved) => setAnswer({ key, saved }), [key]);
  useAwardsLookup(key, name, "ytMusic", read, due, onAnswer);
  // The answer joined what was saved then; a page read again since keeps it (`ytArtistAnswerKept`).
  const saved = newer(answer?.key === key ? answer.saved : null, read) ?? null;
  const kept = useMemo(() => artistPageKept(saved, enabled), [saved, enabled]);
  return kept.awards;
};
