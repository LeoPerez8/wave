import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import type { ArtistRow } from "@wave/client";
import { followArtistKey, type FollowedArtist } from "@wave/core";
import { loadWithStubs, stubImports } from "../perf/renderHarness.ts";

const phone = { enabled: true, photos: true, online: true, settled: true, asks: [] as string[] };
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true, __portraits: phone });
const modules = [import.meta.resolve("./followArtistSearch.ts")] as const;
const [{ useFollowPortrait }] = await loadWithStubs<[typeof import("./followArtistSearch.ts")]>(
  [...modules],
  stubImports(modules, /^(?:react|@wave\/core|effect\/.*)$/, {
    "@/lib/screenTiming": { useScreenSettled: "() => globalThis.__portraits.settled" },
    "@/native/waveNative": { online: "() => globalThis.__portraits.online" },
    "./artistPhotos": { useArtistPhoto: "() => null" },
    "@/settings/artistPhotos": {
      useArtistPhotosEnabled: "() => globalThis.__portraits.photos",
      artistPhotosEnabled: "() => globalThis.__portraits.photos",
    },
    "@/settings/followedArtists": {
      useFollowedArtistsEnabled: "() => globalThis.__portraits.enabled",
      followedArtistsEnabled: "() => globalThis.__portraits.enabled",
    },
    "@wave/client/follows/followArtistSearch": {
      askFollowArtists: `async (_, query) => {
        globalThis.__portraits.asks.push(query);
        return [
          {name:"Sol",deezerId:1,imageUrl:"https://namesake",fans:200},
          {name:"Sol",deezerId:2,imageUrl:"https://sol",fans:50}
        ];
      }`,
    },
  }),
);

const draw = async (name: string, deezerId: number | null, local?: ArtistRow) => {
  const follow = { name, key: followArtistKey(name), deezerId } as FollowedArtist;
  function Row() {
    return createElement("image", { source: useFollowPortrait(follow, local) });
  }
  let tree!: ReactTestRenderer;
  await act(async () => {
    tree = create(createElement(Row));
  });
  const image = tree.root.findByType("image" as never).props.source;
  act(() => tree.unmount());
  return image;
};

test("only visible, settled follows with no art ask for a portrait, respecting both switches", async () => {
  for (const gate of ["enabled", "photos", "settled", "online"] as const) {
    phone[gate] = false;
    assert.equal((await draw("Sol", 2)).imageUrl ?? null, null);
    phone[gate] = true;
  }
  const local = { name: "Sol", thumbPath: "/album.jpg", artworkPath: null } as ArtistRow;
  assert.equal((await draw("Sol", 2, local)).thumbPath, "/album.jpg");
  assert.deepEqual(phone.asks, []);
  assert.equal((await draw("Sol", 2, { ...local, thumbPath: null })).imageUrl, "https://sol");
  phone.online = false;
  assert.equal((await draw("Sol", 2)).imageUrl, "https://sol");
  phone.online = true;
  assert.equal((await draw("Another", null)).imageUrl, null);
  assert.equal(phone.asks.length, 2);
});
