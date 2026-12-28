import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

import { motionDevice, motionStubs, resize } from "./settingsMotionHarness.ts";
import {
  loadWithStubs,
  stubImports,
  resetTimedAnimations,
  timedAnimations,
} from "../perf/renderHarness.ts";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const phone: {
  enabled: boolean;
  wifi: boolean;
  disclosure?: { title: string; value: string; expanded: boolean; onToggle: () => void };
} = { enabled: true, wifi: true };
Object.assign(globalThis, { __settingsAlignment: phone });

const followModules = [import.meta.resolve("../app/settings/followed-artists.tsx")];
const [{ default: FollowedArtistsScreen }] = await loadWithStubs<
  [typeof import("../app/settings/followed-artists.tsx")]
>(
  followModules as never,
  {
    ...stubImports(followModules, /^(?:react|@wave\/core)$/, {
      "@wave/core": {
        followSearchLine: `() => null`,
        listMounts: `({count}) => count`,
      },
      "@tabler/icons-react-native/IconChevronDown": { default: `"chevron-down"` },
      "@tabler/icons-react-native/IconChevronUp": { default: `"chevron-up"` },
      "@legendapp/list/reanimated": {
        AnimatedLegendList:
          "({ListHeaderComponent,data,renderItem,ListFooterComponent}) => [ListHeaderComponent,...data.map(item=>renderItem({item})),ListFooterComponent]",
      },
      "react-native": { View: `"view"`, useWindowDimensions: `() => ({height: 1000})` },
      "@/components/Text": { Text: `"text"` },
      "@/components/TextButton": { TextButton: `"button"` },
      "@/components/SettingsSwitch": { SettingsSwitch: `"switch"` },
      "@/catalog/Hairline": { Hairline: `"hairline"` },
      "@/localisation/localisation": {
        useLocalisation: `() => ({strings:{settings:{preferences:"Preferences",followSettingsHead:"Follow settings",followedArtists:"Followed artists",followedArtistsListHead:"Following",youArentFollowingAnyArtistsYet:"No follows"},followArtistSearch:{placeholder:"Find artists"},shows:{newReleases:"New releases",newReleasesAndShowsIn:country=>"New releases and shows in "+country,phoneRegion:"your country"}}})`,
        currentLocalisation: `() => ({strings:{library:{couldntOpenArtist:"error"}}})`,
      },
      "@/lib/legendListRef": { useLegendListRef: `() => null` },
      "@/lib/useListScroll": { useListScroll: `() => ({legendProps:{}})` },
      "@/catalog/grid": { grid: `{margin:0,row:50}` },
      "@/chrome/previewBarRoom": { usePreviewBarRoom: `() => 0` },
      "@/motion/HeldScrollLock": { heldAnimatedListScroll: `"scroll"` },
      "@/library/followArtistSearch": {
        useFollowArtistSearch: `() => ({results:[],failed:false,pending:false})`,
      },
      "@/library/follows": {
        useFollows: `() => [{key:"a",name:"Aster",level:"releases"},{key:"b",name:"Boreal",level:"shows"}]`,
      },
      "@/library/openFollowedArtist": { openFollowedArtist: `async () => {}` },
      "@/lib/renderCost": { useRenderCost: `() => {}` },
      "@/lib/screenTiming": { useScreenContent: `() => {}` },
      "@/lib/stagedCount": { useStagedCount: `count => count` },
      "@/overlay/alert": { showError: `() => {}` },
      "@/search/SearchField": { SearchField: `"search"` },
      "@/settings/FollowCountryRow": { FollowCountryRow: `"country"` },
      "@/settings/FollowLevelIcons": {
        FollowArtistRow: `"follow-row"`,
      },
      "@/settings/FollowSuggestions": {
        FollowSuggestions: `"suggestions"`,
      },
      "@/settings/followCountry": { useFollowCountryName: `() => "Brazil"` },
      "@/settings/followedArtists": {
        useFollowedArtistsEnabled: `() => globalThis.__settingsAlignment.enabled`,
        setFollowedArtistsEnabled: `() => {}`,
      },
      "@/settings/SettingsPage": {
        SECTION_GAP: `8`,
        SettingsEditorScreen: `({children}) => children`,
        SettingsPageRow: `"network-row"`,
        SettingsSectionHeading: `"heading"`,
      },
    }),
    ...motionStubs,
  },
  { compiled: true },
);

const downloadModules = [import.meta.resolve("./DownloadsSettingsSection.tsx")];
const [{ DownloadsSettingsSection }] = await loadWithStubs<
  [typeof import("./DownloadsSettingsSection.tsx")]
>(
  downloadModules as never,
  stubImports(downloadModules, /^(?:react|@wave\/core)$/, {
    "@tabler/icons-react-native/IconChevronDown": { default: `"chevron-down"` },
    "@tabler/icons-react-native/IconChevronUp": { default: `"chevron-up"` },
    "react-native": { View: `"view"` },
    "@/overlay/toast": { showToast: `() => {}` },
    "@/catalog/Hairline": { Hairline: `"hairline"` },
    "@/components/SettingsSwitch": { SettingsSwitch: `"wifi-switch"` },
    "@/localisation/localisation": {
      useLocalisation: `() => ({strings:{settings:{couldntFreeSpace:"error",downloadOnlyOnWifi:"Download only on Wi-Fi",downloadOnlyOnWifiCompact:"Wi-Fi only",downloadOnlyOnWifiOn:"On",downloadOnlyOnWifiOff:"Off",downloadOnlyOnWifiFootnote:"Downloads wait on metered networks."}}})`,
    },
    "./downloadWifiOnly": {
      setDownloadWifiOnly: `() => {}`,
      useDownloadWifiOnly: `() => globalThis.__settingsAlignment.wifi`,
    },
    "./qualityOffers": {
      offerQualityReplacement: `async () => {}`,
      useQualityOffer: `() => null`,
    },
    "./SettingsPage": {
      SECTION_GAP: `8`,
      SettingsNote: `"note"`,
      SettingsSectionHeading: `"heading"`,
      SettingsPageRow: `"network-row"`,
    },
    "@/components/DisclosureSection": {
      DisclosureSection: `({children,expanded,...props}) => { globalThis.__settingsAlignment.disclosure={...props,expanded}; return expanded ? children : null; }`,
    },
  }),
  { compiled: true },
);

test("followed artists show level details and the Aâ€“Z list before suggestions; preferences expand on demand", () => {
  let tree: ReactTestRenderer;
  act(() => {
    tree = create(createElement(FollowedArtistsScreen));
  });
  const root = tree!.root;
  const rows = root.findAllByType("follow-row" as never);
  assert.deepEqual(
    rows.map((row) => row.props.line),
    ["New releases", "New releases and shows in Brazil"],
  );
  assert.deepEqual(
    root
      .findAll((node) => String(node.type) === "follow-row" || String(node.type) === "suggestions")
      .map((node) => String(node.type)),
    ["follow-row", "follow-row", "suggestions"],
  );
  assert.equal(root.findAllByType("country" as never).length, 0);
  act(() => root.findByType("network-row" as never).props.onPress());
  assert.equal(root.findAllByType("country" as never).length, 1);
  act(() => root.findByType("network-row" as never).props.onPress());
  assert.equal(root.findAllByType("country" as never).length, 0);
  act(() => tree!.unmount());
});

test("download network preferences show the Wi-Fi setting state and explain it on expansion", () => {
  for (const [wifi, value] of [
    [true, "On"],
    [false, "Off"],
  ] as const) {
    phone.wifi = wifi;
    let tree: ReactTestRenderer;
    act(() => {
      tree = create(createElement(DownloadsSettingsSection));
    });
    const root = tree!.root;
    assert.equal(root.findAllByType("wifi-switch" as never).length, 0);
    assert.equal(phone.disclosure?.title, "Wi-Fi only");
    assert.equal(phone.disclosure?.value, value);
    assert.equal(phone.disclosure?.expanded, false);
    act(() => phone.disclosure?.onToggle());
    assert.equal(root.findAllByType("wifi-switch" as never).length, 1);
    assert.equal(phone.disclosure?.expanded, true);
    assert.equal(
      root.findByType("note" as never).props.children,
      "Downloads wait on metered networks.",
    );
    act(() => tree!.unmount());
  }
});

test("opening and reversing preferences moves the list under the same search field", () => {
  for (const reduced of [false, true]) {
    motionDevice.reduced = reduced;
    let tree!: ReactTestRenderer;
    act(() => {
      tree = create(createElement(FollowedArtistsScreen));
    });
    const search = () => tree.root.findByType("search" as never);
    const field = search();
    const toggle = () => act(() => tree.root.findByType("network-row" as never).props.onPress());
    resetTimedAnimations();
    resize(tree.root, 0);
    assert.equal(timedAnimations(), 0);
    toggle();
    resize(tree.root, 190);
    toggle();
    resize(tree.root, 0);
    assert.equal(timedAnimations(), reduced ? 0 : 2);
    assert.ok(field === search());
    act(() => tree.unmount());
  }
});
