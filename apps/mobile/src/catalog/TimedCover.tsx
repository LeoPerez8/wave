import { Image, type ImageProps } from "expo-image";
import type { CoverLoad } from "@wave/core";
import { useLayoutEffect, useRef } from "react";

import { coverAsked } from "@/log/coverLoadLog";

/**
 * A song row's cover, which tells the app log how long it took to show (#2891). Timed once per
 * [recyclingKey]: a better address of the same cover loads over the one already drawn.
 */
export function TimedCover({
  address,
  recyclingKey,
  onLoad,
  ...image
}: Omit<ImageProps, "source" | "recyclingKey" | "cachePolicy" | "onLoad"> & {
  address: string;
  recyclingKey: string;
  onLoad: () => void;
}) {
  const load = useRef<CoverLoad | undefined>(undefined);
  useLayoutEffect(() => {
    const asked = coverAsked();
    load.current = asked;
    return asked.left;
  }, [recyclingKey]);
  return (
    <Image
      {...image}
      source={{ uri: address }}
      recyclingKey={recyclingKey}
      // As `Artwork`'s own image.
      cachePolicy={address.startsWith("content://") ? "memory" : "memory-disk"}
      onLoadStart={() => load.current?.started()}
      onLoad={({ cacheType }) => {
        load.current?.loaded(address, cacheType);
        onLoad();
      }}
      onError={() => load.current?.failed()}
    />
  );
}
