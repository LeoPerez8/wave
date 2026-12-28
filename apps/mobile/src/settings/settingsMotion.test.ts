import assert from "node:assert/strict";
import { test } from "node:test";
import { catalogueOf, WAVE_ACCOUNT_SIGNED_OUT, type WaveAccountState } from "@wave/core";
import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import {
  loadWithStubs,
  resetTimedAnimations,
  stubImports,
  timedAnimations,
} from "../perf/renderHarness.ts";
import { motionDevice, motionStubs, resize } from "./settingsMotionHarness.ts";

const phone = {
  strings: catalogueOf("en"),
  language: "en",
  smart: false,
  beats: 1,
  checking: true,
  account: { ...WAVE_ACCOUNT_SIGNED_OUT, busy: "signingIn" } as WaveAccountState,
};
Object.assign(globalThis, {
  IS_REACT_ACT_ENVIRONMENT: true,
  __settingsPhone: phone,
  __DEV__: false,
});
const modules = [
  "../app/settings/playback.tsx",
  "./WaveAccountSettingsSection.tsx",
  "../app/settings/version-history.tsx",
].map((path) => import.meta.resolve(path));
const [{ default: Playback }, { WaveAccountSettingsSection }, { default: Versions }] =
  await loadWithStubs<
    [
      typeof import("../app/settings/playback.tsx"),
      typeof import("./WaveAccountSettingsSection.tsx"),
      typeof import("../app/settings/version-history.tsx"),
    ]
  >(modules as never, {
    ...stubImports(modules, /^(?:react|@wave\/core)$/, {
      "react-native": { View: '"view"' },
      "@/catalog/Hairline": { Hairline: '"line"' },
      "@/components/Text": { Text: '"text"' },
      "@/settings/BeatJoinPicture": { BeatJoinPicture: '"picture"' },
      "@/settings/ChoiceRow": { ChoiceSection: '"choice"' },
      "@/settings/ytMusic": { useYtMusicEnabled: "()=>false" },
      "@/updates/followedChannel": { useFollowedChannel: "()=>null" },
      "@/lib/screenTiming": { useSettledOnce: "()=>false" },
      "@/catalog/grid": { grid: "{row:56}", CELL: "8" },
      "@/localisation/localisation": { useLocalisation: "()=>globalThis.__settingsPhone" },
      "@/settings/SettingsPage": {
        SettingsPageScreen: '"page"',
        SECTION_GAP: "40",
        SettingsSectionHeading: '"heading"',
        SettingsNote: '"note"',
      },
      "@/components/SettingsSlider": { SettingsSlider: '"slider"' },
      "@/components/SettingsSwitch": { SettingsSwitch: '"toggle"' },
      "@/components/TextButton": { TextButton: '"button"' },
      "./AccountServiceMark": { AccountDisclosure: '"details"', AccountServiceMark: '"mark"' },
      "@/components/DisclosureSection": { DisclosureSection: '"details"' },
      "@/settings/smartCrossfade": {
        useBeatOffset: "()=>globalThis.__settingsPhone.beats",
        useSmartCrossfade: "()=>globalThis.__settingsPhone.smart",
      },
      "./waveAccount": {
        waveAccountAvailable: "true",
        useWaveAccount: "()=>({state:globalThis.__settingsPhone.account})",
      },
      "./AccountPhoto": { AccountPhoto: '"photo"' },
      "@/ytmusic/YtDownloads": { useMissingSongsDownload: "()=>({line:null,summary:null})" },
      "@/updates/appUpdates": { useUpdateUnderWay: "()=>globalThis.__settingsPhone.checking" },
      "@/updates/VersionHistoryStrip": { VersionHistoryStrip: '"strip"' },
      "@/updates/versionHistory": { useVersionHistory: "()=>({status:'loading',releases:null})" },
    }),
    ...motionStubs,
  });

test("seconds and beats swap once per toggle and a beat drag keeps its slider", () => {
  let tree!: ReactTestRenderer;
  const draw = () => act(() => tree.update(createElement(Playback)));
  act(() => {
    tree = create(createElement(Playback));
  });
  resetTimedAnimations();
  resize(tree.root, 90);
  phone.smart = true;
  draw();
  resize(tree.root, 220);
  const slider = () => tree.root.findByType("slider" as never);
  const beat = slider();
  phone.beats++;
  draw();
  resize(tree.root, 220);
  assert.ok(beat === slider());
  assert.equal(slider().props.value, 2);
  phone.smart = false;
  draw();
  resize(tree.root, 90);
  assert.equal(timedAnimations(), 2);
  act(() => tree.unmount());
});

test("sign-in and immediate sign-out resize only the open account", () => {
  let tree!: ReactTestRenderer;
  const draw = () => act(() => tree.update(createElement(WaveAccountSettingsSection)));
  act(() => {
    tree = create(createElement(WaveAccountSettingsSection));
  });
  resetTimedAnimations();
  resize(tree.root, 100);
  phone.account = {
    ...WAVE_ACCOUNT_SIGNED_OUT,
    session: { status: "signedIn", account: { email: "a@example.com", name: "A", photoUrl: null } },
  };
  draw();
  resize(tree.root, 320);
  assert.equal(tree.root.findByType("photo" as never).props.name, "A");
  phone.account = WAVE_ACCOUNT_SIGNED_OUT;
  draw();
  resize(tree.root, 100);
  assert.equal(tree.root.findAllByType("photo" as never).length, 0);
  assert.equal(timedAnimations(), 2);
  act(() => tree.unmount());
});

test("the check strip collapses with its section gap and leaves Updates mounted", () => {
  for (const reduced of [false, true]) {
    motionDevice.reduced = reduced;
    phone.checking = true;
    let tree!: ReactTestRenderer;
    act(() => {
      tree = create(createElement(Versions));
    });
    const updates = () => tree.root.findAllByType("heading" as never)[0];
    const head = updates();
    resetTimedAnimations();
    resize(tree.root, 92);
    phone.checking = false;
    act(() => tree.update(createElement(Versions)));
    resize(tree.root, 0);
    assert.equal(timedAnimations(), reduced ? 0 : 1);
    assert.equal(tree.root.findAllByType("strip" as never).length, 0);
    assert.ok(head === updates());
    act(() => tree.unmount());
  }
});
