import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { catalogueOf } from "@wave/core";

import { iconStubs, loadWithStubs, nativeStubs, stubModule } from "../perf/renderHarness.ts";

Object.assign(globalThis, {
  IS_REACT_ACT_ENVIRONMENT: true,
  __partyPill: { strings: catalogueOf("en") },
});
const react = JSON.stringify(import.meta.resolve("react"));
const [{ PartyPill }, party, reveal] = await loadWithStubs<
  [
    typeof import("./PartyPill.tsx"),
    typeof import("./party.ts"),
    typeof import("./revealPartyQr.ts"),
  ]
>(
  ["./PartyPill.tsx", "./party.ts", "./revealPartyQr.ts"].map((file) =>
    import.meta.resolve(file),
  ) as [string, string, string],
  {
    ...nativeStubs("android"),
    ...iconStubs({ IconQrcode: "qr" }),
    "@/components/Text": stubModule(`export const Text = "text";`),
    "@/components/TextButton": stubModule(`
      import { createElement } from ${react};
      export const TextButton = ({ children, ...props }) => createElement("button", props);
    `),
    "@/localisation/localisation": stubModule(
      `export const useLocalisation = () => globalThis.__partyPill;`,
    ),
    "@/nowPlaying/sheet": stubModule(
      `export const isNowPlayingShown = () => true, openNowPlaying = () => {};`,
    ),
  },
);
const text = catalogueOf("en").party;

/** Taps the pill with [showing] on screen; what it said it does, and what it did. */
const tap = (showing: "cover" | "lyrics" | "queue", qrShown: boolean, waiting = false) => {
  party.startParty({ kind: "wifi", name: "Casa", address: "192.168.0.12" }, "code", 8080);
  party.showPartyQr(qrShown);
  if (waiting)
    party.receivePartyRequest({ id: "1" } as Parameters<typeof party.receivePartyRequest>[0]);
  let revealed = 0;
  let queue = 0;
  const stop = reveal.onPartyQrRequested(() => revealed++);
  let tree!: ReactTestRenderer;
  act(() => {
    tree = create(createElement(PartyPill, { showing, openQueue: () => queue++ }));
  });
  const button = tree.root.findByType("button" as never).props;
  act(() => button.onPress());
  stop();
  act(() => tree.unmount());
  return {
    hint: button.accessibilityHint,
    revealed,
    queue,
    qrShown: party.partyState.get()?.qrShown,
  };
};

test("on the Queue or Lyrics the pill brings the QR into view, whether or not the cover had it", () => {
  for (const showing of ["queue", "lyrics"] as const)
    for (const qrShown of [true, false])
      assert.deepEqual(tap(showing, qrShown), {
        hint: text.showQr,
        revealed: 1,
        queue: 0,
        qrShown: true,
      });
});

test("on the cover the pill switches between the cover and the QR", () => {
  assert.deepEqual(tap("cover", true), {
    hint: text.showCover,
    revealed: 0,
    queue: 0,
    qrShown: false,
  });
  assert.equal(tap("cover", false).qrShown, true);
});

test("waiting requests open the Queue, but on the Queue itself the pill shows the QR", () => {
  assert.equal(tap("cover", true, true).queue, 1);
  assert.equal(tap("lyrics", true, true).queue, 1);
  const onQueue = tap("queue", true, true);
  assert.equal(onQueue.queue, 0);
  assert.equal(onQueue.revealed, 1);
});
