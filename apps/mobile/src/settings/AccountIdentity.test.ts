import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

import { loadWithStubs, stubModule } from "../perf/renderHarness.ts";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const react = JSON.stringify(import.meta.resolve("react"));
const [{ AccountIdentity }] = await loadWithStubs<[typeof import("./AccountIdentity.tsx")]>(
  [import.meta.resolve("./AccountIdentity.tsx")],
  {
    "react-native": stubModule(`
      import { createElement } from ${react};
      export const View = props => createElement("view", props);
    `),
    "@/catalog/grid": stubModule(`export const CELL = 8; export const grid = { row: 50 };`),
    "@/components/Text": stubModule(`
      import { createElement } from ${react};
      export const Text = props => createElement("text", props);
    `),
    "./AccountPhoto": stubModule(`
      import { createElement } from ${react};
      export const AccountPhoto = props => createElement("photo", props);
    `),
  },
);

const render = (props: Parameters<typeof AccountIdentity>[0]): ReactTestRenderer => {
  let tree!: ReactTestRenderer;
  act(() => {
    tree = create(createElement(AccountIdentity, props));
  });
  return tree;
};

test("the identity row shows the photo, name, optional email and its spoken label", () => {
  const withEmail = render({
    name: "Ana Souza",
    email: "ana@example.com",
    photoUrl: "https://example.invalid/ana.png",
    accessibilityLabel: "Signed in as Ana Souza, ana@example.com",
  });
  try {
    const row = withEmail.root.findByType("view" as never);
    assert.equal(row.props.accessible, true);
    assert.equal(row.props.accessibilityLabel, "Signed in as Ana Souza, ana@example.com");
    assert.equal(row.props.className, "flex-row items-center");
    assert.deepEqual(row.props.style, { minHeight: 50, gap: 12 });
    assert.deepEqual(row.findByType("photo" as never).props, {
      name: "Ana Souza",
      photoUrl: "https://example.invalid/ana.png",
    });
    assert.deepEqual(
      row.findAllByType("text" as never).map((text) => [
        text.props.variant,
        text.props.weight ?? null,
        text.props.tone ?? null,
        text.props.numberOfLines,
        text.props.children,
      ]),
      [
        ["body", 500, null, 1, "Ana Souza"],
        ["body", null, "secondary", 1, "ana@example.com"],
      ],
    );
  } finally {
    act(() => withEmail.unmount());
  }

  const withoutEmail = render({
    name: "Ana Souza",
    photoUrl: null,
    accessibilityLabel: "Signed in to Spotify as Ana Souza",
  });
  try {
    const row = withoutEmail.root.findByType("view" as never);
    assert.deepEqual(
      row.findAllByType("text" as never).map((text) => [text.props.tone ?? null, text.props.children]),
      [[null, "Ana Souza"]],
    );
    assert.equal(row.findByType("photo" as never).props.photoUrl, null);
  } finally {
    act(() => withoutEmail.unmount());
  }
});

test("all three settings account sections use AccountIdentity and keep no local AccountRow view", () => {
  const sections = [
    "SpotifySettingsSection.tsx",
    "WaveAccountSettingsSection.tsx",
    "YtMusicSettingsSection.tsx",
  ];
  for (const name of sections) {
    const source = readFileSync(new URL(name, import.meta.url), "utf8");
    assert.match(source, /<AccountIdentity\b/, `${name} draws the shared identity view`);
    assert.doesNotMatch(source, /function AccountIdentity\b/, `${name} defines no identity view`);
    assert.doesNotMatch(source, /<AccountPhoto\b/, `${name} draws no local account photo`);
    const rowStart = source.indexOf("function AccountRow");
    if (rowStart >= 0) {
      const next = source.slice(rowStart + 1).search(/\n(?:export )?function /);
      const row = next < 0 ? source.slice(rowStart) : source.slice(rowStart, rowStart + 1 + next);
      assert.doesNotMatch(
        row,
        /minHeight: grid\.row/,
        `${name}'s AccountRow draws no identity row of its own`,
      );
    }
  }
});
