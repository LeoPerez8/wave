import type { nowPlayingRelatedMount } from "@wave/core";
import { Activity } from "react";
import { StyleSheet } from "react-native";

import type { NativeYtSong } from "@/native/waveYtMusic";
import type { PlaybackState } from "@/playback/Player";

import type { GroundColors } from "./Background";
import { ArrivingPart } from "./playerMorph";
import { RelatedPanel } from "./RelatedPanel";
import { usePlayingVideoId } from "./relatedSongs";
import { RelatedView } from "./RelatedView";
import type { ScreenPages } from "./ScreenPages";
import { useKeptRelated } from "./useKeptRelated";

/**
 * Related over Now Playing's pages, mounted as [mount] says (Core's `nowPlayingRelatedMount`). The
 * songs it loaded stay for the song playing (`useKeptRelated`, #3495): warm, drawn below the
 * screen; past that in a hidden `Activity`, which keeps what React built and drops its effects
 * (every subscription) and its native views. The next open shows them instead of building them.
 * It holds the song's video id too, so a Library read answering renders only this.
 */
export function RelatedScreen({
  item,
  trackId,
  ytSong,
  mount,
  pages,
  ground,
}: {
  item: NonNullable<PlaybackState["item"]>;
  trackId: string | null;
  ytSong: NativeYtSong | null;
  mount: ReturnType<typeof nowPlayingRelatedMount>;
  pages: ScreenPages;
  ground: GroundColors;
}) {
  const { reads } = mount;
  const { videoId, findAgain } = usePlayingVideoId(reads ? trackId : null, ytSong);
  const kept = useKeptRelated(reads, trackId, videoId);
  if (!mount.panel && kept === undefined) return null;
  return (
    <Activity mode={mount.panel ? "visible" : "hidden"} name="Related">
      <ArrivingPart when="screen" pointerEvents="box-none" style={StyleSheet.absoluteFill}>
        <RelatedPanel pages={pages} ground={ground}>
          <RelatedView
            item={item}
            // Until the drag, what is kept or the loading look: nothing is read from YouTube Music.
            videoId={reads ? videoId : kept}
            findAgain={findAgain}
            pages={pages}
            inUse={reads}
          />
        </RelatedPanel>
      </ArrivingPart>
    </Activity>
  );
}
