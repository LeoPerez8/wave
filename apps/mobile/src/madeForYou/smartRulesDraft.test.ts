import assert from "node:assert/strict";
import { test } from "node:test";
import { smartRuleAdded, smartRulesOriginal } from "@wave/core";

import {
  draftRuleAdded,
  draftRuleChanged,
  draftRuleRemoved,
  smartRulesDraft,
} from "./smartRulesDraft.ts";

const plays = smartRuleAdded("plays");
const favorite = smartRuleAdded("favorite");

test("each rule keeps its id as others come and go, even beside an equal one", () => {
  let draft = smartRulesDraft({ ...smartRulesOriginal("just-arrived"), rules: [plays, plays] });
  draft = draftRuleAdded(draft, favorite);
  assert.deepEqual(draft.ids, [0, 1, 2]);
  draft = draftRuleRemoved(draft, 0);
  assert.deepEqual(draft.ids, [1, 2]);
  assert.deepEqual(draft.rules.rules, [plays, favorite]);
  draft = draftRuleRemoved(draft, 2);
  draft = draftRuleAdded(draft, plays);
  assert.deepEqual(draft.ids, [1, 3], "a removed rule's id isn't given to the next");
  assert.deepEqual(draftRuleChanged(draft, 3, favorite).rules.rules, [plays, favorite]);
  assert.deepEqual(draftRuleChanged(draft, 0, favorite), draft, "a removed rule can't change");
});
