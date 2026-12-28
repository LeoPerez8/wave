import type { SongRow } from "@wave/client";
import { lyricsSearchIndex } from "@wave/client/db/schema";
import { geniusStorageKey } from "@wave/client/geniusSource";
import {
  appLyricsTranslationTarget,
  lyricsTranslationRequest,
  songLookup,
  storedGenius,
} from "@wave/core";
import { currentLocalisation } from "@/localisation/localisation";
import { playbackState } from "@/playback/Player";
import { setLyricsTranslationOn } from "@/settings/lyricsTranslation";
import { canvasDatabase } from "./canvasDatabase";
import { Storage } from "./kvStore";

export function playerNoticeFixture() {
  playbackState.set({
    ...playbackState.get(),
    status: "idle",
    error: "Playback failed",
    errorCode: null,
    waitingForConnection: false,
  });
}

/** The page owns its database and fetch. The translation endpoint never leaves the canvas.
 * A failed first request lets Try Again exercise recovery against the same verses. */
export async function translatedLyricsFixture(song: SongRow, fail: boolean) {
  const { language } = currentLocalisation();
  const en = [
    "Low tide in my pocket",
    "Two pebbles in my shoe",
    "The pier is growing longer",
    "Every time I turn to you",
  ];
  const pt = [
    "Maré baixa no meu bolso",
    "Duas pedras no sapato",
    "O cais vai ficando mais comprido",
    "Toda vez que olho pra você",
  ];
  const lines = language === "en" ? pt : en;
  const translated = language === "en" ? en : pt;
  const target = appLyricsTranslationTarget(language);
  const request = lyricsTranslationRequest(lines, target)!;
  const fetchPage = globalThis.fetch;
  globalThis.fetch = async (input, init) => {
    if (String(input) !== request.url) return fetchPage(input, init);
    if (fail) {
      fail = false;
      return new Response(null, { status: 503 });
    }
    return Response.json(translated.map((line) => [line, language === "en" ? "pt" : "en"]));
  };
  const lyrics = lines.join("\n");
  canvasDatabase()
    .db.insert(lyricsSearchIndex)
    .values({ trackId: song.id, lyrics })
    .onConflictDoUpdate({ target: lyricsSearchIndex.trackId, set: { lyrics } })
    .run();
  const lookup = songLookup({ title: song.title, artist: song.artist, album: "", durationMs: 0 });
  if (lookup)
    Storage.setItemSync(
      geniusStorageKey("library:" + song.id),
      storedGenius(lookup, {
        checkedAt: Date.now(),
        match: { id: 1, title: song.title, artist: song.artist, url: "https://genius.com/example" },
        referents: [],
        description: "The words recall a walk along a pier at low tide.",
        translations: { pt: "Os versos lembram um passeio pelo cais na maré baixa." },
      }),
    );
  await setLyricsTranslationOn(true);
}
