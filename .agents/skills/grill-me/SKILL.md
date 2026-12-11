---
name: grill-me
description: A relentless interview to sharpen a plan or design.
---

Follow the `grilling` skill (`.agents/skills/grilling/SKILL.md`) with one change: ask each round
as question cards through the harness's question tool (`AskUserQuestion` in Claude Code), not as
numbered text. A harness without one asks in numbered text, one question per line, with the same
recommended-first options.

- One card per question, in the frontier's order. A call takes at most four cards, so a bigger
  round goes out in several calls, one after another.
- Put your recommended answer first, with "(Recommendado)" or "(Recommended)" at the end of its
  label, in the user's language. Each card has two to four options; the user can always type
  another answer.
- Facts the user needs to answer, such as what the code does today, go in one short message
  before the cards, through `send_to_user` when the host offers it. A card shows only its own text.
- A question with no real choices, only "yes" or "no" to your recommendation, still goes as a card
  with those two options.

This repo keeps its own copy of this skill: `scripts/ci/matt-skills.ts` lists it in `KEPT_LOCAL`,
so `pnpm mattpocock:update` leaves it as it is.
