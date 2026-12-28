import { canvasManifest, canvasParams, DOWNLOAD_ARTIST_PHOTOS_SETTING } from "@wave/core";
import ExpoLogBox from "@expo/log-box/LogBox";
import { LoadSkiaWeb } from "@shopify/react-native-skia/lib/module/web";
import { setCanvasOnline } from "./src/canvas/canvasConnectivity";
import { Storage } from "./src/canvas/kvStore";
import { seedDiscoverMix } from "./src/canvas/approvedMix";
import { loadCanvasDatabase } from "./src/canvas/canvasDatabase";
import { canvasFailure } from "./src/canvas/canvasErrors";
import { setCanvasParams } from "./src/canvas/params";
// Scenario layers mount outside the router (kind-cards): load the stylesheet with the boot.
import "./global.css";
import { applyCanvasVariants } from "./src/canvas/variants";

// Expo 58 owns the web overlay separately from react-native-web's no-op LogBox.
ExpoLogBox.ignoreAllLogs();

const show = (error: unknown): void => {
  console.error(error);
  const pre = document.createElement("pre");
  pre.dataset.canvasError = "true";
  pre.style.cssText =
    "position:relative;z-index:99999;white-space:pre-wrap;color:red;font:12px monospace";
  // not UI text: the developer's boot or render error, visible in screenshots
  pre.textContent = error instanceof Error ? (error.stack ?? error.message) : String(error);
  (document.getElementById("root") ?? document.body).prepend(pre);
};
addEventListener("error", (event) => {
  // The ResizeObserver loop notice isn't a failure (`canvasFailure`).
  const failure = canvasFailure(event.error ?? event.message);
  if (failure !== null) show(failure);
});
addEventListener("unhandledrejection", (event) => show(event.reason));

// Hermes allows detached calls; browser timers and animation frames require their receiver.
const globals = globalThis as unknown as Record<string, unknown>;
for (const name of [
  "requestAnimationFrame",
  "cancelAnimationFrame",
  "setTimeout",
  "clearTimeout",
  "setInterval",
  "clearInterval",
  "queueMicrotask",
  "requestIdleCallback",
  "cancelIdleCallback",
]) {
  const original = globals[name];
  if (typeof original === "function") globals[name] = original.bind(globalThis);
}

const boot = async (): Promise<void> => {
  const parsed = canvasParams(location.search);
  if (!parsed.ok) {
    const defaults = canvasParams("");
    if (defaults.ok) applyCanvasVariants(defaults.params);
    throw new Error(JSON.stringify(parsed.error));
  }
  setCanvasParams(parsed.params);
  applyCanvasVariants(parsed.params);
  const synthetic =
    parsed.params.state?.startsWith("approved-") ||
    parsed.params.state?.startsWith("home-most-played-");
  // The launch scan can start its photo pass before a scenario opens and finish it after saveBatch.
  if (synthetic) Storage.setItemSync(DOWNLOAD_ARTIST_PHOTOS_SETTING, "off");
  // Home schedules New releases for you on first focus, before a scenario can take it offline.
  if (parsed.params.state?.startsWith("home-most-played-")) setCanvasOnline(false);
  if (parsed.params.state === "approved-discover-mix") seedDiscoverMix();
  const { CANVAS_SCENARIOS, canvasScenario, runCanvasScenario } =
    require("./src/canvas/scenarios") as typeof import("./src/canvas/scenarios");
  // The gallery and the smoke read the compiled registry, so a new scenario needs no second list.
  document.documentElement.dataset.canvasManifest = JSON.stringify(
    canvasManifest(CANVAS_SCENARIOS),
  );
  const scenario = canvasScenario(parsed.params.state);

  const { AppState, AccessibilityInfo, LogBox } =
    require("react-native") as typeof import("react-native");
  // A browser has no hardware Back; react-native-web logs an error for every listener. App
  // imports compile to this export module, not to the object `react-native` hands back here.
  const { default: BackHandler } = require("react-native-web/dist/exports/BackHandler") as {
    default: typeof import("react-native").BackHandler;
  };
  BackHandler.addEventListener = (() => ({
    remove: () => {},
  })) as typeof BackHandler.addEventListener;
  LogBox.ignoreAllLogs();
  const a11y = AccessibilityInfo as unknown as Record<string, unknown>;
  a11y.sendAccessibilityEvent ??= () => {};
  a11y.announceForAccessibilityWithOptions ??= () => {};
  a11y.getRecommendedTimeoutMillis ??= async (original: number) => original;
  const addAppStateListener = AppState.addEventListener.bind(AppState);
  AppState.addEventListener = ((type: string, listener: never) =>
    type === "change" || type === "memoryWarning"
      ? addAppStateListener(type, listener)
      : { remove: () => {} }) as typeof AppState.addEventListener;

  const weights = {
    "300Light": 300,
    "400Regular": 400,
    "500Medium": 500,
    "600SemiBold": 600,
    "700Bold": 700,
    "800ExtraBold": 800,
  };
  const style = document.createElement("style");
  style.textContent = Object.entries(weights)
    .map(
      ([file, weight]) =>
        `@font-face{font-family:Inter;font-weight:${weight};src:url(/canvas/data/fonts/Inter_${file}.ttf)}`,
    )
    // A TextInput on the phone draws no focus ring; the browser's would show on every focused field.
    .concat("input:focus,textarea:focus{outline:none}")
    .join("");
  document.head.append(style);
  await Promise.all(
    Object.values(weights).map((weight) => document.fonts.load(`${weight} 16px Inter`)),
  );
  await Promise.all([
    LoadSkiaWeb({ locateFile: () => "/canvas/data/canvaskit.wasm" }),
    loadCanvasDatabase(synthetic ? { ...parsed.params, db: "empty" } : parsed.params),
  ]);
  const { endStackTransitions } =
    require("./src/canvas/stackTransitions") as typeof import("./src/canvas/stackTransitions");
  endStackTransitions();
  require("expo-router/entry");
  if (scenario !== null) await runCanvasScenario(scenario, parsed.params);
  document.documentElement.dataset.canvasReady = "true";
};
void boot().catch(show);
