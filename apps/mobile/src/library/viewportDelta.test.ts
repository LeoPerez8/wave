import assert from "node:assert/strict";
import { test } from "node:test";

import type { NativeMenuRow } from "@wave/core";
import {
  ROW_FLAGS,
  nextViewportUpdate,
  viewportRowPlan,
  type PublishedViewport,
  type ViewportMode,
  type ViewportRow,
} from "./viewportDelta.ts";

const menu: readonly NativeMenuRow[] = [
  { action: "play", label: "Play", destructive: false, enabled: true },
];
const remove = { action: "removeFromPlaylist", label: "Remove", accessibilityLabel: "Remove" };
const row = (id: number, extra: Partial<ViewportRow> = {}): ViewportRow => ({
  id,
  title: "Song " + id,
  detail: "Artist",
  description: "Song " + id + ", Artist",
  trailing: "",
  covers: ["/c/" + id],
  flags: ROW_FLAGS.checkable,
  progress: -1,
  left: remove,
  right: null,
  menu,
  ...extra,
});
const mode: ViewportMode = {
  menuPrefix: "song",
  grid: false,
  finding: false,
  query: "",
  reorderable: true,
  delay: 300,
  moveUp: "Move Up",
  moveDown: "Move Down",
  ink: 1,
  secondary: 2,
  highlight: 3,
  danger: 4,
  surface: 5,
  hairline: 6,
  scrim: 7,
  initialOffset: 0,
  marks: [],
};
const publish = (
  previous: PublishedViewport | undefined,
  rows: readonly ViewportRow[],
  options: { mode?: ViewportMode; checked?: readonly number[] | null } = {},
) =>
  nextViewportUpdate(previous, {
    session: "s",
    rows,
    mode: options.mode ?? mode,
    checked: options.checked ?? null,
  });

test("the first publication sends every row once, as columns, with the order and mode", () => {
  const rows = Array.from({ length: 10_000 }, (_, id) => row(id));
  const { update, published } = publish(undefined, rows);
  assert.ok(update);
  assert.equal(update.order?.length, 10_000);
  assert.equal(update.rows?.ids.length, 10_000);
  assert.equal(update.rows?.titles[4321], "Song 4321");
  // Shared tables: one swipe and one menu for ten thousand rows.
  assert.equal(update.swipes.length, 1);
  assert.equal(update.menus.length, 1);
  assert.equal(update.rows?.left[9], 0);
  assert.equal(update.rows?.right[9], -1);
  assert.equal(update.mode?.scope, "s.1");
  assert.equal(published.order.length, 10_000);
});

test("nothing changed publishes nothing", () => {
  const rows = [row(1), row(2)];
  const first = publish(undefined, rows);
  const again = publish(first.published, [row(1), row(2)]);
  assert.equal(again.update, null);
  assert.equal(again.published, first.published);
});

test("a progress tick sends only its row, without the order", () => {
  const first = publish(undefined, [row(1), row(2), row(3)]);
  const { update } = publish(first.published, [row(1), row(2, { progress: 40 }), row(3)]);
  assert.ok(update);
  assert.equal(update.order, null);
  assert.deepEqual(update.rows?.ids, [2]);
  assert.deepEqual(update.rows?.progress, [40]);
  assert.equal(update.mode, null);
  assert.equal(update.revision, first.published.revision + 1);
});

test("a reorder sends the order alone and opens a new scope for the rows' moves", () => {
  const first = publish(undefined, [row(1), row(2), row(3)]);
  const { update, published } = publish(first.published, [row(2), row(1), row(3)]);
  assert.deepEqual(update?.order, [2, 1, 3]);
  assert.equal(update?.rows, null);
  assert.equal(update?.mode?.scope, "s.2");
  assert.equal(published.scope, "s.2");
});

test("Find narrows the order without resending the rows it hides or brings back", () => {
  const first = publish(undefined, [row(1), row(2), row(3)]);
  const found = publish(first.published, [row(2)], { mode: { ...mode, finding: true } });
  assert.deepEqual(found.update?.order, [2]);
  assert.equal(found.update?.rows, null);
  const cleared = publish(found.published, [row(1), row(2), row(3)]);
  assert.deepEqual(cleared.update?.order, [1, 2, 3]);
  assert.equal(cleared.update?.rows, null);
});

test("checks are sent when they change; ending selection sends none", () => {
  const first = publish(undefined, [row(1), row(2)]);
  const started = publish(first.published, [row(1), row(2)], { checked: [1] });
  assert.equal(started.update?.checks, true);
  assert.deepEqual(started.update?.checked, [1]);
  const same = publish(started.published, [row(1), row(2)], { checked: [1] });
  assert.equal(same.update, null);
  const ended = publish(same.published, [row(1), row(2)]);
  assert.equal(ended.update?.checks, true);
  assert.equal(ended.update?.checked, null);
});

test("a row's plan revision grows only when its title or menu changes", () => {
  const first = publish(undefined, [row(1), row(2)]);
  const ticked = publish(first.published, [row(1, { progress: 3 }), row(2)]);
  assert.deepEqual(ticked.update?.rows?.menuRevisions, [first.published.revision]);
  const share = [...menu, { action: "share", label: "Share", destructive: false, enabled: true }];
  const shared = publish(ticked.published, [row(1, { progress: 3, menu: share }), row(2)]);
  assert.deepEqual(shared.update?.rows?.menuRevisions, [shared.published.revision]);
});

test("a row's plan, as the native host builds it, carries the moves its place allows", () => {
  const { published } = publish(undefined, [row(1), row(2), row(3)]);
  assert.deepEqual(
    viewportRowPlan(published, 1)?.rows.map((each) => each.action),
    ["play", "moveDown"],
  );
  assert.deepEqual(
    viewportRowPlan(published, 2)?.rows.map((each) => each.action),
    ["play", "moveUp", "moveDown"],
  );
  assert.equal(viewportRowPlan(published, 2)?.item, "song:2@s.1");
  const selecting = publish(published, [row(1), row(2), row(3)], { checked: [] }).published;
  assert.deepEqual(
    viewportRowPlan(selecting, 2)?.rows.map((each) => each.action),
    ["play"],
  );
  assert.equal(viewportRowPlan(published, 9), undefined);
  const unplanned = publish(undefined, [row(1, { menu: null })]).published;
  assert.equal(viewportRowPlan(unplanned, 1), undefined);
});

test("a new session is a new scope for every plan", () => {
  const first = publish(undefined, [row(1)]);
  const next = nextViewportUpdate(first.published, {
    session: "t",
    rows: [row(1)],
    mode,
    checked: null,
  });
  assert.equal(next.update?.mode?.scope, "t.2");
});
