import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { iconStubs, loadWithStubs, nativeStubs, stubImports } from "../perf/renderHarness.ts";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true, waveWindowWidth: 320 });

const route = import.meta.resolve("../app/settings/accounts.tsx");
const modules = [
  route,
  ...[
    "SettingsPage",
    "WaveAccountSettingsSection",
    "YtMusicSettingsSection",
    "SpotifySettingsSection",
    "SongLinksSettingsSection",
    "AccountServiceMark",
    "SignInRows",
    "../components/DisclosureSection",
    "../components/DisclosureChevron",
    "../components/StagedSections",
  ].map((name) => import.meta.resolve(`./${name}.tsx`)),
];
const signedOut = '() => ({state: {session:{status:"signedOut"},busy:null,failure:null}})';
const [{ default: Accounts }] = await loadWithStubs<
  [typeof import("../app/settings/accounts.tsx")]
>([route], {
  ...stubImports(
    modules,
    /^(react|@wave\/core)$|SettingsSection$|SettingsPage$|DisclosureSection$|DisclosureChevron$|StagedSections$|AccountServiceMark$|SignInRows$|catalog\/grid$/,
    {
      "@/motion/HeldScrollLock": { HeldAnimatedScrollView: '"scroll"' },
      "@/lib/renderCost": { useSplitRenderCost: "() => null" },
      "@/lib/stagedCount": { useStagedCount: "counts => counts[0]" },
      "@/chrome/previewBarRoom": { usePreviewBarRoom: "() => 0" },
      "@/components/Text": { Text: '"text"' },
      "@/components/TextButton": { TextButton: '"button"' },
      "@/components/SettingsSwitch": { SettingsSwitch: '"switch"' },
      "@/components/ScreenHeader": { ScreenHeader: '"header"' },
      "@/pageGradient/PageGradient": { PageTopGradient: '"gradient"' },
      "@/catalog/Hairline": { Hairline: '"divider"' },
      "@/motion/Press": { Press: '"press"' },
      "@/motion/MotionRows": {
        MotionRows: "({ children }) => children",
        MotionRow: "({ children }) => children",
      },
      "@/motion/MotionSwap": { MotionSwap: "({ children }) => children" },
      "@/motion/MotionSlot": { MotionSlot: "({ children }) => children" },
      "./waveAccount": { useWaveAccount: signedOut, waveAccountAvailable: "true" },
      "./spotifyAccount": { useSpotifyAccount: signedOut },
      "./ytAccount": { useYtAccount: signedOut },
      "./ytMusic": { useYtMusicEnabled: "() => false" },
      "./songLinkHandling": {
        useSongLinkSetup: '() => ({handling:"all",turnOff:[],line:"Open links"})',
      },
    },
  ),
  ...nativeStubs(),
  ...iconStubs({ IconChevronDown: "down", IconChevronUp: "up", IconLink: "link" }),
});

test("Accounts stages four adjacent service rows and moves the open details between dividers", () => {
  let tree!: ReactTestRenderer;
  act(() => {
    tree = create(createElement(Accounts));
  });
  const scroll = tree.root.findByType("scroll" as never);
  const rows = scroll.findAllByType("press" as never);
  assert.deepEqual(
    rows.map((row) => row.props.accessibilityLabel.split(",")[0]),
    ["Wave Account", "YT Music", "Spotify", "Song links"],
  );
  const check = (open: number, dividers: number) => {
    assert.equal(scroll.props.contentContainerStyle.gap, 0);
    assert.equal(scroll.findAllByType("divider" as never).length, dividers);
    assert.deepEqual(
      rows.map((row) => row.props.accessibilityState.expanded),
      rows.map((_, i) => i === open),
    );
  };
  check(-1, 4);
  act(() => rows[2]!.props.onPress());
  check(2, 6);
  act(() => rows[1]!.props.onPress());
  check(1, 6);
  act(() => rows[1]!.props.onPress());
  check(-1, 4);
  act(() => tree.unmount());
});
