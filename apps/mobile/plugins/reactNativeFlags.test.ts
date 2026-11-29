/// <reference types="node" />
import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { overrideReactNativeFlags } from "./reactNativeFlags.ts";

/** The part of prebuild's MainApplication.kt that matters here. */
const prebuildMainApplication = `package dev.leoperez.wave

import com.facebook.react.ReactNativeApplicationEntryPoint.loadReactNative

class MainApplication : Application(), ReactApplication {
  override fun onCreate() {
    super.onCreate()
    loadReactNative(this)
    ApplicationLifecycleDispatcher.onApplicationCreate(this)
  }
}
`;

const lines = (kotlin: string, needle: string): string[] =>
  kotlin
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.includes(needle));

describe("overrideReactNativeFlags", () => {
  test("sets each flag right after React Native loads, before Expo's lifecycle starts", () => {
    const kotlin = overrideReactNativeFlags(prebuildMainApplication, {
      enablePreparedTextLayout: true,
      useTraitHiddenOnAndroid: false,
    });
    const order = kotlin.split("\n").map((line) => line.trim());
    const load = order.indexOf("loadReactNative(this)");
    const text = order.indexOf("override fun enablePreparedTextLayout(): Boolean = true");
    const hidden = order.indexOf("override fun useTraitHiddenOnAndroid(): Boolean = false");
    const expo = order.indexOf("ApplicationLifecycleDispatcher.onApplicationCreate(this)");
    assert.ok(load !== -1 && load < text && text < expo && hidden !== -1 && hidden < expo);
  });

  test("keeps the flags of React Native's stable release level for every other flag", () => {
    const kotlin = overrideReactNativeFlags(prebuildMainApplication, {
      enablePreparedTextLayout: true,
    });
    assert.equal(lines(kotlin, "featureflags.ReactNativeNewArchitectureFeatureFlagsDefaults() {").length, 1);
  });

  test("logs the flags React Native read before the override", () => {
    const kotlin = overrideReactNativeFlags(prebuildMainApplication, {
      enablePreparedTextLayout: true,
    });
    assert.equal(lines(kotlin, "ReactNativeFeatureFlags.dangerouslyForceOverride(").length, 1);
    assert.equal(lines(kotlin, 'Log.w("WaveFlags"').length, 1);
  });

  test("writes the override once when prebuild runs again on its output", () => {
    const flags = { enablePreparedTextLayout: true };
    const once = overrideReactNativeFlags(prebuildMainApplication, flags);
    assert.equal(overrideReactNativeFlags(once, flags), once);
  });

  test("leaves MainApplication as prebuild wrote it when no flag is set", () => {
    const once = overrideReactNativeFlags(prebuildMainApplication, {
      enablePreparedTextLayout: true,
    });
    assert.equal(overrideReactNativeFlags(once, {}), prebuildMainApplication);
  });

  test("rejects a flag name that isn't a Kotlin identifier", () => {
    assert.throws(
      () => overrideReactNativeFlags(prebuildMainApplication, { "bad name": true }),
      /bad name/,
    );
  });

  test("fails when MainApplication no longer loads React Native in onCreate", () => {
    assert.throws(
      () => overrideReactNativeFlags("class MainApplication {}", { enablePreparedTextLayout: true }),
      /loadReactNative/,
    );
  });
});
