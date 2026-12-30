import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { beforeEach, test } from "node:test";

import { stubModule } from "../perf/reactCompilerBuilds.ts";

interface SwitchTest {
  readonly calls: string[];
  confirm: boolean;
}

const shared: SwitchTest = { calls: [], confirm: true };
Object.assign(globalThis, { betaTesterSwitchTest: shared });

const core = JSON.stringify(import.meta.resolve("@wave/core"));
const stubs: Record<string, string> = {
  "@/localisation/localisation": stubModule(`
    import { catalogueOf } from ${core};
    export const currentLocalisation = () => ({ language: "en", strings: catalogueOf("en") });
  `),
  "@/overlay/alert": stubModule(`
    const t = globalThis.betaTesterSwitchTest;
    export const confirmAction = async (spec) => {
      t.calls.push("ask " + spec.title + " | " + spec.message + " | " + spec.action.label);
      return t.confirm;
    };
  `),
  "./betaTester": stubModule(`
    export const setBetaTester = (on) => globalThis.betaTesterSwitchTest.calls.push("set " + on);
  `),
};
registerHooks({
  resolve(specifier, context, nextResolve) {
    const stub = stubs[specifier];
    if (stub !== undefined) return { url: stub, shortCircuit: true };
    return nextResolve(specifier, context);
  },
});

const { switchBetaTester } = await import("./betaTesterSwitch.ts");

beforeEach(() => {
  shared.calls.length = 0;
  shared.confirm = true;
});

test("turning Beta tester on is immediate and asks nothing", async () => {
  await switchBetaTester(true);
  assert.deepEqual(shared.calls, ["set true"]);
});

test("turning Beta tester off explains stable updates before switching channels", async () => {
  await switchBetaTester(false);
  assert.deepEqual(shared.calls, [
    "ask Switch to stable updates? | Stable updates are released to everyone after beta testing. If the stable version is older than the one installed, this phone keeps its current version until a compatible stable update is available. No music or other data is deleted. | Switch to Stable",
    "set false",
  ]);
});

test("Cancel, Back, or dismiss leaves Beta tester enabled", async () => {
  shared.confirm = false;
  await switchBetaTester(false);
  assert.equal(shared.calls.length, 1);
  assert.ok(!shared.calls.some((call) => call.startsWith("set")));
});
