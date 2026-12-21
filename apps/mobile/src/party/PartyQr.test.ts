import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { catalogueOf, type NowPlayingScreen } from "@wave/core";
import { loadWithStubs, nativeStubs, stubModule } from "../perf/renderHarness.ts";

test("only a visible QR keeps the screen awake across Queue, Related and collapse", async () => {
  const awake: boolean[] = [];
  Object.assign(globalThis, {
    IS_REACT_ACT_ENVIRONMENT: true,
    partyQrFixture: { strings: catalogueOf("en"), awake },
  });
  const [qr, store] = await loadWithStubs<
    [typeof import("./PartyQr.tsx"), typeof import("./party.ts")]
  >([import.meta.resolve("./PartyQr.tsx"), import.meta.resolve("./party.ts")], {
    ...nativeStubs("android"),
    "@/native/waveNative": stubModule(
      "export const WaveNative={partyScreenAwake:on=>globalThis.partyQrFixture.awake.push(on)}",
    ),
    "@/playback/Queue": stubModule("export const queueState={}"),
    "@/components/Text": stubModule('export const Text="text"'),
    "@/components/TextButton": stubModule('export const TextButton="button"'),
    "@/localisation/localisation": stubModule(
      "export const currentLocalisation=()=>globalThis.partyQrFixture, useLocalisation=currentLocalisation",
    ),
    "@/overlay/alert": stubModule("export const confirmAction=()=>false"),
    "./partyServer": stubModule("export const finishParty=()=>{}, closePartyServer=()=>{}"),
    "react-native-svg": stubModule('export default "svg"; export const Path="path", Rect="rect"'),
  });
  store.startParty({ kind: "hotspot", address: "192.168.0.1" }, "code", 8080);
  const cover = createElement(qr.PartyQrCover, { party: store.partyState.get()!, size: 300 });
  const page = (value: NowPlayingScreen | null) =>
    createElement(store.PartyCoverScreen, { value }, cover);
  let tree!: ReactTestRenderer;
  act(() => {
    tree = create(page("player"));
  });
  for (const hidden of ["queue", "related", null] as const) {
    act(() => tree.update(page(hidden)));
    assert.equal(awake.at(-1), false);
    act(() => tree.update(page("player")));
    assert.equal(awake.at(-1), true);
  }
  act(() => tree.unmount());
  assert.deepEqual(awake, [true, false, true, false, true, false, true, false]);
});
