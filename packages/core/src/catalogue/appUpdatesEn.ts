/** The offer of a downloaded APK, and the version line What's New shares with Settings. */
export const appUpdatesEn = {
  updateTheApp: "Update the app",
  ignoreThisUpdate: "Ignore This Update",
  version: (version: string): string => `Version ${version}`,
  installNow: "Install Now",
  downloading: (percent: number): string => `Downloading the update, ${percent}%`,
  upToDate: "Wave is up to date",
  /** The tab card's button that checks now, and Version History's strip while a check runs. */
  checkForUpdates: "Check for updates",
  checking: "Checking for updates…",
  /** Version History's strip while an update waits for Install Now. */
  updateReady: "Update ready",
  bundleOnItsWay: "An update is on its way. It applies once Wave is in the background.",
  checkFailed: "Couldn't check for updates",
  downloadFailed: "Couldn't download the update",
  installFailed: "Couldn't install the update",
  mobileDataTitle: "Download the update on mobile data?",
  mobileDataMessage: (size: string): string =>
    `It downloads about ${size}, and the phone isn't on Wi-Fi.`,
  download: "Download",
  notNow: "Not now",
};
