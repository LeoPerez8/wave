import assert from "node:assert/strict";
import { test } from "node:test";
import { storageUsage } from "./index.ts";

const phone = {
  app: 120_000_000,
  dataIncludingCache: 200_000_000,
  cache: 50_000_000,
  free: 48_000_000_000,
  capacity: 256_000_000_000,
};
const files = { count: 2430, bytes: 12_400_000_000 };

test("Storage keeps labels with sizes and counts Android's cache just once", () => {
  const usage = storageUsage(phone, files, "en");
  assert.deepEqual(usage, {
    summary: "Wave 320 MB · Songs 12.4 GB · Free 48 GB",
    wave: "320 MB",
    app: "120 MB",
    data: "150 MB",
    cache: "50 MB",
    local: "2,430 local songs",
    songs: "12.4 GB",
    free: "48 GB",
    capacity: "256 GB",
  });
});

test("unknown readings stay distinct from an empty Library and zero bytes", () => {
  const empty = storageUsage(null, { count: 0, bytes: 0 }, "pt-BR");
  assert.equal(empty.summary, "Wave — · Músicas 0 MB · Livre —");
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
