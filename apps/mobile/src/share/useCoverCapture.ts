import { useEffect, useLayoutEffect, useMemo, useState } from "react";
import { Alert } from "react-native";

import { useSongArtwork, type CoverIdentity } from "@/catalog/songArtwork";
import { useLocalisation } from "@/localisation/localisation";
import { coverCapture, type CoverChoice } from "./coverCapture";

export function useCoverCapture() {
  const { strings } = useLocalisation();
  const [capture] = useState(coverCapture);
  const [retry, setRetry] = useState(0);
  useEffect(() => capture.cancel, [capture]);
  const context = useMemo(
    () => ({
      add: capture.add,
      settle: capture.settle,
      lead: { onReady: capture.onReady, retry },
    }),
    [capture, retry],
  );

  const ask = () =>
    new Promise<CoverChoice>((resolve) => {
      Alert.alert(
        strings.share.missingCover,
        undefined,
        [
          { text: strings.share.close, style: "cancel", onPress: () => resolve("cancel") },
          { text: strings.settings.retry, onPress: () => resolve("retry") },
          { text: strings.share.shareAnyway, onPress: () => resolve("share") },
        ],
        { cancelable: true, onDismiss: () => resolve("cancel") },
      );
    });
  return {
    context,
    prepare: () => capture.prepare(ask, () => setRetry((n) => n + 1)),
  };
}

export function useCardCover(
  content: CoverIdentity & { artworkUri: string | undefined },
  pixels: number,
) {
  const {
    context: { lead },
    prepare,
  } = useCoverCapture();
  const uri = useSongArtwork(content.artworkUri, content, pixels, lead.retry);
  // Invalidate the previous bitmap when a sharper image replaces it.
  // oxlint-disable-next-line react/exhaustive-effect-dependencies
  useLayoutEffect(() => lead.onReady(undefined), [lead, uri]);
  return { uri, prepare, retry: lead.retry, onReady: () => lead.onReady(uri) };
}
