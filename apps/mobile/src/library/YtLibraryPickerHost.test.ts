import assert from "node:assert/strict";

import { beforeEach, test } from "node:test";
import { createElement, Fragment } from "react";
import { act, create } from "react-test-renderer";

import { loadWithStubs, nativeStubs, stubModule } from "../perf/renderHarness.ts";

/**
 * Opening Export to YT Music: the account and the alert stubbed, each
 * writing what it was asked to `globalThis.openTest`; the test sets whether
 * the account is signed in, the alert's answer and the sign-in's.
 */
interface OpenTest {
  readonly calls: string[];
  signedIn: boolean;
  confirms: boolean;
  signsIn: boolean;
}
const shared: OpenTest = { calls: [], signedIn: false, confirms: false, signsIn: false };
Object.assign(globalThis, { openTest: shared, IS_REACT_ACT_ENVIRONMENT: true });

const core = JSON.stringify(import.meta.resolve("@wave/core"));
const store = JSON.stringify(import.meta.resolve("@wave/client/externalStore"));
const stubs: Record<string, string> = {
  ...nativeStubs(),
  "@wave/client/externalStore": stubModule(`export * from ${store};`),
  "@/localisation/localisation": stubModule(`
    import { catalogueOf } from ${core};
    export const currentLocalisation = () => ({ language: "en", strings: catalogueOf("en") });
  `),
  "@/overlay/alert": stubModule(`
    export const confirmAction = async (alert) => {
      globalThis.openTest.calls.push("alert " + alert.title + " / " + alert.action.label);
      return globalThis.openTest.confirms;
    };
  `),
  "@/settings/ytAccount": stubModule(`
    export const ytMusicSignedIn = async () => globalThis.openTest.signedIn;
    export const signInToYtMusic = async () => {
      globalThis.openTest.calls.push("sign in");
      return globalThis.openTest.signsIn;
    };
  `),
  "@/settings/spotifyAccount": stubModule(`
    export const spotifySignedIn = async () => globalThis.openTest.signedIn;
    export const signInToSpotify = async () => globalThis.openTest.signsIn;
  `),
  "./YtExportPicker": stubModule('export const ExportSheet = "export-sheet";'),
  "./YtLibraryPicker": stubModule('export const PickerSheet = "picker-sheet";'),
};
const [host, overlay] = await loadWithStubs<
  [typeof import("./YtLibraryPickerHost.tsx"), typeof import("../overlay/overlay.ts")]
>(
  [import.meta.resolve("./YtLibraryPickerHost.tsx"), import.meta.resolve("../overlay/overlay.ts")],
  stubs,
);

function Cards() {
  const entries = overlay.useOverlayEntries();
  return entries
    .filter((entry) => !entry.closing)
    .map((entry) =>
      createElement(
        Fragment,
        { key: entry.id },
        entry.request.render(() => overlay.closeOverlay(entry.id)),
      ),
    );
}

/** The host, mounted at the root as the app mounts it. */
let renderer: ReturnType<typeof create> | undefined;
const mountHost = () => {
  act(() => {
    renderer = create(
      createElement(Fragment, null, createElement(host.YtLibraryPickerHost), createElement(Cards)),
    );
  });
};
mountHost();

/** The picker the host draws now, if any. */
const picker = async (): Promise<string | null> => {
  await act(async () => {});
  const json = renderer?.toJSON();
  return json === null || json === undefined || Array.isArray(json) ? null : json.type;
};

/** Closes whatever picker is up, as its sheet going down does, [imported] settling later. */
const closePicker = async (imported: Promise<boolean> = Promise.resolve(false)) => {
  await act(async () => {});
  const sheet = renderer?.root.findAll((node) => typeof node.props?.onClosed === "function")[0];
  act(() => sheet?.props.onClosed(() => imported));
  act(() => {
    for (const entry of overlay.hostCards().entries)
      if (entry.closing) overlay.removeOverlay(entry.id);
  });
};

/** Lets the answers settled so far arrive. */
const settled = () => new Promise((resolve) => setImmediate(resolve));

beforeEach(async () => {
  await closePicker();
  shared.calls.length = 0;
  shared.signedIn = false;
  shared.confirms = false;
  shared.signsIn = false;
});

test("signed in, Export opens its picker at once", async () => {
  shared.signedIn = true;
  await host.openYtExport();
  assert.deepEqual(shared.calls, []);
  assert.equal(await picker(), "export-sheet");
});

test("signed out, Export asks with Share's sign-in alert, then signs in and opens its picker", async () => {
  shared.confirms = true;
  shared.signsIn = true;
  await host.openYtExport();
  assert.deepEqual(shared.calls, ["alert Sign In to YT Music / Sign In", "sign in"]);
  assert.equal(await picker(), "export-sheet");
});

test("declining the alert opens neither the sign-in nor the picker", async () => {
  await host.openYtExport();
  assert.deepEqual(shared.calls, ["alert Sign In to YT Music / Sign In"]);
  assert.equal(await picker(), null);
});

test("leaving the sign-in opens nothing", async () => {
  shared.confirms = true;
  await host.openYtExport();
  assert.deepEqual(shared.calls, ["alert Sign In to YT Music / Sign In", "sign in"]);
  assert.equal(await picker(), null);
});

test("both library imports report Import or cancellation only after their picker closes", async () => {
  shared.signedIn = true;
  for (const open of [host.openSpotifyLibraryImport, host.openYtLibraryImport]) {
    for (const imported of [true, false]) {
      const answers: boolean[] = [];
      await open((answer) => answers.push(answer));
      assert.equal(await picker(), "picker-sheet");
      assert.deepEqual(answers, [], "opening the picker isn't an import");
      await closePicker(Promise.resolve(imported));
      await settled();
      assert.deepEqual(answers, [imported]);
    }
  }
});

test("an Import's answer waits for the import to start, the sheet gone at once", async () => {
  shared.signedIn = true;
  const answers: boolean[] = [];
  await host.openYtLibraryImport((answer) => answers.push(answer));
  const { promise, resolve: started } = Promise.withResolvers<boolean>();
  await closePicker(promise);
  assert.equal(await picker(), null);
  await settled();
  assert.deepEqual(answers, []);
  started(true);
  await settled();
  assert.deepEqual(answers, [true]);
});

test("a library picker another picker replaces reports no import, once", async () => {
  shared.signedIn = true;
  for (const replace of [
    host.openYtExport,
    () => host.openSpotifyLibraryImport(),
    () => host.openYtLibraryImport(),
  ]) {
    const answers: boolean[] = [];
    await host.openYtLibraryImport((answer) => answers.push(answer));
    await replace();
    assert.notEqual(await picker(), null);
    assert.deepEqual(answers, [false]);
    await closePicker(Promise.resolve(true));
    await settled();
    assert.deepEqual(answers, [false], "the replacement's answer isn't the first picker's");
  }
});

test("a host torn down with a library picker up reports no import, and shows nothing again", async () => {
  shared.signedIn = true;
  const answers: boolean[] = [];
  await host.openSpotifyLibraryImport((answer) => answers.push(answer));
  act(() => renderer?.unmount());
  assert.deepEqual(answers, [false]);
  mountHost();
  assert.equal(await picker(), null);
});

test("both library imports return after sign-in cancellation, or wait for the signed-in picker", async () => {
  for (const open of [host.openSpotifyLibraryImport, host.openYtLibraryImport]) {
    const answers: boolean[] = [];
    shared.signsIn = false;
    await open((answer) => answers.push(answer));
    assert.equal(await picker(), null);
    assert.deepEqual(answers, [false]);

    shared.signsIn = true;
    answers.length = 0;
    await open((answer) => answers.push(answer));
    assert.equal(await picker(), "picker-sheet");
    assert.deepEqual(answers, []);
    await closePicker(Promise.resolve(true));
    await settled();
    assert.deepEqual(answers, [true]);
  }
});

for (const dismiss of ["Back", "outside"] as const) {
  test(`${dismiss} closes a library picker through the overlay host without importing`, async () => {
    shared.signedIn = true;
    const answers: boolean[] = [];
    await host.openYtLibraryImport((answer) => answers.push(answer));
    assert.equal(await picker(), "picker-sheet");
    act(() => {
      if (dismiss === "Back") overlay.dismissTopOverlay();
      else overlay.dismissOverlay(overlay.hostCards().entries.at(-1)!);
    });
    assert.equal(await picker(), null);
    act(() => {
      for (const entry of overlay.hostCards().entries)
        if (entry.closing) overlay.removeOverlay(entry.id);
    });
    await settled();
    assert.deepEqual(answers, [false]);
  });
}

test("an import starts only once its glass card has finished leaving", async () => {
  shared.signedIn = true;
  await host.openYtLibraryImport();
  assert.equal(await picker(), "picker-sheet");
  let imports = 0;
  const sheet = renderer!.root.findByType("picker-sheet" as never);
  const entry = overlay.hostCards().entries.at(-1)!;
  act(() =>
    sheet.props.onClosed(async () => {
      imports++;
      return true;
    }),
  );
  assert.equal(imports, 0);
  act(() => overlay.removeOverlay(entry.id));
  assert.equal(imports, 1);
});
