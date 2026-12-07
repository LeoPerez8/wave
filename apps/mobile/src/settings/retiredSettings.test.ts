import assert from "node:assert/strict";
import { test } from "node:test";

import { forgetRetiredSettings } from "./retiredSettings.ts";

test("the hidden tabs' choice and Developer's visibility are deleted, other settings stay", () => {
  const data = new Map([
    ["wave.tabs.choice", "overlay"],
    ["settings.developerVisible", "on"],
    ["settings.sendLogs", "on"],
  ]);
  const removed: string[] = [];
  const storage = {
    getItemSync: (key: string) => data.get(key) ?? null,
    removeItemSync: (key: string) => {
      removed.push(key);
      data.delete(key);
    },
  };
  forgetRetiredSettings(storage);
  assert.deepEqual([...data.keys()], ["settings.sendLogs"]);
  // Nothing left: a later start deletes nothing.
  forgetRetiredSettings(storage);
  assert.equal(removed.length, 2);
});
