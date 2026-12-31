/**
 * Now Playing over made-up songs (`madeUpSongs.ts`), to drag it to the Queue and back by hand
 * (#3358): the cover, title and artist travel to the Queue's header whole, over both pages.
 */
import { saveMadeUpSongs, type MadeUpSong } from "./madeUpSongs";
import { nowPlaying, releaseNoticeSaid } from "./screenScenarios";
import type { UntargetedScenario } from "./scenarios";
import { waitForControl } from "./waitFor";

// not UI text: made-up songs, the first four of them what the scenarios play.
const SONGS: readonly (readonly [string, string])[] = [
  ["Night Ferry", "The Harbor Lights"],
  ["Coisa de Domingo", "Ana Moura Lins, Trio Varanda"],
  ["Everything We Left on the Kitchen Table Before the Ferry", "The Harbor Lights Orchestra"],
  ["أغنية الميناء", "أضواء البحر"],
  ["Paper Lanterns", "Ana Moura Lins"],
  ["Second Window", "Coast Radio"],
  ["Slow Elevator", "Mirror Club"],
  ["Low Tide", "Coast Radio"],
  ["Postcards", "June Avenue"],
  ["Varanda", "Trio Varanda"],
  ["Glass Garden", "June Avenue"],
  ["Long Way North", "Coast Radio"],
  ["Violet Lamp", "Mirror Club"],
];

const playing = (at: number, look?: "code" | "paused") => async (): Promise<void> => {
  await releaseNoticeSaid();
  await saveMadeUpSongs(
    "Player to Queue",
    SONGS.map(([title, artist], place): MadeUpSong => ({
      title,
      artist,
      album: `${artist.split(",")[0]!} I`,
      genre: "Indie",
      trackNumber: 1 + place,
      durationMs: (150 + ((place * 37) % 140)) * 1000,
    })),
  );
  await (await import("./madeUpLibrary")).madeUpSongsLookedUp();
  const { canvasDatabase } = await import("./canvasDatabase");
  const ids = SONGS.map(([title]) =>
    Number(canvasDatabase().row("SELECT id FROM tracks WHERE title = ?", [title])?.id),
  );
  const { readLibrary } = await import("./libraryRead");
  const saved = await readLibrary((store) => store.songsWithIds(ids));
  const songs = SONGS.flatMap(([title]) => saved.filter((song) => song.title === title));
  const { playSongs } = await import("@/playback/actions");
  await playSongs(songs, at, { kind: "songs", id: null });
  const { playbackState } = await import("@/playback/Player");
  await waitForControl(() => playbackState.get().item, "The made-up song");
  if (look === "paused") (await import("@/settings/coverGestures")).setCoverGestures(true);
  if (look === "code") {
    const { startParty, partyState } = await import("@/party/party");
    startParty(
      { kind: "wifi", name: "Casa", address: "192.168.0.12" },
      "m5WQ8sbK3dTq0LxZ7fPa2w",
      8417,
    );
    partyState.update((party) => party && { ...party, qrShown: true });
  }
  await nowPlaying();
};

const scenario = (
  name: string,
  shows: string,
  at: number,
  look?: "code" | "paused",
): UntargetedScenario => ({ name, route: "/", shows, target: null, open: playing(at, look) });

export const PLAYER_TO_QUEUE_SCENARIOS: readonly UntargetedScenario[] = [
  scenario("player-to-queue", "Now Playing on a made-up song, to drag to the Queue.", 0),
  scenario("player-to-queue-artists", "The same with two artists and their portraits.", 1),
  scenario("player-to-queue-long", "The same with a title too long for either page.", 2),
  scenario("player-to-queue-rtl", "The same with right-to-left names.", 3),
  scenario("player-to-queue-code", "The same with a party's code over the cover.", 0, "code"),
  scenario("player-to-queue-paused", "The same with a paused cover, stepped back.", 0, "paused"),
];
