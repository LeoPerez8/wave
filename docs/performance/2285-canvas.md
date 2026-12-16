# Canvas smoke concurrency (#2285)

On 16 December 2026 I exported the web canvas from 1684caef3 once on Windows
(Node 24.19.0, Playwright headless Chromium). Export took 170.3 s under
concurrent load. I temporarily timed each navigation, the synchronous migration
inside database setup, router entry through scenario completion, and context
close. The following trials used that same export, each with 105 fresh contexts,
empty databases and the same registered scenarios. The phase columns are
per-scenario medians in milliseconds. Navigation ends at page load and can
overlap the two in-page measures. Smoke wall time includes process startup,
the manifest read and browser shutdown.

| Concurrent contexts | Smoke wall time | Navigation | Migration | Router and opener | Close |
| ------------------: | --------------: | ---------: | --------: | ----------------: | ----: |
|                   1 |         259.1 s |        348 |       166 |               426 |     2 |
|                   2 |         280.1 s |        531 |       214 |               555 |     3 |
|                   4 |          69.2 s |        416 |       208 |               487 |     3 |

The first serial baseline timed out at scenario 83 after 306.9 s under load.
I ran two and four contexts and then repeated one with the new readiness
check. All three completed. Other tasks shared this machine, especially
during the two-context run. These single observations cannot isolate the
effect of concurrency. The four-context smoke and export together took
239.5 s, over the 180 s target before setup. Check the hosted Canvas job
separately. A faster smoke can only shorten delivery when other jobs finish
earlier.

Four concurrent pages overlap the late-error observation window. Advancing
virtual timers alone does not flush real network work. A test with a font
response delayed by 1.3 s passed unnoticed under the original one-second
wait. The runner now waits for font readiness and a subsequent paint in
addition to observing late exceptions for the original real second. A
per-page timeout remains. The trials waited for layout after the observation
window. The final runner overlaps both, rechecking pending fonts at the end.
The second is a safety floor for timers that can throw after a successful
paint. Font readiness alone cannot detect those failures. This cannot detect arbitrary errors scheduled
after the observation and rendering checks finish. The regression also
checks that sibling contexts close before the failure is returned.
