import IconTrash from "@tabler/icons-react-native/IconTrash";
import IconX from "@tabler/icons-react-native/IconX";
import type { SongRow } from "@wave/client";
import { artworkUri } from "@wave/client/artworkUri";
import { makeExternalStore } from "@wave/client/externalStore";
import { ICON, RADIUS } from "@wave/core";
import { useSyncExternalStore, type ReactNode } from "react";
import { useWindowDimensions, View } from "react-native";
import { ArtistImage, type ArtistImageSource } from "@/catalog/ArtistImage";
import { Artwork } from "@/catalog/Artwork";
import { CELL, grid } from "@/catalog/grid";
import { IconButton } from "@/components/IconButton";
import { Text } from "@/components/Text";
import { currentLocalisation } from "@/localisation/localisation";
import { useThemeColor } from "@/theme/useThemeColor";

/** Prototype of design round 5: canvas only, never merged. */
export interface OpenedRecent {
  readonly key: string;
  readonly title: string;
  readonly detail: string;
  readonly artist?: ArtistImageSource;
  readonly cover?: string | undefined;
}
export const openedRecents = makeExternalStore<readonly OpenedRecent[]>([]);
export const pinned = makeExternalStore<readonly number[]>([]);
export const pinMenu = makeExternalStore(false);
export const viewedCover = makeExternalStore<string | null>(null);
export const recognizedSongs = makeExternalStore<ReadonlyMap<string, SongRow>>(new Map());
export const swipedPlay = makeExternalStore(false);
export interface DislikedCover {
  readonly key: string;
  readonly title: string;
  readonly artist: string;
  readonly cover: string | undefined;
}
export const dislikedCovers = makeExternalStore<readonly DislikedCover[] | null>(null);

export const useStored = <T,>(store: {
  subscribe: (listener: () => void) => () => void;
  get: () => T;
}): T => useSyncExternalStore(store.subscribe, store.get);

const THUMB = CELL * 5;
export function RecentLead({ item }: { item: OpenedRecent }) {
  return item.artist !== undefined ? (
    <ArtistImage artist={item.artist} size={THUMB} />
  ) : (
    <Artwork uri={item.cover} size={THUMB} radius={RADIUS.badge} />
  );
}

export function CoverViewer() {
  const uri = useStored(viewedCover);
  const { width, height } = useWindowDimensions();
  if (uri === null) return null;
  return (
    <View
      className="absolute items-center justify-center"
      style={{ left: 0, top: 0, width, height, backgroundColor: "#000" }}
    >
      <Artwork uri={uri} size={width} radius={0} />
      <View style={{ position: "absolute", top: CELL * 3, right: grid.margin / 2 }}>
        <IconButton
          icon={IconX}
          ink="#fff"
          label={currentLocalisation().strings.settings.close}
          onPress={() => viewedCover.set(null)}
        />
      </View>
    </View>
  );
}

/** A play halfway through its swipe to Remove. */
export function SwipedPlay({ children }: { children: ReactNode }) {
  const red = useThemeColor("destructive");
  return (
    <View>
      <View
        className="absolute inset-0 flex-row items-center justify-end bg-fill"
        style={{ gap: CELL, paddingHorizontal: CELL * 2 }}
      >
        <IconTrash size={ICON.settings.size} color={red} strokeWidth={ICON.button.stroke} />
        <Text variant="body" weight={500} tone="destructive">
          Remover
        </Text>
      </View>
      <View className="bg-background" style={{ transform: [{ translateX: -150 }] }}>
        {children}
      </View>
    </View>
  );
}
export const coverOf = (row: Parameters<typeof artworkUri>[0]) => artworkUri(row, "thumbnail");
