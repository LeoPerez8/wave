import { useKeepScreenOn } from "@/lib/keepScreenOn";
import { useStoreSelector } from "@/lib/storeSelector";
import { playbackState, type PlaybackState } from "@/playback/Player";
import { useKaraokeOn } from "@/settings/karaoke";

const isPlaying = (state: PlaybackState): boolean => state.isPlaying;

/**
 * Keeps the screen on while Karaoke lights the words (docs/spec.md, "Karaoke"): the lyrics are
 * [inSight] and [synced], Karaoke is on and music plays. It draws nothing, and it is a component
 * so that a pause doesn't re-render the lyrics.
 */
export function KaraokeScreenOn({ inSight, synced }: { inSight: boolean; synced: boolean }) {
  const karaoke = useKaraokeOn();
  const playing = useStoreSelector(playbackState, isPlaying);
  useKeepScreenOn(inSight && synced && karaoke && playing);
  return null;
}
