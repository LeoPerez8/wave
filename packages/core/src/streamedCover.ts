/**
 * A streamed song's cover for playback (Now Playing, the notification, Auto)
 * and the cover cache: as large as a download embeds it, while lists keep
 * the small thumbnails YouTube Music's rows carry. Playlist covers ask for
 * the size they show (`sizedCoverUrls`).
 */

import { readStoredTuples, storedTuples } from "./storedJson.ts";
import { COVER_SIZE, largeCover } from "./ytDownload.ts";

/** A video thumbnail's address: `i.ytimg.com/vi/<videoId>/<name>.jpg`, or `vi_webp` and `.webp`. */
const VIDEO_THUMBNAIL = /^https?:\/\/i\d*\.ytimg\.com\/vi(?:_webp)?\/([\w-]+)\/([\w-]+)\./;

/**
 * A video's 16:9 thumbnails from the largest down. YouTube's 4:3 ones
 * (`hqdefault`, `sddefault`, `default`) carry black letterbox bars above and
 * below the picture, so a square cover cut from them shows the bars; a 16:9
 * one cut to its centre square shows none. hq720 and maxres (1280 px wide, a
 * 720 px square) aren't always there, hq720 more often, so it's asked first;
 * mq (320 px, a 180 px square) always is.
 */
const VIDEO_THUMBNAILS = ["hq720", "maxresdefault", "mqdefault"] as const;

/** The 16:9 thumbnail every video has. */
const SMALL_VIDEO_THUMBNAIL = "mqdefault";

/** Up to this side (a list row) a video's small thumbnail is large enough: its centre square's side. */
const VIDEO_ROW_SIDE = 180;

const videoThumbnail = (videoId: string | undefined, name: string): string =>
  `https://i.ytimg.com/vi/${videoId}/${name}.jpg`;

/**
 * The cover of video [videoId] as a streamed song's `artworkUrl`: the
 * thumbnail every video has, 16:9 so its centre square carries no bars;
 * playback asks for it at its largest (`streamedCoverUrls`).
 */
export const videoCoverUrl = (videoId: string): string =>
  videoThumbnail(videoId, SMALL_VIDEO_THUMBNAIL);

/** The video whose thumbnail [url] is, else null (any other cover, or none). */
export const coverVideoId = (url: string | null | undefined): string | null =>
  url == null ? null : (VIDEO_THUMBNAIL.exec(url)?.[1] ?? null);

/**
 * [url] as a cover without letterbox bars: a video's 4:3 thumbnail becomes
 * its 16:9 one (`videoCoverUrl`), which a square view cuts to its centre
 * square. A 16:9 thumbnail and any other cover stay as they are.
 */
export const barlessCover = (url: string): string => {
  const video = VIDEO_THUMBNAIL.exec(url);
  if (video === null) return url;
  return (VIDEO_THUMBNAILS as readonly string[]).includes(video[2] ?? "")
    ? url
    : videoCoverUrl(video[1] ?? "");
};

/** A video can supply a thumbnail. Synthetic identifiers such as song:42 cannot. */
export const hasCoverVideoId = (id: string | null | undefined): id is string =>
  Boolean(id && /^[\w-]+$/.test(id));

/** A video fallback's quality depends on the file that loaded, not its order in the list. */
export const coverPixels = (address: string, requested: number): number => {
  const video = VIDEO_THUMBNAIL.exec(address);
  if (video) return video[2] === SMALL_VIDEO_THUMBNAIL ? VIDEO_ROW_SIDE : 720;
  const size = YT_IMAGE_SERVER.test(address) ? YT_IMAGE_SIZE.exec(address) : null;
  if (size) return Number(size[1] ?? size[3]);
  if (/^https?:\/\/i\.scdn\.co\/image\/ab67616d0000b273[0-9a-f]+$/.test(address)) return 640;
  return SPOTIFY_ALBUM_COVER.test(address) ? SPOTIFY_ALBUM_COVER_SIDE : requested;
};

/**
 * A streamed song's cover: the one YouTube Music gave it, else its video's
 * thumbnail, either without letterbox bars (`barlessCover`). Some paths know
 * a song by little more than its video id (a queue rebuilt from what it
 * showed, a playlist or history row stored without a cover), and every video
 * has a thumbnail.
 */
export const streamedSongCover = (song: StreamedSong): string | undefined =>
  hasArtworkUrl(song)
    ? barlessCover(song.artworkUrl)
    : hasCoverVideoId(song.videoId)
      ? videoCoverUrl(song.videoId)
      : undefined;

type StreamedSong = { readonly videoId: string; readonly artworkUrl: string | null };

/** Whether YouTube Music gave [song] a cover (an empty address is none). */
export const hasArtworkUrl = (
  song: StreamedSong,
): song is StreamedSong & { readonly artworkUrl: string } =>
  song.artworkUrl !== null && song.artworkUrl !== "";

/**
 * The cover to show for [url]: when it's a video's thumbnail, its video's
 * square album cover [albumCover] once found (`keepVideoAlbumCover`), else
 * the thumbnail without bars, also when the video has none (null). Any other
 * cover shows as it is.
 */
export const streamedCoverShown = (url: string, albumCover: string | null | undefined): string =>
  coverVideoId(url) === null ? url : (albumCover ?? barlessCover(url));

/** The square album covers found for videos, by video id: null for a video that has none. */
export type VideoAlbumCovers = ReadonlyMap<string, string | null>;

/** At most this many videos' album covers are kept; past it, the oldest found goes. */
export const VIDEO_ALBUM_COVERS_KEPT = 2000;

/** [kept] with [videoId]'s album cover [cover] (null: it has none), newest last. */
export const keepVideoAlbumCover = (
  kept: VideoAlbumCovers,
  videoId: string,
  cover: string | null,
): VideoAlbumCovers => {
  const next = new Map(kept);
  next.delete(videoId);
  next.set(videoId, cover);
  for (const oldest of next.keys()) {
    if (next.size <= VIDEO_ALBUM_COVERS_KEPT) break;
    next.delete(oldest);
  }
  return next;
};

/** The album covers [covers] as kept on the phone (`readVideoAlbumCovers`). */
export const storedVideoAlbumCovers = (covers: VideoAlbumCovers): string | null =>
  storedTuples(covers, "covers", (videoId, cover) => [videoId, cover]);

/** The album covers [stored] keeps (`storedVideoAlbumCovers`): an unreadable entry is left out. */
export const readVideoAlbumCovers = (stored: string | null): VideoAlbumCovers =>
  new Map(
    readStoredTuples(stored, "covers", ([videoId, cover]) =>
      typeof videoId === "string" &&
      videoId !== "" &&
      (cover === null || (typeof cover === "string" && cover !== ""))
        ? ([videoId, cover] as const)
        : null,
    ),
  );

/**
 * The addresses to ask for [url]'s cover at for playback, best first. YouTube
 * Music's image server takes the size in the address (`=w120-h120`, or
 * `=s120` for one side), so its covers are asked for at the size downloads
 * embed. A video thumbnail doesn't: it's the video's largest 16:9
 * thumbnail, which carries no letterbox bars, down to the one every video has. Other covers stay as they are. The last
 * address is always there, so it stands in while none is cached.
 */
export const streamedCoverUrls = (url: string): readonly string[] => {
  const video = VIDEO_THUMBNAIL.exec(url);
  if (video !== null) {
    return VIDEO_THUMBNAILS.map((name) => videoThumbnail(video[1], name));
  }
  return [largeCover(url).replace(/=s\d+(?=[-?]|$)/, `=s${COVER_SIZE}`)];
};

/** The address the player shows [url]'s cover from while none is cached: the last of `streamedCoverUrls`. */
export const streamedCoverUrl = (url: string): string => {
  const urls = streamedCoverUrls(url);
  return urls[urls.length - 1] ?? url;
};

/** YouTube Music's image server, which takes the size in the address. */
const YT_IMAGE_SERVER = /^https?:\/\/[\w.-]+\.(?:googleusercontent|ggpht)\.com\//;

/** The size in such an address: `=w120-h120` or `=s120`, before any other option. */
const YT_IMAGE_SIZE = /=(?:w(\d+)-h(\d+)|s(\d+))(?=[-?]|$)/;

/** Spotify's 300 px album cover: the 640 px one differs only in this prefix (`ab67616d0000b273`). */
const SPOTIFY_ALBUM_COVER = /^https?:\/\/i\.scdn\.co\/image\/ab67616d00001e02[0-9a-f]+$/;
const SPOTIFY_ALBUM_COVER_SIDE = 300;

/**
 * The addresses to ask for the stored cover [url] at, for a square [pixels]
 * physical pixels wide, best first. The last is always [url] itself, or for
 * a video thumbnail its small one without bars (`barlessCover`): it shows
 * meanwhile, and stays when none of the others loads. A cover already as
 * large as that, and any other image, is only that one. A video thumbnail
 * is asked for only at its 16:9 sizes, which carry no letterbox bars.
 */
export const sizedCoverUrls = (url: string, pixels: number): readonly string[] => {
  const side = Math.min(Math.ceil(pixels), COVER_SIZE);
  if (YT_IMAGE_SERVER.test(url)) {
    const size = YT_IMAGE_SIZE.exec(url);
    if (size === null || Number(size[1] ?? size[3]) >= side) return [url];
    const sized = size[1] === undefined ? `=s${side}` : `=w${side}-h${side}`;
    return [url.replace(YT_IMAGE_SIZE, sized), url];
  }
  const video = VIDEO_THUMBNAIL.exec(url);
  if (video !== null) {
    if (side <= VIDEO_ROW_SIDE) return [videoCoverUrl(video[1] ?? "")];
    return VIDEO_THUMBNAILS.map((name) => videoThumbnail(video[1], name));
  }
  if (side > SPOTIFY_ALBUM_COVER_SIDE && SPOTIFY_ALBUM_COVER.test(url)) {
    return [url.replace("ab67616d00001e02", "ab67616d0000b273"), url];
  }
  return [url];
};
