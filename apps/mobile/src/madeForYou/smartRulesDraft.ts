import type { SmartRule, SmartRules } from "@wave/core";

/**
 * The rules being edited, each with an id of its own: two rules may be the same, and one must keep
 * its row as others come and go.
 */
export interface SmartRulesDraft {
  readonly rules: SmartRules;
  /** One per rule, in the rules' order. */
  readonly ids: readonly number[];
  /** The id the next rule added takes; none is used twice. */
  readonly next: number;
}

export const smartRulesDraft = (rules: SmartRules): SmartRulesDraft => ({
  rules,
  ids: rules.rules.map((_, index) => index),
  next: rules.rules.length,
});

export const draftRuleAdded = (draft: SmartRulesDraft, rule: SmartRule): SmartRulesDraft => ({
  rules: { ...draft.rules, rules: [...draft.rules.rules, rule] },
  ids: [...draft.ids, draft.next],
  next: draft.next + 1,
});

export const draftRuleChanged = (
  draft: SmartRulesDraft,
  id: number,
  rule: SmartRule,
): SmartRulesDraft => ({
  ...draft,
  rules: {
    ...draft.rules,
    rules: draft.rules.rules.map((old, index) => (draft.ids[index] === id ? rule : old)),
  },
});

export const draftRuleRemoved = (draft: SmartRulesDraft, id: number): SmartRulesDraft => ({
  ...draft,
  rules: { ...draft.rules, rules: draft.rules.rules.filter((_, at) => draft.ids[at] !== id) },
  ids: draft.ids.filter((other) => other !== id),
});
