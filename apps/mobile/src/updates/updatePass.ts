import {
  UPDATE_PASS_HEADER,
  WAVE_UPDATES_ORIGIN,
  readUpdatePass,
  type WaveSession,
} from "@wave/core";
import * as Effect from "effect/Effect";
import Constants from "expo-constants";
import * as Updates from "expo-updates";

import { persistedSetting } from "@/lib/persistedSetting";
import { appLog } from "@/log/appLog";
import { WaveAccount } from "@/native/waveAccount";
import { askWaveService } from "@/sync/askWaveService";

import { APK_CHANNEL, betaTesterChoice, followedChannel } from "./followedChannel";
import { createRetryableReadiness } from "./updatePassReady";
import { createUpdatePassRunner } from "./updatePassRunner";

const kept = persistedSetting({
  key: "updates.accountPass",
  read: (stored) => {
    if (stored === null) return null;
    try {
      const value = JSON.parse(stored) as { account?: unknown; pass?: unknown } | null;
      const pass = readUpdatePass(value?.pass);
      return typeof value?.account === "string" && pass !== null
        ? { account: value.account, pass }
        : null;
    } catch {
      return null;
    }
  },
  write: (value) => (value === null ? null : JSON.stringify(value)),
});

const runner = createUpdatePassRunner({
  now: Date.now,
  requestPass: () => askWaveService("/v1/update-pass"),
  kept,
  apkChannel: APK_CHANNEL,
  followedChannel,
  channelChosen: () => betaTesterChoice.get() !== null,
  passesAccepted: Constants.expoConfig?.updates?.url === `${WAVE_UPDATES_ORIGIN}/v1/manifest`,
  setExpoHeaders: (headers) => {
    if (Updates.isEnabled) Updates.setUpdateRequestHeadersOverride(headers);
  },
  warn: (message) => appLog("warn", "WaveUpdates", message),
});

let heard = false;
let listening = false;
const changed = (session: WaveSession) => {
  heard = true;
  runner.accountChanged(session.status === "signedIn" ? session.account.email : null);
};

const followAccount = createRetryableReadiness(
  () => {
    if (!listening) {
      listening = true;
      WaveAccount.addListener("onSessionChanged", (session) => {
        changed(session);
        void runner.refresh();
      });
    }
    return WaveAccount.session().then((session) => {
      if (!heard) changed(session);
    });
  },
  // Replace any override left by a previous JS runtime before making a public check.
  runner.channelChanged,
);

/** Tells Expo which channel this phone follows, at once: its next cold start goes by it. */
export const tellExpoFollowedChannel = runner.channelChanged;

/** Let the first request use a pass if sync answers promptly. Renewal can finish in the background. */
export const prepareUpdatePass = (): Promise<void> =>
  Effect.runPromise(
    Effect.promise(async () => {
      await followAccount();
      const refreshing = runner.refresh();
      if (!runner.hasPass()) await refreshing;
    }).pipe(Effect.timeoutOption("3 seconds"), Effect.asVoid),
  );

export const withExpoUpdatePass = async <T>(request: () => Promise<T>): Promise<T> => {
  await prepareUpdatePass();
  return runner.withExpoHeaders(request);
};

export const fetchUpdateService = async (url: string, signal: AbortSignal): Promise<Response> => {
  await prepareUpdatePass();
  const headers = runner.headersFor(url);
  return fetch(url, {
    signal,
    headers,
    ...(UPDATE_PASS_HEADER in headers && { redirect: "error" }),
  });
};
