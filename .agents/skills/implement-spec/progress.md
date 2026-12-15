# Implementation progress

Show the owner the **whole approved scope** in their language. Keep one entry per ticket, grouped by its actual release or milestone in plan order. Include future and blocked work. Keep earlier completed releases in the same total during the run. Exclude work delivered before this request and identify any separate field observation or human follow-up outside the count. Explain changes to the denominator. For unticketed work use the agreed deliverables, even a single item. Never invent issue numbers or phases.

In T3 Code, copy [the HTML template](progress.html) to scratch space outside the repo. Replace the example phases, translate the labels, hint and document language, and open the current phase. Use JSON serialization for data and escape `<` as `\u003c` inside the script. Each row is `[issue number or null, short title, state]`. Use `pending`, `active`, `blocked` or `done` according to verified progress and the calling skill's completion rule. Keep review, gate and publication status separate from ticket counts.

Use the full view at intake, release boundaries and on request. Set `compact = true` for routine updates to show the overall bar, current phase count and active or blocked work. Keep the total visible even when only one phase is running.

Run `html_preview` and then `html_render` with the same content and the measured height clamped to 80–2000 CSS pixels. Refresh the view at the reporting points in the calling skill. Combine simultaneous changes and skip duplicate views. Mention the next step or blocker briefly. If inline HTML is unavailable or fails, give the same overall counts, per-phase counts, current ticket links and next step in compact Markdown. Never start a server or open a browser for this report.
