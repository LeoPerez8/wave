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
    ...stubImports([url], /^react$|^@\/localisation\/localisation$/, {
      "react-native": { View: `"view"` },
      "react-native-reanimated": { Animated: `({ ScrollView: "scrollView" })` },
      "expo-router": { useFocusEffect: `() => {}`, router: `{ back() {} }` },
      "@wave/core": {
        memberContributions: `() => new Map()`,
        collaborationMemberRows: `members => members.map(member => ({
        ...member,
        initial: member.name[0],
        photoUrl: null,
        detail: member.owner && member.self ? "Owner and you" : member.owner ? "Owner" : member.self ? "Collaborator · You" : "Collaborator",
        minutes: "0 min",
        label: member.name,
        removable: member.accountId === "member",
      }))`,
        pendingInviteRows: `invites => invites.map(invite => ({
            ...invite,
            initial: invite.name[0],
            photoUrl: null,
            name: invite.name,
            line: "Invited by you",
            cancellable: invite.cancellable,
          }))`,
        RADIUS: `{ row: 8 }`,
      },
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
      "@/motion/Press": { Press: `"press"` },
      "@/components/DisclosureSection": { DisclosureSection: `"disclosure"` },
      "./PersonLine": { PersonLine: `"personLine"` },
      "./memberCard": { openMemberCard: `() => {}` },
      "./invites": { usePendingInvites: `() => globalThis.__wavePendingInvites` },
    }),
    "react-native-reanimated": stubModule(
      `const Animated = { ScrollView: "scrollView" }; export default Animated;`,
    ),
  },
);

const members = [
  { accountId: "owner", name: "Leo", joinedAt: 0, owner: true, self: true },
  { accountId: "member", name: "Ana", joinedAt: 1, owner: false, self: false },
];

const render = (cancellable: boolean): ReactTestRenderer => {
  (globalThis as unknown as { __wavePendingInvites: unknown[] }).__wavePendingInvites = [
    { accountId: "invite", name: "Bia", cancellable },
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
        collaboration: { members, owned: true, syncId: "sync-1" } as never,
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
    const people = renderer.root.findAllByType("personLine" as never);
    assert.equal(people[0]!.props.line, "Owner and you");
    assert.equal(people[1]!.props.line, "Collaborator");
    assert.match(people[2]!.props.line, /^Awaiting response . Invited by you$/);
    assert.equal(renderer.root.findByType("disclosure" as never).props.expanded, true);
    assert.equal((people[2]!.props.end as { type: string }).type, "textButton");
  } finally {
    act(() => renderer.unmount());
  }
});

test("a member without cancellation rights sees no Cancel action", () => {
  const renderer = render(false);
  try {
    assert.match(
      renderer.root.findAllByType("personLine" as never)[2]!.props.line,
      /^Awaiting response . Invited by you$/,
    );
    assert.equal(renderer.root.findAllByType("personLine" as never)[2]!.props.end, null);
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
    const people = renderer.root.findAllByType("personLine" as never);
    const end = people[1]!.props.end as { props: { children: unknown[] } };
    const action = end.props.children.find(
      (child) => (child as { props?: { label?: string } }).props?.label === "Member actions",
    ) as { props: { accessibilityRole: string; onPress: unknown } } | undefined;
    assert.equal(action?.props.accessibilityRole, "button");
    assert.equal(typeof action?.props.onPress, "function");
    assert.equal(typeof memberRow.props.onLongPress, "function");
    assert.equal(memberRow.props.accessible, false);
    assert.equal(memberRow.props.accessibilityActions, undefined);
  } finally {
    act(() => renderer.unmount());
  }
});
