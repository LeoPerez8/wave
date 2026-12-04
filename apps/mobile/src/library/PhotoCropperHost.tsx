/**
 * Opening a playlist image's crop screen (`framePhoto`): a glass card in the
 * overlay host, so Back and a tap outside close it as they close any card.
 * The screen itself (`PhotoCropper`) loads the first time it opens.
 */
import type { ImageFraming } from "@wave/core";

import { currentLocalisation } from "@/localisation/localisation";
import type { PlaylistPhoto } from "@/native/waveNative";
import { openOverlay, type OverlayHandle } from "@/overlay/overlay";

import { CropScreen } from "./PhotoCropper";
import type { FramePhoto } from "./playlists";

export interface CropRequest {
  readonly photo: PlaylistPhoto;
  readonly framing: ImageFraming;
  readonly done: (framing: ImageFraming | null) => void;
}

/** The crop card that is up, and how to answer it. */
let current: { readonly handle: OverlayHandle; readonly settle: CropRequest["done"] } | null = null;

/**
 * Opens the crop screen on [photo] at [framing]; resolves the framing on Done,
 * null on Cancel, Back or a tap outside.
 */
export const framePhoto: FramePhoto = (photo, framing) =>
  new Promise((resolve) => {
    // A crop screen already up (a second tap) gives way to the new one.
    current?.handle.close();
    current?.settle(null);
    let settled = false;
    const settle: CropRequest["done"] = (chosen) => {
      if (settled) return;
      settled = true;
      if (current?.settle === settle) current = null;
      resolve(chosen);
    };
    const request: CropRequest = {
      photo,
      framing,
      done: (chosen) => {
        settle(chosen);
        handle.close();
      },
    };
    const handle = openOverlay({
      label: currentLocalisation().strings.library.moveAndScale,
      keepsContent: true,
      render: () => <CropScreen request={request} />,
      onDismiss: () => settle(null),
    });
    current = { handle, settle };
  });
