# Native Home viewport (#2253)

Under `EXPO_PUBLIC_WAVE_PERF=1` and `EXPO_PUBLIC_WAVE_NATIVE_HOME=1`, Home draws two shelves
natively: Upcoming Shows' carousel and each Magic Queue page. Everything else on Home stays React.

## Why Home's vertical scroll stays React

The spec asks for one recycled vertical native viewport, or for any shelf that can't join one
to go back to React with the reason written down. Home can't have that viewport yet. About
fifteen other sections are React: the Recap card, Recently added, Recently played, Most played,
Favorites, the Discover rows, Other orbits and New releases, among others. The owner's
arrangement mixes them in any order with the native shelves. A vertical RecyclerView can only
recycle views it owns. It can't hold React children, so making the vertical axis native means
porting every section first. That is a separate ticket. Until then the React column
(`LargeTitleScreen` with `StagedSections`) owns Home's vertical scroll, and the native shelves
follow these rules inside it:

- A shelf never scrolls vertically and never reports its height. JavaScript gives it a height
  from the same inputs the shelf lays out with: `showTicketRowHeight(fontScale)` for the
  carousel and `magicQueueGrid(...).height` for a page. Nothing pings `onContentHeight` back,
  so a section arriving or a photo loading causes no reflow.
- The section heading is React's `TitledSection`, the same as every other section's. The shelf
  draws cards only.
- A snapshot is decoded and diffed on the `wave-home-decode` thread. The UI thread applies the
  newest accepted snapshot together with every card changed since the last one it applied.
  Nothing runs in an `OnPreDrawListener`.
- Card binding uses typed fields made with the card. It sets integer colours (`processColor`
  in JavaScript, never `Color.parseColor`) and mutates the card's own `GradientDrawable`s and
  its one `AccessibilityDelegate`. A cover's Fresco request is sent again only when its URI,
  its artwork revision or its size changes.
- A card carries its cover's revision: a Library cover's content hash (`artwork/<sha1>`), or an
  artist photo's fetch time, since a photo fetched again keeps its path. A new revision at the
  same URI drops Fresco's cached image (`evictFromCache`) before the cover loads again, so a
  cover edited through Fix Song or the tag editor shows at once.
- The carousel gets every ticket up to the 240-card bound, so a fling can't outrun the
  published window. Past the bound, a 240-card window keeps a third of itself behind the first
  ticket in sight. An update rebinds only the positions whose card changed, in place and with no
  item animator, so a ticket on screen stays drawn. Artist photos come from one batched lookup
  per window.
- There is one horizontal carousel, so it uses its own `RecycledViewPool`. A pool shared across
  shelves would keep views tied to an Activity and to the shelf that made them.

## DJ goes back to React

The DJ card is a single card that never scrolls, so recycling gains it nothing. Its height
depends on wrapped text (title, detail, hint and a Play or Retry button), so a native card would
need a height callback (the ping-pong this ticket removes) or would clip at large text sizes.
The React `DjCard` already draws it in one pass. Home shows the React card under both switches.

## Long-press

Each card publishes Core's whole menu plan with the shelf (`nativeMenuPlan`, #2251):

- Upcoming Shows: Go to Artist and Open Tickets, as the React overlay offers them.
- A Library song: `songMenuEntriesNow`, the entries `openTrackActions` opens with.
- A streamed song: `ytSongMenuChoices`, the entries `openYtSongActions` opens with.

The plans are planned again when the stars, the dislikes or a song's missing lyrics or genre
change. A hold opens the plan in the Activity's native menu host on the UI thread. JavaScript
hears nothing until a row is chosen. That row runs only if the card's current plan drew it
(`acceptsNativeMenuCommand`), and song entries are planned again at the tap, as the React menus
do. A newer plan redraws an open menu in place. A card that leaves, or whose plan goes, closes
it. A selecting card has no hold. Native Home shelves always use the native host: there is no
JavaScript `longPress` path left to fall back to.

## Publish cost

A shelf publishes only when its serialised snapshot changes: an unchanged render keeps the same
string and sends nothing. Each publish leaves two marks under `EXPO_PUBLIC_WAVE_PERF=1`:

- `home.publish` (JavaScript): `bytes` sent and `serializeMs` spent serialising it.
- `home.apply` (native): `decodeMs` on the decode thread (parse and diff, summed over any
  snapshot it replaced before the UI thread got to it) and `applyMs` on the UI thread.

## Sub-changes to measure

#2254 measures each against the React baseline and reverts any that is neutral:

1. Native shelves as leaves of the React column (Upcoming Shows carousel, Magic Queue pages),
   with JavaScript-computed heights and no height callback. DJ back to React.
2. Long-press through the native menu host with plans published ahead of the hold.
3. Allocation-free binding: typed fields, integer colours, one set of drawables and one
   delegate per card, rebinding only changed positions, nothing in pre-draw.
4. Artist photos read in one batched lookup per window.
5. Cover revisions (above): correctness, not speed; it costs a string per card.

## Measurement plan

Use the weak emulator profile (`docs/agents/emulator-checks.md`) with paired, randomized runs
on Full glass, a fixed refresh rate and the reference Library. Add the 10,000-song fixture for
the stress run. The control is `main`. The candidate adds `EXPO_PUBLIC_WAVE_NATIVE_HOME=1`, and
the 1.70.0-ti build is the readiness reference.

- Home vertical scroll, and fast horizontal flings on Upcoming Shows with at least 40 tickets:
  at least 99% of frames within deadline, and zero blank tickets (record the screen and check
  every frame of each fling).
- Home content readiness (`useScreenContent`) faster than 1.70.0-ti.
- Long-press on a ticket and on a Magic Queue song, with `EXPO_PUBLIC_WAVE_PERF_STALL_MS=250`
  on both arms: the native host's `menu.open` and `interaction` marks show the sheet within two
  display frames of hold expiry, during the stall.
- Upcoming Shows with 30 followed artists loading photos: at most one shelf publish per window.
- `home.publish` bytes and `serializeMs`, and `home.apply` `decodeMs` and `applyMs`, per shelf:
  their sum is the bridge's cost, to set against the React shelf's render time.
- Keep or revert: if three or more paired runs don't beat the React baseline, the native Home
  viewport goes.
- Peak PSS under 500 MB across the run.
