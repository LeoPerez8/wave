import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

import { motionDevice, motionStubs } from "./settingsMotionHarness.ts";
import { loadWithStubs, stubImports } from "../perf/renderHarness.ts";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const phone: {
  enabled: boolean;
  wifi: boolean;
  offset?: number;
  disclosure?: {
    accountHeader?: boolean;
    title: string;
    value: string;
    expanded: boolean;
    onToggle: () => void;
  };
} = { enabled: true, wifi: true };
Object.assign(globalThis, { __settingsAlignment: phone });

const react = `await import(${JSON.stringify(import.meta.resolve("react"))})`;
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
        AnimatedLegendList: `(({createElement, cloneElement}) => ({ListHeaderComponent,data,renderItem,ListFooterComponent}) =>
          createElement("list",null,ListHeaderComponent,data.map(item=>cloneElement(renderItem({item}),{key:item.key})),ListFooterComponent))(${react})`,
      },
      "react-native": {
        View: `"view"`,
        useWindowDimensions: `() => ({height: 1000, width: 320, fontScale: 1})`,
      },
      "@/components/Text": { Text: `"text"` },
      "@/components/TextButton": { TextButton: `"button"` },
      "@/components/titleMenu": { TITLE_CONTROL_OUTDENT: "15" },
      "@/components/UnderlinedTabs": { UnderlinedTabs: `"tabs"` },
      "@/components/SettingsSwitch": { SettingsSwitch: `"switch"` },
      "@/catalog/Hairline": { Hairline: `"hairline"` },
      "@/localisation/localisation": {
        useLocalisation: `() => ({strings:{settings:{preferences:"Preferences",close:"Close",followedArtists:"Followed artists",followedArtistsListHead:"Following",youArentFollowingAnyArtistsYet:"No follows"},followArtistSearch:{placeholder:"Find artists"}}})`,
        currentLocalisation: `() => ({strings:{library:{couldntOpenArtist:"error"}}})`,
      },
      "@/lib/legendListRef": {
        useLegendListRef: `() => ({current:{scrollToOffset:({offset})=>{globalThis.__settingsAlignment.offset=offset}}})`,
      },
      "@/lib/useListScroll": { useListScroll: `() => ({legendProps:{}})` },
      "@/catalog/grid": { CELL: `8`, grid: `{margin:0,row:50}` },
      "@/chrome/previewBarRoom": { usePreviewBarRoom: `() => 0` },
      "@/motion/HeldScrollLock": { heldAnimatedListScroll: `"scroll"` },
      "@/library/followArtistSearch": {
        useFollowArtistSearch: `() => ({
          results:[{key:"b",name:"Boreal"},{key:"c",name:"Cora"}],failed:false,pending:false,
          libraryByKey:new Map([["a",{name:"Aster",thumbPath:"/album.jpg",artworkPath:null}]])
        })`,
        useFollowPortrait: `(artist, local) => local ?? {name:artist.name, imageUrl:"https://portrait/" + artist.name}`,
      },
      "@/library/follows": {
        useFollows: `() => [{key:"a",name:"Aster",level:"releases"},{key:"b",name:"Boreal",level:"shows"}]`,
      },
      "@/library/openFollowedArtist": { openFollowedArtist: `async () => {}` },
      "@/lib/renderCost": { useRenderCost: `() => {}` },
      "@/lib/screenTiming": { useScreenContent: `() => {}`, useScreenSettled: "() => true" },
      "@/settings/artistPhotos": { useArtistPhotosEnabled: "() => true" },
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
      "@/settings/followedArtists": {
        useFollowedArtistsEnabled: `() => globalThis.__settingsAlignment.enabled`,
        setFollowedArtistsEnabled: `() => {}`,
      },
      "@/settings/SettingsPage": {
        SECTION_GAP: `8`,
        SettingsEditorScreen: `(({createElement}) => ({children,actions}) => createElement("page",null,actions,children))(${react})`,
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

test("followed artists switch between underlined tabs and expand preferences in place", () => {
  let tree: ReactTestRenderer;
  act(() => {
    tree = create(createElement(FollowedArtistsScreen));
  });
  const root = tree!.root;
  const rows = root.findAllByType("follow-row" as never);
  assert.equal(rows[0]!.props.image.thumbPath, "/album.jpg");
  assert.equal(rows[1]!.props.image.imageUrl, "https://portrait/Boreal");
  const boreal = rows[1]!.props.follow;
  assert.deepEqual(
    rows.map((row) => row.props.follow.level),
    ["releases", "shows"],
  );
  assert.deepEqual(
    root
      .findAll((node) => String(node.type) === "follow-row" || String(node.type) === "suggestions")
      .map((node) => String(node.type)),
    ["follow-row", "follow-row"],
  );
  const tabs = root.findByType("tabs" as never);
  assert.deepEqual(
    tabs.props.segments.map((segment: { id: string }) => segment.id),
    ["following", "suggestions"],
  );
  assert.equal(root.findAllByType("country" as never).length, 0);
  assert.equal(root.findByType("button" as never).props.label, "Preferences");
  assert.equal(root.findByType("button" as never).props.accessibilityLabel, "Preferences");
  act(() => root.findByType("button" as never).props.onPress());
  assert.equal(root.findAllByType("country" as never).length, 1);
  assert.equal(root.findByType("button" as never).props.label, "Close");
  assert.equal(root.findByType("button" as never).props.accessibilityLabel, "Close");
  assert.equal(phone.offset, 0);
  act(() => root.findByType("button" as never).props.onPress());
  assert.equal(root.findAllByType("country" as never).length, 0);
  act(() => tabs.props.onSelect("suggestions"));
  assert.deepEqual(
    root
      .findAll((node) => String(node.type) === "follow-row" || String(node.type) === "suggestions")
      .map((node) => String(node.type)),
    ["suggestions"],
  );
  const search = root.findByType("search" as never);
  act(() => search.props.onChange("a"));
  assert.equal(root.findAllByType("tabs" as never).length, 0);
  const results = root.findAllByType("follow-row" as never);
  assert.deepEqual(
    results.map((row) => row.props.follow),
    [boreal, null],
  );
  act(() => search.props.onChange(""));
  assert.equal(root.findByType("tabs" as never).props.selected, "suggestions");
  act(() => tree!.unmount());
  phone.enabled = false;
  act(() => {
    tree = create(createElement(FollowedArtistsScreen));
  });
  assert.equal(tree!.root.findAllByType("tabs" as never).length, 0);
  assert.equal(tree!.root.findAllByType("follow-row" as never).length, 2);
  act(() => tree!.unmount());
  phone.enabled = true;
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
    assert.equal(phone.disclosure?.accountHeader, true);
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

test("preferences open at natural height without waiting for a second Android layout", () => {
  for (const reduced of [false, true]) {
    motionDevice.reduced = reduced;
    let tree!: ReactTestRenderer;
    act(() => {
      tree = create(createElement(FollowedArtistsScreen));
    });
    const search = () => tree.root.findByType("search" as never);
    const field = search();
    const toggle = () => act(() => tree.root.findByType("button" as never).props.onPress());
    // Android can report the collapsed height without another measurement on open.
    for (const view of tree.root.findAllByType("view" as never)) {
      view.props.onLayout?.({ nativeEvent: { layout: { height: 0 } } });
    }
    toggle();
    const country = tree.root.findByType("country" as never);
    assert.equal(tree.root.findByType("switch" as never).props.value, true);
    for (let parent = country.parent; parent; parent = parent.parent) {
      const style = Object.assign({}, ...[parent.props.style].flat());
      assert.notEqual(style.height, 0, "preferences are clipped to the collapsed height");
    }
    assert.equal(Boolean(country.parent?.props.entering), !reduced);
    toggle();
    assert.equal(tree.root.findAllByType("country" as never).length, 0);
    assert.equal(tree.root.findAllByType("switch" as never).length, 0);
    assert.ok(field === search());
    act(() => tree.unmount());
  }
});
