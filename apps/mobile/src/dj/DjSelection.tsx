import { type DjArtistTile, type DjTile, type DjTileKey, fullRadius } from "@wave/core";
import IconCircleCheckFilled from "@tabler/icons-react-native/IconCircleCheckFilled";
import IconX from "@tabler/icons-react-native/IconX";
import type { ReactNode } from "react";
import { ScrollView, useWindowDimensions, View } from "react-native";

import { ArtistImage } from "@/catalog/ArtistImage";
import { CatalogLine } from "@/catalog/CatalogLine";
import { CELL, grid } from "@/catalog/grid";
import { headActionSlop } from "@/catalog/sectionHead";
import { Text } from "@/components/Text";
import { TextButton } from "@/components/TextButton";
import { useLocalisation } from "@/localisation/localisation";
import { Press } from "@/motion/Press";
import { usePlayedArtist } from "@/stats/PlayedEntityViews";
import { useThemeColor } from "@/theme/useThemeColor";
import type { ArtistRow } from "@wave/client";

/** A selected tile's ring, in the primary colour around its picture. */
const RING = 2.5;

/** How far a selected tile's picture sits inside its ring, the ring included. */
const RING_INSET = CELL * 0.75;

/** The filled check's size, and its disc of the screen's ground that sets it off the picture. */
const CHECK = 24;
const CHECK_DISC = CHECK + 4;

/** A mark of the selection row. */
export const SELECTION_MARK = 52;
const MARK = SELECTION_MARK;

/** A mark's remove badge, overlapping the mark's top-right corner by [BADGE_OVERLAP]. */
const BADGE = 20;
const BADGE_OVERLAP = CELL / 2;

/** Clear's footnote line at font scale 1, global.css's 18dp. */
const FOOTNOTE_LINE = 18;

/**
 * A grid tile's picture, [size] square: as it is, or once selected inside a
 * ring in the primary colour, a little smaller, with a filled check in the
 * primary colour at its bottom-right corner. [picture] draws the artist's
 * picture at the size it's given.
 */
export function DjTilePicture({
  size,
  selected,
  picture,
}: {
  size: number;
  selected: boolean;
  picture: (size: number) => ReactNode;
}) {
  const accent = useThemeColor("accent");
  const inner = selected ? size - RING_INSET * 2 : size;
  return (
    <View style={{ width: size, height: size }}>
      {selected && (
        <View
          pointerEvents="none"
          className="absolute border-accent"
          style={{
            top: 0,
            right: 0,
            bottom: 0,
            left: 0,
            borderWidth: RING,
            borderRadius: fullRadius(size),
          }}
        />
      )}
      <View style={{ position: "absolute", top: (size - inner) / 2, left: (size - inner) / 2 }}>
        {picture(inner)}
      </View>
      {selected && (
        <View
          pointerEvents="none"
          className="absolute items-center justify-center rounded-full bg-background"
          style={{
            right: 0,
            bottom: 0,
            width: CHECK_DISC,
            height: CHECK_DISC,
          }}
        >
          <IconCircleCheckFilled size={CHECK} color={accent} />
        </View>
      )}
    </View>
  );
}

/** An artist's mark: their image in a circle, the Library's one when it has them. */
function ArtistMark({ tile, artist }: { tile: DjArtistTile; artist: ArtistRow | undefined }) {
  const { image } = usePlayedArtist(
    artist ?? { id: tile.key, online: true, name: tile.name, thumbPath: null, artworkPath: null },
  );
  return <ArtistImage artist={image} size={MARK} />;
}

/** One tile's mark in the selection row: the tile's picture at 52dp, with its remove badge. */
/**
 * A mark of a Your selection row (DJ's, Jam's): [picture] at `SELECTION_MARK`
 * with a remove badge; a tap takes [name] out of the selection.
 */
export function SelectionMark({
  name,
  picture,
  disabled,
  onPress,
}: {
  name: string;
  picture: ReactNode;
  disabled: boolean;
  onPress: () => void;
}) {
  const { strings } = useLocalisation();
  const foreground = useThemeColor("foreground");
  return (
    <Press
      accessibilityRole="button"
      accessibilityLabel={strings.dj.removeFromSelection(name)}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={{ width: MARK, height: MARK }}
    >
      {picture}
      <View
        pointerEvents="none"
        className="absolute items-center justify-center rounded-full border-background bg-separator"
        style={{
          top: -BADGE_OVERLAP,
          right: -BADGE_OVERLAP,
          width: BADGE,
          height: BADGE,
          // Ringed in the screen's ground, so it reads apart from the mark.
          borderWidth: 2,
        }}
      >
        <IconX size={CELL * 1.5} color={foreground} strokeWidth={2.5} />
      </View>
    </Press>
  );
}

/** Artists and Jam both show Clear only when their own selection has entries. */
export function SelectionHeading({
  count,
  disabled,
  onClear,
}: {
  count: number;
  disabled: boolean;
  onClear: () => void;
}) {
  const { strings } = useLocalisation();
  const { fontScale } = useWindowDimensions();
  return (
    <View
      className="flex-row flex-wrap items-end justify-between"
      style={{ paddingHorizontal: grid.margin }}
    >
      <CatalogLine header>{strings.dj.selection(count)}</CatalogLine>
      {count > 0 && (
        <TextButton
          label={strings.dj.clear}
          tone="accent"
          variant="text"
          labelVariant={{ variant: "footnote", weight: 500 }}
          disabled={disabled}
          onPress={onClear}
          style={{ minHeight: 0 }}
          hitSlop={headActionSlop(FOOTNOTE_LINE, fontScale)}
        />
      )}
    </View>
  );
}

/**
 * DJ's Your selection row, under its title: a catalog line counting the
 * selected artists, then their circular marks in selection order, each with
 * a remove badge; a tap on one
 * unselects it ([onRemove]). A dashed slot ends the row, with "Tap artists
 * to start" beside it while nothing is selected. It scrolls sideways when
 * it's longer than the screen, from edge to edge.
 */
export function DjSelectionRow({
  tiles,
  artists,
  disabled,
  onRemove,
  onClear,
}: {
  tiles: readonly DjTile[];
  artists: ReadonlyMap<number, ArtistRow>;
  disabled: boolean;
  onRemove: (key: DjTileKey) => void;
  onClear: () => void;
}) {
  const { strings } = useLocalisation();
  return (
    <View style={{ marginHorizontal: -grid.margin }}>
      <SelectionHeading count={tiles.length} disabled={disabled} onClear={onClear} />
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={{
          paddingHorizontal: grid.margin,
          // Room for the remove badges, which stand 4dp out of their marks: the line sits 8dp over them.
          paddingTop: CELL * 1.5,
          gap: CELL * 2,
          alignItems: "center",
        }}
      >
        {tiles.map((tile) =>
          tile.kind !== "artist" ? null : (
            <SelectionMark
              key={tile.key}
              name={tile.name}
              picture={
                <ArtistMark
                  tile={tile}
                  artist={tile.libraryId === null ? undefined : artists.get(tile.libraryId)}
                />
              }
              disabled={disabled}
              onPress={() => onRemove(tile.key)}
            />
          ),
        )}
        <View
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          className="border-tertiary"
          style={{
            width: MARK,
            height: MARK,
            borderRadius: fullRadius(MARK),
            borderWidth: 1.5,
            borderStyle: "dashed",
          }}
        />
        {tiles.length === 0 && (
          <Text variant="footnote" tone="secondary">
            {strings.dj.selectionEmpty}
          </Text>
        )}
      </ScrollView>
    </View>
  );
}
