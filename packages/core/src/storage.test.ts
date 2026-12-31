import assert from "node:assert/strict";
import { test } from "node:test";
import { storageSliceAt, storageSliceLabel, storageSlices, storageUsage } from "./index.ts";

const phone = {
  app: 120_000_000,
  dataIncludingCache: 200_000_000,
  cache: 50_000_000,
  free: 48_000_000_000,
  capacity: 256_000_000_000,
};
const files = { count: 2430, bytes: 12_400_000_000 };

test("Storage keeps labels with sizes and counts Android's cache just once", () => {
  const { slices, ...usage } = storageUsage(phone, files, "en");
  assert.equal(slices?.length, 4);
  assert.deepEqual(usage, {
    summary: "Wave 320 MB · Songs 12.4 GB · Free 48 GB",
    wave: "320 MB",
    app: "120 MB",
    data: "150 MB",
    cache: "50 MB",
    local: "2,430 local songs",
    songs: "12.4 GB",
    other: "195.3 GB",
    free: "48 GB",
    capacity: "256 GB",
  });
});

test("unknown readings stay distinct from an empty Library and zero bytes", () => {
  const empty = storageUsage(null, { count: 0, bytes: 0 }, "pt-BR");
  assert.equal(empty.summary, "Wave — · Músicas 0 MB · Livre —");
  assert.equal(empty.other, "—");
  assert.equal(empty.local, "Nenhuma música local");
  const partial = storageUsage({ ...phone, free: 0, cache: null }, null, "en");
  assert.deepEqual(
    [
      partial.wave,
      partial.data,
      partial.cache,
      partial.local,
      partial.songs,
      partial.free,
      partial.capacity,
    ],
    ["320 MB", "—", "—", "Local songs", "—", "0 MB", "256 GB"],
  );
});

test("Portuguese groups thousands, rounds the byte total once and uses decimal GB", () => {
  const usage = storageUsage(
    { ...phone, app: 600_000, dataIncludingCache: 700_000, cache: 0 },
    files,
    "pt-BR",
  );
  assert.equal(usage.summary, "Wave 1 MB · Músicas 12,4 GB · Livre 48 GB");
  assert.equal(usage.local, "2.430 músicas locais");
  assert.equal(
    storageUsage(phone, { count: 1, bytes: 1_250_000_000 }, "pt-BR").local,
    "1 música local",
  );
  assert.equal(storageUsage(phone, { count: 1, bytes: 1_250_000_000 }, "en").songs, "1.3 GB");
});

test("a nonempty index with no measured bytes keeps the count without claiming 0 MB", () => {
  const usage = storageUsage(null, { count: 1, bytes: 0 }, "en");
  assert.equal(usage.local, "1 local song");
  assert.equal(usage.songs, "—");
});

const GB = 1_000_000_000;

test("the storage bar's slices add up to the phone's capacity", () => {
  const slices = storageSlices(phone, files, true);
  assert.deepEqual(
    slices?.map(({ part, bytes }) => [part, bytes]),
    [
      ["wave", 0.32 * GB],
      ["songs", 12.4 * GB],
      ["other", (256 - 48 - 0.32 - 12.4) * GB],
      ["free", 48 * GB],
    ],
  );
  assert.deepEqual(
    slices?.map(({ percent }) => Math.round(percent)),
    [0, 5, 76, 19],
  );
});

test("a slice too small to see gets a minimum width, taken from the others", () => {
  const slices = storageSlices(phone, files, true)!;
  const widths = slices.map(({ width }) => width);
  assert.equal(widths[0], 0.027);
  assert.ok(Math.abs(widths.reduce((sum, width) => sum + width, 0) - 1) < 1e-9);
  assert.ok(widths[1]! > widths[0]! && widths[1]! < widths[3]! && widths[3]! < widths[2]!);
});

test("a full phone keeps every slice at its minimum or more", () => {
  const full = { ...phone, free: 1, app: 1, dataIncludingCache: 0 };
  const widths = storageSlices(full, { count: 1, bytes: 255.9 * GB }, true)!.map((s) => s.width);
  assert.ok(widths.every((width) => width >= 0.027));
  assert.ok(Math.abs(widths.reduce((sum, width) => sum + width, 0) - 1) < 1e-9);
});

test("an empty part has no slice", () => {
  assert.deepEqual(
    storageSlices(phone, { count: 0, bytes: 0 }, true)?.map(({ part }) => part),
    ["wave", "other", "free"],
  );
});

test("there are no slices until every number is read", () => {
  assert.equal(storageSlices(null, files, true), null);
  assert.equal(storageSlices(phone, null, true), null);
  assert.equal(storageSlices(phone, files, null), null);
  for (const missing of ["app", "dataIncludingCache", "free", "capacity"])
    assert.equal(storageSlices({ ...phone, [missing]: null }, files, true), null);
  assert.equal(storageSlices(phone, { count: 3, bytes: 0 }, true), null);
  assert.equal(storageSlices({ ...phone, capacity: 0 }, files, true), null);
});

test("songs on a card, or more than the phone has used, take no slice of the phone", () => {
  const parts = (slices: ReturnType<typeof storageSlices>) => slices?.map(({ part }) => part);
  assert.deepEqual(parts(storageSlices(phone, files, false)), ["wave", "other", "free"]);
  const many = { count: 9, bytes: 230 * GB };
  assert.deepEqual(parts(storageSlices(phone, many, true)), ["wave", "other", "free"]);
});

test("each slice is named with its share", () => {
  const names = (language: "en" | "pt-BR") =>
    storageSlices(phone, files, true)!.map((slice) => storageSliceLabel(slice, language));
  assert.deepEqual(names("en"), [
    "Wave · <1%",
    "Songs · 5%",
    "Everything else · 76%",
    "Free · 19%",
  ]);
  assert.deepEqual(names("pt-BR"), [
    "Wave · <1%",
    "Músicas · 5%",
    "Todo o resto · 76%",
    "Livre · 19%",
  ]);
});

test("the slice under a finger", () => {
  const slices = storageSlices(phone, files, true)!;
  assert.equal(storageSliceAt(slices, -0.1), 0);
  assert.equal(storageSliceAt(slices, 0.01), 0);
  assert.equal(storageSliceAt(slices, 0.05), 1);
  assert.equal(storageSliceAt(slices, 0.5), 2);
  assert.equal(storageSliceAt(slices, 1.4), 3);
});
