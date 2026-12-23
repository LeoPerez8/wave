import assert from "node:assert/strict";
import { test } from "node:test";
import { act, create } from "react-test-renderer";
import { catalogueOf, type SongEditAction, type SongFile } from "@wave/core";

import { loadWithStubs, nativeStubs, stubModule } from "../perf/renderHarness.ts";
import type { ReleaseDateSong } from "./releaseSong.ts";

const events: unknown[] = [];
let read: SongFile | null | Error;
const reads: number[] = [];
let opened: { label: string; render: (close: () => void) => React.ReactElement };
Object.assign(globalThis, {
  IS_REACT_ACT_ENVIRONMENT: true,
  __songEdits: {
    open: (options: typeof opened) => {
      opened = options;
    },
    date: (song: ReleaseDateSong) => events.push(["date", song]),
    strings: catalogueOf("pt-BR"),
    file: (id: number) => {
      reads.push(id);
      return read instanceof Error ? Promise.reject(read) : Promise.resolve(read);
    },
  },
});

const [{ openSongEdits }] = await loadWithStubs<[typeof import("./SongEdits.tsx")]>(
  [import.meta.resolve("./SongEdits.tsx")],
  {
    ...nativeStubs(),
    "@/localisation/localisation": stubModule(
      `export const currentLocalisation = () => ({ strings: globalThis.__songEdits.strings });
       export const useLocalisation = () => ({ language: "pt-BR", strings: globalThis.__songEdits.strings });`,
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
    "@/components/Text": stubModule(`
      import { createElement } from ${JSON.stringify(import.meta.resolve("react"))};
      export const Text = ({ children }) => createElement("line", null, children);
    `),
    "./LibraryStore": stubModule(
      `export const LibraryStore = { use: run => run({ songFile: id => globalThis.__songEdits.file(id) }) };`,
    ),
    "./runtime": stubModule(`export const appRuntime = { runPromise: read => read };`),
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
    openSongEdits(song, edits, null, () => events.push("fix"));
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

/** The card's file lines on its first frame, then once its read has answered. */
const linesOf = async (trackId: number | null, path: string | null) => {
  reads.length = 0;
  openSongEdits({ title: "Alright", trackId } as ReleaseDateSong, ["releaseDate"], path, () => {});
  let host!: ReturnType<typeof create>;
  const lines = () =>
    host.root.findAllByType("line" as React.ElementType).map(({ props }) => props.children);
  // Not awaited: the read hasn't answered on the first frame.
  void act(() => {
    host = create(opened.render(() => {}));
  });
  const first = lines();
  await act(async () => {});
  const after = lines();
  await act(() => host.unmount());
  return { first, after };
};

test("the card says its song's file: format and folder at once, bitrate and size as it's read", async () => {
  const path = "/storage/emulated/0/Music/Wave/Alright.flac";
  read = { path, bitrateKbps: 912, sizeBytes: 32_400_000 };
  assert.deepEqual(await linesOf(7, path), {
    first: ["Arquivo", "FLAC", "Music/Wave"],
    after: ["Arquivo", "FLAC · 912 kbps · 32,4 MB", "Music/Wave"],
  });
  assert.deepEqual(reads, [7]);
  read = { path, bitrateKbps: null, sizeBytes: 32_400_000 };
  assert.deepEqual((await linesOf(7, path)).after, ["Arquivo", "FLAC · 32,4 MB", "Music/Wave"]);
  // A failed read keeps what the path says; a song deleted meanwhile has no file to say.
  read = new Error("busy");
  assert.deepEqual((await linesOf(7, path)).after, ["Arquivo", "FLAC", "Music/Wave"]);
  read = null;
  assert.deepEqual((await linesOf(7, path)).after, []);
});

test("a streamed song and a missing one have no file lines and read nothing", async () => {
  for (const trackId of [null, 7]) {
    assert.deepEqual(await linesOf(trackId, null), { first: [], after: [] });
    assert.deepEqual(reads, []);
  }
});
