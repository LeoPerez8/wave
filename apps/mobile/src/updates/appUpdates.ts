/**
 * Over-the-air updates arriving unnoticed (docs/spec.md, Build and CI): connects the update runner
 * to `expo-updates`, the phone's state and the app log. Wave asks when it comes to the front or
 * leaves it, and in the background when the player changes; it holds no timer.
 */
import {
  acceptsUpdate,
  apkForChannel,
  formatStorageSize,
  latestApkUrl,
  nativeUpdateIsNew,
  playerKeepsPlaying,
  readLatestApk,
  readSignedApk,
  type InstallAccess,
  type LatestApk,
  type NativeUpdate,
  type UpdateButtonLook,
  type UpdateNetwork,
  type UpdateNotice,
  type UpdateState,
} from "@wave/core";
import * as Effect from "effect/Effect";
import Constants from "expo-constants";
import * as Updates from "expo-updates";
import { useSyncExternalStore } from "react";
import { AppState } from "react-native";

import { persistedSetting } from "@/lib/persistedSetting";
import { currentLocalisation } from "@/localisation/localisation";
import { appLog, flushAppLogNow } from "@/log/appLog";
import { connectivityNow } from "@/native/waveNative";
import { WaveSelfInstall } from "@/native/waveSelfInstall";
import { confirmAction } from "@/overlay/alert";
import { showToast } from "@/overlay/toast";
import { playbackState } from "@/playback/Player";
import { prepareReload, reloadFailed } from "@/playback/reloadResume";

import { followedChannel } from "./followedChannel";
import { RUNNING_VERSION } from "./runningVersion";
import { createUpdateRunner } from "./updateRunner";
import { freeTurnEffect } from "@/lib/backgroundWork";
import { namedWork } from "@/lib/stepped";
import {
  fetchUpdateService,
  prepareUpdatePass,
  tellExpoFollowedChannel,
  withExpoUpdatePass,
} from "./updatePass";

/** How long the service gets to say which APK is the newest. */
const APK_CHECK_TIMEOUT = "15 seconds";

const keptTime = (key: string) =>
  persistedSetting<number | null>({
    key,
    read: (stored) => {
      const at = stored === null ? NaN : Number(stored);
      return Number.isFinite(at) ? at : null;
    },
    write: (at) => (at === null ? null : String(at)),
  });

const lastCheckAt = keptTime("updates.lastCheckAt");
const lastApkAttempt = persistedSetting<UpdateState["lastApkAttempt"]>({
  key: "updates.lastApkAttempt",
  read: (stored) => {
    const separator = stored?.lastIndexOf(" ") ?? -1;
    if (stored == null || separator < 0) return null;
    const at = Number(stored.slice(separator + 1));
    return Number.isFinite(at) ? { version: stored.slice(0, separator), at } : null;
  },
  write: (attempt) => (attempt === null ? null : `${attempt.version} ${attempt.at}`),
});

/** The version last swiped off the update pill. A newer one has another name, so it shows. */
const ignoredApkVersion = persistedSetting<string | null>({
  key: "updates.ignoredApkVersion",
  read: (stored) => stored,
  write: (version) => version,
});

/** A metered Wi-Fi counts as mobile data, which only Android's own answer tells. */
let meteredWifi = false;

const network = (): UpdateNetwork => {
  const { online, onMobileData } = connectivityNow();
  if (!online) return "none";
  return onMobileData || meteredWifi ? "metered" : "unmetered";
};

/**
 * Takes a notice in place of its toast while set: the tab card shows "up to date" on its own row
 * (#1801). It returns whether it took the notice; one it leaves becomes a toast as usual.
 */
let noticeTaker: ((notice: UpdateNotice) => boolean) | null = null;

/** Hands the update notices to [taker] until the returned function is called. */
export const takeUpdateNotices = (taker: (notice: UpdateNotice) => boolean): (() => void) => {
  noticeTaker = taker;
  return () => {
    if (noticeTaker === taker) noticeTaker = null;
  };
};

/** What the last check found, which the download and the install act on. */
let latestApk: LatestApk | null = null;

const needInstaller = (): NonNullable<typeof WaveSelfInstall> => {
  if (WaveSelfInstall === null) throw new Error("No installer in this build");
  return WaveSelfInstall;
};

const needLatestApk = (): LatestApk => {
  if (latestApk === null) throw new Error("No APK found yet");
  return latestApk;
};

/** Why the answer isn't to be trusted, for the log. Phones install only what CI signed. */
const refuseApk = (why: string): null => {
  appLog("warn", "WaveUpdates", `No native update: ${why}`);
  return null;
};

const fetchLatestApk = (
  url: string,
  installer: NonNullable<typeof WaveSelfInstall>,
): Effect.Effect<LatestApk | null, unknown> =>
  Effect.tryPromise(async (signal) => {
    const channel = followedChannel();
    const response = await fetchUpdateService(url, signal);
    // The channel hasn't published one yet.
    if (response.status === 404) return null;
    if (!response.ok) throw new Error(`The service answered ${response.status}`);
    const signed = readSignedApk((await response.json()) as unknown);
    if (signed === null) return refuseApk("the metadata has no signature");
    const check = await installer.checkApkMetadata(signed.metadata, signed.signature);
    if (check !== "valid") return refuseApk(`the metadata's signature check said ${check}`);
    return readLatestApk(signed.metadata, channel) ?? refuseApk("the signed metadata is unusable");
  }).pipe(Effect.timeout(APK_CHECK_TIMEOUT));

/** Expo asks for a fresh manifest on download, so check both answers. */
const acceptsManifest = (manifest: Updates.Manifest): boolean =>
  acceptsUpdate({
    runningVersion: RUNNING_VERSION,
    channel: followedChannel(),
    offeredVersion: manifestVersion(manifest),
  });

/** The version a manifest's app config names; null when it has none. */
const manifestVersion = (manifest: Updates.Manifest): string | null =>
  "extra" in manifest ? (manifest.extra?.expoClient?.version ?? null) : null;

const checkNative: Effect.Effect<NativeUpdate, unknown> = Effect.suspend(() => {
  const channel = followedChannel();
  const url = latestApkUrl({ manifestUrl: Constants.expoConfig?.updates?.url, channel });
  const installedRuntimeVersion = Updates.runtimeVersion;
  if (WaveSelfInstall === null || url === null || !installedRuntimeVersion) {
    return Effect.succeed<NativeUpdate>("none");
  }
  const installer = WaveSelfInstall;
  return fetchLatestApk(url, installer).pipe(
    Effect.andThen((latest) =>
      Effect.tryPromise(async (): Promise<NativeUpdate> => {
        // A late answer from the channel this phone has left.
        if (followedChannel() !== channel) return "none";
        const apk = apkForChannel({ latest, runningVersion: RUNNING_VERSION, channel });
        latestApk = apk;
        if (apk === null) return "none";
        const installedVersion = await installer.installedVersion();
        if (!nativeUpdateIsNew({ installedRuntimeVersion, installedVersion, latest: apk })) {
          return "none";
        }
        return (await installer.hasApk(apk.version, apk.size)) ? "downloaded" : "available";
      }),
    ),
  );
});

/** It can only change while Wave is away, so it's read then and not at every player change. */
let installAccess: InstallAccess = "needsPermission";

/** Keeps the last answers when the phone gives none. */
const refreshInstallAccess = async (): Promise<void> => {
  try {
    installAccess = (await WaveSelfInstall?.installAccess()) ?? "needsPermission";
    meteredWifi = (await WaveSelfInstall?.networkIsMetered()) ?? false;
  } catch (error) {
    appLog("warn", "WaveUpdates", `Couldn't read the install access: ${String(error)}`);
  }
};

const downloadLatestApk = (allowMetered: boolean): Effect.Effect<boolean, unknown> =>
  Effect.tryPromise(() => {
    const { url, version, size, sha256 } = needLatestApk();
    return needInstaller().downloadApk(url, version, size, sha256, allowMetered);
  });

const askMobileData = (): Promise<boolean> => {
  const { strings, language } = currentLocalisation();
  const text = strings.appUpdates;
  return confirmAction({
    title: text.mobileDataTitle,
    message: text.mobileDataMessage(formatStorageSize(needLatestApk().size, language)),
    action: { label: text.download },
    dismissLabel: text.notNow,
  });
};

const runner = createUpdateRunner({
  client: {
    check: Effect.tryPromise(() => withExpoUpdatePass(Updates.checkForUpdateAsync)).pipe(
      Effect.map((result) => result.isAvailable && acceptsManifest(result.manifest)),
    ),
    download: Effect.tryPromise(() => withExpoUpdatePass(Updates.fetchUpdateAsync)).pipe(
      Effect.map(
        (result) =>
          (result.isNew && acceptsManifest(result.manifest)) || result.isRollBackToEmbedded,
      ),
    ),
    apply: Effect.tryPromise(async () => {
      // Install Now reloads with music playing: in case the player stops, its place is written and
      // the next launch plays the queue again.
      const { saveFixSongsForReload, forgetFixSongsReload } =
        await import("@/library/findLyricsAndGenre");
      await prepareReload({ playing: playerKeepsPlaying(playbackState.get()), now: Date.now() });
      // The restart takes the waiting lines with it.
      flushAppLogNow();
      try {
        await saveFixSongsForReload();
        await Updates.reloadAsync();
      } catch (error) {
        reloadFailed();
        forgetFixSongsReload();
        throw error;
      }
    }),
    checkNative,
    downloadApk: downloadLatestApk,
    askMobileData: Effect.tryPromise(askMobileData),
    // Coming back from Android's screen brings Wave to the front, which asks the policy again.
    openInstallPermission: Effect.try(() => needInstaller().openPermissionScreen()),
    installApk: Effect.tryPromise(() => {
      const installer = needInstaller();
      // The install takes the waiting lines with it.
      flushAppLogNow();
      const { version, sha256 } = needLatestApk();
      return installer.install(version, sha256);
    }),
    offeredApkVersion: () => latestApk?.version ?? null,
  },
  surroundings: () => ({
    network: network(),
    playing: playerKeepsPlaying(playbackState.get()),
    visible: AppState.currentState === "active",
    installAccess,
  }),
  now: Date.now,
  lastCheckAt,
  lastApkAttempt,
  log: (level, message) => appLog(level, "WaveUpdates", message),
  report: (notice) => {
    if (noticeTaker?.(notice) === true) return;
    void showToast(currentLocalisation().strings.appUpdates[notice]);
  },
  answered: freeTurnEffect.pipe(namedWork("update check")),
});

WaveSelfInstall?.addListener("onApkDownloadProgress", ({ percent }) =>
  runner.downloadProgress(percent),
);
WaveSelfInstall?.addListener("onInstallRefused", ({ version }) => runner.installRefused(version));
WaveSelfInstall?.addListener("onInstallAbandoned", ({ failed }) => runner.installAbandoned(failed));

const reconsiderWithFreshAccess = (): void => {
  void refreshInstallAccess().then(runner.reconsider);
};

/**
 * A tap on the "Update the app" pill: installs the downloaded APK now, or opens Android's permission
 * screen first. Nothing installs but from a tap, this one or Install Now's (`tapInstallNow`), or
 * from a pull on Version History or the tab card's check (`pullToCheckForUpdates`), whose check or download becomes one when it
 * ends with Wave still in front.
 */
export const installAppUpdate = (): void => {
  runner.requestInstall();
  reconsiderWithFreshAccess();
};

/**
 * A pull on Version History, or the tab card's check button: a check now, past the 15-minute wait, whose APK it downloads (asking first on
 * mobile data) and installs; or following the APK download under way. With an update ready it does
 * nothing, as Install Now takes that.
 */
export const pullToCheckForUpdates = (): void => {
  runner.pullToCheck();
  reconsiderWithFreshAccess();
};

/**
 * Install Now (Settings' About Wave row, Version History's strip, the tab card): reloads Wave on a ready bundle at once, or does
 * what the "Update the app" pill does for a downloaded APK.
 */
export const tapInstallNow = (): void => {
  runner.tapInstallNow();
  reconsiderWithFreshAccess();
};

/** After Beta tester changed the channel this phone follows. */
export const followNewChannel = (): void => {
  latestApk = null;
  WaveSelfInstall?.stopApk();
  tellExpoFollowedChannel();
  runner.channelChanged();
};

/** What the update action shows: a check running, a download's percentage, or Install Now. */
export const useUpdateButtonLook = (): UpdateButtonLook =>
  useSyncExternalStore(runner.subscribe, runner.buttonLook);

/** Whether the update action shows anything (a check, a download, Install Now), as one value. */
export const useUpdateUnderWay = (): boolean =>
  useSyncExternalStore(runner.subscribe, () => runner.buttonLook() !== "idle");

/** Stops the pill offering the version on offer. A newer one offers itself again. */
export const ignoreAppUpdate = (): void => {
  const version = runner.offeredVersion();
  if (version !== null) ignoredApkVersion.set(version);
};

/** The APK version ready to install at a tap, or null. */
export const useOfferedAppUpdate = (): string | null =>
  useSyncExternalStore(runner.subscribe, runner.offeredVersion);

/** The version swiped off the pill, if any. */
export const useIgnoredAppUpdate = (): string | null => ignoredApkVersion.useValue();

let started = false;

/** Starts following the phone, once per JS runtime; a build with updates off does nothing. */
export const startAppUpdates = (): void => {
  if (started || !Updates.isEnabled) return;
  started = true;
  void prepareUpdatePass();
  let stopFollowingPlayer: (() => void) | null = null;
  const followPlayerIfHidden = (): void => {
    if (AppState.currentState === "active") {
      stopFollowingPlayer?.();
      stopFollowingPlayer = null;
    } else {
      stopFollowingPlayer ??= playbackState.subscribe(runner.reconsider);
    }
  };
  AppState.addEventListener("change", (appState) => {
    followPlayerIfHidden();
    // On the spot, as a quick return could beat the fresh answers and hide that Wave ever left.
    if (appState === "active") {
      void prepareUpdatePass();
      runner.cameToFront();
    } else runner.reconsider();
    reconsiderWithFreshAccess();
  });
  followPlayerIfHidden();
  reconsiderWithFreshAccess();
};
