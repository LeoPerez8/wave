import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { test } from "node:test";

const require = createRequire(import.meta.url);
const { getConfig }: typeof import("expo/config") = require("expo/config");
const { AndroidConfig }: typeof import("expo/config-plugins") = require("expo/config-plugins");

test("Expo removes the template's overlay permission from the main manifest", () => {
  const { exp } = getConfig(import.meta.dirname + "/..", { skipPlugins: true });
  const overlay = "android.permission.SYSTEM_ALERT_WINDOW";
  const manifest = AndroidConfig.Permissions.addBlockedPermissions(
    {
      manifest: {
        $: { "xmlns:android": "http://schemas.android.com/apk/res/android" },
        queries: [],
        "uses-permission": [{ $: { "android:name": overlay } }],
      },
    },
    exp.android?.blockedPermissions ?? [],
  );
  assert.deepEqual(manifest.manifest["uses-permission"], [
    { $: { "android:name": overlay, "tools:node": "remove" } },
  ]);
});
