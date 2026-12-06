import assert from "node:assert/strict";
import { createHash, generateKeyPairSync } from "node:crypto";
import { test } from "node:test";
import { desktopKeyDigest, type DesktopEvidence } from "./desktopEvidence.ts";
import {
  artifactName,
  desktopHistoryKey,
  desktopLatestKey,
  desktopPublishedKey,
} from "./desktopProtocol.ts";
import { publishDesktop } from "./desktopPublish.ts";
import { desktopFilesPastRetention, desktopVersionFiles } from "./desktopRetention.ts";
import { verifiedDesktopUpdate } from "./desktopSignature.ts";
import { memoryStorage } from "./testing.ts";

test("desktop rollback republishes both verified installers under a fresh signed serial", async () => {
  const { privateKey, publicKey } = generateKeyPairSync("ed25519");
  const bucket = { ...memoryStorage(), putFile: async () => {} };
  const proof = (version: string): DesktopEvidence => {
    const file = (name: string) => ({
      name,
      sha512: Buffer.alloc(64).toString("base64"),
      size: 123,
    });
    return {
      source: "a".repeat(40),
      tag: `v${version}`,
      publicKeySha256: desktopKeyDigest(publicKey),
      files: {
        win32: [file(artifactName("win32", version))],
        linux: [file(artifactName("linux", version))],
      },
    };
  };
  const v1 = proof("0.71.0-ti");
  const v2 = proof("0.72.0-ti");
  const publish = (release: DesktopEvidence, rollback: boolean) =>
    publishDesktop({
      proof: release,
      root: ".",
      bucket,
      signingKey: privateKey,
      channel: "ti",
      rollback,
      now: () => 100,
    });
  await publish(v1, false);
  await publish(v2, false);
  const before = await bucket.read(desktopLatestKey("ti"));
  const target = await bucket.read(desktopPublishedKey("ti", "0.71.0-ti"));
  await bucket.put(desktopPublishedKey("ti", "0.71.0-ti"), "{}", "application/json");
  await assert.rejects(publish(v1, true), /signature/);
  assert.equal(await bucket.read(desktopLatestKey("ti")), before);
  await bucket.put(desktopPublishedKey("ti", "0.71.0-ti"), target!, "application/json");
  await publish(v1, true);

  const latest = JSON.parse((await bucket.read(desktopLatestKey("ti")))!);
  for (const platform of ["win32", "linux"] as const) {
    const manifest = verifiedDesktopUpdate(latest[platform], publicKey, "ti", platform);
    assert.equal(manifest.version, "0.71.0-ti");
    assert.equal(manifest.rollback, true);
    assert.equal(manifest.serial, 102);
  }
  await publish(v2, false);
  assert.deepEqual(JSON.parse((await bucket.read(desktopLatestKey("ti")))!), latest);
});

test("desktop rollback leaves the phone's update, history and pointers as they were", async () => {
  const { privateKey, publicKey } = generateKeyPairSync("ed25519");
  const bucket = { ...memoryStorage(), putFile: async () => {} };
  // What the phone's releases keep beside the desktop's (layout.ts).
  const phone = {
    "updates/ti/history.json": '[{"id":"a"}]',
    "updates/ti/native-a/latest.json": '{"updateId":"a"}',
    "assets/bundle-a": "bundle",
    "apks/ti/latest.json": '{"version":"0.72.0-ti"}',
    "notes/ti.json": "[]",
  };
  for (const [key, value] of Object.entries(phone))
    await bucket.put(key, value, "application/json");
  const proof = (version: string): DesktopEvidence => ({
    source: "a".repeat(40),
    tag: `v${version}`,
    publicKeySha256: desktopKeyDigest(publicKey),
    files: {
      win32: [
        {
          name: artifactName("win32", version),
          sha512: Buffer.alloc(64).toString("base64"),
          size: 1,
        },
      ],
      linux: [
        {
          name: artifactName("linux", version),
          sha512: Buffer.alloc(64).toString("base64"),
          size: 1,
        },
      ],
    },
  });
  const publish = (version: string, rollback: boolean) =>
    publishDesktop({
      proof: proof(version),
      root: ".",
      bucket,
      signingKey: privateKey,
      channel: "ti",
      rollback,
      now: () => 100,
    });
  await publish("0.71.0-ti", false);
  await publish("0.72.0-ti", false);
  await publish("0.71.0-ti", true);

  const { objects } = await bucket.list({ prefix: "" });
  const kept = objects.map(({ key }) => key).filter((key) => !key.startsWith("desktop/"));
  assert.deepEqual(kept.toSorted(), Object.keys(phone).toSorted());
  for (const [key, value] of Object.entries(phone)) assert.equal(await bucket.read(key), value);
});

const retentionFixture = () => {
  const { privateKey, publicKey } = generateKeyPairSync("ed25519");
  const storage = memoryStorage();
  const bucket = {
    ...storage,
    putFile: (key: string) => storage.put(key, "installer", "application/octet-stream"),
  };
  const proof = (version: string): DesktopEvidence => {
    const sha512 = createHash("sha512").update(version).digest("base64");
    const win = artifactName("win32", version);
    return {
      source: "a".repeat(40),
      tag: `v${version}`,
      publicKeySha256: desktopKeyDigest(publicKey),
      files: {
        win32: [
          { name: win, sha512, size: 1 },
          { name: `${win}.blockmap`, sha512, size: 1 },
        ],
        linux: [{ name: artifactName("linux", version), sha512, size: 1 }],
      },
    };
  };
  const publish = (version: string, rollback = false) =>
    publishDesktop({
      proof: proof(version),
      root: ".",
      bucket,
      signingKey: privateKey,
      channel: "ti",
      rollback,
      now: () => 100,
    });
  const files = async (version: string) =>
    (await bucket.list({ prefix: `desktop/ti/files/${version}/` })).objects.map(({ key }) => key);
  return { bucket, publish, files };
};

const versions = ["0.71.0-ti", "0.72.0-ti", "0.73.0-ti", "0.74.0-ti", "0.75.0-ti", "0.76.0-ti"];

test("publishing a 6th desktop version removes the oldest's files and keeps its manifest and notes", async () => {
  const { bucket, publish, files } = retentionFixture();
  for (const version of versions.slice(0, 5)) await publish(version);
  assert.equal((await files("0.71.0-ti")).length, 3);

  await publish("0.76.0-ti");

  assert.deepEqual(await files("0.71.0-ti"), []);
  for (const version of versions.slice(1)) assert.equal((await files(version)).length, 3);
  assert.notEqual(await bucket.read(desktopPublishedKey("ti", "0.71.0-ti")), null);
  const history = JSON.parse((await bucket.read(desktopHistoryKey("ti")))!);
  assert.deepEqual(
    history.releases.map(({ version }: { version: string }) => version),
    versions.toReversed(),
  );
});

test("a desktop rollback goes back only to one of the 5 kept versions", async () => {
  const { bucket, publish, files } = retentionFixture();
  for (const version of versions) await publish(version);
  const before = await bucket.read(desktopLatestKey("ti"));

  await assert.rejects(publish("0.71.0-ti", true), /last 5/);
  assert.equal(await bucket.read(desktopLatestKey("ti")), before);
  assert.deepEqual(await files("0.71.0-ti"), []);

  assert.equal(await publish("0.72.0-ti", true), true);
});

test("the cleanup lists every file past the kept versions, and only those", async () => {
  const { bucket, publish } = retentionFixture();
  // Files published before retention existed: put them back as they were.
  for (const version of versions) await publish(version);
  for (const version of versions.slice(0, 1))
    for (const { key } of await desktopVersionFiles(bucket, "ti", version))
      await bucket.put(key, "installer", "application/octet-stream");
  await publish("0.77.0-ti");
  await publish("0.78.0-ti");
  for (const version of versions.slice(0, 3))
    for (const { key } of await desktopVersionFiles(bucket, "ti", version))
      await bucket.put(key, "installer", "application/octet-stream");

  const past = await desktopFilesPastRetention(bucket, "ti");
  assert.deepEqual(
    [...new Set(past.map(({ version }) => version))],
    ["0.73.0-ti", "0.72.0-ti", "0.71.0-ti"],
  );
  assert.equal(past.length, 9);
  const { objects } = await bucket.list({ prefix: "desktop/ti/files/" });
  assert.equal(objects.length, 5 * 3 + 9);
});
