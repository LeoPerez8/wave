import type { YtSong } from "@wave/core";
import * as Result from "effect/Result";

import { online } from "@/native/waveNative";
import { ytOnlineAllowedNow } from "@/settings/ytMobileData";
import { ytMusicEnabled } from "@/settings/ytMusic";
import { askYtMusic } from "@/ytmusic/askYtMusic";
import { tryPartySearchTurn } from "@/ytmusic/searchAllowance";

const canSend = () => ytMusicEnabled() && online() && ytOnlineAllowedNow();

/** Never put a guest's query in the owner's search history. A full allowance returns immediately. */
export const searchPartySongs = async (query: string): Promise<readonly YtSong[] | null> => {
  if (!canSend() || !(await tryPartySearchTurn()) || !canSend()) return null;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 7000);
  try {
    const result = await askYtMusic((yt) => yt.searchSongs(query), controller.signal);
    if (Result.isFailure(result) || !canSend()) return null;
    return result.success.songs.slice(0, 40);
  } finally {
    clearTimeout(timeout);
  }
};
