import { createMagicQueue, type MagicQueueDeps } from "../src/main/yt/magicQueue.ts";
import { EMPTY_QUEUE, reduceQueue, type QueueState, type YtAlbumSong } from "@wave/core";
import type { QueueCapture } from "@wave/client";

/** Only Core sees queue commands. No player, persistence, background work or listening events. */
export async function developmentBatch(
  library: ReturnType<MagicQueueDeps["library"]>,
  used: ReadonlySet<string>,
  enabled: () => boolean,
  radio: (id: string) => Promise<readonly YtAlbumSong[]>,
  sliders?: MagicQueueDeps["sliders"],
): Promise<QueueCapture | null> {
  let state: QueueState = EMPTY_QUEUE;
  let filled = false;
  let batch: QueueCapture | null = null;
  const magic = createMagicQueue({
    library: () => library,
    queue: () => state,
    dispatch: async (command) => {
      state = reduceQueue(state, command, Math.random).state;
    },
    capture: (row) => {
      if (row.phase === "start")
        batch = { ...row, elapsedMs: null, settings: { ...row.settings, silent: true } };
    },
    pages: {
      songRadio: async (id) => {
        const songs = await radio(id);
        filled = songs.some((song) => song.videoId !== id);
        return { status: "ok", songs, continuation: null };
      },
      findArtist: async () => ({ status: "ok", browseId: null }),
      findSong: async () => null,
      artistRadio: async () => {
        throw Error("Unexpected artist radio");
      },
      radioMore: async () => {
        throw Error("Unexpected continuation");
      },
    },
    ...(sliders ? { sliders } : {}),
    ytMusic: enabled,
    online: enabled,
    playing: () => false,
    continueQueue: () => false,
    sleepTimer: () => null,
    ahead: () => null,
    continuation: () => null,
    load: () => null,
    save: () => {},
  });
  await magic.startSampled("development", used);
  await magic.settled();
  return filled ? batch : null;
}

// Follow YtRadioParser's first page, without starting the desktop JVM or restoring a session.
interface Run {
  text: string;
  navigationEndpoint?: { browseEndpoint?: { browseId?: string } };
}
interface Item {
  videoId: string;
  title: { runs: Run[] };
  longBylineText: { runs: Run[] };
  lengthText?: { runs: Run[] };
  badges?: { musicInlineBadgeRenderer?: { icon?: { iconType: string } } }[];
  navigationEndpoint?: {
    watchEndpoint?: {
      watchEndpointMusicSupportedConfigs?: {
        watchEndpointMusicConfig?: { musicVideoType: string };
      };
    };
  };
}
export const validRadioVideo = (id: string) => /^[\w-]{11}$/.test(id);
export async function signedOutRadio(
  videoId: string,
  request: typeof fetch = fetch,
): Promise<YtAlbumSong[]> {
  if (!validRadioVideo(videoId)) throw Error("Invalid video ID");
  const response = await request("https://music.youtube.com/youtubei/v1/next", {
    method: "POST",
    credentials: "omit",
    redirect: "error",
    signal: AbortSignal.timeout(12000),
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      context: { client: { clientName: "WEB_REMIX", clientVersion: "1.20250120.01.00", hl: "en" } },
      videoId,
      playlistId: "RDAMVM" + videoId,
      params: "wAEB",
    }),
  });
  if (!response.ok) throw Error("Radio request failed");
  const body = await response.json();
  const panel =
    body.contents?.singleColumnMusicWatchNextResultsRenderer?.tabbedRenderer
      ?.watchNextTabbedResultsRenderer?.tabs?.[0]?.tabRenderer?.content?.musicQueueRenderer?.content
      ?.playlistPanelRenderer;
  if (!Array.isArray(panel?.contents)) throw Error("Missing radio panel");
  const songs: YtAlbumSong[] = [];
  for (const { playlistPanelVideoRenderer: item } of panel.contents as {
    playlistPanelVideoRenderer?: Item;
  }[]) {
    if (!item?.videoId) continue;
    const type =
      item.navigationEndpoint?.watchEndpoint?.watchEndpointMusicSupportedConfigs
        ?.watchEndpointMusicConfig?.musicVideoType;
    if (type && type !== "MUSIC_VIDEO_TYPE_ATV") continue;
    const title = item.title?.runs
      ?.map((run) => run.text)
      .join("")
      .trim();
    const runs = item.longBylineText?.runs ?? [];
    const artists: string[] = [];
    for (const run of runs) {
      const credit = run.text.trim();
      if (credit === "•") break;
      if (credit && credit !== "," && credit !== "&") artists.push(credit);
    }
    if (!title || !artists.length) continue;
    const album = runs.find((run) =>
      run.navigationEndpoint?.browseEndpoint?.browseId?.startsWith("MPRE"),
    );
    const duration = item.lengthText?.runs[0]?.text;
    songs.push({
      videoId: item.videoId,
      title,
      artists,
      album: album?.text ?? null,
      albumId: album?.navigationEndpoint?.browseEndpoint?.browseId ?? null,
      artworkUrl: null,
      durationMs:
        duration && /^\d+(:\d\d){1,2}$/.test(duration)
          ? duration.split(":").reduce((n, d) => n * 60 + Number(d), 0) * 1000
          : null,
      explicit:
        item.badges?.some(
          (b) => b.musicInlineBadgeRenderer?.icon?.iconType === "MUSIC_EXPLICIT_BADGE",
        ) ?? false,
    });
  }
  return songs;
}
