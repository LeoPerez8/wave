import { LyricCardPreview } from "./LyricCardPreview";
import { useLyricCard } from "./lyricCard";
import { SharePreviewLayer } from "./SharePreviewLayer";

/**
 * The lyrics card's preview while one is open (`openLyricCard`), over Now
 * Playing. The preview and its card (and Skia with them) load the first time
 * one opens.
 */
export function LyricCardLayer() {
  const content = useLyricCard();
  return (
    <SharePreviewLayer>
      {content === null ? null : <LyricCardPreview content={content} />}
    </SharePreviewLayer>
  );
}
