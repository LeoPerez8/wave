import assert from "node:assert/strict";
import { test } from "node:test";
import { act, create } from "react-test-renderer";
import { catalogueOf, type SongEditAction } from "@wave/core";

import { loadWithStubs, nativeStubs, stubModule } from "../perf/renderHarness.ts";
import type { ReleaseDateSong } from "./releaseSong.ts";

const events: unknown[] = [];
let opened: { label: string; render: (close: () => void) => React.ReactElement };
Object.assign(globalThis, {
  IS_REACT_ACT_ENVIRONMENT: true,
  __songEdits: {
    open: (options: typeof opened) => {
      opened = options;
    },
    date: (song: ReleaseDateSong) => events.push(["date", song]),
    strings: catalogueOf("pt-BR"),
  },
});

const [{ openSongEdits }] = await loadWithStubs<[typeof import("./SongEdits.tsx")]>(
  [import.meta.resolve("./SongEdits.tsx")],
  {
    ...nativeStubs(),
    "@/localisation/localisation": stubModule(
      `export const currentLocalisation = () => ({ strings: globalThis.__songEdits.strings });`,
    ),
    "@/overlay/overlay": stubModule(
      `export const openOverlay = options => globalThis.__songEdits.open(options);`,
    ),
    "@/overlay/MenuChoices": stubModule(`
      import { createElement } from ${JSON.stringify(import.meta.resolve("react"))};
      export const MenuChoices = ({ entries }) => createElement("choices", { entries });
    `),
    "@/catalog/CatalogLine": stubModule(`export const CatalogLine = () => null;`),
    "@/catalog/grid": stubModule(`export const CELL = 8;`),
    "@/catalog/Hairline": stubModule(`export const Hairline = () => null;`),
    "@/motion/pressedRect": stubModule(`export const pressedRect = () => undefined;`),
    "./ReleaseDateSheet": stubModule(`
      export const openReleaseDate = song => globalThis.__songEdits.date(song);
      export const releaseDateMenuLabel = () => "Data de lançamento · 1985";
    `),
  },
);

test("the combined edit card labels both edits and closes before fixing or editing the captured song's date", async () => {
  const song = { title: "Running Up That Hill", trackId: 7 } as ReleaseDateSong;
  for (const edits of [
    ["fixSong", "releaseDate"],
    ["releaseDate"],
  ] as const satisfies readonly (readonly SongEditAction[])[]) {
    events.length = 0;
    openSongEdits(song, edits, () => events.push("fix"));
    assert.equal(opened.label, "Editar música…");
    let host!: ReturnType<typeof create>;
    await act(() => {
      host = create(opened.render(() => events.push("close")));
    });
    const choices = host.root.findByType("choices" as React.ElementType).props.entries as {
      action: string;
      label: string;
      onPress: () => void;
    }[];
    assert.deepEqual(
      choices.map(({ action }) => action),
      edits,
    );
    assert.equal(choices.at(-1)?.label, "Data de lançamento · 1985");
    if (edits.length === 2) {
      assert.equal(choices[0]?.label, catalogueOf("pt-BR").itemActions.labels.fixSong);
      choices[0]!.onPress();
      assert.deepEqual(events, ["close", "fix"]);
      events.length = 0;
    }
    choices.at(-1)!.onPress();
    assert.deepEqual(events, ["close", ["date", song]]);
    await act(() => host.unmount());
  }
});
