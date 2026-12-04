import { createElement, type ReactNode } from "react";
import { View } from "react-native";
import { canvasLanguage } from "./params";
import { createPlayer } from "./player";
import syncMethods from "./syncMethods.json";

export * from "expo";

const modules = new Map<string, unknown>();
const listeners = new Map<string, Map<string, Set<(event: unknown) => void>>>();
const emit = (name: string, event: string, value: unknown): void => {
  for (const listener of listeners.get(name)?.get(event) ?? []) listener(value);
};
const player = createPlayer((event, value) => emit("WavePlayer", event, value));
const answers: Record<string, (...args: never[]) => unknown> = {
  ...Object.fromEntries(syncMethods.map((method) => [method, () => null])),
  "WaveNative.hasAllFilesAccess": () => true,
  "WaveNative.getDefaultMusicFolder": () => "/Music",
  "WaveNative.startScan": async (scanId: number) => {
    emit("WaveNative", "onScanComplete", {
      scanId,
      filesFound: 0,
      filesRead: 0,
      filesUnchanged: 0,
      cancelled: false,
      durationMs: 0,
    });
  },
  "WaveNative.connectivity": () => ({ online: true, onMobileData: false }),
  "WaveNative.preferredLanguages": () => [canvasLanguage()],
  "WaveNative.backfillMediumCover": async () => true,
  "WaveAccount.session": async () => ({ status: "signedOut" }),
  ...Object.fromEntries(
    Object.entries(player).map(([method, answer]) => [`WavePlayer.${method}`, answer]),
  ),
};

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
export const requireNativeView = nativeView;
export const requireNativeViewManager = nativeView;
