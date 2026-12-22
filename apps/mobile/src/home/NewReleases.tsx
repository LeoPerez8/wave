import { YtMusicError } from "@/ytmusic/YtMusic";
import { useLocalisation } from "@/localisation/localisation";
import { openAlbumActions } from "@/playback/ActionsMenu";
import IconPlayerPlay from "@tabler/icons-react-native/IconPlayerPlay";
import { useState } from "react";
import { View } from "react-native";
import {
  homeCardsShown,
  ICON,
  RADIUS,
  releaseCaptionLine,
  releaseDateLine,
  type HomeCardShape,
  type KeptYtAlbumSongCounts,
  type FollowAlbumRead,
  type FollowRelease,
  type FollowReleaseOpening,
  type FollowedArtist,
} from "@wave/core";
import { openFollowRelease } from "@wave/client/follows/followReleaseOpen";
import * as Effect from "effect/Effect";
import * as Result from "effect/Result";
import { Artwork } from "@/catalog/Artwork";
import { CoverRow, COVER_ROW_TILE } from "@/catalog/CoverRow";
import { CardTile, CardTitle, CardDetail } from "@/catalog/cards/CardParts";
import { CELL } from "@/catalog/grid";
import { IconButton } from "@/components/IconButton";
import { TitledSection } from "@/catalog/TitledSection";
import { openAlbum } from "@/library/routes";
import { appRuntime } from "@/library/runtime";
import { LibraryStore } from "@/library/LibraryStore";

import { openPageFor } from "@/library/pageOpening";
import { askYtMusic } from "@/ytmusic/askYtMusic";
import { withSearchTurn } from "@/ytmusic/searchAllowance";
import { ytMusicEnabled } from "@/settings/ytMusic";
import { followedArtistsEnabled } from "@/settings/followedArtists";
import { showMessage } from "@/overlay/alert";
import { openOverlay } from "@/overlay/overlay";
import { MenuChoices, type MenuChoice } from "@/overlay/MenuChoices";
import { openYtAlbumActions } from "@/ytmusic/YtAlbumActions";
import { hideRelease } from "./followReleases";
import { playNewReleases } from "./playNewReleases";
import { withReleaseLibraryAlbum } from "./releaseLibraryAlbum";
import { useHomeFollow } from "./useHomeFollow";
import { useLocalDay } from "./useLocalDay";
import { followReleaseItem } from "@/playback/mixedItems";
import { type HomeSelection, useHomeTiles } from "@/selection/useHomeSelection";
import { TileCheck } from "@/catalog/CheckCell";
import { useAlbumSongCounts } from "@/library/hooks";
import {
  AlbumSongCard,
  homeSongItem,
  homeSongKey,
  ytAlbumShape,
  type AlbumSongCounts,
  type HomeSong,
} from "./AlbumSongCard";
import { useYtAlbumSongCounts } from "./ytAlbumSongCounts";

/** A YT Music single Wave reads the song count of: one the Library doesn't hold, with a page. */
const ytSingle = (release: FollowRelease): string | undefined =>
  !release.libraryAlbumId && release.type === "single" && release.browseId
    ? release.browseId
    : undefined;

/**
 * What [release] is to Core's `homeCardsShown`: a release the Library holds
 * is its Library album, with the song count [counts] read for it; a YT Music
 * single, with the count its page gave ([yt], #1638). Longer YT Music
 * releases stay as they are, so their pages aren't read.
 */
const releaseShape = (
  release: FollowRelease,
  counts: AlbumSongCounts,
  yt: KeptYtAlbumSongCounts,
): HomeCardShape<HomeSong> => {
  const single = ytSingle(release);
  if (single !== undefined) return ytAlbumShape(single, yt);
  if (!release.libraryAlbumId) return { kind: "other" };
  const read = counts.get(release.libraryAlbumId);
  return { kind: "album", songCount: read?.songCount, song: read?.song };
};

const guardedRequest = <A,>(read: Effect.Effect<A, YtMusicError>) =>
  Effect.gen(function* () {
    if (!followedArtistsEnabled() || !ytMusicEnabled())
      return yield* Effect.fail(new YtMusicError({ reason: "disabled" }));
    return yield* read;
  });
/**
 * Where a release the Library lacks opens (`openFollowRelease`): a matched one on its album, also
 * with no answer; one whose album reads with no songs loses its match and comes back as not found.
 */
const resolve = (release: FollowRelease, artist: string): Promise<FollowReleaseOpening> => {
  const read = async <A,>(ask: Parameters<typeof askYtMusic<A, YtMusicError>>[0]) => {
    const result = await askYtMusic(ask);
    return Result.isSuccess(result) ? result.success : null;
  };
  return appRuntime.runPromise(
    Effect.flatMap(LibraryStore, (store) =>
      openFollowRelease(store, release, artist, {
        ytMusic: () => followedArtistsEnabled() && ytMusicEnabled(),
        keep: followedArtistsEnabled,
        searchAlbums: (query) =>
          read((yt) =>
            withSearchTurn("search", release.title, guardedRequest(yt.searchAlbums(query))),
          ),
        album: async (browseId): Promise<FollowAlbumRead> => {
          const result = await askYtMusic((yt) =>
            withSearchTurn("search", release.title, guardedRequest(yt.album(browseId))),
          );
          // Any failure is no answer: the page opens and says why, and the match stays. An album
          // that reads with no songs is gone. The album screen shares this read (`readYtAlbum`).
          return Result.isSuccess(result)
            ? { videoIds: result.success.tracks.map((t) => t.videoId), album: result.success }
            : "noAnswer";
        },
      }),
    ),
  );
};

function ReleaseTile({
  release,
  follow,
  now,
  refresh,
  selection,
}: {
  release: FollowRelease;
  follow: FollowedArtist;
  /** The day its date is told from: "Today" lasts until midnight. */
  now: number;
  refresh: () => void;
  selection: HomeSelection;
}) {
  const { strings } = useLocalisation();
  const copy = strings.newReleases;
  // The release an action runs for: a recycled cell drawing another release isn't busy (#1556).
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const run = (action: () => Promise<void>) => {
    if (busyKey === release.key) return;
    const key = release.key;
    setBusyKey(key);
    void action()
      .catch(() => showMessage(release.title, copy.noAnswer))
      .finally(() => setBusyKey((busy) => (busy === key ? null : busy)));
  };
  const head = { title: release.title, line: follow.name, artworkUrl: release.artworkUrl };
  const hide = () => {
    void hideRelease(release.key)
      .then(refresh)
      .catch(() => showMessage(release.title, copy.hideFailed));
  };
  const entries: MenuChoice[] = [
    {
      action: "goToArtist",
      label: copy.goToArtist,
      onPress: () => void openPageFor({ kind: "artist", name: follow.name, browseId: null }),
    },
    { action: "removeFromLibrary", label: copy.hide, onPress: hide },
  ];
  const item = followReleaseItem(release, follow.name);
  const select = () => selection.start(item);
  const open = () =>
    run(async () => {
      if (release.libraryAlbumId) {
        openAlbum(release.libraryAlbumId, null, { integrated: ytMusicEnabled() });
        return;
      }
      // The Library may have it by now: its page opens before anything is asked online.
      const tap = { kind: "album", title: release.title, artists: [follow.name] } as const;
      if (await openPageFor({ ...tap, browseId: null })) return;
      const opening = await resolve(release, follow.name);
      if (opening.kind === "open")
        await openPageFor({ ...tap, browseId: opening.browseId }, { album: head });
      else if (opening.kind === "ytMusicOff") await showMessage(release.title, copy.ytMusicOff);
      else if (opening.kind === "noAnswer") await showMessage(release.title, copy.noAnswer);
      else {
        // Not on YT Music (any more): the card hides until a check finds it again.
        refresh();
        await showMessage(release.title, copy.unavailable);
      }
    });
  const menu = () =>
    run(() =>
      withReleaseLibraryAlbum(release, follow.name, (owned) => {
        if (owned !== null) {
          openAlbumActions(owned, {
            extraEntries: entries,
            onSelect: selection.enabled ? select : undefined,
          });
          return;
        }
        if (release.browseId !== null && followedArtistsEnabled() && ytMusicEnabled())
          openYtAlbumActions(
            { ...head, browseId: release.browseId },
            { releaseEntries: entries, onSelect: selection.enabled ? select : undefined },
          );
        else
          openOverlay({
            label: release.title,
            render: (close) => (
              <MenuChoices
                cards={[]}
                entries={[
                  ...entries,
                  ...(selection.enabled
                    ? [
                        {
                          action: "select" as const,
                          label: strings.itemActions.labels.select,
                          onPress: select,
                        },
                      ]
                    : []),
                ].map((e) => ({
                  ...e,
                  onPress: () => {
                    close();
                    e.onPress();
                  },
                }))}
              />
            ),
          });
      }),
    );
  const tag =
    release.type === "ep" ? copy.ep : release.type === "single" ? copy.single : copy.album;
  const date = releaseDateLine(release.releaseDate, now, strings);
  return (
    <CardTile
      width={COVER_ROW_TILE}
      label={`${release.title}, ${tag}, ${follow.name}, ${date}`}
      checked={selection.selecting ? selection.isChecked(item) : undefined}
      onPress={() => (selection.selecting ? selection.toggle(item) : open())}
      onLongPress={selection.selecting ? undefined : menu}
    >
      <View>
        <Artwork uri={release.artworkUrl ?? undefined} size={COVER_ROW_TILE} radius={RADIUS.tile} />
        {selection.selecting && <TileCheck checked={selection.isChecked(item)} />}
      </View>
      <View style={{ paddingTop: CELL * 1.5 }}>
        <CardTitle>{release.title}</CardTitle>
        <CardDetail size="footnote">{follow.name}</CardDetail>
        <CardDetail size="footnote">{releaseCaptionLine(release, now, strings)}</CardDetail>
      </View>
    </CardTile>
  );
}
/**
 * The header's Play: every release shown, newest first, replacing the queue (`playNewReleases`);
 * busy until the first one plays.
 */
function PlayReleases({ title, cards }: { title: string; cards: readonly FollowRelease[] }) {
  const { strings } = useLocalisation();
  const [busy, setBusy] = useState(false);
  const play = () => {
    if (busy) return;
    setBusy(true);
    let shown = false;
    const done = () => {
      if (shown) return;
      shown = true;
      setBusy(false);
    };
    // The button frees once this play's first release plays; the rest keep joining the queue.
    void playNewReleases(cards, done)
      .then((played) => {
        if (!played) void showMessage(title, strings.newReleases.noAnswer);
      })
      .catch(() => showMessage(title, strings.newReleases.noAnswer))
      .finally(done);
  };
  return (
    <IconButton
      icon={IconPlayerPlay}
      label={strings.newReleases.playSection(title)}
      size={CELL * 2}
      iconSize={ICON.small.size}
      hitSlop={CELL * 2}
      busy={busy}
      onPress={play}
    />
  );
}

export function NewReleases({ title, selection }: { title: string; selection: HomeSelection }) {
  const { releaseCards: cards, follows, refresh } = useHomeFollow();
  const now = new Date(useLocalDay()).getTime();
  // A release the Library holds may be a one-song album, shown as its song (#1637).
  const counts = useAlbumSongCounts(
    cards.flatMap((release) => (release.libraryAlbumId ? [release.libraryAlbumId] : [])),
  );
  const yt = useYtAlbumSongCounts(cards.flatMap((release) => ytSingle(release) ?? []));
  const shown = homeCardsShown(cards, (release) => releaseShape(release, counts, yt), homeSongKey);
  // The row reports every release, mounted or not: its cells hold only those on screen.
  useHomeTiles(
    selection,
    shown.map((entry) =>
      entry.kind === "song"
        ? homeSongItem(entry.song)
        : followReleaseItem(entry.card, follows.find((f) => f.key === entry.card.artistKey)!.name),
    ),
  );
  if (cards.length === 0) return null;
  return (
    <TitledSection
      title={title}
      control={<PlayReleases title={title} cards={cards} />}
      selecting={selection.selecting}
    >
      <CoverRow recycled>
        {shown.map((entry) =>
          entry.kind === "song" ? (
            <AlbumSongCard key={entry.card.key} song={entry.song} selection={selection} />
          ) : (
            <ReleaseTile
              key={entry.card.key}
              release={entry.card}
              follow={follows.find((f) => f.key === entry.card.artistKey)!}
              now={now}
              refresh={refresh}
              selection={selection}
            />
          ),
        )}
      </CoverRow>
    </TitledSection>
  );
}
