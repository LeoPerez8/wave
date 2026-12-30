---
name: implement
description: "Implement a piece of work based on a spec or set of tickets."
---

Implement the work described by the user in the spec or tickets.

If the user passes a ticket reference, fetch it (and its spec, if any) from the issue tracker and state its title before starting. If the reference is ambiguous, ask.

Use the [shared progress generator](../implement-spec/progress.md) when the scope is known, at meaningful ticket changes, at review and main status changes and at completion. Count an item as done after its checks and review are complete and its fixes committed (in fast mode, merged in the next delivery). When working under a spec coordinator, send status to the coordinator so only the coordinator publishes the overall view.

Call the Skill tool with "tdd" where possible and choose the test seams yourself.

Run focused tests while developing. Follow the delivery and merge rules in `AGENTS.md`: the mode decides whether the lane checks and the review come after the merge (fast, the default) or before it (full). A ticket under a spec coordinator joins the integration PR.

Once done, commit your work to the current branch.

At the mode's point for it, call the Skill tool with "matt-code-review" to review the work. In full mode, commit any fixes on top; in fast mode, they go in the next delivery.
