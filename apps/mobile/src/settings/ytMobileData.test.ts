import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

import type { ExternalStore } from "@wave/client/externalStore";
import { reactCompilerBuilds, stubModule } from "../perf/reactCompilerBuilds.ts";

// With Use mobile data for YT Music off, the network is read once a visit, as
// written and as the React Compiler builds it.

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const react = JSON.stringify(import.meta.resolve("react"));
const externalStore = JSON.stringify(import.meta.resolve("@wave/client/externalStore"));
/** The preference and the network, which counts its reads. */
const device = stubModule(
  `import { makeExternalStore } from ${externalStore};
   export const preference = makeExternalStore(false);
   export const network = { onMobileData: true, reads: 0 };
   const listeners = new Set();
   export const moveTo = (onMobileData) => {
     network.onMobileData = onMobileData;
     for (const listener of listeners) listener();
   };
   export const subscribe = (listener) => {
     listeners.add(listener);
     return () => listeners.delete(listener);
   };`,
);
const builds = await reactCompilerBuilds<typeof import("./ytMobileData.ts")>(
  new URL("./ytMobileData.ts", import.meta.url).href,
  {
    "@/lib/persistedSetting": stubModule(
      `import { useSyncExternalStore } from ${react};
       import { preference } from ${JSON.stringify(device)};
       export const persistedSetting = () => ({
         get: preference.get,
         set: preference.set,
         useValue: () => useSyncExternalStore(preference.subscribe, preference.get),
       });`,
    ),
    "@/native/waveNative": stubModule(
      `import { network, subscribe } from ${JSON.stringify(device)};
       export const onMobileData = () => { network.reads += 1; return network.onMobileData; };
       export const subscribeConnectivity = subscribe;`,
    ),
  },
);
const { preference, network, moveTo } = (await import(device)) as {
  preference: ExternalStore<boolean>;
  network: { onMobileData: boolean; reads: number };
  moveTo: (onMobileData: boolean) => void;
};

for (const [build, { useYtOnlineAllowed, useYtOnlineBlock }] of Object.entries(builds)) {
  test(`${build}: Search stops at once when Wi-Fi drops to mobile data with the switch off`, async () => {
    preference.set(false);
    network.onMobileData = false;
    const shown: (string | null)[] = [];
    function View({ visit }: { visit: unknown }) {
      shown.push(useYtOnlineBlock(visit, true));
      return createElement("view");
    }
    let renderer: ReactTestRenderer | undefined;
    try {
      await act(() => {
        renderer = create(createElement(View, { visit: true }));
      });
      assert.equal(shown.at(-1), null, "on Wi-Fi it asks");

      await act(() => moveTo(true));
      assert.equal(shown.at(-1), "mobileData", "on mobile data mid-visit it asks nothing more");

      await act(() => moveTo(false));
      assert.equal(shown.at(-1), "mobileData", "back on Wi-Fi it waits for the next visit");

      await act(() => renderer!.update(createElement(View, { visit: false })));
      assert.equal(shown.at(-1), null);

      await act(() => preference.set(true));
      await act(() => moveTo(true));
      assert.equal(shown.at(-1), null, "with the switch on, mobile data changes nothing");
    } finally {
      await act(() => renderer?.unmount());
    }
  });

  test(`${build}: the network is read as the view opens, when the switch changes and on a new visit`, async () => {
    preference.set(false);
    network.onMobileData = true;
    network.reads = 0;
    const shown: boolean[] = [];
    function View({ visit, tick }: { visit: unknown; tick: number }) {
      shown.push(useYtOnlineAllowed(visit));
      return createElement("view", { tick });
    }
    let renderer: ReactTestRenderer | undefined;
    try {
      await act(() => {
        renderer = create(createElement(View, { visit: true, tick: 0 }));
      });
      assert.equal(network.reads, 1);
      assert.equal(shown.at(-1), false, "on mobile data with the switch off, nothing goes online");

      network.onMobileData = false;
      await act(() => renderer!.update(createElement(View, { visit: true, tick: 1 })));
      assert.equal(network.reads, 1, "a network change mid-visit isn't read");
      assert.equal(shown.at(-1), false);

      await act(() => renderer!.update(createElement(View, { visit: false, tick: 2 })));
      assert.equal(network.reads, 2, "a new visit reads the network");
      assert.equal(shown.at(-1), true);

      network.onMobileData = true;
      await act(() => preference.set(true));
      assert.equal(network.reads, 3, "a change of the switch reads the network");
      assert.equal(shown.at(-1), true);
    } finally {
      await act(() => renderer?.unmount());
    }
  });
}
