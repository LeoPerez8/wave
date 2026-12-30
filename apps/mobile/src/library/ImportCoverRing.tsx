import { importRing } from "@wave/core";

import { FadingCoverRing } from "@/catalog/CoverRing";

import { useImportProgress } from "./importProgress";

/**
 * An importing playlist's ring over its cover of side [cover] on its page
 * (Core's `importRing`). Place it inside a box the size of the cover. Only it
 * draws again as the import moves.
 */
export function ImportCoverRing({ playlistId, cover }: { playlistId: number; cover: number }) {
  return (
    <FadingCoverRing
      owner={playlistId}
      ring={importRing(useImportProgress(playlistId))}
      cover={cover}
    />
  );
}
