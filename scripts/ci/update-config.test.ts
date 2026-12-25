import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type TestContext, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { manifestMetaData } from "./apk-version.ts";
import { fixtureShell } from "./test-shell.ts";
import {
  stampManifestSource,
  updateChannel,
  updateMetaData,
  withEmbeddedUpdate,
} from "./update-config.ts";

describe("updateChannel", () => {
  const cases: [string, string, string | null][] = [
    ["push", "refs/heads/main", "ti"],
    ["push", "refs/heads/ti", null],
    ["push", "refs/tags/v0.5.6-ti", "ti"],
    ["push", "refs/tags/v0.5.6", "main"],
    ["pull_request", "refs/pull/12/merge", null],
    ["push", "refs/heads/feat/887-js-ota-updates", null],
    // A promotion starts the tag's run by hand, since its token's tag push starts none.
    ["workflow_dispatch", "refs/tags/v0.5.6", "main"],
    ["workflow_dispatch", "refs/tags/v0.5.6-ti", "ti"],
    ["workflow_dispatch", "refs/heads/main", null],
  ];
  for (const [event, ref, channel] of cases) {
    it(`gives ${event} of ${ref} the channel ${channel}`, () => {
      assert.equal(updateChannel({ event, ref }), channel);
    });
  }
});

describe("updateMetaData", () => {
  it("turns updates on for a channel and names it in the request headers", () => {
    assert.deepEqual(updateMetaData("ti", "apk-v1-abc"), {
      "expo.modules.updates.ENABLED": true,
      "expo.modules.updates.EXPO_RUNTIME_VERSION": "apk-v1-abc",
      "expo.modules.updates.UPDATES_CONFIGURATION_REQUEST_HEADERS_KEY":
        '{"expo-channel-name":"ti","wave-update-pass":"none"}',
    });
  });

  it("turns updates off for a build with no channel", () => {
    assert.equal(updateMetaData(null, "apk-v1-abc")["expo.modules.updates.ENABLED"], false);
  });
});

describe("stampManifestSource", () => {
  // As prebuild writes it from app.config.ts's placeholders.
  const source = `<manifest><application>
    <meta-data android:name="expo.modules.updates.ENABLED" android:value="false"/>
    <meta-data android:name="expo.modules.updates.EXPO_RUNTIME_VERSION" android:value="@string/expo_runtime_version"/>
    <meta-data android:name="expo.modules.updates.UPDATES_CONFIGURATION_REQUEST_HEADERS_KEY" android:value="{&quot;expo-channel-name&quot;:&quot;none&quot;,&quot;wave-update-pass&quot;:&quot;none&quot;}"/>
  </application></manifest>`;

  it("writes the channel and runtime version over prebuild's placeholders", () => {
    const stamped = stampManifestSource(source, updateMetaData("main", "apk-v1-abc"));
    assert.match(stamped, /updates\.ENABLED" android:value="true"/);
    assert.match(stamped, /EXPO_RUNTIME_VERSION" android:value="apk-v1-abc"/);
    assert.ok(
      stamped.includes(
        'android:value="{&quot;expo-channel-name&quot;:&quot;main&quot;,&quot;wave-update-pass&quot;:&quot;none&quot;}"',
      ),
    );
  });

  it("leaves the signing certificate as prebuild wrote it", () => {
    const certificate = `<meta-data android:name="expo.modules.updates.CODE_SIGNING_CERTIFICATE" android:value="-----BEGIN CERTIFICATE-----&#xA;AAAA&#xA;-----END CERTIFICATE-----&#xA;"/>`;
    const signed = source.replace("</application>", `${certificate}</application>`);
    const stamped = stampManifestSource(signed, updateMetaData("main", "apk-v1-abc"));
    assert.ok(stamped.includes(certificate));
  });

  it("refuses a manifest prebuild wrote no updates entry into", () => {
    assert.throws(
      () => stampManifestSource("<manifest/>", updateMetaData("ti", "x")),
      /updates\.ENABLED/,
    );
  });
});

/** An APK's files that hold what it says about updates, unpacked, as its build left them. */
const unpackedApk = (t: TestContext) => {
  const dir = mkdtempSync(join(tmpdir(), "wave-update-config-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  // aapt2-compiled manifest with the three update metadata entries for the ti channel.
  const fixture = new URL("./fixtures/AndroidManifest-updates.axml", import.meta.url);
  writeFileSync(join(dir, "AndroidManifest.xml"), readFileSync(fixture));
  mkdirSync(join(dir, "assets"));
  const kept = { id: "kept", commitTime: Date.parse("2027-01-01T00:00:00.000Z"), assets: [] };
  writeFileSync(join(dir, "assets/app.manifest"), JSON.stringify(kept));
  return dir;
};
const script = fileURLToPath(new URL("./update-config.ts", import.meta.url));
const updateConfig = (args: string[], env: Record<string, string> = {}) =>
  execFileSync(process.execPath, [script, ...args], {
    encoding: "utf8",
    env: {
      ...process.env,
      WAVE_UPDATE_CHANNEL: "main",
      WAVE_RUNTIME_VERSION: "apk-v1-abc",
      ...env,
    },
    stdio: ["ignore", "pipe", "pipe"],
    windowsHide: true,
  }).trim();

it("preserves the pass placeholder when stamping an unpacked APK for a different channel", (t) => {
  const dir = unpackedApk(t);
  const manifestPath = join(dir, "AndroidManifest.xml");
  updateConfig(["stamp-apk", dir]);
  const metadata = manifestMetaData(
    readFileSync(manifestPath),
    "expo.modules.updates.UPDATES_CONFIGURATION_REQUEST_HEADERS_KEY",
  );
  assert.deepEqual(JSON.parse(String(metadata)), {
    "expo-channel-name": "main",
    "wave-update-pass": "none",
  });
});

describe("the embedded update's date", () => {
  const PROMOTED = { WAVE_UPDATE_DATE: "2027-01-05T10:00:00.000Z" };
  const embedded = (dir: string) => join(dir, "assets/app.manifest");

  it("is the promoted release's in a full build, whose update stays as built otherwise", (t) => {
    const dir = unpackedApk(t);
    updateConfig(["stamp-date", dir], PROMOTED);
    assert.deepEqual(JSON.parse(readFileSync(embedded(dir), "utf8")), {
      id: "kept",
      commitTime: Date.parse(PROMOTED.WAVE_UPDATE_DATE),
      assets: [],
    });
    assert.equal(updateConfig(["embedded-date", embedded(dir)]), PROMOTED.WAVE_UPDATE_DATE);
  });

  it("is the promoted release's in a repack too, and the repack's own time without one", (t) => {
    const dir = unpackedApk(t);
    updateConfig(["stamp-apk", dir], PROMOTED);
    assert.equal(updateConfig(["embedded-date", embedded(dir)]), PROMOTED.WAVE_UPDATE_DATE);
    const before = Date.now();
    updateConfig(["stamp-apk", dir], { WAVE_UPDATE_DATE: "" });
    assert.ok(Date.parse(updateConfig(["embedded-date", embedded(dir)])) >= before);
  });

  const noZip = spawnSync("zip", ["-v"], { windowsHide: true }).error && "needs zip";
  it("goes into an APK Gradle built and signed", { skip: noZip }, (t) => {
    const dir = unpackedApk(t);
    const apk = join(dir, "app-release.apk");
    const files = ["AndroidManifest.xml", "assets/app.manifest"];
    execFileSync("zip", ["-q", apk, ...files], { cwd: dir, windowsHide: true });
    // The signature is a block between the entries and their directory.
    const built = readFileSync(apk);
    const end = built.lastIndexOf(Buffer.from("PK\x05\x06"));
    const directory = built.readUInt32LE(end + 16);
    const block = Buffer.alloc(4096, "APK Sig Block 42");
    built.writeUInt32LE(directory + block.length, end + 16);
    writeFileSync(
      apk,
      Buffer.concat([built.subarray(0, directory), block, built.subarray(directory)]),
    );

    const dateApk = fileURLToPath(new URL("./date-apk.sh", import.meta.url));
    const dated = spawnSync(fixtureShell(), [dateApk, apk], {
      encoding: "utf8",
      env: { ...process.env, ...PROMOTED },
      windowsHide: true,
    });
    assert.equal(dated.status, 0, dated.stderr);
    const read = (file: string) => execFileSync("unzip", ["-p", apk, file], { windowsHide: true });
    assert.equal(
      JSON.parse(read("assets/app.manifest").toString()).commitTime,
      Date.parse(PROMOTED.WAVE_UPDATE_DATE),
    );
    assert.deepEqual(read("AndroidManifest.xml"), readFileSync(join(dir, "AndroidManifest.xml")));
  });

  it("is never one that isn't a date", (t) => {
    const dir = unpackedApk(t);
    for (const WAVE_UPDATE_DATE of ["", "yesterday"])
      assert.throws(() => updateConfig(["stamp-date", dir], { WAVE_UPDATE_DATE }));
    assert.equal(updateConfig(["embedded-date", embedded(dir)]), "2027-01-01T00:00:00.000Z");
  });
});

describe("withEmbeddedUpdate", () => {
  it("gives a repacked APK's JS its own identity and keeps the asset list", () => {
    const kept = JSON.stringify({ id: "old", commitTime: 1, assets: [{ name: "a" }] });
    assert.deepEqual(JSON.parse(withEmbeddedUpdate(kept, { id: "new", commitTime: 2 })), {
      id: "new",
      commitTime: 2,
      assets: [{ name: "a" }],
    });
  });
});
