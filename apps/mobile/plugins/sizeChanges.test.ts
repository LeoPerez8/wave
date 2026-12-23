/// <reference types="node" />
import assert from "node:assert/strict";
import { test } from "node:test";
import type { AndroidConfig } from "expo/config-plugins";

import { handleSizeChanges } from "./sizeChanges.ts";

test("a new text or display size keeps the activity, along with what it already handles", () => {
  // Expo's template (expo/template.tgz).
  const template =
    "keyboard|keyboardHidden|orientation|screenSize|screenLayout|uiMode|smallestScreenSize|assetsPaths";
  const manifest: AndroidConfig.Manifest.AndroidManifest = {
    manifest: {
      $: { "xmlns:android": "http://schemas.android.com/apk/res/android" },
      queries: [],
      application: [
        {
          $: { "android:name": ".MainApplication" },
          activity: [{ $: { "android:name": ".MainActivity", "android:configChanges": template } }],
        },
      ],
    },
  };
  const result = handleSizeChanges(handleSizeChanges(manifest));
  assert.equal(
    result.manifest.application![0]!.activity![0]!.$["android:configChanges"],
    `${template}|fontScale|density`,
  );
});
