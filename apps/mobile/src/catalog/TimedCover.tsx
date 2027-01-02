import { Image, type ImageProps } from "expo-image";
import type { CoverLoad } from "@wave/core";
import { useLayoutEffect, useRef } from "react";

import { coverAsked } from "@/log/coverLoadLog";

/**
 * A song row's cover, which tells the app log how long it took to show (#2891). Timed when both
 * the song's [recyclingKey] and its [address] change: a better address of the same cover loads over
 * the one drawn, and for another song with the same address Android keeps the picture and tells
 * nothing.
 */
export function TimedCover({
  address,
  recyclingKey,
  onLoad,
  onError,
  ...image
}: Omit<ImageProps, "source" | "recyclingKey" | "cachePolicy" | "onLoad" | "onError"> & {
  address: string;
  recyclingKey: string;
  onLoad: () => void;
  onError?: (() => void) | undefined;
}) {
  const load = useRef<CoverLoad | undefined>(undefined);
  const shown = useRef<{ key: string; address: string } | undefined>(undefined);
  /** The addresses used for the song on screen since its wait began. */
  const used = useRef<ReadonlySet<string>>(new Set());
  useLayoutEffect(() => {
    const before = shown.current;
    shown.current = { key: recyclingKey, address };
    // A screen shown again runs this again with nothing changed.
    if (before?.key === recyclingKey && before?.address === address) return;
    // A better address of the same cover, or another song with the same address, keeps the wait.
    if (before && (before.key === recyclingKey || before.address === address)) {
      used.current = new Set([...used.current, address]);
      return;
    }
    load.current?.left();
    load.current = coverAsked();
    used.current = new Set([address]);
  }, [recyclingKey, address]);
  useLayoutEffect(() => () => load.current?.left(), []);
  return (
    <Image
      {...image}
      source={{ uri: address }}
      recyclingKey={recyclingKey}
      // As `Artwork`'s own image.
      cachePolicy={address.startsWith("content://") ? "memory" : "memory-disk"}
      onLoadStart={() => load.current?.started()}
      onLoad={({ cacheType, source }) => {
        if (used.current.has(source.url)) load.current?.loaded(source.url, cacheType);
        onLoad();
      }}
      onError={() => {
        load.current?.failed();
        onError?.();
      }}
    />
  );
}
