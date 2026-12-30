import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { test } from "node:test";

const boundary = `data:text/javascript,${encodeURIComponent(`
  export const pending = Promise.withResolvers();
  export let reads = 0;
  export const WaveAccount = {
    session: () => { reads++; return pending.promise; },
    addListener: (_, changed) => { WaveAccount.change = changed; },
  };
`)}`;
const hooks = registerHooks({
  resolve(specifier, context, next) {
    if (specifier === "@/native/waveAccount") return { url: boundary, shortCircuit: true };
    return next(specifier, context);
  },
});
const { waveSignedIn, waveAccountNow } = await import("./waveSignedIn.ts");
const io = await import(boundary);
hooks.deregister();

test("a cold Home calendar and the live account share the same session read", async () => {
  const ready = waveSignedIn();
  assert.equal(io.reads, 1);
  io.pending.resolve({ status: "signedIn", account: { email: "wave@example.org" } });
  assert.equal(await ready, true);
  assert.equal(waveAccountNow(), "wave@example.org");
  io.WaveAccount.change({ status: "signedOut" });
  assert.equal(await waveSignedIn(), false);
  assert.equal(waveAccountNow(), null);
});
