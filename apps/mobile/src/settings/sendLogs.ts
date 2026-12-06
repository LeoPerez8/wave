import { readSendLogs, storedSendLogs } from "@wave/core";

import { persistedSetting } from "@/lib/persistedSetting";

/**
 * Send logs to Leo (Settings › Version History): on unless turned off, in every build (Core's
 * `readSendLogs`). Kept on this phone; it never syncs with the Wave account.
 */
const sendLogs = persistedSetting<boolean>({
  key: "settings.sendLogs",
  synced: false,
  read: readSendLogs,
  write: storedSendLogs,
});

export const sendLogsOn = sendLogs.get;
export const setSendLogs = sendLogs.set;
export const useSendLogs = sendLogs.useValue;
