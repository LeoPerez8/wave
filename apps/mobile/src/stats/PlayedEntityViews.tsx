import {
  knownPortrait,
  portraitGeneration,
  portraitWriter,
  restorePortraits,
} from "@/library/portraitCache";
import { useScreenSight } from "@/lib/screenSight";
import { isScreenSettled, onScreenSettled } from "@/lib/timing";
import { online } from "@/native/waveNative";
import { loadPlayedArtistImage, openPlayedRelease } from "./playedEntityOpening";
import { searchYtAlbums } from "./searchYtAlbums";
import { artistPhotoName, knownPages } from "@wave/core";
import { withSearchTurn } from "@/ytmusic/searchAllowance";
import * as Semaphore from "effect/Semaphore";
import * as Effect from "effect/Effect";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { View } from "react-native";

import { artworkUri } from "@wave/client/artworkUri";
import { AlbumCard } from "@/catalog/cards/AlbumCard";
import { ArtistCard } from "@/catalog/cards/ArtistCard";
import { NameRow } from "@/catalog/NameRow";
import type { PlayedAlbum, PlayedArtist, OnlineAlbum } from "@wave/client/db/playedEntities";
import { openAlbum, openArtist, prefetchAlbum } from "@/library/routes";
import { appRuntime } from "@/library/runtime";
import { currentLocalisation } from "@/localisation/localisation";
import { showMessage } from "@/overlay/alert";
import { openAlbumActions, openArtistActions } from "@/playback/ActionsMenu";
import { ArtworkRow } from "@/search/ArtworkRow";
import { useYtMusicEnabled, ytMusicEnabled } from "@/settings/ytMusic";
import { openPageFor } from "@/library/pageOpening";
import { YtMusic } from "@/ytmusic/YtMusic";

const openOnlineAlbum = async (album: OnlineAlbum): Promise<void> => {
  // The Library may have it by now: its page opens before anything is asked online.
  const tap = { kind: "album", title: album.title, artists: album.artists } as const;
  if (await openPageFor({ ...tap, browseId: null })) return;
  if (!ytMusicEnabled()) return;
  try {
    const result = await openPlayedRelease(
      album,
      ytMusicEnabled,
      searchYtAlbums,
      (id) =>
        void openPageFor(
          { ...tap, browseId: id },
          {
            album: { title: album.title, line: album.albumArtist, artworkUrl: album.artworkUrl },
          },
        ),
    );
    const { strings } = currentLocalisation();
    if (result === "missing")
      await showMessage(strings.stats.albumNotFound, strings.stats.albumNotFoundMessage);
  } catch {
    const { strings } = currentLocalisation();
    if (ytMusicEnabled())
      await showMessage(strings.stats.albumFailed, strings.stats.albumFailedMessage);
  }
};

/** Artist photos looked up this session, by artist: a screen or two of Stats' rankings (Performance rules, 12). */
const artistImages = knownPages<Promise<string | null>>(64);

// One shared limit for mounted grids and shelves. Typed searches never wait for a photo permit.
const photos = Semaphore.makeUnsafe(2);

/** Artist photos are requested only while online entries are visible and YT Music is enabled. */
export const usePlayedArtist = (artist: PlayedArtist, active = true) => {
  const enabled = useYtMusicEnabled();
  const isOnlineArtist = "online" in artist;
  const key = isOnlineArtist ? artistPhotoName(artist.name) || artist.name : "";
  const epoch = useSyncExternalStore(portraitGeneration.subscribe, portraitGeneration.get);
  const lastEpoch = useRef(epoch);
  const lookupKey = epoch + ":" + key;
  const cached = isOnlineArtist && enabled ? knownPortrait(key) : undefined;
  const sight = useScreenSight();
  const [answer, setPhoto] = useState<{ epoch: number; name: string; url: string | null } | null>(
    null,
  );
  const photo = answer?.epoch === epoch ? answer : null;
  const [failed, setFailed] = useState<string | null>(null);
  // Sight and settlement are followed here, not drawn: a visit elsewhere or a
  // screen settling changes nothing an artist shows (#1439). Only an online
  // artist waits on them, for its photo.
  useEffect(() => {
    // Consume Clear even while hidden so a later activation can load immediately.
    const cleared = lastEpoch.current !== epoch;
    lastEpoch.current = epoch;
    if (
      !isOnlineArtist ||
      !enabled ||
      !active ||
      cached !== undefined ||
      photo?.name === artist.name
    )
      return;
    let current = true;
    let asked = false;
    let restored = false;
    const ready = () =>
      current && sight.visible() && isScreenSettled() && online() && ytMusicEnabled();
    const load = () => {
      if (!ready()) {
        if (current && !online()) setFailed(artist.name);
        asked = false;
        return Promise.resolve();
      }

      let pending = artistImages.get(lookupKey);
      if (pending === undefined) {
        const remember = portraitWriter(key);
        pending = loadPlayedArtistImage(
          artist.name,
          { enabled: ytMusicEnabled, settled: isScreenSettled, visible: sight.visible, online },
          (name) =>
            appRuntime.runPromise(
              Effect.flatMap(YtMusic, (yt) =>
                withSearchTurn(
                  "artistPhoto",
                  name,
                  Effect.suspend(() => (ready() ? yt.searchArtists(name) : Effect.interrupt)),
                ),
              ),
            ),
        );
        artistImages.set(lookupKey, pending);
        void pending.then(
          (url) => {
            if (url && ytMusicEnabled()) remember(url);
            if (url) artistImages.forget(lookupKey);
          },
          () => artistImages.forget(lookupKey),
        );
      }
      return (
        pending
          .then((url) => {
            if (!current || epoch !== portraitGeneration.get()) return;
            setPhoto((shown) =>
              shown?.epoch === epoch && shown.name === artist.name && shown.url === url
                ? shown
                : { epoch, name: artist.name, url },
            );
          })
          // A failed lookup is asked again on the next return to the screen.
          .catch(() => {
            if (current) setFailed(artist.name);
            asked = false;
          })
      );
    };
    const ask = () => {
      if (asked || !current || !restored) return;
      const saved = knownPortrait(key);
      if (saved !== undefined) {
        asked = true;
        setPhoto({ epoch, name: artist.name, url: saved });
        return;
      }
      if (!online()) {
        setFailed(artist.name);
        return;
      }
      if (!ready()) return;
      setFailed(null);
      asked = true;
      if (artistImages.get(lookupKey) !== undefined) {
        void load();
        return;
      }
      void Effect.runPromise(Semaphore.withPermit(photos, Effect.promise(load)));
    };
    const stopSight = sight.subscribe(ask);
    const stopSettled = onScreenSettled(ask);
    void restorePortraits().then(() => {
      restored = true;
      if (!cleared) ask();
    });
    return () => {
      current = false;
      stopSight();
      stopSettled();
    };
  }, [
    active,
    artist.name,
    cached,
    enabled,
    epoch,
    isOnlineArtist,
    key,
    lookupKey,
    photo?.name,
    sight,
  ]);
  return {
    unavailable: isOnlineArtist && !enabled,
    awaitingPhoto:
      isOnlineArtist &&
      enabled &&
      active &&
      cached === undefined &&
      photo?.name !== artist.name &&
      failed !== artist.name,
    image: isOnlineArtist
      ? {
          ...artist,
          placeholder: !enabled,
          imageUrl: enabled ? (cached ?? (photo?.name === artist.name ? photo.url : null)) : null,
        }
      : artist,
    open: () => {
      if ("online" in artist) {
        void openPageFor({ kind: "artist", name: artist.name, browseId: null });
      } else openArtist(artist.id, artist);
    },
    menu: isOnlineArtist ? undefined : () => openArtistActions(artist),
  };
};

const usePlayedAlbum = (album: PlayedAlbum) => {
  const enabled = useYtMusicEnabled();
  const isOnlineAlbum = "online" in album;
  return {
    unavailable: isOnlineAlbum && !enabled,
    artworkUri: isOnlineAlbum
      ? enabled
        ? (album.artworkUrl ?? undefined)
        : undefined
      : artworkUri(album, "medium"),
    open: () => {
      if ("online" in album) void openOnlineAlbum(album);
      else openAlbum(album.id, album);
    },
    menu: isOnlineAlbum ? undefined : () => openAlbumActions(album),
    /** Builds its screen while the finger rests on it (#1603): a Library album only. */
    intent: "online" in album ? undefined : () => prefetchAlbum(album.id, album),
  };
};

/**
 * A ranking row's selection, as its ranking gives it: while [selecting], a tap
 * runs [onPress] (toggling the row) and [checked] draws the check cell; a row
 * that can't be checked leaves [checked] undefined and is dimmed. Outside
 * selection, [onLongPress] replaces the row's own menu (one that offers Select).
 */
export interface PlayedRowSelection {
  readonly selecting: boolean;
  readonly checked?: boolean | undefined;
  readonly onPress?: (() => void) | undefined;
  readonly onLongPress?: (() => void) | undefined;
}

export function PlayedAlbumRow({
  album,
  detail,
  index,
  selection,
}: {
  album: PlayedAlbum;
  detail: string;
  index?: number;
  selection?: PlayedRowSelection | undefined;
}) {
  const row = usePlayedAlbum(album);
  const selecting = selection?.selecting ?? false;
  return (
    <ArtworkRow
      albumArtist={album.albumArtist}
      title={album.title}
      detail={`${album.albumArtist} · ${detail}`}
      artworkUri={row.artworkUri}
      rank={index === undefined ? undefined : { number: index + 1, top: index === 0 }}
      unavailable={row.unavailable || (selecting && selection?.checked === undefined)}
      checked={selecting ? selection?.checked : undefined}
      onPress={selecting ? (selection?.onPress ?? (() => undefined)) : row.open}
      onLongPress={selecting ? undefined : (selection?.onLongPress ?? row.menu)}
    />
  );
}

export function PlayedArtistRow({
  artist,
  detail,
  spokenDetail,
  index,
  selection,
}: {
  artist: PlayedArtist;
  detail: string;
  spokenDetail?: string | undefined;
  index?: number;
  selection?: PlayedRowSelection | undefined;
}) {
  const row = usePlayedArtist(artist);
  const selecting = selection?.selecting ?? false;
  return (
    <NameRow
      name={artist.name}
      artist={row.image}
      detail={detail}
      spokenDetail={spokenDetail}
      rank={index === undefined ? undefined : { number: index + 1, top: index === 0 }}
      unavailable={row.unavailable || (selecting && selection?.checked === undefined)}
      checked={selecting ? selection?.checked : undefined}
      onPress={selecting ? (selection?.onPress ?? (() => undefined)) : row.open}
      onLongPress={selecting ? undefined : (selection?.onLongPress ?? row.menu)}
    />
  );
}

export function PlayedAlbumCard({
  shortcut,
  album,
  detail,
  size,
  captionTop,
  selecting = false,
  checked,
  onPress,
  onLongPress,
}: {
  album: PlayedAlbum;
  detail?: string | undefined;
  shortcut?: boolean;
  size: number;
  /** Space between the cover and the caption: the card's own unless given. */
  captionTop?: number | undefined;
  selecting?: boolean;
  checked?: boolean | undefined;
  onPress?: (() => void) | undefined;
  onLongPress?: (() => void) | undefined;
}) {
  const row = usePlayedAlbum(album);
  return (
    <View
      style={{ opacity: row.unavailable ? 0.4 : 1 }}
      pointerEvents={row.unavailable ? "none" : "auto"}
      accessibilityState={{ disabled: row.unavailable }}
    >
      <AlbumCard
        shortcut={shortcut}
        title={album.title}
        artist={[album.albumArtist, detail].filter(Boolean).join(" · ")}
        artworkUri={row.artworkUri}
        size={size}
        captionTop={captionTop}
        onPress={selecting ? (onPress ?? (() => undefined)) : (onPress ?? row.open)}
        onLongPress={selecting ? undefined : (onLongPress ?? row.menu)}
        onIntent={selecting || onPress !== undefined ? undefined : row.intent}
        checked={checked}
      />
    </View>
  );
}

export function PlayedArtistCard({
  shortcut,
  artist,
  size,
  selecting = false,
  checked,
  onPress,
  onLongPress,
}: {
  artist: PlayedArtist;
  shortcut?: boolean;
  size: number;
  selecting?: boolean;
  checked?: boolean | undefined;
  onPress?: (() => void) | undefined;
  onLongPress?: (() => void) | undefined;
}) {
  const row = usePlayedArtist(artist);
  return (
    <View
      style={{ opacity: row.unavailable ? 0.4 : 1 }}
      pointerEvents={row.unavailable ? "none" : "auto"}
      accessibilityState={{ disabled: row.unavailable }}
    >
      <ArtistCard
        shortcut={shortcut}
        name={artist.name}
        artist={row.image}
        opens={selecting || onPress !== undefined || "online" in artist ? undefined : artist.id}
        size={size}
        onPress={selecting ? (onPress ?? (() => undefined)) : (onPress ?? row.open)}
        onLongPress={selecting ? undefined : (onLongPress ?? row.menu)}
        checked={checked}
      />
    </View>
  );
}
