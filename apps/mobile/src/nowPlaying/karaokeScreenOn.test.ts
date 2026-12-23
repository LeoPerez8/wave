import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { makeExternalStore } from "@wave/client/externalStore";
import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { loadWithStubs, stubModule } from "../perf/renderHarness.ts";

// Karaoke keeps the screen on (#2658, docs/spec.md "Karaoke") with the window flag Party
// Requests' QR code holds too. `flag` is what the window was last told.

const fixture = {
  flag: false,
  calls: 0,
  playback: makeExternalStore({ isPlaying: true }),
  karaoke: makeExternalStore(true),
  appListeners: new Set<(state: string) => void>(),
  appState: { currentState: "active" },
};
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true, screenOnFixture: fixture });

const react = JSON.stringify(import.meta.resolve("react"));
const [{ KaraokeScreenOn }, { useKeepScreenOn }] = await loadWithStubs<
  [typeof import("./KaraokeScreenOn.tsx"), typeof import("../lib/keepScreenOn.ts")]
>([import.meta.resolve("./KaraokeScreenOn.tsx"), import.meta.resolve("../lib/keepScreenOn.ts")], {
  "react-native": stubModule(`
    const fixture = globalThis.screenOnFixture;
    export const Platform = { OS: "android" };
    export const AppState = {
      get currentState() { return fixture.appState.currentState; },
      addEventListener: (_event, listener) => {
        fixture.appListeners.add(listener);
        return { remove: () => fixture.appListeners.delete(listener) };
      },
    };
  `),
  "@/native/waveNative": stubModule(`
    export const WaveNative = {
      partyScreenAwake: on => {
        globalThis.screenOnFixture.flag = on;
        globalThis.screenOnFixture.calls++;
      },
    };
  `),
  "@/playback/Player": stubModule(
    "export const playbackState = globalThis.screenOnFixture.playback",
  ),
  "@/settings/karaoke": stubModule(`
    import { useSyncExternalStore } from ${react};
    const { karaoke } = globalThis.screenOnFixture;
    export const useKaraokeOn = () => useSyncExternalStore(karaoke.subscribe, karaoke.get);
  `),
});

const appGoes = (state: "active" | "background"): void => {
  fixture.appState.currentState = state;
  for (const listener of fixture.appListeners) listener(state);
};

const view = (props: { inSight: boolean; synced: boolean }) =>
  createElement(KaraokeScreenOn, props);

let tree: ReactTestRenderer | null = null;
const openLyrics = (synced = true): ReactTestRenderer => {
  let opened!: ReactTestRenderer;
  act(() => {
    opened = create(view({ inSight: true, synced }));
  });
  tree = opened;
  return opened;
};

beforeEach(() => {
  act(() => tree?.unmount());
  tree = null;
  fixture.playback.set({ isPlaying: true });
  fixture.karaoke.set(true);
  appGoes("active");
  assert.equal(fixture.flag, false);
  fixture.calls = 0;
});

test("Karaoke keeps the screen on while Lyrics is open and music plays", () => {
  openLyrics();
  assert.equal(fixture.flag, true);
});

test("the phone's timeout returns on pause, and playing on holds the screen again", () => {
  openLyrics();
  act(() => fixture.playback.set({ isPlaying: false }));
  assert.equal(fixture.flag, false);
  act(() => fixture.playback.set({ isPlaying: true }));
  assert.equal(fixture.flag, true);
});

test("the phone's timeout returns when Karaoke is turned off", () => {
  openLyrics();
  act(() => fixture.karaoke.set(false));
  assert.equal(fixture.flag, false);
});

test("the phone's timeout returns when the Queue or Related covers Lyrics, or it closes", () => {
  const opened = openLyrics();
  act(() => opened.update(view({ inSight: false, synced: true })));
  assert.equal(fixture.flag, false);
  act(() => opened.update(view({ inSight: true, synced: true })));
  assert.equal(fixture.flag, true);
  act(() => opened.unmount());
  assert.equal(fixture.flag, false);
});

test("a song without synced lyrics leaves the phone's timeout alone", () => {
  openLyrics(false);
  assert.equal(fixture.calls, 0);
});

test("leaving Wave gives the timeout back, and returning holds the screen again", () => {
  openLyrics();
  appGoes("background");
  assert.equal(fixture.flag, false);
  appGoes("active");
  assert.equal(fixture.flag, true);
});

test("a pause outside Wave still holds when Wave comes back", () => {
  openLyrics();
  appGoes("background");
  act(() => fixture.playback.set({ isPlaying: false }));
  appGoes("active");
  assert.equal(fixture.flag, false);
});

test("Party Requests and Karaoke hold the screen independently", () => {
  // Holds the screen as the party's QR code does.
  const Party = () => {
    useKeepScreenOn(true);
    return null;
  };
  const startParty = (): ReactTestRenderer => {
    let party!: ReactTestRenderer;
    act(() => {
      party = create(createElement(Party));
    });
    return party;
  };

  let party = startParty();
  const lyrics = openLyrics();
  act(() => lyrics.unmount());
  assert.equal(fixture.flag, true, "Karaoke ending leaves the party's hold");
  act(() => party.unmount());
  assert.equal(fixture.flag, false);

  party = startParty();
  openLyrics();
  act(() => party.unmount());
  assert.equal(fixture.flag, true, "the party ending leaves Karaoke's hold");
});
