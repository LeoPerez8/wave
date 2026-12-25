/** Desktop tests only: what the real `Queue.ts` and `PlayHistory.ts` import, silent, for `loadWithStubs`. */
import { stubModule } from "./reactCompilerBuilds.ts";

export const queueStubs: Readonly<Record<string, string>> = {
  "@/native/waveNative": stubModule(`
    export const WaveNative = new Proxy({}, {
      get: (_, key) => key === "addListener" ? () => ({ remove() {} }) : async () => null,
    });`),
  "@/library/libraryChanges": stubModule(`
    export const onLibraryChange = () => () => {}, onScanFinished = () => () => {};
    export const publishLibraryChange = () => {};`),
  "@/library/goneVideos": stubModule(
    `export const videoGone = () => {}, videoStreamed = () => {};`,
  ),
  "@/library/syncLibraryReads": stubModule(`export const withSyncLibraryReads = effect => effect;`),
  "@/lib/backgroundWork": stubModule(`export const afterFirstSettled = () => () => {};`),
  "@/lib/askForNotifications": stubModule(`export const askForNotifications = () => {};`),
  "@/log/appLog": stubModule(`export const appLog = () => {};`),
  "@/overlay/queuedToast": stubModule(`export const showQueuedToast = () => {};`),
  "@/overlay/toast": stubModule(`
    export const currentToast = { get: () => null };
    export const dismissToast = () => {}, showToast = async () => {};`),
  "@/perf/perf": stubModule(`export const perfMark = () => {}, perfCount = () => {};`),
  "@/settings/dontPlayExplicit": stubModule(
    `export const dontPlayExplicit = () => false, onDontPlayExplicit = () => () => {};`,
  ),
  "@/settings/normalizeVolume": stubModule(
    `export const normalizeVolumeOn = () => false, onNormalizeVolume = () => () => {};`,
  ),
  "@/settings/shuffleKind": stubModule(`export const shuffleKind = () => "real";`),
  "@/settings/ytMusic": stubModule(
    `export const ytMusicEnabled = () => true, subscribeYtMusicEnabled = () => () => {};`,
  ),
  "./notificationStarState": stubModule(
    `export const notificationStarred = { get: () => false, subscribe: () => () => {} };`,
  ),
  "./magicSessionStore": stubModule(
    `export const magicSession = { get: () => null }, saveMagicSession = () => {};`,
  ),
  "react-native": stubModule(
    `export const AppState = { currentState: "active", addEventListener: () => ({ remove() {} }) };`,
  ),
};
