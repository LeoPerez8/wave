import assert from "node:assert/strict";
import { test } from "node:test";
import { loadWithStubs, stubModule } from "../perf/renderHarness.ts";

test("a party request reveals the cover from the mini player or an open sheet", async () => {
  const sheet = { shown: false, opens: 0 };
  Object.assign(globalThis, { partySheet: sheet });
  const [menu, store, qr] = await loadWithStubs<
    [
      typeof import("./openParty.ts"),
      typeof import("./party.ts"),
      typeof import("./revealPartyQr.ts"),
    ]
  >(
    [
      import.meta.resolve("./openParty.ts"),
      import.meta.resolve("./party.ts"),
      import.meta.resolve("./revealPartyQr.ts"),
    ],
    {
      "@/nowPlaying/sheet": stubModule(
        "export const isNowPlayingShown=()=>globalThis.partySheet.shown; export const openNowPlaying=()=>{globalThis.partySheet.opens++}",
      ),
    },
  );
  store.startParty({ kind: "wifi", name: "Casa", address: "192.168.0.12" }, "code", 8080);
  store.showPartyQr(false);
  menu.openParty();
  assert.equal(sheet.opens, 1);
  assert.equal(store.partyState.get()?.qrShown, true);
  sheet.shown = true;
  let covers = 0;
  const off = qr.onPartyQrRequested(() => covers++);
  store.showPartyQr(false);
  menu.openParty();
  assert.equal(covers, 1);
  assert.equal(store.partyState.get()?.qrShown, true);
  off();
  menu.openParty();
  assert.equal(covers, 1);
  assert.equal(sheet.opens, 1);
});
