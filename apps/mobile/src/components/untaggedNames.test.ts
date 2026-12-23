import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement, type ComponentProps } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

import { loadWithStubs, nativeStubs, stubModule } from "../perf/renderHarness.ts";

// A song without tags is stored under "Unknown Artist" and "Unknown Album"; every text of the
// app shows them in its language, and only shows them (#2739).

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const setLanguage = (language: "en" | "pt-BR") =>
  Object.assign(globalThis, { __language: language });

const [{ PlainText, Text }, { TextButton }, { Press }, { CardRow, CardTile }] = await loadWithStubs<
  [
    typeof import("./Text.tsx"),
    typeof import("./TextButton.tsx"),
    typeof import("../motion/Press.tsx"),
    typeof import("../catalog/cards/CardParts.tsx"),
  ]
>(
  [
    import.meta.resolve("./Text.tsx"),
    import.meta.resolve("./TextButton.tsx"),
    import.meta.resolve("../motion/Press.tsx"),
    import.meta.resolve("../catalog/cards/CardParts.tsx"),
  ],
  {
    ...nativeStubs(),
    "@/localisation/localisation": stubModule(
      "export const useLocalisation = () => ({ language: globalThis.__language });",
    ),
  },
);

const drawn = (element: Parameters<typeof create>[0]): ReactTestRenderer => {
  let renderer: ReactTestRenderer | undefined;
  act(() => {
    renderer = create(element);
  });
  return renderer!;
};
const words = (element: Parameters<typeof create>[0]): string => {
  const read = (node: unknown): string =>
    typeof node === "string"
      ? node
      : Array.isArray(node)
        ? node.map(read).join("")
        : read((node as { children?: unknown } | null)?.children ?? "");
  return read(drawn(element).toJSON());
};
const text = (props: Partial<ComponentProps<typeof Text>>, ...children: string[]) =>
  createElement(Text, { variant: "body", ...props } as ComponentProps<typeof Text>, ...children);

test("in Portuguese every text shows an untagged song's artist and album translated", () => {
  setLanguage("pt-BR");
  assert.equal(words(text({}, "Unknown Artist")), "Artista desconhecido");
  assert.equal(words(text({ animated: true }, "Unknown Album")), "Álbum desconhecido");
  assert.equal(words(text({}, "Unknown Artist", " · ", "2019")), "Artista desconhecido · 2019");
  assert.equal(words(createElement(PlainText, null, "Unknown Artist")), "Artista desconhecido");
  assert.equal(
    words(createElement(TextButton, { label: "Unknown Artist", onPress: () => {} })),
    "Artista desconhecido",
  );
});

test("TalkBack hears what the row shows", () => {
  setLanguage("pt-BR");
  const row = createElement(
    Press,
    { accessibilityLabel: "Faixa 1, Unknown Artist, 3:12" } as ComponentProps<typeof Press>,
    "row",
  );
  assert.ok(
    drawn(row).root.findAll(
      (node) => node.props.accessibilityLabel === "Faixa 1, Artista desconhecido, 3:12",
    ).length > 0,
  );
});

test("a playlist called Unknown Album is drawn and said as its owner wrote it", () => {
  setLanguage("pt-BR");
  const onPress = () => {};
  const says = (element: Parameters<typeof create>[0], label: string) =>
    drawn(element).root.findAll(
      (node) => typeof node.type === "string" && node.props.accessibilityLabel === label,
    ).length > 0;
  const row = (verbatim: boolean) =>
    createElement(CardRow, {
      lead: null,
      title: "Unknown Album",
      detail: "12 músicas",
      onPress,
      verbatim,
    });
  assert.equal(words(row(true)), "Unknown Album12 músicas");
  assert.ok(says(row(true), "Unknown Album, 12 músicas"));
  assert.ok(says(row(false), "Álbum desconhecido, 12 músicas"));
  const label = "Unknown Album, playlist, 12 músicas";
  assert.ok(
    says(
      createElement(
        CardTile,
        { width: 1, label, onPress, verbatim: true } as ComponentProps<typeof CardTile>,
        "tile",
      ),
      label,
    ),
  );
});

test("a song's own title, and English, stay as stored", () => {
  setLanguage("pt-BR");
  assert.equal(words(text({ verbatim: true }, "Unknown Artist")), "Unknown Artist");
  setLanguage("en");
  assert.equal(words(text({}, "Unknown Artist")), "Unknown Artist");
});
