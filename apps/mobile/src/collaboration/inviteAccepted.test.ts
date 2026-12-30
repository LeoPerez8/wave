import assert from "node:assert/strict";
import { afterEach, beforeEach, mock, test } from "node:test";
import { createElement, Fragment, useLayoutEffect } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

import { flightStubs, phone, viewAt } from "../perf/flightPhoneStub.ts";
import { loadWithStubs, stubModule } from "../perf/renderHarness.ts";

Object.assign(globalThis, {
  IS_REACT_ACT_ENVIRONMENT: true,
  inviteAcceptedTest: { account: { name: "Rui", photoUrl: null } },
});
const reanimated = (flightStubs as Record<string, string>)["react-native-reanimated"]!;
const [{ foldedBar, useInviteAccepted }, { flights }, { FlightLayer }] = await loadWithStubs<
  [
    typeof import("./inviteAccepted.tsx"),
    typeof import("../motion/flight.ts"),
    typeof import("../motion/FlightLayer.tsx"),
  ]
>(
  [
    import.meta.resolve("./inviteAccepted.tsx"),
    import.meta.resolve("../motion/flight.ts"),
    import.meta.resolve("../motion/FlightLayer.tsx"),
  ],
  {
    ...flightStubs,
    "@/catalog/MemberCircle": stubModule(`export const MemberCircle = "circle";`),
    "@/sync/ownAccount": stubModule(
      "export const useOwnAccount = () => globalThis.inviteAcceptedTest.account;",
    ),
    "react-native-reanimated": stubModule(`
      import { useState } from ${JSON.stringify(import.meta.resolve("react"))};
      import { makeMutable } from ${JSON.stringify(reanimated)};
      export * from ${JSON.stringify(reanimated)};
      export { default } from ${JSON.stringify(reanimated)};
      export const useSharedValue = value => useState(() => makeMutable(value))[0];`),
  },
);

const inviteOf = (members: number) =>
  ({
    id: "1",
    playlistName: "Road trip",
    members: ["Ana", "Bia", "Caio"].slice(0, members).map((name, index) => ({
      accountId: name[0]!.toLowerCase(),
      name,
      photoUrl: null,
      joinedAt: index,
      owner: index === 0,
      self: false,
    })),
  }) as never;
let invite = inviteOf(1);
const screen = () =>
  createElement(Fragment, null, createElement(FlightLayer), createElement(Preview, { invite }));
let accepted: ReturnType<typeof useInviteAccepted>;
function Preview({ invite }: { invite: never }) {
  const now = useInviteAccepted(invite);
  const { stage, circle, members, you } = now;
  useLayoutEffect(() => {
    accepted = now;
  });
  return createElement(
    Fragment,
    null,
    stage === "settled" ? null : createElement("bar" as never, { ref: circle } as never),
    members === undefined ? null : createElement("line" as never, { ref: you.ref } as never),
  );
}
let tree: ReactTestRenderer;
let resolved: boolean;
const accept = () =>
  act(async () => {
    void accepted.accept().then(() => (resolved = true));
  });
const folded = () =>
  act(async () => {
    mock.timers.tick(5000);
  });
const pass = (ms: number) =>
  act(async () => {
    Array.from(phone.running.values()).forEach((tick) => tick(ms));
  });

beforeEach(async () => {
  mock.timers.enable({ apis: ["setTimeout"] });
  Object.assign(phone, { scale: 1, reach: 0 });
  phone.running.clear();
  resolved = false;
  invite = inviteOf(1);
  await act(async () => {
    tree = create(screen(), {
      createNodeMock: ({ type }) =>
        viewAt(() =>
          (type as unknown) === "bar"
            ? { left: 320, top: 700, right: 352, bottom: 732 }
            : { left: 24, top: 300, right: 56, bottom: 332 },
        ),
    });
  });
});
afterEach(async () => {
  await act(async () => tree.unmount());
  mock.timers.reset();
});

test("the bar stays whole until the service takes the Accept", () => {
  assert.equal(accepted.stage, "asking");
  assert.equal(accepted.fold.get(), 0);
  assert.equal(accepted.members, undefined);
});

test("the bar folds, then you rise to your place after the members, and only then does it settle", async () => {
  await accept();
  assert.equal(accepted.stage, "folding");
  await pass(100);
  assert.ok(accepted.fold.get() > 0 && accepted.fold.get() < 1);
  await folded();
  assert.equal(accepted.stage, "rising");
  assert.deepEqual(
    accepted.members?.map(({ accountId }) => accountId),
    ["a", "self"],
  );
  assert.equal(accepted.you.away, true, "the line waits for your picture");
  assert.equal(resolved, false);
  await pass(5000);
  assert.equal(accepted.stage, "settled");
  assert.equal(accepted.you.away, false);
  assert.equal(resolved, true);
});

for (const [count, waits] of [
  [2, false],
  [3, true],
] as const)
  test(`joining ${count} others, the page ${waits ? "waits for you to fade among those counted" : "opens as you land"}`, async () => {
    invite = inviteOf(count);
    await act(async () => tree.update(screen()));
    await accept();
    await folded();
    assert.equal(accepted.you.landing, true);
    assert.equal(accepted.members?.at(-1)?.self, true);
    await pass(5000);
    assert.equal(accepted.stage, "settled");
    assert.equal(accepted.you.landing, false);
    assert.equal(resolved, !waits);
    await folded();
    assert.equal(resolved, true);
  });

test("Back in the middle leaves nothing flying", async () => {
  await accept();
  await folded();
  await pass(100);
  assert.equal(flights.get().size, 1);
  await act(async () => tree.update(createElement(FlightLayer)));
  assert.equal(flights.get().size, 0);
});

test("with Remove animations you're simply among them", async () => {
  phone.scale = 0;
  await accept();
  assert.equal(accepted.stage, "settled");
  assert.equal(accepted.you.away, false);
  assert.equal(resolved, true);
});

test("the bar folds from its whole box into a circle", () => {
  assert.deepEqual(foldedBar(0, 336, 56, 32), {
    right: 0,
    top: 0,
    width: 336,
    height: 56,
    borderRadius: 28,
  });
  assert.deepEqual(foldedBar(1, 336, 56, 32), {
    right: 12,
    top: 12,
    width: 32,
    height: 32,
    borderRadius: 16,
  });
});
