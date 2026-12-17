import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { createElement, type ReactElement, type ReactNode } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

import {
  countingReanimated,
  iconStubs,
  loadWithStubs,
  nativeStubs,
  stubModule,
} from "../perf/renderHarness.ts";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

// Keep the cards, menu rows, catalogue and preferences real; replace the overlay and player.
const driverUrl = stubModule(`
  export const driver = {
    overlay: null, closed: 0, shuffled: [], underFinger: undefined, choose: null,
    timer: null, timerSet: [], timerCancelled: 0,
  };
`);
const { driver } = (await import(driverUrl)) as {
  driver: {
    overlay: { render: (close: () => void) => ReactNode } | null;
    closed: number;
    shuffled: string[];
    underFinger: number | undefined;
    choose: ((index: number) => void) | null;
    timer: unknown;
    timerSet: unknown[];
    timerCancelled: number;
  };
};
beforeEach(() => {
  driver.closed = 0;
  driver.shuffled = [];
  driver.underFinger = undefined;
  driver.timer = null;
  driver.timerSet = [];
  driver.timerCancelled = 0;
});
const [
  { useShuffleControl, openShuffleMenu },
  { openChangeSlotMenu },
  { openSleepTimer },
  { savedNowPlayingButtons },
] = await loadWithStubs<
  [
    typeof import("./ShuffleMenu.tsx"),
    typeof import("./ChangeSlotMenu.tsx"),
    typeof import("./SleepTimer.tsx"),
    typeof import("../settings/nowPlayingButtons.ts"),
  ]
>(
  [
    import.meta.resolve("./ShuffleMenu.tsx"),
    import.meta.resolve("./ChangeSlotMenu.tsx"),
    import.meta.resolve("./SleepTimer.tsx"),
    import.meta.resolve("../settings/nowPlayingButtons.ts"),
  ],
  {
    ...nativeStubs(),
    "react-native-gesture-handler": stubModule('export const ScrollView = "gesture-scroll";'),
    "@/catalog/ArtistImage": stubModule(`export const ArtistImage = "ArtistImage";`),
    "@/catalog/Mosaic": stubModule(`export const Mosaic = "Mosaic";`),
    "react-native": stubModule(`
    export const Text = "text", View = "view", Pressable = "pressable", ScrollView = "scroll-view";
    export const TextInput = "text-input";
    export const StyleSheet = { hairlineWidth: 1, absoluteFill: {} };
    export const AppState = { addEventListener: () => ({ remove() {} }) };
  `),
    ...iconStubs({
      IconCheck: "IconCheck",
      IconArrowsShuffle: "ShuffleIcon",
      IconCircleOff: "NoneIcon",
      IconQuote: "LyricsIcon",
      IconListNumbers: "QueueIcon",
      IconRepeat: "RepeatIcon",
      IconZzz: "ZzzIcon",
      IconZzzOff: "ZzzOffIcon",
      IconQrcode: "QrIcon",
      IconClockHour4: "ClockIcon",
      IconClockEdit: "ClockEditIcon",
      IconMusic: "TrackIcon",
      IconMinus: "MinusIcon",
      IconPlus: "PlusIcon",
      IconPlaylistAdd: "AddToPlaylistIcon",
      IconDownload: "DownloadIcon",
      IconShare3: "ShareIcon",
      IconCircleMinus: "DislikeIcon",
      IconLayoutBottombar: "EditButtonsIcon",
    }),
    "@/playback/Player": stubModule(`
    import { driver } from ${JSON.stringify(driverUrl)};
    export const sleepTimerState = { subscribe: () => () => {}, get: () => driver.timer };
    export const positionState = { get: () => ({ at: 0, positionMs: 0, durationMs: null }) };
  `),
    "./playhead": stubModule(`
    const value = initial => ({ get: () => initial });
    export const playhead = { positionMs: value(0), durationMs: value(null), now: value(0), live: value(false) };
    export const isPlayheadLive = () => false;
  `),
    "react-native-reanimated": stubModule(`
    export * from ${JSON.stringify(countingReanimated)};
    export { default } from ${JSON.stringify(countingReanimated)};
    export const useAnimatedProps = () => ({});
    export const useAnimatedReaction = () => {};
    export const useDerivedValue = read => ({ get: read });
  `),
    "react-native-worklets": stubModule(`export const scheduleOnRN = () => {};`),
    "@/perf/perf": stubModule(`export const useRenderCount = () => {};`),
    "@/theme/useThemeColor": stubModule(`export const useThemeColor = () => "#ffffff";`),
    "@/native/waveNative": stubModule(`
    export const phoneLanguages = () => ["en"];
    export const subscribePhoneLanguages = () => () => {};
  `),
    "@/components/SmartShuffleIcon": stubModule(`export const SmartShuffleIcon = "SmartIcon";`),
    "@/components/EvenShuffleIcon": stubModule(`export const EvenShuffleIcon = "EvenIcon";`),
    "@/playback/actionIcons": stubModule(`
    export const ACTION_ICONS = new Proxy({}, { get: () => "ActionIcon" });
  `),
    "@/motion/Press": stubModule(`
    import { createElement } from ${JSON.stringify(import.meta.resolve("react"))};
    export const Press = props => createElement("pressable", props);
  `),
    "@/motion/pressedRect": stubModule(`export const pressedRect = () => null;`),
    "@/motion/entry": stubModule(`export const ENTRY = { riseMs: 180, fadeMs: 100 };`),
    "@/overlay/overlay": stubModule(`
    import { driver } from ${JSON.stringify(driverUrl)};
    export const openOverlay = spec => { driver.overlay = spec; };
  `),
    "@/overlay/useSlideToChoose": stubModule(`
    import { driver } from ${JSON.stringify(driverUrl)};
    export const useSlideToChoose = choose => {
      driver.choose = choose;
      return { underFinger: driver.underFinger, trackEntry: () => undefined, trackList: undefined };
    };
  `),
    "@/playback/actions": stubModule(`
    import { driver } from ${JSON.stringify(driverUrl)};
    export const chooseShuffleKind = async kind => { driver.shuffled.push(kind); };
    export const setSleepTimer = choice => { driver.timerSet.push(choice); };
    export const cancelSleepTimer = () => { driver.timerCancelled++; };
  `),
  },
);

test("Change button uses menu rows and keeps occupied-slot captions, swaps and None", async () => {
  let card: ReactTestRenderer | undefined;
  try {
    openChangeSlotMenu(0);
    card = await drawOverlay();
    const choices = rows(card);
    assert.equal(choices.length, 15);
    assert.equal(choices[0]!.props.accessibilityLabel, "None");
    assert.equal(choices[1]!.props.accessibilityLabel, "Lyrics");
    assert.equal(choices[1]!.props.accessibilityState.selected, true);
    assert.equal(choices[5]!.props.accessibilityLabel, "Add to Playlist, In the footer");
    assert.equal(choices[5]!.props.accessibilityHint, undefined);
    // Each choice wears the glyph its slot shows in edit mode; Shuffle, the chosen kind's.
    assert.deepEqual(rowIcons(card), [
      "NoneIcon",
      "LyricsIcon",
      "QueueIcon",
      "ZzzIcon",
      "QrIcon",
      "AddToPlaylistIcon",
      "DownloadIcon",
      "ShuffleIcon",
      "RepeatIcon",
      "ShareIcon",
      "DislikeIcon",
      "ActionIcon",
      "ActionIcon",
      "ActionIcon",
      "ActionIcon",
    ]);
    for (const text of card.root.findAllByType("text" as never)) {
      assert.match(text.props.className, /text-(body|footnote)/);
    }
    await act(() => choices[5]!.props.onPress());
    assert.deepEqual(savedNowPlayingButtons().slice(0, 2), ["addToPlaylist", "lyrics"]);
    await act(() => card!.unmount());
    openChangeSlotMenu(0);
    card = await drawOverlay();
    await act(() => rows(card!)[0]!.props.onPress());
    assert.equal(savedNowPlayingButtons()[0], null);
    await act(() => card!.unmount());
    openChangeSlotMenu(0);
    card = await drawOverlay();
    assert.equal(rows(card)[0]!.props.accessibilityState.selected, true);
  } finally {
    await act(() => card?.unmount());
  }
});

const openShuffle = () => {
  function Button() {
    const control = useShuffleControl();
    return createElement("button", { onLongPress: control.onLongPress });
  }
  return createElement(Button);
};
const drawOverlay = async () => {
  let renderer: ReactTestRenderer | undefined;
  await act(() => {
    renderer = create(driver.overlay!.render(() => driver.closed++) as ReactElement);
  });
  return renderer!;
};
const rows = (renderer: ReactTestRenderer) => renderer.root.findAllByType("pressable" as never);
/** Each row's icon: the first host element it draws. */
const rowIcons = (renderer: ReactTestRenderer) =>
  rows(renderer).map((row) => {
    const view = row.findAllByType("view" as never)[0]!;
    return String(view.children.find((child) => typeof child !== "string")!.type);
  });

test("Shuffle uses menu rows, keeps its checks and hints, and picks by tap or slide", async () => {
  let button: ReactTestRenderer | undefined;
  let card: ReactTestRenderer | undefined;
  try {
    await act(() => {
      button = create(openShuffle());
    });
    await act(() => button!.root.findByType("button" as never).props.onLongPress());
    card = await drawOverlay();
    assert.deepEqual(
      rows(card).map((row) => row.props.accessibilityLabel),
      ["Real Shuffle", "Smart Shuffle", "Even Shuffle"],
    );
    assert.deepEqual(
      rows(card).map((row) => row.props.accessibilityState.selected),
      [true, false, false],
    );
    assert.equal(card.root.findAllByType("IconCheck" as never).length, 1);
    const labels = card.root
      .findAllByType("text" as never)
      .filter((text) => String(text.props.children).endsWith("Shuffle"));
    assert.equal(labels.length, 3);
    for (const label of labels) assert.match(label.props.className, /text-body/);
    for (const row of rows(card)) assert.ok(row.props.accessibilityHint);
    assert.equal(card.root.findAllByType("ShuffleIcon" as never).length, 1);
    assert.equal(card.root.findAllByType("SmartIcon" as never).length, 1);
    assert.equal(card.root.findAllByType("EvenIcon" as never).length, 1);
    await act(() => rows(card!)[1]!.props.onPress());
    assert.deepEqual(driver.shuffled, ["smart"]);
    assert.equal(driver.closed, 1);
    await act(() => driver.choose!(2));
    assert.deepEqual(driver.shuffled, ["smart", "even"]);
    assert.equal(driver.closed, 2);
  } finally {
    await act(() => {
      card?.unmount();
      button?.unmount();
    });
  }
});

test("A Now Playing slot's shuffle card ends with Edit Buttons, by tap or slide", async () => {
  let card: ReactTestRenderer | undefined;
  let edits = 0;
  try {
    openShuffleMenu(() => edits++);
    card = await drawOverlay();
    assert.deepEqual(
      rows(card).map((row) => row.props.accessibilityLabel),
      ["Real Shuffle", "Smart Shuffle", "Even Shuffle", "Edit Buttons"],
    );
    assert.equal(card.root.findAllByType("EditButtonsIcon" as never).length, 1);
    await act(() => rows(card!)[3]!.props.onPress());
    assert.equal(edits, 1);
    assert.equal(driver.closed, 1);
    await act(() => driver.choose!(3));
    assert.equal(edits, 2);
    assert.deepEqual(driver.shuffled, []);
    await act(() => card!.unmount());
    openShuffleMenu();
    card = await drawOverlay();
    assert.equal(rows(card).length, 3);
    await act(() => driver.choose!(3));
    assert.equal(edits, 2);
  } finally {
    await act(() => card?.unmount());
  }
});

test("Shuffle washes no row but dims the one under a sliding finger, as before", async () => {
  let button: ReactTestRenderer | undefined;
  let card: ReactTestRenderer | undefined;
  try {
    driver.underFinger = 2;
    await act(() => {
      button = create(openShuffle());
    });
    await act(() => button!.root.findByType("button" as never).props.onLongPress());
    card = await drawOverlay();
    assert.deepEqual(
      rows(card).map((row) => row.props.style({ pressed: false }).opacity),
      [1, 1, 0.65],
    );
  } finally {
    await act(() => {
      card?.unmount();
      button?.unmount();
    });
  }
});

test("Sleep timer uses menu rows: durations, Custom, end of track or queue, and Turn Off while one runs", async () => {
  let card: ReactTestRenderer | undefined;
  try {
    openSleepTimer();
    card = await drawOverlay();
    assert.deepEqual(
      rows(card).map((row) => row.props.accessibilityLabel),
      [
        "15 Minutes",
        "30 Minutes",
        "45 Minutes",
        "60 Minutes",
        "Custom…",
        "End of Track",
        "End of Queue",
      ],
    );
    assert.deepEqual(rowIcons(card), [
      "ClockIcon",
      "ClockIcon",
      "ClockIcon",
      "ClockIcon",
      "ClockEditIcon",
      "TrackIcon",
      "QueueIcon",
    ]);
    for (const row of rows(card)) {
      const label = row.findAllByType("text" as never)[0]!;
      assert.match(label.props.className, /text-body/);
    }
    await act(() => rows(card!)[1]!.props.onPress());
    assert.deepEqual(driver.timerSet, [{ type: "minutes", minutes: 30 }]);
    assert.equal(driver.closed, 1);
    await act(() => rows(card!)[5]!.props.onPress());
    assert.deepEqual(driver.timerSet.at(-1), { type: "endOfTrack" });
    // Custom swaps the list for the stepper.
    await act(() => rows(card!)[4]!.props.onPress());
    assert.equal(card.root.findAllByType("ClockIcon" as never).length, 0);
    await act(() => card!.unmount());

    driver.timer = { type: "endOfQueue" };
    openSleepTimer();
    card = await drawOverlay();
    const turnOff = rows(card).at(-1)!;
    assert.equal(turnOff.props.accessibilityLabel, "Turn Off Timer");
    assert.equal(rowIcons(card).at(-1), "ZzzOffIcon");
    await act(() => turnOff.props.onPress());
    assert.equal(driver.timerCancelled, 1);
  } finally {
    await act(() => card?.unmount());
  }
});

test("Sleep timer's card opens under its head, a heading to TalkBack", async () => {
  let card: ReactTestRenderer | undefined;
  try {
    openSleepTimer();
    card = await drawOverlay();
    const heads = card.root
      .findAll((node) => node.props.accessibilityRole === "header")
      .map((node) => node.props.children as unknown);
    assert.ok(heads.includes("Sleep Timer"), `the heads: ${JSON.stringify(heads)}`);
  } finally {
    await act(() => card?.unmount());
  }
});
