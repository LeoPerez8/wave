import { useState } from "react";
import type { FollowRelease } from "@wave/core";
import { useLocalisation } from "@/localisation/localisation";
import { showMessage } from "@/overlay/alert";
import { playNewReleases } from "./playNewReleases";

/** The Play on New from Artists You Follow's header, and whether it is still reading. */
export function usePlayNewReleases(title: string, cards: readonly FollowRelease[]) {
  const { strings } = useLocalisation();
  const [busy, setBusy] = useState(false);
  const play = () => {
    if (busy) return;
    setBusy(true);
    let shown = false;
    const done = () => {
      if (shown) return;
      shown = true;
      setBusy(false);
    };
    // The button frees once this play's first release plays; the rest keep joining the queue.
    void playNewReleases(cards, done)
      .then((played) => {
        if (!played) void showMessage(title, strings.newReleases.noAnswer);
      })
      .catch(() => showMessage(title, strings.newReleases.noAnswer))
      .finally(done);
  };
  return { busy, play };
}
