import {
  createMagicPlayLog,
  readMagicPlays,
  storedMagicPlays,
  type MagicPlayRecord,
} from "@wave/core";

import { persistedSetting } from "@/lib/persistedSetting";
import { appLog, onAppLogExport } from "@/log/appLog";

/**
 * The Magic Queue plays kept on this phone for the early-skip report (#2115): where each came
 * from and whether it was skipped early, never the song. Written on a later turn, as the list
 * holds up to two thousand plays.
 */
const plays = persistedSetting<readonly MagicPlayRecord[]>({
  key: "magicQueue.plays",
  synced: false,
  read: readMagicPlays,
  write: storedMagicPlays,
  asyncWrite: true,
});

/** When the weekly early-skip report was last written. */
const reportedAt = persistedSetting<number | null>({
  key: "magicQueue.earlySkipReportAt",
  synced: false,
  read: (stored) => {
    const at = stored === null ? Number.NaN : Number(stored);
    return Number.isFinite(at) ? at : null;
  },
  write: (at) => (at === null ? null : String(at)),
});

/** The phone's Magic Queue plays and their report, written to the app log weekly and when exported. */
export const magicPlays = createMagicPlayLog({
  load: plays.get,
  save: plays.set,
  reportedAt: reportedAt.get,
  setReportedAt: reportedAt.set,
  log: (line) => appLog("info", "WaveMagicQueue", line),
  now: Date.now,
});

onAppLogExport(magicPlays.report);
