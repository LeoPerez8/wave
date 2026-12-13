/**
 * Listening now (spec #2134): while signed in with the Public profile on, each song that starts
 * here goes to the sync service the moment it starts, from any source, in the foreground or from
 * the playback service (`startServices` starts this in both). Core decides whether it goes
 * (`sendsListeningStarts`) and what it holds (`listeningStart`); this reads the song and makes
 * the call. A start that fails to go is dropped: never queued, never sent again.
 */
import {
  listeningStart,
  listeningStartCall,
  parseTrackId,
  sendsListeningStarts,
  type PlayEvent,
  type PublicOrbitSeed,
} from "@wave/core";
import { sendCollaborationCall } from "@wave/client/sync/collaborationService";

import { LibraryStore } from "@/library/LibraryStore";
import { appRuntime } from "@/library/runtime";
import { WaveAccount } from "@/native/waveAccount";
import { onPlayStarted } from "@/playback/PlayHistory";
import { queuedYtSong, queueTracks } from "@/playback/queueTracks";
import { publicProfileNoticeSeen, publicProfileOn } from "@/settings/publicProfile";

import { waveSignedIn } from "./waveSignedIn";

/** The song [trackId] as the queue knows it, or null when the queue doesn't hold it. */
const seedOf = (trackId: string): PublicOrbitSeed | null => {
  const track = queueTracks.get().get(trackId);
  const ref = parseTrackId(trackId);
  if (track === undefined || ref === null) return null;
  if (ref.kind === "yt") {
    const song = queuedYtSong(track);
    return song === null ? null : { source: "stream", song };
  }
  return {
    source: "library",
    song: {
      id: ref.id,
      title: track.title,
      artist: track.artist,
      album: track.album ?? "",
      durationMs: track.durationMs ?? null,
      discNumber: null,
      trackNumber: null,
    },
  };
};

/** Sends [play]'s song as the account's start, when Core says it goes. */
const send = async (play: PlayEvent): Promise<void> => {
  const gate = {
    signedIn: await waveSignedIn(),
    publicProfile: publicProfileOn(),
    noticeSeen: publicProfileNoticeSeen(),
  };
  if (!sendsListeningStarts(gate)) return;
  const seed = seedOf(play.trackId);
  if (seed === null) return;
  const track =
    seed.source === "library"
      ? (
          await appRuntime.runPromise(
            // oxlint-disable-next-line react/rules-of-hooks -- Effect Service.use resolves a service; it is not a React Hook.
            LibraryStore.use((store) => store.orbitTracks([seed.song.id])),
          )
        ).get(seed.song.id)
      : undefined;
  const start = listeningStart(seed, track);
  if (start === null) return;
  const result = await sendCollaborationCall(WaveAccount, listeningStartCall(start));
  if (result.type === "refused" || result.type === "failed")
    console.log("[wave] The sync service didn't take the song started", { result: result.type });
};

let started = false;

/** Sends each song that starts here while it should; safe to call repeatedly. */
export const startListeningNow = (): void => {
  if (started) return;
  started = true;
  onPlayStarted((play) => {
    send(play).catch((error: unknown) =>
      console.warn("[wave] Couldn't send the song started", error),
    );
  });
};
