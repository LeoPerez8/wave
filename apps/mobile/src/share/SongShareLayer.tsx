import { useFlightHeading } from "@/motion/FlightLayer";
import { SHARE_FLIGHT } from "@/nowPlaying/playerCarry";

import { SharePreviewLayer } from "./SharePreviewLayer";
import { SongSharePreview } from "./SongSharePreview";
import { useSongShare } from "./songShare";

/**
 * The song share sheet while one is open (`openSongShare`), over Now Playing
 * and the app. The sheet and its card (and Skia with them) load the first
 * time one opens.
 */
export function SongShareLayer() {
  const content = useSongShare();
  const heading = useFlightHeading(SHARE_FLIGHT);
  return (
    <SharePreviewLayer carries={heading === "to" || heading === "from"}>
      {content === null ? null : (
        <SongSharePreview content={content} leaving={heading === "from"} />
      )}
    </SharePreviewLayer>
  );
}
