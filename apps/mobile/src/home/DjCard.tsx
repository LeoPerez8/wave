/**
 * Home's DJ card (docs/spec.md, DJ): a wide panel that opens DJ, where
 * the owner picks the artists a Magic Queue starts from. Hidden with YT
 * Music off, as DJ's queue needs it. Left in Jam (DJ Jam), it shows the
 * people picked and its Play starts their Jam.
 */
import {
  DJ_CARD_NAMES,
  djCardArtists,
  djCardJamLine,
  djCardSelection,
  fullRadius,
  ICON,
  RADIUS,
  type DjArtistTile,
  type JamPerson,
  type DjMode,
} from "@wave/core";
import IconPlus from "@tabler/icons-react-native/IconPlus";
import IconPlayerPlay from "@tabler/icons-react-native/IconPlayerPlay";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ActivityIndicator, Platform, View, useWindowDimensions } from "react-native";

import { Image } from "expo-image";
import { artworkUri } from "@wave/client/artworkUri";
import { useArtistPhoto } from "@/library/artistPhotos";
import { SegmentedControl } from "@/components/SegmentedControl";
import { ArtistImage } from "@/catalog/ArtistImage";
import { CELL, grid } from "@/catalog/grid";
import { Text } from "@/components/Text";
import { TextButton } from "@/components/TextButton";
import { RecommendationsFailed } from "@/components/RecommendationsFailed";
import { djDone, type DjDone, type DjDoneRunner } from "@/dj/djDone";
import { useDjCardJam, useDjMode, setDjMode } from "@/dj/djJam";
import { djRemembered } from "@/dj/djRemembered";
import { usePersonLook } from "@/dj/jamPersonLook";
import { openDj } from "@/dj/routes";
import { startDj, startJam } from "@/dj/startDj";
import { appRuntime } from "@/library/runtime";
import { useLocalisation } from "@/localisation/localisation";
import { Press } from "@/motion/Press";
import { AccountPhoto } from "@/settings/AccountPhoto";
import { usePlayedArtist } from "@/stats/PlayedEntityViews";
import { useThemeColor } from "@/theme/useThemeColor";
import type { ArtistRow } from "@wave/client";

import { portraitColour } from "./djPortraitColour";
import type { MixIndexes } from "./mixKnown";
import { homeRecommendationSnapshot } from "./recommendationSnapshot";

/** The panel's inset, on every side. */
const PADDING = CELL * 2;
/** The ring of the card's colour around each face, so overlapping faces read apart. */
const RING = CELL / 2;

/**
 * Where each face sits, by its rank (the first artist is the largest), from
 * the panel's top and left edges, clipped by them: the fan of the mock's
 * "Selection" direction. They are drawn in [order], back to front.
 */
const SLOTS = [
  { size: CELL * 13, left: 0, top: CELL * 9 },
  { size: CELL * 12, left: -CELL / 2, top: CELL * 3 },
  { size: CELL * 11.5, left: -CELL * 7, top: CELL * 7.5 },
  // Keep the fourth photo behind the other three, inside the portrait column.
  { size: CELL * 11, left: CELL * 4, top: -CELL * 3 },
] as const;
const ORDER = [3, 1, 0, 2] as const;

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

/** A face's ring of the card's colour, at [slot], holding its picture. */
function Ring({ slot, children }: { slot: (typeof SLOTS)[number]; children: ReactNode }) {
  const outer = slot.size + RING * 2;
  return (
    <View
      style={{
        position: "absolute",
        zIndex: 1,
        backgroundColor: "#28201e",
        left: slot.left - RING,
        top: slot.top - RING,
        width: outer,
        height: outer,
        borderRadius: fullRadius(outer),
        padding: RING,
      }}
    >
      {children}
    </View>
  );
}

/** One face of the fan: the artist's image in a ring of the card's colour. */
function Face({
  tile,
  artist,
  slot,
  primary,
}: {
  primary: boolean;
  tile: DjArtistTile;
  artist: ArtistRow | undefined;
  slot: (typeof SLOTS)[number];
}) {
  const { image } = usePlayedArtist(
    artist ?? { id: tile.key, online: true, name: tile.name, thumbPath: null, artworkPath: null },
  );
  return (
    <>
      {primary && <ArtistGround artist={image} />}
      <Ring slot={slot}>
        <ArtistImage artist={image} size={slot.size} large />
      </Ring>
    </>
  );
}

/** One face of the fan left in Jam: the person's photo, else their initial, in the ring. */
function PersonFace({
  name,
  photo,
  slot,
}: {
  name: string;
  photo: string | null;
  slot: (typeof SLOTS)[number];
}) {
  return (
    <Ring slot={slot}>
      <AccountPhoto name={name} photoUrl={photo} size={slot.size} ground="separator" />
    </Ring>
  );
}

/** Decode only a thumbnail and use its mean colour, never another visible portrait. */
async function samplePortrait(uri: string) {
  const image = await Image.loadAsync(uri, { maxWidth: 24, maxHeight: 24 });
  try {
    return portraitColour(await Image.generateBlurhashAsync(image, [1, 1]));
  } finally {
    image.release();
  }
}

function ArtistGround({ artist }: { artist: React.ComponentProps<typeof ArtistImage>["artist"] }) {
  const photo = useArtistPhoto(artist.name);
  const uri = artist.placeholder ? undefined : artworkUri({ ...artist, photo });
  const [sample, setSample] = useState<{ uri: string; colour: string } | null>(null);
  useEffect(() => {
    if (!uri) return;
    let current = true;
    void samplePortrait(uri)
      .then((colour) => {
        if (current && colour) setSample({ uri, colour });
      })
      .catch(() => {
        /* Keep the warm fallback on a failed photo read. */
      });
    return () => {
      current = false;
    };
  }, [uri, photo?.revision]);
  if (!sample || sample.uri !== uri) return null;
  return <View style={{ ...absoluteFill, backgroundColor: sample.colour, opacity: 0.38 }} />;
}

function ModePicker({ mode, loading }: { mode: DjMode; loading: boolean }) {
  const { strings } = useLocalisation();
  return (
    <View style={{ flex: 1, paddingVertical: CELL }}>
      <SegmentedControl<DjMode>
        label={strings.dj.modes}
        selected={mode}
        onSelect={setDjMode}
        fill
        disabled={loading}
        onArtwork
        segments={[
          { id: "dj", label: strings.dj.searchPlaceholder },
          { id: "jam", label: strings.dj.modeJam },
        ]}
      />
    </View>
  );
}

const ARTIST_SHADE =
  "linear-gradient(112deg, rgba(51,23,12,0.18) 0%, rgba(29,20,18,0.72) 53%, #141615 100%)";
const JAM_SHADE =
  "linear-gradient(112deg, rgba(13,11,9,0.66) 0%, rgba(17,14,11,0.85) 53%, #181714 100%)";

/** The panel opens the existing DJ screen. Mode and Play are sibling touch
 * targets above it, so neither action also navigates. */
export function DjCard() {
  const {
    strings,
    jam,
    mode,
    switchable,
    look,
    faces,
    artists,
    hasSelection,
    loading,
    done,
    play,
    accessibilityDetail,
    playLabel,
    namesLine,
  } = useDjPresentation();
  const { width, fontScale } = useWindowDimensions();
  const highlight = useThemeColor("highlight");
  const isJam = mode === "jam";
  const shade = isJam ? JAM_SHADE : ARTIST_SHADE;
  const faceCount = isJam ? (jam?.faces.length ?? 0) : faces.length;
  const portraitWidth = faceCount === 0 ? 0 : faceCount === 4 ? CELL * 16 : CELL * 13.5;
  const stacked = width - grid.margin * 2 - portraitWidth - 2 * PADDING < 166 * fontScale;
  const personFace = (person: JamPerson | undefined, rank: (typeof ORDER)[number]) => {
    if (!person) return null;
    const { name, photo } = look(person);
    return <PersonFace key={person.id} name={name} photo={photo} slot={SLOTS[rank]} />;
  };
  const picker = switchable ? <ModePicker mode={mode} loading={loading} /> : null;
  const retry = done === "failed" || done === "empty";
  return (
    <View
      className="overflow-hidden"
      style={{
        minHeight: CELL * 21,
        borderRadius: RADIUS.recap,
        backgroundColor: isJam ? highlight : "#452b22",
      }}
    >
      <Press
        accessibilityRole="button"
        accessibilityLabel={strings.dj.title + ", " + accessibilityDetail}
        onPress={openDj}
        depth={0.015}
        style={{ ...absoluteFill, borderRadius: RADIUS.recap }}
      >
        {null}
      </Press>
      <View
        pointerEvents="none"
        importantForAccessibility="no-hide-descendants"
        accessibilityElementsHidden
        style={{ ...absoluteFill }}
      >
        {ORDER.map((rank) => {
          if (isJam) return personFace(jam?.faces[rank], rank);
          const tile = faces[rank];
          return tile === undefined ? null : (
            <Face
              key={tile.key}
              tile={tile}
              artist={tile.libraryId === null ? undefined : artists.get(tile.libraryId)}
              slot={SLOTS[rank]}
              primary={rank === 0}
            />
          );
        })}
        <View
          style={{
            ...absoluteFill,
            ...(Platform.OS === "web"
              ? { backgroundImage: shade }
              : { experimental_backgroundImage: shade }),
          }}
        />
      </View>
      <View
        pointerEvents="box-none"
        style={{
          padding: PADDING,
          paddingLeft: portraitWidth + PADDING,
          gap: CELL / 2,
          flexGrow: 1,
        }}
      >
        <View
          pointerEvents="box-none"
          className="flex-row items-center"
          style={{ gap: CELL * 1.5 }}
        >
          <View
            pointerEvents="none"
            importantForAccessibility="no-hide-descendants"
            accessibilityElementsHidden
          >
            <Text variant="title2" weight={500} tone="none" style={{ color: "#ffffff" }}>
              {strings.dj.title}
            </Text>
          </View>
          {!stacked && picker}
        </View>
        {stacked && switchable && (
          <View className="flex-row" pointerEvents="box-none">
            {picker}
          </View>
        )}
        <View
          pointerEvents="none"
          importantForAccessibility="no-hide-descendants"
          accessibilityElementsHidden
          style={{ flexGrow: 1, justifyContent: "center", paddingBottom: CELL }}
        >
          <Text
            variant="footnote"
            weight={500}
            tone="none"
            numberOfLines={hasSelection ? 1 : undefined}
            style={{ color: "#ffffff" }}
          >
            {namesLine}
          </Text>
        </View>
        {retry ? (
          <View
            className="bg-fill"
            style={{ borderRadius: RADIUS.choice, paddingHorizontal: CELL }}
          >
            <RecommendationsFailed
              onRetry={play}
              {...(done === "empty" ? { message: strings.dj.noSongsFound } : {})}
            />
          </View>
        ) : hasSelection ? (
          <TextButton
            label={playLabel}
            variant="pill"
            ink="#000000"
            style={{ backgroundColor: "#ffffff" }}
            hitSlop={6}
            accessibilityLabel={loading ? strings.dj.starting : playLabel}
            accessibilityState={{ busy: loading }}
            disabled={loading}
            onPress={play}
          >
            <View className="flex-row items-center justify-center" style={{ gap: CELL / 2 }}>
              {loading ? (
                <ActivityIndicator size="small" color="#000000" />
              ) : (
                <IconPlayerPlay
                  size={ICON.button.size}
                  color="#000000"
                  fill="#000000"
                  strokeWidth={ICON.button.stroke}
                />
              )}
              <Text
                variant="body"
                weight={600}
                tone="none"
                style={{ color: "#000000", flexShrink: 1 }}
              >
                {playLabel}
              </Text>
            </View>
          </TextButton>
        ) : (
          <View
            pointerEvents="none"
            importantForAccessibility="no-hide-descendants"
            accessibilityElementsHidden
            className="flex-row items-center"
            style={{ gap: CELL * 0.75, minHeight: CELL * 6 }}
          >
            <IconPlus
              size={ICON.settings.size}
              color="#ffffff"
              strokeWidth={ICON.settings.stroke}
            />
            <Text
              variant="subheadline"
              weight={500}
              tone="none"
              style={{ color: "#ffffff", flexShrink: 1 }}
            >
              {isJam ? strings.dj.jamPickPeople : strings.dj.cardAction}
            </Text>
          </View>
        )}
      </View>
    </View>
  );
}

function useDjPresentation() {
  const { strings } = useLocalisation();
  const rememberedState = djRemembered.useValue();
  const remembered = rememberedState.tiles;
  const settings = rememberedState.settings;
  const { mode, switchable } = useDjMode();
  const jam = useDjCardJam();
  const look = usePersonLook(jam !== null);
  const selectionKey = (
    mode === "dj"
      ? remembered.map((tile) => tile.key)
      : ["jam", ...(jam?.people ?? []).map((person) => person.id)]
  ).join("\u0000");
  const selection = useMemo(() => djCardSelection(remembered), [remembered]);
  const playLabel = strings.dj.play;
  const hasSelection = mode === "jam" ? jam !== null : remembered.length > 0;
  const [done, setDone] = useState<DjDone>("idle");
  const loading = done === "loading";
  // A failure is for what its start was asked with: other artists, people, settings or another
  // mode clear it for good, also when they changed while it loaded.
  const startKey = JSON.stringify([selectionKey, settings]);
  const [askedKey, setAskedKey] = useState(startKey);
  if (!loading && done !== "idle" && askedKey !== startKey) setDone("idle");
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
  const namesLine =
    mode === "jam"
      ? jam === null
        ? strings.dj.jamDetail
        : djCardJamLine(jam.people, DJ_CARD_NAMES, strings)
      : hasSelection
        ? strings.home.djCard.selection(selection.names, selection.more)
        : strings.dj.cardDetail;
  const accessibilityDetail = hasSelection
    ? namesLine
    : mode === "jam"
      ? strings.dj.jamPickPeople
      : strings.dj.cardDetail;
  const play = (): void => {
    if (!hasSelection || loading) return;
    setAskedKey(startKey);
    void runner.current?.run((signal) =>
      jam === null
        ? startDj(remembered, settings, signal)
        : startJam(jam.members, settings, signal),
    );
  };
  return {
    strings,
    jam,
    look,
    faces,
    artists,
    hasSelection,
    loading,
    done,
    play,
    accessibilityDetail,
    playLabel,
    namesLine,
    mode,
    switchable,
  };
}

const absoluteFill = { position: "absolute", top: 0, right: 0, bottom: 0, left: 0 } as const;
