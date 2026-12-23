import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

import { loadWithStubs, stubModule } from "../perf/renderHarness.ts";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

/** What the stubbed native modules and services answer, and their session listeners. */
interface Sessions {
  yt: unknown;
  wave: unknown;
  spotify: unknown;
  /** Reads not answered yet: each answers when the test says, in a JS turn of its own. */
  pending: (() => void)[];
  listeners: Record<string, (session: unknown) => void>;
}
const KEY = "__waveAccountSessions";
const sessions = (): Sessions =>
  ((globalThis as unknown as Record<string, Sessions>)[KEY] ??= {
    yt: { status: "signedOut" },
    wave: { status: "signedOut" },
    spotify: { status: "signedOut" },
    pending: [],
    listeners: {},
  });

const listening = (name: string) => `{
  addListener: (_event, listener) => {
    globalThis.${KEY}.listeners.${name} = listener;
    return { remove() {} };
  },
}`;

const [{ useAccountsSummary }] = await loadWithStubs<[typeof import("./accountsSummary.ts")]>(
  [import.meta.resolve("./accountsSummary.ts")],
  {
    "expo-router": stubModule(`
      import { useEffect } from ${JSON.stringify(import.meta.resolve("react"))};
      export const useFocusEffect = (effect) => useEffect(effect, [effect]);
    `),
    "@/native/waveAccount": stubModule(`
      import { answer } from "@/native/answer";
      export const WaveAccount = {
        ...${listening("wave")},
        session: () => answer(() => globalThis.${KEY}.wave),
      };
    `),
    "@/native/answer": stubModule(`
      export const answer = (read) =>
        new Promise((resolve) => globalThis.${KEY}.pending.push(() => resolve(read())));
    `),
    "@/native/waveYtMusic": stubModule(`export const WaveYtMusic = ${listening("yt")};`),
    "@/native/waveSpotify": stubModule(`export const WaveSpotify = ${listening("spotify")};`),
    "@/ytmusic/askYtMusic": stubModule(`
      import { answer } from "@/native/answer";
      export const askYtMusic = () =>
        answer(() => ({ _tag: "Success", success: globalThis.${KEY}.yt }));
    `),
    "@/spotify/askSpotify": stubModule(`
      import { answer } from "@/native/answer";
      export const askSpotify = () =>
        answer(() => ({ _tag: "Success", success: globalThis.${KEY}.spotify }));
    `),
    "effect/Result": stubModule(`export const isSuccess = (result) => result._tag === "Success";`),
  },
);

const yt = (name: string) => ({
  status: "signedIn",
  account: { name, email: `${name}@example.com`, channelHandle: null, photoUrl: null },
});

const mount = async () => {
  const lines: (string | null)[] = [];
  const signedIn: unknown[] = [];
  function Row() {
    const accounts = useAccountsSummary();
    lines.push(accounts.line);
    signedIn.push(accounts.signedIn);
    return null;
  }
  let renderer: ReactTestRenderer | undefined;
  await act(async () => {
    renderer = create(createElement(Row));
  });
  // The three reads answer one by one, as the native modules do.
  const state = sessions();
  while (state.pending.length > 0) await act(async () => state.pending.shift()!());
  return { lines, signedIn: () => signedIn.at(-1), unmount: () => act(() => renderer?.unmount()) };
};

test("Settings' sessions read again on a push render nothing when they say what they said (#1558)", async () => {
  const state = sessions();
  state.yt = yt("Ana");
  const first = await mount();
  try {
    // The mount, then the YT Music answer that changed the line: none for the two unchanged.
    assert.deepEqual(first.lines, [null, "YT Music: Ana"]);
    assert.deepEqual(first.signedIn(), { yt: true, wave: false });
  } finally {
    await first.unmount();
  }
  // Settings pushed again: each read answers the same sessions, as new objects.
  const again = await mount();
  try {
    assert.deepEqual(again.lines, [null, "YT Music: Ana"]);
    // A listener's session that changes nothing on the line renders nothing either.
    await act(async () => state.listeners.yt!(yt("Ana")));
    assert.equal(again.lines.length, 2);
    await act(async () => state.listeners.yt!(yt("Bia")));
    assert.deepEqual(again.lines.at(-1), "YT Music: Bia");
    assert.equal(again.lines.length, 3);
  } finally {
    await again.unmount();
  }
});
