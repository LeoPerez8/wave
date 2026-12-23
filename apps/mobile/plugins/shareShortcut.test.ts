/// <reference types="node" />
import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { launcherIcons } from "@wave/core";
import type { AndroidConfig } from "expo/config-plugins";

import { addLauncherAliases } from "./launcherIcons.ts";
import { addShareShortcuts, shareShortcutFiles, type ManifestEntry } from "./shareShortcut.ts";

const LAUNCHER_ICONS = launcherIcons();

type Manifest = AndroidConfig.Manifest.AndroidManifest;

const named = (name: string) => ({ $: { "android:name": name } });

/** The parts of prebuild's manifest that matter here, with app.config.ts's SEND filter. */
const prebuildManifest = (): Manifest => ({
  manifest: {
    $: { "xmlns:android": "http://schemas.android.com/apk/res/android" },
    queries: [],
    application: [
      {
        $: { "android:name": ".MainApplication" },
        activity: [
          {
            $: { "android:name": ".MainActivity", "android:launchMode": "singleTask" },
            "intent-filter": [
              {
                action: [named("android.intent.action.MAIN")],
                category: [named("android.intent.category.LAUNCHER")],
              },
              {
                action: [named("android.intent.action.SEND")],
                category: [named("android.intent.category.DEFAULT")],
                data: [{ $: { "android:mimeType": "text/plain" } }],
              },
            ],
          },
        ],
      },
    ],
  },
});

const application = (manifest: Manifest) => manifest.manifest.application![0]!;

/** What `entry`'s shortcuts meta-data points at. */
const shortcutsResources = (entry: ManifestEntry): (string | undefined)[] =>
  (entry["meta-data"] ?? [])
    .filter((m) => m.$["android:name"] === "android.app.shortcuts")
    .map((m) => m.$["android:resource"]);

describe("addShareShortcuts", () => {
  test("every launcher icon points Android at the shortcuts file, whichever one is on", () => {
    const manifest = addShareShortcuts(addLauncherAliases(prebuildManifest()));
    const aliases = application(manifest)["activity-alias"] ?? [];
    assert.equal(aliases.length, LAUNCHER_ICONS.length);
    assert.equal(aliases.length, 3969);
    for (const alias of aliases) {
      assert.deepEqual(shortcutsResources(alias), ["@xml/shortcuts"], alias.$?.["android:name"]);
    }
  });

  test("without launcher icons, MainActivity is the launcher entry and points at it", () => {
    const main = application(addShareShortcuts(prebuildManifest())).activity![0]!;
    assert.deepEqual(shortcutsResources(main), ["@xml/shortcuts"]);
  });

  test("running prebuild again doesn't point at it twice", () => {
    const twice = addShareShortcuts(addShareShortcuts(addLauncherAliases(prebuildManifest())));
    for (const alias of application(twice)["activity-alias"] ?? []) {
      assert.equal(shortcutsResources(alias).length, 1);
    }
  });

  test("Wave stays listed in the share sheet for shared text, and only that", () => {
    const main = application(addShareShortcuts(addLauncherAliases(prebuildManifest())))
      .activity![0]!;
    const sends = (main["intent-filter"] ?? []).filter((f) =>
      (f.action ?? []).some((a) => a.$["android:name"] === "android.intent.action.SEND"),
    );
    assert.deepEqual(
      sends.flatMap((f) => (f.data ?? []).map((d) => d.$["android:mimeType"])),
      ["text/plain"],
    );
  });

  test("Quick Settings can bind the Recognize tile, once across repeated prebuilds", () => {
    const manifest = addShareShortcuts(addShareShortcuts(prebuildManifest()));
    const tiles = (application(manifest).service ?? []).filter(
      (service) =>
        service.$["android:name"] === "expo.modules.wavenative.recognize.RecognizeTileService",
    );
    assert.equal(tiles.length, 1);
    assert.equal(tiles[0]!.$["android:permission"], "android.permission.BIND_QUICK_SETTINGS_TILE");
    assert.equal(tiles[0]!.$["android:exported"], "true");
    assert.partialDeepStrictEqual(tiles[0]!.$, {
      "android:label": "@string/recognize_song",
      "android:icon": "@drawable/ic_recognize",
    });
    assert.deepEqual(
      tiles[0]!["intent-filter"]?.flatMap((filter) => filter.action),
      [named("android.service.quicksettings.action.QS_TILE")],
    );
  });
});

describe("shareShortcutFiles", () => {
  const shortcuts = shareShortcutFiles("dev.leoperez.wave")["xml/shortcuts.xml"] ?? "";

  test("declares one share target: shared text, into MainActivity, for the import category", () => {
    const targets = [...shortcuts.matchAll(/<share-target([^>]*)>([\s\S]*?)<\/share-target>/g)];
    assert.equal(targets.length, 1);
    const [, attributes, body] = targets[0]!;
    assert.match(attributes!, /android:targetClass="dev\.leoperez\.wave\.MainActivity"/);
    assert.deepEqual(
      [...body!.matchAll(/<data android:mimeType="([^"]*)"/g)].map(([, type]) => type),
      ["text/plain"],
    );
    assert.deepEqual(
      [...body!.matchAll(/<category android:name="([^"]*)"/g)].map(([, name]) => name),
      ["dev.leoperez.wave.category.IMPORT_SHARED_LINK"],
    );
  });

  /** The shortcuts of Wave's icon as the resource declares them, in order. */
  const launcherShortcuts = () =>
    [...shortcuts.matchAll(/<shortcut\s([^>]*?)>([\s\S]*?)<\/shortcut>/g)].map(
      ([, attributes, body]) => ({
        id: /android:shortcutId="([^"]*)"/.exec(attributes!)?.[1],
        label: /android:shortcutShortLabel="@string\/([^"]*)"/.exec(attributes!)?.[1] ?? "",
        icon: /android:icon="([^"]*)"/.exec(attributes!)?.[1] ?? "",
        action: /android:action="([^"]*)"/.exec(body!)?.[1],
        opens: [
          /android:targetPackage="([^"]*)"/.exec(body!)?.[1],
          /android:targetClass="([^"]*)"/.exec(body!)?.[1],
        ],
      }),
    );

  test("Wave's icon has Recognize Song, Search and Shuffle Favorites, each labelled in both languages", () => {
    const files = shareShortcutFiles("dev.leoperez.wave");
    /** String [name] in every file of the resource folder [folder]. */
    const text = (folder: string, name: string) =>
      Object.entries(files).flatMap(([path, xml]) =>
        path.startsWith(`${folder}/`)
          ? [...xml.matchAll(new RegExp(`<string name="${name}">([^<]*)</string>`, "g"))].map(
              ([, value]) => value,
            )
          : [],
      );
    assert.deepEqual(
      launcherShortcuts().map(({ id, label, action }) => [
        id,
        action,
        text("values", label),
        text("values-pt", label),
      ]),
      [
        [
          "recognize_song",
          "dev.leoperez.wave.action.RECOGNIZE",
          ["Recognize Song"],
          ["Reconhecer música"],
        ],
        ["search", "dev.leoperez.wave.action.SEARCH", ["Search"], ["Buscar"]],
        [
          "shuffle_favorites",
          "dev.leoperez.wave.action.SHUFFLE_FAVORITES",
          ["Shuffle Favorites"],
          ["Favoritas no aleatório"],
        ],
      ],
    );
  });

  test("every shortcut forwards its action without clearing Wave's existing task", () => {
    for (const { opens } of launcherShortcuts())
      assert.deepEqual(opens, [
        "dev.leoperez.wave",
        "expo.modules.wavenative.recognize.RecognizeShortcutActivity",
      ]);
    const manifest = addShareShortcuts(addShareShortcuts(prebuildManifest()));
    const forwarders = application(manifest).activity!.filter(
      (activity) =>
        activity.$["android:name"] ===
        "expo.modules.wavenative.recognize.RecognizeShortcutActivity",
    );
    assert.equal(forwarders.length, 1);
    assert.partialDeepStrictEqual(forwarders[0]!.$, {
      "android:taskAffinity": "",
      "android:theme": "@android:style/Theme.NoDisplay",
      "android:exported": "true",
      "android:excludeFromRecents": "true",
      "android:noHistory": "true",
    });
  });

  test("each shortcut shows its white glyph on the same coloured ground; the tile keeps the glyph Android tints", () => {
    const files = shareShortcutFiles("dev.leoperez.wave");
    /** The file a `@type/name` reference resolves to, whatever its qualifiers. */
    const resource = (reference: string): string => {
      const [, type, name] = /^@(\w+)\/(\w+)$/.exec(reference) ?? [];
      const path = Object.keys(files).find((p) =>
        new RegExp(`^${type}(-[^/]*)?/${name}\\.xml$`).test(p),
      );
      assert.ok(path, `no file for ${reference}`);
      return files[path]!;
    };
    const tile = (application(addShareShortcuts(prebuildManifest())).service ?? []).find(
      (service) =>
        service.$["android:name"] === "expo.modules.wavenative.recognize.RecognizeTileService",
    );
    // Expo omits service icons from its manifest attribute type.
    const tileIcon = (tile?.$ as Record<string, string> | undefined)?.["android:icon"] ?? "";
    const bars = "M4 10v4M8 6v12M12 3v18M16 7v10M20 10v4";
    const glyphs = [bars, "M3 10a7 7 0 1 0 14 0", "M18 4l3 3l-3 3"];
    const drawn = (xml: string, path: string) => {
      assert.ok(xml.includes(`android:pathData="${path}`), path);
      assert.match(xml, /android:strokeColor="#FFFFFFFF"/);
      assert.match(xml, /android:strokeWidth="2"/);
      assert.match(xml, /android:strokeLineCap="round"/);
    };
    drawn(resource(tileIcon), bars);
    const icons = launcherShortcuts().map(({ icon }) => icon);
    assert.equal(new Set([...icons, tileIcon]).size, 4);
    for (const [index, icon] of icons.entries()) {
      const adaptive = resource(icon);
      assert.match(adaptive, /<adaptive-icon/);
      const background = /<background android:drawable="@color\/(\w+)"/.exec(adaptive)?.[1];
      const colour = new RegExp(`<color name="${background}">(#[0-9A-Fa-f]{6})</color>`).exec(
        files["values/recognize.xml"]!,
      )?.[1];
      assert.equal(colour, "#006A5F");
      const foreground = /<foreground android:drawable="([^"]*)"/.exec(adaptive)?.[1] ?? "";
      assert.match(resource(foreground), /android:viewportWidth="108"/);
      drawn(resource(foreground), glyphs[index]!);
    }
  });
});
