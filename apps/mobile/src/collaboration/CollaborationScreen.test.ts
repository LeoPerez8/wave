import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

import { loadWithStubs, nativeStubs, stubModule, stubImports } from "../perf/renderHarness.ts";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const url = import.meta.resolve("./CollaborationScreen.tsx");
const [{ CollaborationScreen }] = await loadWithStubs<[typeof import("./CollaborationScreen.tsx")]>(
  [url],
  {
    ...nativeStubs(),
    "@/localisation/localisation": stubModule(`
      import { catalogueOf } from ${JSON.stringify(import.meta.resolve("@wave/core"))};
      export const useLocalisation = () => {
        const language = globalThis.waveLanguage;
        return { language, strings: catalogueOf(language) };
      };
    `),
    ...stubImports(
      [url, import.meta.resolve("./PersonLine.tsx")],
      /^(react|@wave\/core|.\/PersonLine|@\/localisation\/localisation)$/,
      {
        "react-native": { View: `"view"` },
        "react-native-reanimated": { Animated: `({ ScrollView: "scrollView" })` },
        "expo-router": { useFocusEffect: `() => {}`, router: `{ back() {} }` },
        "@wave/client/db/playlists": { playlistEntryDurationMs: `entry => entry.durationMs` },
        "@/catalog/CatalogLine": { CatalogLine: `"catalogLine"` },
        "@/catalog/Mosaic": { Mosaic: `"mosaic"` },
        "@/catalog/grid": { CELL: `8`, grid: `{ margin: 24, row: 56, rowCover: 48 }` },
        "@/chrome/chrome": { useChromeInset: `() => 0` },
        "@/components/ScreenHeader": { ScreenHeader: `"screenHeader"` },
        "@/components/Text": { Text: `"text"` },
        "@/components/TextButton": { TextButton: `"textButton"` },
        "@/components/IconButton": { IconButton: `"iconButton"` },
        "@tabler/icons-react-native/IconDots": { default: `"iconDots"` },
        "@/catalog/Hairline": { Hairline: `"hairline"` },
        "@/motion/MotionRow": { MotionRow: "({children})=>children" },
        "@/motion/MotionSlot": { MotionSlot: "({children})=>children" },
        "@/motion/Press": { Press: `"press"` },
        "@/components/DisclosureSection": { DisclosureSection: `"disclosure"` },
        "@/catalog/MemberCircle": { MemberCircle: `"circle"` },
        "./memberCard": { openMemberCard: `() => {}` },
        "./invites": { usePendingInvites: `() => globalThis.__wavePendingInvites` },
      },
    ),
    "react-native-reanimated": stubModule(
      `const Animated = { ScrollView: "scrollView" }; export default Animated;`,
    ),
  },
);

const members = [
  { accountId: "owner", name: "Leo", joinedAt: 0, owner: true, self: true },
  { accountId: "member", name: "Ana", joinedAt: 1, owner: false, self: false },
];

const render = (owned: boolean, language = "en"): ReactTestRenderer => {
  Object.assign(globalThis, { waveLanguage: language, waveWindowWidth: 320 });
  (globalThis as unknown as { __wavePendingInvites: unknown[] }).__wavePendingInvites = [
    { accountId: "invite", name: "Bia", photoUrl: null, invitedBy: "member" },
  ];
  let renderer!: ReactTestRenderer;
  act(() => {
    renderer = create(
      createElement(CollaborationScreen, {
        playlist: {
          id: 3,
          name: "Road trip",
          trackCount: 24,
          artworkPaths: ["cover-a", "cover-b"],
        } as never,
        items: [],
        collaboration: {
          members: members.map((m) => ({ ...m, photoUrl: null, self: owned && m.owner })),
          owned,
          syncId: "sync-1",
        } as never,
        overPlaylist: true,
      }),
    );
  });
  return renderer;
};

const text = (renderer: ReactTestRenderer): string =>
  renderer.root
    .findAllByType("text" as never)
    .map((node) => String(node.props.children ?? ""))
    .join(" ");

test("the collaboration screen shows playlist details and expanded pending invites with their state", () => {
  const renderer = render(true);
  try {
    assert.equal(renderer.root.findByType("mosaic" as never).props.paths[0], "cover-a");
    assert.match(text(renderer), /Road trip/);
    assert.match(text(renderer), /24 songs/);
    assert.match(text(renderer), /Owner · You/);
    assert.match(text(renderer), /Collaborator/);
    assert.match(text(renderer), /Awaiting response · Invited by Ana/);
    assert.equal(renderer.root.findByType("disclosure" as never).props.expanded, true);
    assert.equal(
      renderer.root.findByType("disclosure" as never).props.title,
      "Pending invites · 1",
    );
  } finally {
    act(() => renderer.unmount());
  }
});

test("Portuguese pending invites wrap the status and sender beside Cancel", () => {
  const renderer = render(true, "pt-BR");
  try {
    const line = renderer.root
      .findAllByType("text" as never)
      .find((node) => String(node.props.children).startsWith("Aguardando resposta"));
    assert.match(line?.props.children, /Ana/);
    assert.equal(line?.props.numberOfLines, undefined);
    assert.equal(
      renderer.root.findByType("disclosure" as never).props.title,
      "Convites pendentes · 1",
    );
    assert.ok(renderer.root.findByProps({ label: "Convidar" }));
    assert.equal(
      renderer.root.findByProps({ children: "Road trip" }).props.numberOfLines,
      undefined,
    );
    assert.ok(renderer.root.findByProps({ label: "Cancelar" }));
  } finally {
    act(() => renderer.unmount());
  }
});

test("a member without cancellation rights sees no Cancel action", () => {
  const renderer = render(false);
  try {
    assert.match(text(renderer), /Awaiting response · Invited by Ana/);
    assert.equal(renderer.root.findAllByProps({ label: "Cancel" }).length, 0);
  } finally {
    act(() => renderer.unmount());
  }
});

test("the owner gets one accessible member options button, and the row keeps its long press", () => {
  const renderer = render(true);
  try {
    const memberRow = renderer.root
      .findAllByType("press" as never)
      .find((node) => typeof node.props.onLongPress === "function")!;
    const action = renderer.root.findByProps({ label: "Member actions" });
    assert.ok(action.props.size >= 48);
    assert.equal(action?.props.accessibilityRole, "button");
    assert.equal(typeof action?.props.onPress, "function");
    assert.equal(typeof memberRow.props.onLongPress, "function");
    assert.equal(memberRow.props.accessible, false);
    assert.equal(memberRow.props.accessibilityActions, undefined);
  } finally {
    act(() => renderer.unmount());
  }
});
