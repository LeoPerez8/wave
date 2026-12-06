import { readSendLogs, storedSendLogs } from "@wave/core";
import * as Updates from "expo-updates";

import { persistedSetting } from "@/lib/persistedSetting";

/** The channel this APK follows: `ti` or `main`; null in a local build, which has updates off. */
const channel = (): string | null => (Updates.isEnabled ? (Updates.channel ?? null) : null);

/**
 * Send logs to Leo (Settings › Developer): on by default in `ti` builds, off in `main` and local
 * ones (Core's `readSendLogs`). Kept on this phone; it never syncs with the Wave account.
 */
const sendLogs = persistedSetting<boolean>({
  key: "settings.sendLogs",
  synced: false,
  read: (stored) => readSendLogs(stored, channel()),
  write: storedSendLogs,
});

export const sendLogsOn = sendLogs.get;
export const setSendLogs = sendLogs.set;
export const useSendLogs = sendLogs.useValue;
