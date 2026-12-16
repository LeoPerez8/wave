---
name: implement
description: "Implement a piece of work based on a spec or set of tickets."
---

Implement the work described by the user in the spec or tickets.

If the user passes a ticket reference, fetch it (and its spec, if any) from the issue tracker and state its title before starting. If the reference is ambiguous, ask.

Use the [shared progress generator](../implement-spec/progress.md) when the scope is known, at meaningful ticket changes, at review and main status changes and at completion. Count an item as done after its checks, review and fixes are complete and committed. When working under a spec coordinator, send status to the coordinator so only the coordinator publishes the overall view.

Call the Skill tool with "tdd" where possible, at pre-agreed seams.

Run focused tests while developing. Before reporting, run `pnpm test:affected` and the typecheck of each package touched. Follow the merge rule in `AGENTS.md` for delivery. A ticket under a spec coordinator joins the integration PR.

Once done, commit your work to the current branch.

Then call the Skill tool with "matt-code-review" to review the work. Commit any fixes on top.
