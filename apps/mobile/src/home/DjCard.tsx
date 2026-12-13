/**
 * Discover's DJ card (docs/spec.md, DJ): a wide panel that opens DJ, where
 * the owner picks the artists a Magic Queue starts from. Hidden with YT
 * Music off, as DJ's queue needs it.
 */
import {
  djCardArtists,
  djCardSelection,
  fullRadius,
  ICON,
  RADIUS,
  type DjArtistTile,
} from "@wave/core";
import IconPlus from "@tabler/icons-react-native/IconPlus";
import IconPlayerPlay from "@tabler/icons-react-native/IconPlayerPlay";
import { useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, View } from "react-native";

import { ArtistImage } from "@/catalog/ArtistImage";
import { CELL } from "@/catalog/grid";
import { Text } from "@/components/Text";
import { TextButton } from "@/components/TextButton";
import { RecommendationsFailed } from "@/components/RecommendationsFailed";
import { djDone, type DjDone, type DjDoneRunner } from "@/dj/djDone";
import { djRemembered } from "@/dj/djRemembered";
import { djJam, JAM_YOU } from "@/dj/djJam";
import { useJamPeople, type JamPerson } from "@/dj/DjJamGrid";
import { AccountPhoto } from "@/settings/AccountPhoto";
import { openDj } from "@/dj/routes";
import { startDj } from "@/dj/startDj";
import { appRuntime } from "@/library/runtime";
import { useLocalisation } from "@/localisation/localisation";
import { Press } from "@/motion/Press";
import { usePlayedArtist } from "@/stats/PlayedEntityViews";
import { useThemeColor } from "@/theme/useThemeColor";
import type { ArtistRow } from "@wave/client";

import type { MixIndexes } from "./mixKnown";
import { homeRecommendationSnapshot } from "./recommendationSnapshot";

/** The panel's inset, on every side. */
const PADDING = CELL * 2.5;
/** The ring of the card's colour around each face, so overlapping faces read apart. */
const RING = CELL / 2;

/**
 * Where each face sits, by its rank (the first artist is the largest), from
 * the panel's top and right edges, clipped by them: the fan of the mock's
 * "Selection" direction. They are drawn in [order], back to front.
 */
const SLOTS = [
  { size: CELL * 13, right: 0, top: CELL * 9 },
  { size: CELL * 12, right: -CELL / 2, top: CELL * 3 },
  { size: CELL * 11.5, right: -CELL * 7, top: CELL * 7.5 },
  // High enough to clear the "Pick artists" row at the panel's bottom.
  { size: CELL * 11, right: CELL * 9, top: CELL * 3.5 },
] as const;
const ORDER = [3, 1, 0, 2] as const;

/**
 * How far the lowest face (the first artist's, the largest) reaches in from
 * the panel's right edge, ring included: the "Pick artists" row keeps clear of it.
 */
const actionSpan = (faces: number): number =>
  faces === 0 ? 0 : SLOTS[0].right + SLOTS[0].size + RING;

/** How far the faces reach in from the panel's right edge, ring included: the text keeps clear of it. */
const fanSpan = (faces: number): number =>
  SLOTS.slice(0, faces).reduce((span, slot) => Math.max(span, slot.right + slot.size + RING), 0);

/**
 * The Library part of the recommendation snapshot, for the most played
 * artists: the last one read, else one read for the card; null until then,
 * or when it can't be read. The card is on Home, so its read is Home's work
 * and takes Home's turns: read as from off Home, it would open Home's gate as
 * the card mounts, and every Home job waiting there would run before Home's
 * first frame and first content (#1618).
 */
const useSnapshotLibrary = (): MixIndexes | null => {
  const [read, setRead] = useState<MixIndexes | null>(null);
  const peeked = homeRecommendationSnapshot.peek().library;
  const waiting = peeked === null && read === null;
  useEffect(() => {
    if (!waiting) return;
    let current = true;
    void appRuntime
      .runPromise(homeRecommendationSnapshot.library)
      .then((library) => {
        if (current) setRead(library);
      })
      .catch(() => {});
    return () => {
      current = false;
    };
  }, [waiting]);
  return peeked ?? read;
};

/** One face of the fan: the artist's image in a ring of the card's colour. */
function Face({
  tile,
  artist,
  slot,
}: {
  tile: DjArtistTile;
  artist: ArtistRow | undefined;
  slot: (typeof SLOTS)[number];
}) {
  const { image } = usePlayedArtist(
    artist ?? { id: tile.key, online: true, name: tile.name, thumbPath: null, artworkPath: null },
  );
  const outer = slot.size + RING * 2;
  return (
    <View
      className="bg-fill"
      style={{
        position: "absolute",
        right: slot.right - RING,
        top: slot.top - RING,
        width: outer,
        height: outer,
        borderRadius: fullRadius(outer),
        padding: RING,
      }}
    >
      <ArtistImage artist={image} size={slot.size} large />
    </View>
  );
}

/** One face of the fan in Jam mode: the person's photo in a ring of the card's colour. */
function PersonFace({ person, slot }: { person: JamPerson; slot: (typeof SLOTS)[number] }) {
  const outer = slot.size + RING * 2;
  return (
    <View
      className="bg-fill"
      style={{
        position: "absolute",
        right: slot.right - RING,
        top: slot.top - RING,
        width: outer,
        height: outer,
        borderRadius: fullRadius(outer),
        padding: RING,
      }}
    >
      <AccountPhoto
        name={person.name}
        photoUrl={person.photo}
        size={slot.size}
        ground="separator"
      />
    </View>
  );
}

/**
 * The card: "DJ" in the light Headline size, its line in Footnote graphite
 * and "Pick artists" in the primary colour at its bottom-left, with up to 4
 * artist faces fanning out from its right edge (Core's `djCardArtists`: the
 * remembered DJ selection's artists, then the most played). A remembered
 * selection replaces the line and action with its names and Play.
 */
export function DjCard() {
  const { strings } = useLocalisation();
  const accent = useThemeColor("accent");
  const rememberedState = djRemembered.useValue();
  const remembered = rememberedState.tiles;
  const settings = rememberedState.settings;
  const selectionKey = remembered.map((tile) => tile.key).join("\u0000");
  const [reducedNames, setReducedNames] = useState<{ key: string; count: number } | null>(null);
  const visibleNames = reducedNames?.key === selectionKey ? reducedNames.count : 2;
  const selection = useMemo(
    () => djCardSelection(remembered, visibleNames),
    [remembered, visibleNames],
  );
  const playLabel = strings.dj.play;
  const hasSelection = remembered.length > 0;
  const [done, setDone] = useState<DjDone>("idle");
  const loading = done === "loading";
  const runner = useRef<DjDoneRunner | null>(null);
  useEffect(() => {
    const created = djDone(setDone, () => setDone("idle"));
    runner.current = created;
    return () => {
      created.cancel();
      runner.current = null;
    };
  }, []);
  const library = useSnapshotLibrary();
  const faces = useMemo(
    () =>
      djCardArtists({
        remembered,
        played: library?.topArtists ?? [],
        artists: library?.artists ?? [],
      }),
    [remembered, library],
  );
  const artists = useMemo(
    () => new Map((library?.artists ?? []).map((artist) => [artist.id, artist])),
    [library],
  );
  // DJ Jam (#2118, canvas mock): the card follows the mode DJ was left in.
  const jam = djJam.useValue();
  const people = useJamPeople();
  const jamMode = jam.mode === "jam" && jam.picked.length > 0;
  const jamPeople = jam.picked.flatMap((id) => people.find((person) => person.id === id) ?? []);
  const faceCount = jamMode ? Math.min(4, jamPeople.length) : faces.length;
  const textInset = Math.max(0, fanSpan(faceCount) - PADDING);
  const actionInset = Math.max(0, actionSpan(faceCount) - PADDING);
  const jamNames = jamPeople.map((person) =>
    person.id === JAM_YOU ? strings.dj.you.toLowerCase() : person.name,
  );
  const namesLine = jamMode
    ? strings.home.djCard.jam(jamNames.slice(0, 2), Math.max(0, jamNames.length - 2))
    : strings.home.djCard.selection(selection.names, selection.more);
  const showSelection = hasSelection || jamMode;
  const accessibilityDetail = showSelection ? namesLine : strings.dj.cardDetail;
  const play = (): void => {
    if (!hasSelection) return;
    void runner.current?.run((signal) => startDj(remembered, settings, signal));
  };
  return (
    <View
      className="overflow-hidden"
      style={{
        minHeight: CELL * 21,
        borderRadius: RADIUS.overlay,
        padding: PADDING,
        justifyContent: "space-between",
        gap: CELL * 2,
      }}
    >
      <Press
        accessibilityRole="button"
        accessibilityLabel={`${strings.dj.title}, ${accessibilityDetail}`}
        onPress={openDj}
        depth={0.015}
        className="bg-fill"
        style={{ ...absoluteFill, borderRadius: RADIUS.overlay }}
      >
        {null}
      </Press>
      <View
        pointerEvents="none"
        importantForAccessibility="no-hide-descendants"
        style={{ ...absoluteFill }}
      >
        {ORDER.map((rank) => {
          if (jamMode) {
            const person = jamPeople[rank];
            return person === undefined ? null : (
              <PersonFace key={person.id} person={person} slot={SLOTS[rank]} />
            );
          }
          const tile = faces[rank];
          return tile === undefined ? null : (
            <Face
              key={tile.key}
              tile={tile}
              artist={tile.libraryId === null ? undefined : artists.get(tile.libraryId)}
              slot={SLOTS[rank]}
            />
          );
        })}
      </View>
      <View
        pointerEvents="none"
        importantForAccessibility="no-hide-descendants"
        accessibilityElementsHidden
        style={{ marginRight: textInset }}
      >
        <Text variant="largeTitle">{strings.dj.title}</Text>
        <Text
          variant="footnote"
          tone="secondary"
          numberOfLines={showSelection && visibleNames === 0 ? 1 : undefined}
          onTextLayout={
            hasSelection
              ? (event) => {
                  if (event.nativeEvent.lines.length > 1 && visibleNames > 0)
                    setReducedNames({ key: selectionKey, count: visibleNames - 1 });
                }
              : undefined
          }
          style={{ paddingTop: CELL / 2 }}
        >
          {showSelection ? namesLine : strings.dj.cardDetail}
        </Text>
      </View>
      {done === "failed" || done === "empty" ? (
        <RecommendationsFailed
          onRetry={play}
          style={{ marginRight: actionInset }}
          {...(done === "empty" ? { message: strings.dj.noSongsFound } : {})}
        />
      ) : showSelection ? (
        <View className="flex-row items-center" style={{ gap: CELL, marginRight: actionInset }}>
          <TextButton
            label={playLabel}
            variant="text"
            labelVariant={{ variant: "body", weight: 500 }}
            accessibilityLabel={loading ? strings.dj.starting : playLabel}
            accessibilityState={{ busy: loading }}
            disabled={loading}
            onPress={play}
            className="flex-row items-center"
          >
            {(color) => (
              <View className="flex-row items-center" style={{ gap: CELL / 2 }}>
                {loading ? (
                  <ActivityIndicator size="small" color={color} />
                ) : (
                  <IconPlayerPlay
                    size={ICON.button.size}
                    color={color}
                    strokeWidth={ICON.button.stroke}
                  />
                )}
                <Text variant="body" weight={500} tone="none" style={{ color }}>
                  {playLabel}
                </Text>
              </View>
            )}
          </TextButton>
        </View>
      ) : (
        <View
          pointerEvents="none"
          className="flex-row items-center"
          style={{ gap: CELL * 0.75, marginRight: actionInset }}
        >
          <IconPlus size={ICON.settings.size} color={accent} strokeWidth={ICON.settings.stroke} />
          <Text variant="subheadline" weight={500} tone="accent">
            {strings.dj.cardAction}
          </Text>
        </View>
      )}
    </View>
  );
}

const absoluteFill = { position: "absolute", top: 0, right: 0, bottom: 0, left: 0 } as const;
