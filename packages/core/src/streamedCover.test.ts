import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  VIDEO_ALBUM_COVERS_KEPT,
  coverCandidates,
  savedArtwork,
  barlessCover,
  coverVideoId,
  keepVideoAlbumCover,
  readVideoAlbumCovers,
  sizedCoverUrls,
  storedVideoAlbumCovers,
  streamedCoverShown,
  streamedCoverUrl,
  streamedCoverUrls,
  streamedSongCover,
  videoCoverUrl,
} from "./index.ts";

describe("a streamed song's cover for playback", () => {
  test("a YT Music cover is asked for at the size downloads embed", () => {
    assert.deepEqual(streamedCoverUrls("https://lh3.googleusercontent.com/abc=w120-h120-l90-rj"), [
      "https://lh3.googleusercontent.com/abc=w1200-h1200-l90-rj",
    ]);
    assert.equal(
      streamedCoverUrl("https://lh3.googleusercontent.com/abc=w120-h120-l90-rj"),
      "https://lh3.googleusercontent.com/abc=w1200-h1200-l90-rj",
    );
  });

  test("a video thumbnail is asked for at the largest the video offers, down to the one every video has", () => {
    const thumbnail =
      "https://i.ytimg.com/vi/0fllyJTBsRU/hqdefault.jpg?sqp=-oaymwEWCJADEOEBIAQqCggAEOADGC0guwJIWg&rs=AMzJL3n9";
    assert.deepEqual(streamedCoverUrls(thumbnail), [
      "https://i.ytimg.com/vi/0fllyJTBsRU/hq720.jpg",
      "https://i.ytimg.com/vi/0fllyJTBsRU/maxresdefault.jpg",
      "https://i.ytimg.com/vi/0fllyJTBsRU/mqdefault.jpg",
    ]);
    assert.equal(streamedCoverUrl(thumbnail), "https://i.ytimg.com/vi/0fllyJTBsRU/mqdefault.jpg");
    assert.deepEqual(streamedCoverUrls("https://i.ytimg.com/vi_webp/a-b_c/hq720.webp"), [
      "https://i.ytimg.com/vi/a-b_c/hq720.jpg",
      "https://i.ytimg.com/vi/a-b_c/maxresdefault.jpg",
      "https://i.ytimg.com/vi/a-b_c/mqdefault.jpg",
    ]);
  });

  test("a cover sized by its side is asked for at the large size", () => {
    assert.deepEqual(streamedCoverUrls("https://yt3.ggpht.com/abc=s120-c-k"), [
      "https://yt3.ggpht.com/abc=s1200-c-k",
    ]);
  });

  test("any other cover stays as it is", () => {
    const spotify = "https://i.scdn.co/image/ab67616d00001e02";
    assert.deepEqual(streamedCoverUrls(spotify), [spotify]);
    assert.equal(streamedCoverUrl(spotify), spotify);
  });
});

describe("a streamed song's cover", () => {
  test("is the cover YouTube Music gave it", () => {
    const artworkUrl = "https://lh3.googleusercontent.com/abc=w120-h120-l90-rj";
    assert.equal(streamedSongCover({ videoId: "0fllyJTBsRU", artworkUrl }), artworkUrl);
  });

  test("without one, is its video's thumbnail without letterbox bars, which every video has", () => {
    assert.equal(
      streamedSongCover({ videoId: "0fllyJTBsRU", artworkUrl: null }),
      "https://i.ytimg.com/vi/0fllyJTBsRU/mqdefault.jpg",
    );
    assert.equal(
      streamedSongCover({ videoId: "0fllyJTBsRU", artworkUrl: "" }),
      "https://i.ytimg.com/vi/0fllyJTBsRU/mqdefault.jpg",
    );
    assert.equal(videoCoverUrl("0fllyJTBsRU"), "https://i.ytimg.com/vi/0fllyJTBsRU/mqdefault.jpg");
  });

  test("a letterboxed video thumbnail YouTube Music gave it is swapped for the barless one", () => {
    assert.equal(
      streamedSongCover({
        videoId: "0fllyJTBsRU",
        artworkUrl: "https://i.ytimg.com/vi/0fllyJTBsRU/sddefault.jpg?sqp=abc&rs=def",
      }),
      "https://i.ytimg.com/vi/0fllyJTBsRU/mqdefault.jpg",
    );
  });
});

describe("a stored cover at the size on screen", () => {
  test("YouTube Music's image server is asked for the size, with the stored cover last", () => {
    assert.deepEqual(
      sizedCoverUrls("https://lh3.googleusercontent.com/abc=w120-h120-l90-rj", 900),
      [
        "https://lh3.googleusercontent.com/abc=w900-h900-l90-rj",
        "https://lh3.googleusercontent.com/abc=w120-h120-l90-rj",
      ],
    );
    assert.deepEqual(sizedCoverUrls("https://yt3.ggpht.com/abc=s120-c-k", 240), [
      "https://yt3.ggpht.com/abc=s240-c-k",
      "https://yt3.ggpht.com/abc=s120-c-k",
    ]);
  });

  test("a stored cover as large as the screen needs asks for nothing more", () => {
    const cover = "https://lh3.googleusercontent.com/abc=w120-h120-l90-rj";
    assert.deepEqual(sizedCoverUrls(cover, 120), [cover]);
    assert.deepEqual(sizedCoverUrls(cover, 90), [cover]);
    assert.deepEqual(sizedCoverUrls("https://yt3.ggpht.com/abc=s544", 300), [
      "https://yt3.ggpht.com/abc=s544",
    ]);
  });

  test("no screen asks for more than a download embeds, nor for a fraction of a pixel", () => {
    assert.equal(
      sizedCoverUrls("https://lh3.googleusercontent.com/abc=w120-h120", 2160)[0],
      "https://lh3.googleusercontent.com/abc=w1200-h1200",
    );
    assert.equal(
      sizedCoverUrls("https://lh3.googleusercontent.com/abc=w120-h120", 300.5)[0],
      "https://lh3.googleusercontent.com/abc=w301-h301",
    );
  });

  test("anything else stays as it is", () => {
    for (const url of [
      "https://example.com/cover=w120-h120",
      "https://example.com/cover.jpg",
      "/data/user/0/dev.leoperez.wave/files/artwork/a=s120.jpg",
    ]) {
      assert.deepEqual(sizedCoverUrls(url, 900), [url]);
    }
  });

  test("a video thumbnail is asked for at its 16:9 sizes, which carry no letterbox bars, down to the one every video has", () => {
    // hq720 and maxres both crop to a 720 px square; hq720 is the one more videos have.
    const thumbnail = "https://i.ytimg.com/vi/a-b_c/hqdefault.jpg?sqp=abc&rs=def";
    const large = "https://i.ytimg.com/vi/a-b_c/maxresdefault.jpg";
    const wide = "https://i.ytimg.com/vi/a-b_c/hq720.jpg";
    const small = "https://i.ytimg.com/vi/a-b_c/mqdefault.jpg";
    assert.deepEqual(sizedCoverUrls(thumbnail, 1080), [wide, large, small]);
    assert.deepEqual(sizedCoverUrls(thumbnail, 360), [wide, large, small]);
    assert.deepEqual(sizedCoverUrls(thumbnail, 181), [wide, large, small]);
  });

  test("a list row takes the video's small thumbnail without letterbox bars", () => {
    const thumbnail = "https://i.ytimg.com/vi/a-b_c/hqdefault.jpg?sqp=abc&rs=def";
    const small = "https://i.ytimg.com/vi/a-b_c/mqdefault.jpg";
    assert.deepEqual(sizedCoverUrls(thumbnail, 120), [small]);
    assert.deepEqual(sizedCoverUrls(thumbnail, 180), [small]);
  });

  test("a stored 300 px Spotify album cover is asked for at 640 px when the screen needs more", () => {
    const stored = "https://i.scdn.co/image/ab67616d00001e0224cd1f5c32aa1f9ce1d1d0b0";
    assert.deepEqual(sizedCoverUrls(stored, 900), [
      "https://i.scdn.co/image/ab67616d0000b27324cd1f5c32aa1f9ce1d1d0b0",
      stored,
    ]);
    assert.deepEqual(sizedCoverUrls(stored, 301), [
      "https://i.scdn.co/image/ab67616d0000b27324cd1f5c32aa1f9ce1d1d0b0",
      stored,
    ]);
    assert.deepEqual(sizedCoverUrls(stored, 300), [stored]);
  });

  test("other Spotify images stay as they are", () => {
    for (const url of [
      "https://i.scdn.co/image/ab67616d0000485124cd1f5c32aa1f9ce1d1d0b0",
      "https://i.scdn.co/image/ab67616d0000b27324cd1f5c32aa1f9ce1d1d0b0",
      "https://i.scdn.co/image/ab6761610000e5eb24cd1f5c32aa1f9ce1d1d0b0",
      "https://image-cdn-ak.spotifycdn.com/image/ab67616d00001e0224cd1f5c32aa1f9ce1d1d0b0",
    ]) {
      assert.deepEqual(sizedCoverUrls(url, 900), [url]);
    }
  });
});

describe("a streamed cover without letterbox bars", () => {
  test("a video's 4:3 thumbnails, which carry bars above and below, become its 16:9 one", () => {
    for (const name of ["hqdefault", "sddefault", "default", "0", "hq1"]) {
      assert.equal(
        barlessCover(`https://i.ytimg.com/vi/a-b_c/${name}.jpg?sqp=abc`),
        "https://i.ytimg.com/vi/a-b_c/mqdefault.jpg",
      );
    }
    assert.equal(
      barlessCover("https://i9.ytimg.com/vi_webp/a-b_c/sddefault.webp"),
      "https://i.ytimg.com/vi/a-b_c/mqdefault.jpg",
    );
  });

  test("a 16:9 thumbnail, a square cover and any other image stay as they are", () => {
    for (const url of [
      "https://i.ytimg.com/vi/a-b_c/maxresdefault.jpg",
      "https://i.ytimg.com/vi/a-b_c/hq720.jpg?sqp=abc",
      "https://i.ytimg.com/vi/a-b_c/mqdefault.jpg",
      "https://lh3.googleusercontent.com/abc=w120-h120-l90-rj",
      "content://dev.leoperez.wave.artwork/thumbnail/0123",
    ]) {
      assert.equal(barlessCover(url), url);
    }
  });

  test("a cover names its video only when it's a video thumbnail", () => {
    assert.equal(coverVideoId("https://i.ytimg.com/vi/a-b_c/hqdefault.jpg?sqp=abc"), "a-b_c");
    assert.equal(coverVideoId("https://i.ytimg.com/vi_webp/a-b_c/hq720.webp"), "a-b_c");
    assert.equal(coverVideoId("https://lh3.googleusercontent.com/abc=w120-h120"), null);
    assert.equal(coverVideoId(undefined), null);
  });
});

describe("a video's square album cover", () => {
  const thumbnail = "https://i.ytimg.com/vi/a-b_c/hqdefault.jpg";
  const album = "https://lh3.googleusercontent.com/album=w544-h544";

  test("shows instead of the video's thumbnail once found", () => {
    assert.equal(streamedCoverShown(thumbnail, album), album);
  });

  test("until found, or when the video has none, the thumbnail shows without bars", () => {
    assert.equal(
      streamedCoverShown(thumbnail, undefined),
      "https://i.ytimg.com/vi/a-b_c/mqdefault.jpg",
    );
    assert.equal(streamedCoverShown(thumbnail, null), "https://i.ytimg.com/vi/a-b_c/mqdefault.jpg");
  });

  test("any other cover shows as it is", () => {
    const square = "https://lh3.googleusercontent.com/abc=w120-h120";
    assert.equal(streamedCoverShown(square, album), square);
  });

  test("what was found is kept, a video without one too, and read back as stored", () => {
    let kept = keepVideoAlbumCover(new Map(), "a-b_c", album);
    kept = keepVideoAlbumCover(kept, "none", null);
    const read = readVideoAlbumCovers(storedVideoAlbumCovers(kept));
    assert.deepEqual(
      [...read],
      [
        ["a-b_c", album],
        ["none", null],
      ],
    );
    assert.equal(storedVideoAlbumCovers(new Map()), null);
    assert.deepEqual([...readVideoAlbumCovers(null)], []);
    assert.deepEqual([...readVideoAlbumCovers("not json")], []);
  });

  test("an unreadable stored entry is left out", () => {
    const stored = JSON.stringify({
      version: 1,
      covers: [
        ["a", album],
        [1, album],
        ["b", 2],
        ["c", null],
        ["d", ""],
      ],
    });
    assert.deepEqual(
      [...readVideoAlbumCovers(stored)],
      [
        ["a", album],
        ["c", null],
      ],
    );
  });

  test("past the limit the oldest found is forgotten", () => {
    let kept: ReadonlyMap<string, string | null> = new Map();
    for (let index = 0; index <= VIDEO_ALBUM_COVERS_KEPT; index += 1) {
      kept = keepVideoAlbumCover(kept, `v${index}`, null);
    }
    assert.equal(kept.size, VIDEO_ALBUM_COVERS_KEPT);
    assert.equal(kept.has("v0"), false);
    assert.equal(kept.has(`v${VIDEO_ALBUM_COVERS_KEPT}`), true);
  });
});
test("a snapshot song without artwork has no video thumbnail", () => {
  assert.equal(streamedSongCover({ videoId: "song:42", artworkUrl: null }), undefined);
});

test("saved cover resolution stops at the provider's best size", () => {
  const url = "https://lh3.googleusercontent.com/abc=w120-h120";
  const cover = { url, pixels: 1200, path: "local" };
  assert.equal(
    savedArtwork({ title: "Song", artist: "River" }, url, 1800, [cover], true).answer,
    "local",
  );
  assert.deepEqual(
    coverCandidates(videoCoverUrl("0fllyJTBsRU"), 1200).map((item) => item.size),
    [720, 720, 180],
  );
});
