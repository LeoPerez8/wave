import assert from "node:assert/strict";
import { test } from "node:test";
import { instrumentActivity } from "./labActivity.ts";

test("the generated lab Activity traces the real Android up and down timestamps before dispatch", () => {
  const source = "class MainActivity : ReactActivity() {\n}\n";
  const next = instrumentActivity(source);
  assert.match(next, /ACTION_UP/);
  assert.match(next, /WaveLift:\$\{event.downTime\}:\$\{event.eventTime\}/);
  assert.match(next, /return super.dispatchTouchEvent\(event\)/);
  assert.throws(() => instrumentActivity(next), /unexpected/i);
  assert.throws(() => instrumentActivity("class AnotherActivity {}"), /unexpected/i);
});
