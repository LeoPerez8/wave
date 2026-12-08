import assert from "node:assert/strict";
import { test } from "node:test";

import {
  localeRegion,
  ytAlbumLogItem,
  ytArtistLogItem,
  ytPlaylistLogItem,
  ytSearchLogLine,
  ytSongLogItem,
} from "./index.ts";

const song = (videoId: string, title: string, artist: string, videoType?: string) => ({
  videoId,
  title,
  artists: [artist],
  videoType: videoType ?? "MUSIC_VIDEO_TYPE_ATV",
});

test("a Songs search's line has the query, the country, the session, the count and its results in order", () => {
  const line = ytSearchLogLine("songs", { query: "skyfall", region: "BR", signedIn: true }, [
    ytSongLogItem(song("KmEayhLcUAg", "skyfall (slowed + reverb with rain)", "softsync")),
    ytSongLogItem(song("097drRaidI4", "Skyfall", "Nada Semesta Official")),
  ]);
  assert.equal(
    line,
    'Songs search "skyfall" (region BR, signed in): 2 results; ' +
      '1. KmEayhLcUAg "skyfall (slowed + reverb with rain)" by softsync; ' +
      '2. 097drRaidI4 "Skyfall" by Nada Semesta Official',
  );
});

test("a line lists every result and counts them", () => {
  const items = Array.from({ length: 29 }, (_, index) =>
    ytSongLogItem(song(`id${index}`, `Song ${index}`, "Someone")),
  );
  const line = ytSearchLogLine("songs", { query: "song", region: "US", signedIn: false }, items);
  assert.match(line, /signed out\): 29 results; /u);
  assert.match(line, /10\. id9 /u);
  assert.match(line, /29\. id28 "Song 28" by Someone$/u);
});

test("a video says whether it is a music video or an upload", () => {
  const line = ytSearchLogLine("videos", { query: "skyfall", region: null, signedIn: null }, [
    ytSongLogItem(
      song("DeumyOzKqgI", "Skyfall (Official Lyric Video)", "Adele", "MUSIC_VIDEO_TYPE_OMV"),
    ),
    ytSongLogItem(
      song(
        "jbtSSo-mrOQ",
        "Skyfall ~~ slowed and reverb ~~",
        "d a r k s o n",
        "MUSIC_VIDEO_TYPE_UGC",
      ),
    ),
  ]);
  assert.equal(
    line,
    'Videos search "skyfall" (region none, session unknown): 2 results; ' +
      '1. DeumyOzKqgI "Skyfall (Official Lyric Video)" by Adele (music video); ' +
      '2. jbtSSo-mrOQ "Skyfall ~~ slowed and reverb ~~" by d a r k s o n (upload)',
  );
});

test("artists, albums and community playlists list their ids and names", () => {
  const context = { query: "adele", region: "BR", signedIn: true };
  assert.equal(
    ytSearchLogLine("artists", context, [
      ytArtistLogItem({ name: "Adele", browseId: "UCRw0x9_EfawqmgDI2IgQLLg", audience: null }),
    ]),
    'Artists search "adele" (region BR, signed in): 1 result; 1. UCRw0x9_EfawqmgDI2IgQLLg "Adele"',
  );
  assert.equal(
    ytSearchLogLine("albums", context, [
      ytAlbumLogItem({
        kind: "album",
        browseId: "MPREb_iO6eynkmwmk",
        title: "Skyfall",
        artists: ["Adele"],
        year: 2012,
        artworkUrl: null,
      }),
    ]),
    'Albums search "adele" (region BR, signed in): 1 result; 1. MPREb_iO6eynkmwmk "Skyfall" by Adele',
  );
  assert.equal(
    ytSearchLogLine("communityPlaylists", context, [
      ytPlaylistLogItem({ playlistId: "PL1", title: "Adele hits", author: null, artworkUrl: null }),
    ]),
    'Community playlists search "adele" (region BR, signed in): 1 result; 1. PL1 "Adele hits"',
  );
});

test("an empty answer says it found nothing", () => {
  assert.equal(
    ytSearchLogLine("songs", { query: "zzz", region: "BR", signedIn: true }, []),
    'Songs search "zzz" (region BR, signed in): 0 results',
  );
});

test("the region is the locale's country, upper-cased, or none", () => {
  assert.equal(localeRegion("pt-BR"), "BR");
  assert.equal(localeRegion("en_us"), "US");
  assert.equal(localeRegion("zh-Hant-TW"), "TW");
  assert.equal(localeRegion("es-419"), "419");
  assert.equal(localeRegion("en"), null);
});
