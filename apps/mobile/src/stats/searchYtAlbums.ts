import * as Effect from "effect/Effect";

import { appRuntime } from "@/library/runtime";
import { YtMusic } from "@/ytmusic/YtMusic";

/** YT Music's albums for [query]: what a played album without a page is looked up in. */
export const searchYtAlbums = (query: string) =>
  appRuntime.runPromise(Effect.flatMap(YtMusic, (yt) => yt.searchAlbums(query)));
