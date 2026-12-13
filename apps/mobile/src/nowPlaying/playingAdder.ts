/**
 * MOCK (canvas only, never lands): who added the playing song, and which placement the
 * canvas's `?mock=` parameter asks for.
 */
import type { EntryAdder } from "@wave/core";
import { useMemo } from "react";

import { useQueueAdders } from "@/collaboration/queueAdders";
import { useQueue } from "@/playback/hooks";

export const usePlayingAdder = (): EntryAdder | undefined => {
  const queue = useQueue();
  const current = queue.entries[queue.index];
  const one = useMemo(() => (current === undefined ? [] : [current]), [current]);
  const adders = useQueueAdders(queue.context, one);
  return current === undefined ? undefined : adders.byKey.get(current.key);
};

export const adderMock = (): string =>
  typeof location === "undefined" ? "" : (new URLSearchParams(location.search).get("mock") ?? "");
