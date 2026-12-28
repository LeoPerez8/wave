import { formatNumber } from "../formatting.ts";
import { plural } from "../plural.ts";

/**
 * A YT Music download as rows and Settings › Downloads show it (`ytDownloadLine`,
 * `queuedDownloadsSummary`, `downloadsSummary`).
 */
export const downloadStatusEn = {
  queued: "Waiting to download",
  validating: "Checking the download",
  downloading: "Downloading",
  downloadingPercent: (percent: number) => `Downloading · ${percent}%`,
  saving: "Saving to the Library",
  done: "In the Library",
  /** Why a download failed, by `YtDownloadFailure`. */
  failures: {
    offline: "Download failed: offline",
    failed: "Download failed",
    timedOut: "Download failed",
    noFolder: "Download failed: no music folder",
    storage: "Download failed: couldn't save the file",
    account: "Download failed",
    accountRejected: "Download failed",
    unreachable: "Download failed",
    unavailable: "Download failed",
    noSource: "Turn on YT Music in Settings",
    ytUnavailable: "This song is unavailable on YouTube Music",
    notFound: "Not found online",
  },
  /** While YouTube downloads are paused (`ytThrottleNotice`). */
  youtubePaused: (minutes: number) =>
    `Paused: YouTube is limiting downloads. Next try in ${formatNumber("en", minutes)} min`,
  downloadingCount: (n: number) => `${formatNumber("en", n)} downloading`,
  savingCount: (n: number) => `${formatNumber("en", n)} saving`,
  waitingCount: (n: number) => `${formatNumber("en", n)} waiting`,
  /** Download only on Wi-Fi holds the song on a metered network. */
  waitingForWifi: "Waiting for Wi-Fi",
  /** Settings › Downloads' line at the top of its list (`wifiWaitLine`). */
  waitingForWifiCount: (n: number) =>
    `Waiting for Wi-Fi · ${formatNumber("en", n)} ${plural("en", n, { one: "song", other: "songs" })}`,
  failureCount: (n: number) =>
    `${formatNumber("en", n)} ${plural("en", n, { one: "failure", other: "failures" })}`,
  failedSongs: (n: number) =>
    `${formatNumber("en", n)} ${plural("en", n, { one: "song", other: "songs" })} failed`,
};
