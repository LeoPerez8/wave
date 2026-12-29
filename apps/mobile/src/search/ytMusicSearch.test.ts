import assert from "node:assert/strict";
import { mock, test } from "node:test";
import { createElement, useEffect, useState } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

import { reactCompilerBuilds, stubModule } from "../perf/reactCompilerBuilds.ts";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

// The phone's connectivity, which a test turns off and on, and what YT Music was asked.
const replies = { video: undefined as Promise<void> | undefined };
Object.assign(globalThis, { __searchReplies: replies });
const phone = stubModule(
  `export const asked = [];
   export const endpoints = [];
   const listeners = new Set();
   export const network = { online: true, mobileDataOff: false };
   export const setOnline = (next) => {
     network.online = next;
     for (const listener of listeners) listener();
   };
   export const subscribe = (listener) => {
     listeners.add(listener);
     return () => listeners.delete(listener);
   };`,
);
const builds = await reactCompilerBuilds<typeof import("./ytMusicSearch.ts")>(
  new URL("./ytMusicSearch.ts", import.meta.url).href,
  {
    "@/native/waveNative": stubModule(
      `import { network, subscribe } from ${JSON.stringify(phone)};
       export const online = () => network.online;
       export const subscribeConnectivity = subscribe;
       export const phoneLanguages = () => ["pt-BR"];`,
    ),
    "@/log/appLog": stubModule("export const appLog = () => {};"),
    "@/settings/ytAccount": stubModule("export const ytMusicSignedIn = async () => true;"),
    "@/settings/ytMobileData": stubModule(
      `import { network } from ${JSON.stringify(phone)};
       export const useYtOnlineBlock = (_visit, online) =>
         !online ? "offline" : network.mobileDataOff ? "mobileData" : null;
       export const ytOnlineAllowedNow = () => !network.mobileDataOff;`,
    ),
    "@/settings/ytMusic": stubModule("export const useYtMusicEnabled = () => true;"),
    // Asked, never answered: the test counts requests without resolving them.
    "@/ytmusic/askYtMusic": stubModule(
      `import { asked, endpoints } from ${JSON.stringify(phone)};
       import * as Effect from ${JSON.stringify(import.meta.resolve("effect/Effect"))};
       const pending = { pipe: () => pending };
       const ytMusic = new Proxy({}, {
         get: (_, name) => () => {
           endpoints.push(String(name));
           const video = globalThis.__searchReplies.video;
         if (!video) return pending;
         if (name === "searchVideos") return Effect.promise(async () => {await video; return {songs: []};});
         if (name === "searchArtists") return Effect.succeed([{name:"Zimbra",browseId:"z",audience:1}]);
         return Effect.succeed(name === "searchSongs" ? {songs: []} : []);
         },
       });
       export const askYtMusic = (ask) => {
         asked.push(1);
         if (globalThis.__searchReplies.video) return Effect.runPromise(Effect.result(ask(ytMusic)));
         try {
           ask(ytMusic);
         } catch {}
         return new Promise(() => {});
       };`,
    ),
    "@/ytmusic/searchAllowance": stubModule(
      "export const withSearchTurn = (_kind, _query, search) => search;",
    ),
  },
);
const { asked, endpoints, network, setOnline } = (await import(phone)) as {
  asked: number[];
  endpoints: string[];
  network: { mobileDataOff: boolean };
  setOnline: (next: boolean) => void;
};

// The search waits out typing on `setTimeout`: the test's clock steps past it instead of waiting.
mock.timers.enable({ apis: ["setTimeout"] });
const pause = () =>
  act(async () => {
    mock.timers.tick(360);
    await Promise.resolve();
  });

for (const [build, { useYtMusicSection, useYtMusicSongsSection }] of Object.entries(builds)) {
  test(`${build}: Add Songs waits for connectivity before its settled search`, async () => {
    asked.length = 0;
    endpoints.length = 0;
    setOnline(false);
    const states: ReturnType<typeof useYtMusicSongsSection>[] = [];
    function View() {
      states.push(useYtMusicSongsSection("daft punk"));
      return createElement("view");
    }

    let renderer: ReactTestRenderer | undefined;
    try {
      await act(async () => {
        renderer = create(createElement(View));
      });
      await pause();
      assert.equal(asked.length, 0);
      // Offline there is nothing to wait for: the Library's answer is the whole one.
      assert.deepEqual([states.at(-1)!.searching, states.at(-1)!.block], [false, "offline"]);

      states.length = 0;
      await act(async () => setOnline(true));
      await pause();
      assert.equal(asked.length, 1);
      assert.deepEqual(endpoints, ["searchSongs"]);
      // Searching from the first render online, before the section hears of the query.
      assert.ok(states.every(({ searching, block }) => searching && block === null));
    } finally {
      await act(() => renderer?.unmount());
      setOnline(true);
    }
  });

  test(`${build}: DJ's search asks YT Music once the phone is back online`, async () => {
    asked.length = 0;
    endpoints.length = 0;
    setOnline(false);
    const seen: string[] = [];
    function View() {
      const [section] = useYtMusicSection("daft punk", true, { artistsOnly: true });
      seen.push(section.status);
      return createElement("view");
    }

    let renderer: ReactTestRenderer | undefined;
    try {
      await act(async () => {
        renderer = create(createElement(View));
      });
      await pause();
      assert.equal(asked.length, 0);
      assert.notEqual(seen.at(-1), "loading");

      await act(async () => setOnline(true));
      await pause();
      assert.equal(seen.at(-1), "loading");
      assert.equal(asked.length, 1);
    } finally {
      await act(() => renderer?.unmount());
      setOnline(true);
    }
  });

  test(`${build}: Search opened with a query asks for it alone, not the query before it`, async () => {
    asked.length = 0;
    setOnline(true);
    const handles: { setQuery?: (query: string) => void } = {};
    function View() {
      const [query, setQuery] = useState("daft");
      useYtMusicSection(query, true);
      useEffect(() => {
        handles.setQuery = setQuery;
      }, []);
      return createElement("view");
    }

    let renderer: ReactTestRenderer | undefined;
    try {
      await act(async () => {
        renderer = create(createElement(View));
      });
      // Recognize's Search in Wave lands its query before typing's pause ends.
      await act(async () => handles.setQuery?.("around the world"));
      await pause();
      assert.equal(asked.length, 1);
    } finally {
      await act(() => renderer?.unmount());
    }
  });

  test(`${build}: the Search tab asks for every query, the Library's results or not, once online`, async () => {
    asked.length = 0;
    setOnline(false);
    const blocks: (string | null)[] = [];
    function View() {
      const [, block] = useYtMusicSection("daft punk", true);
      blocks.push(block);
      return createElement("view");
    }

    let renderer: ReactTestRenderer | undefined;
    try {
      await act(async () => {
        renderer = create(createElement(View));
      });
      await pause();
      assert.equal(asked.length, 0);
      assert.equal(blocks.at(-1), "offline");
      await act(async () => setOnline(true));
      await pause();
      assert.equal(asked.length, 1);
      assert.equal(blocks.at(-1), null);
    } finally {
      await act(() => renderer?.unmount());
      setOnline(true);
    }
  });

  test(`${build}: on mobile data with the switch off, the Search tab asks nothing and says why`, async () => {
    asked.length = 0;
    network.mobileDataOff = true;
    const blocks: (string | null)[] = [];
    function View() {
      const [, block] = useYtMusicSection("daft punk", false);
      blocks.push(block);
      return createElement("view");
    }

    let renderer: ReactTestRenderer | undefined;
    try {
      await act(async () => {
        renderer = create(createElement(View));
      });
      await pause();
      assert.equal(asked.length, 0);
      assert.equal(blocks.at(-1), "mobileData");
    } finally {
      await act(() => renderer?.unmount());
      network.mobileDataOff = false;
    }
  });

  test(`${build}: Search shows artists before Videos and DJ reuses the completed result`, async () => {
    const gate = Promise.withResolvers<void>();
    replies.video = gate.promise;
    const query = "zimbra " + build;
    function Results({ dj }: { dj: boolean }) {
      const [section] = useYtMusicSection(query, true, dj ? { artistsOnly: true } : undefined);
      return createElement("view", {
        artist: section.status === "results" ? section.artists[0]?.name : undefined,
      });
    }
    let tree!: ReactTestRenderer;
    try {
      await act(() => {
        tree = create(createElement(Results, { dj: false }));
      });
      await pause();
      assert.equal(tree.root.findByType("view" as never).props.artist, "Zimbra");
      await act(async () => {
        gate.resolve();
        await gate.promise;
      });
      endpoints.length = 0;
      await act(() => tree.update(createElement(Results, { dj: true, key: "dj" })));
      assert.equal(tree.root.findByType("view" as never).props.artist, "Zimbra");
      await pause();
      assert.deepEqual(endpoints, []);
    } finally {
      gate.resolve();
      replies.video = undefined;
      await act(() => tree?.unmount());
    }
  });

  test(`${build}: Search after DJ still requests songs, albums and videos but not artists again`, async () => {
    replies.video = Promise.resolve();
    const query = "reverse " + build;
    function Results({ dj }: { dj: boolean }) {
      const [section] = useYtMusicSection(query, true, dj ? { artistsOnly: true } : undefined);
      return createElement("view", { status: section.status });
    }
    let tree!: ReactTestRenderer;
    try {
      await act(() => {
        tree = create(createElement(Results, { dj: true }));
      });
      await pause();
      endpoints.length = 0;
      await act(() => tree.update(createElement(Results, { dj: false, key: "search" })));
      await pause();
      assert.deepEqual([...endpoints].sort(), [
        "searchAlbums",
        "searchCommunityPlaylists",
        "searchSongs",
        "searchVideos",
      ]);
      assert.equal(tree.root.findByType("view" as never).props.status, "results");
    } finally {
      replies.video = undefined;
      await act(() => tree?.unmount());
    }
  });
}
