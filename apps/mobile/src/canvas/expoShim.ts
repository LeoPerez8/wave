import { createElement, type ReactNode } from "react";
import { View } from "react-native";
import { canvasWaveSession, onCanvasWaveSession } from "./canvasAccount";
import { canvasConnectivity, onCanvasConnectivity } from "./canvasConnectivity";
import { canvasLanguage, getCanvasParams } from "./params";
import { createPlayer } from "./player";
import { canvasDatabase } from "./canvasDatabase";
import { canvasTextSizes } from "./textScale";
import syncMethods from "./syncMethods.json";

export * from "expo";

const modules = new Map<string, unknown>();
const listeners = new Map<string, Map<string, Set<(event: unknown) => void>>>();
const emit = (name: string, event: string, value: unknown): void => {
  for (const listener of listeners.get(name)?.get(event) ?? []) listener(value);
};
onCanvasWaveSession((session) => emit("WaveAccount", "onSessionChanged", session));
onCanvasConnectivity((state) => emit("WaveNative", "onConnectivityChanged", state));

const player = createPlayer((event, value) => emit("WavePlayer", event, value));
const answers: Record<string, (...args: never[]) => unknown> = {
  ...Object.fromEntries(syncMethods.map((method) => [method, () => null])),
  "WaveNative.beatMethod": () => 1,
  "WaveNative.m4aBeatMethod": () => 1,
  "WaveNative.hasAllFilesAccess": () => true,
  "WaveNative.getDefaultMusicFolder": () => "/Music",
  "WaveNative.subfolders": async (path: string) =>
    path.endsWith("/Music") ? ["Albums", "Live", "Mixes", "Recordings"] : [],
  "WaveNative.startScan": async (scanId: number) => {
    // Leave the launch scan partway through reading for the Library banner.
    if (getCanvasParams().state === "library-scanning") {
      emit("WaveNative", "onScanProgress", {
        scanId,
        phase: "reading",
        filesFound: 420,
        filesRead: 270,
        filesUnchanged: 0,
      });
      return;
    }
    emit("WaveNative", "onScanComplete", {
      scanId,
      filesFound: 0,
      filesRead: 0,
      filesUnchanged: 0,
      cancelled: false,
      durationMs: 0,
    });
  },
  "WaveNative.drawnTextSizes": (fontScale: number, largest: number) =>
    canvasTextSizes(fontScale, largest),
  "WaveNative.songLinkHandling": () => ({
    allowed: true,
    hosts: { "open.spotify.com": 1, "music.youtube.com": 0 },
  }),
  "WaveNative.songLinkOpeners": () => null,
  "WaveNative.connectivity": () => canvasConnectivity(),
  "WaveNative.preferredLanguages": () => [canvasLanguage()],
  "WaveNative.backfillMediumCover": async () => true,
  "WaveNative.replaceOriginalDate": async () => ({ originalDate: "tags" }),
  "WaveNative.readLyrics": async (path: string) => ({
    embedded:
      canvasDatabase().row(
        "select l.lyrics from lyrics_search_index l join tracks t on t.id = l.track_id where t.path = ?",
        [path],
      )?.lyrics ?? null,
    sidecar: null,
  }),
  "WaveAccount.session": async () => canvasWaveSession(),
  "WaveYtMusic.session": async () => ({ status: "signedOut" }),
  "WaveYtMusic.checkSession": async () => ({ status: "signedOut" }),
  // YouTube Music has nothing to say on the canvas: empty answers, never null pages.
  "WaveYtMusic.searchSongs": async () => ({ songs: [], continuation: null }),
  "WaveYtMusic.searchVideos": async () => ({ songs: [], continuation: null }),
  "WaveYtMusic.searchArtists": async () => [],
  "WaveYtMusic.searchAlbums": async () => [],
  "WaveYtMusic.searchCommunityPlaylists": async () => [],
  // Made for you's Global top: the snapshot's songs as the weekly chart (`globalChartFixture.ts`).
  "WaveYtMusic.globalChart": () =>
    import("./globalChartFixture").then((fixture) => fixture.canvasGlobalChart()),
  "WaveSpotify.session": async () => ({ status: "signedOut" }),
  "WaveSpotify.checkSession": async () => ({ status: "signedOut" }),
  "WaveDownloads.jobsSnapshot": async () => [],
  ...Object.fromEntries(
    Object.entries(player).map(([method, answer]) => [`WavePlayer.${method}`, answer]),
  ),
};

// The canvas's Metro config serves this file for `expo`, which the dead-code check can't follow.
// fallow-ignore-next-line unused-export
export const requireNativeModule = <T>(name: string): T => {
  if (!modules.has(name)) {
    const events = new Map<string, Set<(event: unknown) => void>>();
    listeners.set(name, events);
    modules.set(
      name,
      new Proxy(
        {},
        {
          get: (_target, property) => {
            if (property === "then" || typeof property === "symbol") return undefined;
            if (property === "addListener")
              return (event: string, listener: (value: unknown) => void) => {
                const set = events.get(event) ?? new Set();
                set.add(listener);
                events.set(event, set);
                return { remove: () => set.delete(listener) };
              };
            if (property === "removeAllListeners") return (event: string) => events.delete(event);
            const answer = answers[`${name}.${property}`];
            if (answer !== undefined) return answer;
            return (...args: unknown[]) => {
              // not UI text: native call diagnostics in the browser console
              console.log(`[canvas] ${name}.${property}`, args.length);
              return Promise.resolve(null);
            };
          },
        },
      ),
    );
  }
  return modules.get(name) as T;
};
// fallow-ignore-next-line unused-export
export const requireOptionalNativeModule = <T>(_name: string): T | null => null;

/** Native drawing is absent on web; glass uses the browser's backdrop blur and the app's tint. */
const nativeView = (name: string, view?: string) => {
  const glass = name === "WaveGlass" && view === undefined;
  const Stand = (props: Record<string, unknown>) =>
    createElement(
      View,
      {
        style: [
          props.style,
          glass && {
            backgroundColor: props.tintColor,
            borderRadius: props.cornerRadius,
            backdropFilter: `blur(${Number(props.blurRadius ?? 24)}px) saturate(1.6)`,
            overflow: "hidden",
          },
        ] as never,
        pointerEvents: props.pointerEvents as never,
      },
      props.children as ReactNode,
    );
  Stand.displayName = `Canvas(${view ?? name})`;
  return Stand;
};
// fallow-ignore-next-line unused-export
export const requireNativeView = nativeView;
// fallow-ignore-next-line unused-export
export const requireNativeViewManager = nativeView;
