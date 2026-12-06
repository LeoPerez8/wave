import { readLogUploadCursor, storedLogUploadCursor } from "@wave/core";
import { AppState } from "react-native";

import { persistedSetting } from "@/lib/persistedSetting";
import { WaveAccount } from "@/native/waveAccount";
import { WaveAppLog } from "@/native/waveAppLog";
import { sendLogsOn } from "@/settings/sendLogs";

import { appLog, appLogHeader, flushAppLog } from "./appLog";
import { createLogUploadRunner } from "./logUploadRunner";

/** Where the last upload ended (Core's `LogUploadCursor`), kept on this phone only. */
const cursor = persistedSetting({
  key: "log.uploadCursor",
  synced: false,
  read: readLogUploadCursor,
  write: (value) => (value === null ? null : storedLogUploadCursor(value)),
});

/** How long after launch the crash check waits, so it never competes with the first screen. */
const LAUNCH_DELAY_MS = 20_000;

const runner = createLogUploadRunner({
  enabled: sendLogsOn,
  signedIn: async () => (await WaveAccount.session()).status === "signedIn",
  flush: () => flushAppLog(true),
  read: () => WaveAppLog?.read() ?? Promise.resolve(""),
  header: () => appLogHeader(Date.now()),
  send: (body) => {
    const upload = WaveAppLog?.upload;
    if (upload === undefined) return Promise.reject(new Error("This build can't upload its log"));
    return upload.call(WaveAppLog, body);
  },
  cursor: { get: cursor.get, set: cursor.set },
  warn: (message) => appLog("warn", "WaveLogUpload", message),
});

/**
 * Starts the app log's uploads (docs/spec.md, "App log"): at each trip to the background, and
 * once soon after launch when the last session ended in a crash. A build whose native log can't
 * upload starts nothing.
 */
export const startLogUploads = (): (() => void) => {
  if (WaveAppLog?.upload === undefined) return () => {};
  const subscription = AppState.addEventListener("change", (state) => {
    if (state === "background") void runner.background();
  });
  const timer = setTimeout(() => void runner.launched(), LAUNCH_DELAY_MS);
  return () => {
    subscription.remove();
    clearTimeout(timer);
  };
};
