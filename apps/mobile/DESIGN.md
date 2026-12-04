---
name: Wave
description: A local-file music player whose library is set like a record label's catalog.
colors:
  background: "#e0ecef"
  foreground: "#121b1d"
  secondary: "#454f52"
  tertiary: "#778385"
  separator: "#c1cdd0"
  fill: "#d3dfe2"
  accent: "#006a5f"
  highlight: "#a14f09"
  destructive: "#b3261e"
  scrim: "#121b1d"
  background-dark: "#000000"
  foreground-dark: "#e0ecef"
  secondary-dark: "#a5b0b3"
  tertiary-dark: "#606b6e"
  separator-dark: "#1c2628"
  fill-dark: "#121b1d"
  accent-dark: "#59c0ad"
  highlight-dark: "#ec9d53"
  destructive-dark: "#f2867a"
  scrim-dark: "#000000"
typography:
  display:
    fontFamily: "Inter"
    fontSize: "56px"
    fontWeight: 300
    lineHeight: "64px"
  headline:
    fontFamily: "Inter"
    fontSize: "36px"
    fontWeight: 300
    lineHeight: "44px"
    letterSpacing: "-0.6px"
  title:
    fontFamily: "Inter"
    fontSize: "28px"
    fontWeight: 300
    lineHeight: "34px"
    letterSpacing: "-0.4px"
  entry:
    fontFamily: "Inter"
    fontSize: "20px"
    fontWeight: 400
    lineHeight: "26px"
  body:
    fontFamily: "Inter"
    fontSize: "16px"
    fontWeight: 400
    lineHeight: "22px"
  body-strong:
    fontFamily: "Inter"
    fontSize: "16px"
    fontWeight: 500
    lineHeight: "22px"
  subheadline:
    fontFamily: "Inter"
    fontSize: "15px"
    fontWeight: 400
    lineHeight: "20px"
  footnote:
    fontFamily: "Inter"
    fontSize: "13px"
    fontWeight: 400
    lineHeight: "18px"
    fontFeature: "tnum"
  label:
    fontFamily: "Inter"
    fontSize: "12px"
    fontWeight: 600
    lineHeight: "16px"
    letterSpacing: "1.4px"
  spine:
    fontFamily: "Inter"
    fontSize: "10px"
    fontWeight: 600
    lineHeight: "14px"
    letterSpacing: "0.7px"
rounded:
  none: "0px"
spacing:
  cell: "8px"
  gutter: "16px"
  margin: "24px"
  state-cell: "32px"
  thumb: "40px"
  row: "56px"
  spine: "24px"
  spine-inset: "24px"
  spine-hit: "48px"
  spine-slot: "16px"
  spine-plate: "80px"
components:
  entry-row:
    textColor: "{colors.foreground}"
    typography: "{typography.entry}"
    height: "{spacing.row}"
    rounded: "{rounded.none}"
  track-row:
    textColor: "{colors.foreground}"
    typography: "{typography.body-strong}"
    height: "{spacing.row}"
    rounded: "{rounded.none}"
  track-row-playing:
    textColor: "{colors.highlight}"
  track-row-missing:
    textColor: "{colors.secondary}"
  album-artwork:
    backgroundColor: "{colors.fill}"
    rounded: "{rounded.none}"
  catalog-line:
    textColor: "{colors.secondary}"
    typography: "{typography.label}"
  icon-button:
    textColor: "{colors.accent}"
    size: "48px"
    rounded: "{rounded.none}"
  icon-button-disabled:
    textColor: "{colors.tertiary}"
  alphabet-spine:
    textColor: "{colors.secondary}"
    typography: "{typography.spine}"
    width: "{spacing.spine}"
  alphabet-spine-active:
    textColor: "{colors.accent}"
  alphabet-spine-plate:
    backgroundColor: "{colors.fill}"
    textColor: "{colors.foreground}"
    typography: "{typography.display}"
    size: "{spacing.spine-plate}"
    rounded: "{rounded.none}"
---

# Design System: Wave

## Overview

**Creative North Star: "The Quiet Catalog"**

Wave sets the owner's library the way a record label sets its catalog (the ECM cover program is the touchstone): artwork sits in wide, calm, tinted fields and the type around it is small and exact. Calm here comes from alignment, not from emptiness. Every margin, row, tile and the A–Z spine snaps to one 8dp cell, so a screen of tens of thousands of tracks still reads as ordered furniture rather than density.

The light ground is tinted, never plain white: fog blue-grey. The dark ground is true black, so an OLED screen goes dark around the artwork, and everything raised from it (groups, cards, hairlines) climbs the same tinted ramp. Every neutral is a step on that one ramp. Hierarchy is quiet. The large title is light, not bold; lists use one type size and rank by weight and tint; labels are small tracked capitals, like the catalog line printed under a sleeve. Two chromatic voices only: a deep teal for what is active, an ember for what is loved or playing.

The world rejects the category default it was chosen against: bold large titles, chevron-and-icon rows, rounded "card" chrome around artwork, and a single accent on pure white. (The app icon sits on black too: two white waves by default, so it holds up among other launcher icons; see #94 and #793.) Components are fully custom (chosen over Material 3), but Android's own conventions still hold: system and predictive Back work, touch targets are 48dp, and the theme follows the system light/dark setting.

**Key Characteristics:**

- Fog ground in light, true black in dark; neutrals from one ramp (OKLCH hue ~215).
- One 8dp cell module for every dimension.
- Artwork as photographs: square, unrounded, unframed (artists are circles; the mini player's thumbnail follows its pill).
- Light large titles; one size per list, rank by weight and tint.
- Small tracked-caps catalog lines for section heads and cover captions.
- Teal for active, ember for favorite and now playing; nothing else is coloured, save the red on a Delete or Remove button and a Recap's own `recap-*` colours. Settings rows lead with grey glyphs in the secondary text tone.
- Flat: no shadows, no gradients (the Now Playing ground is the one exception). Glass only on what floats: the chrome (tab bar, Search pill, mini player), dialog and menu cards, and the toast.
- Every press sinks and dims for a duration the owner sets in Settings.

## Colors

A cool, low-chroma tonal ramp carrying two small, saturated voices: teal and ember.

### Primary

- **Darkroom Teal** (`accent`; deep in light, a lifted mint-teal in dark): the active state. Icon buttons, the selected tab underline in segmented views, the active letter on the A–Z spine, toggles and progress. It marks what you can act on or what is currently selected, never decoration.

### Secondary

- **Ember** (`highlight`; burnt orange in light, a warm apricot in dark): favorite and now playing. The playing track's title and its wavy underline, the favorite star. Ember means "this one is yours, or this one is sounding".

### Destructive

- **Signal Red** (`destructive`; brick red in light, a soft coral in dark): only the label of a confirmation's action that deletes or removes something (Delete, Remove). Never a fill, never decoration.

### Neutral

- **Fog / True Black** (`background`): the ground of every screen. Fog blue-grey in light (tone-1), true black (`#000000`) in dark.
- **Ink** (`foreground`): titles, track titles, entry labels, the large title.
- **Graphite** (`secondary`): artists, counts, durations, furniture lines, catalog lines, inactive spine letters, helper copy.
- **Pewter** (`tertiary`): non-text only. Disabled icon buttons, the missing-file glyph, the placeholder note on artless covers.
- **Rule** (`separator`): one-pixel hairlines between entries and around setting rows.
- **Card divider**: on overlay cards (menus, dialogs) the separator tone vanishes on glass, so their rules are the ink laid at about a quarter strength, two pixels thick (Core's `overlayDivider`). `Hairline` draws it by itself inside any overlay card; one sits between each pair of entries, never after the last.
- **Field** (`fill`): the square behind artwork that has no image, and empty cover slots.

### Recap

- **Recap colours** (`recap-*`): a Recap's own fields, the stories' slides (one colour per slide kind), its 9:16 share image, Stats' Recap tiles (purple for a year, indigo for a month) and Home's Recap card. Eight fixed colours (Core's `RECAP_COLOURS`), the same in both schemes, as a story keeps its colour whatever the theme; the grey one, a ramp step (`tone-7`), is the viewer's while a Recap loads. Their ink is white (`on-recap`, Core's `RECAP_INK`), deep enough to read as text, the quieter lines laid at 80% too (Core's tests check both).

The full ramp lives in `packages/theme/colours.css`, imported by `global.css`, as `tone-0` (lightest, `#eff4f6`) to `tone-11` (darkest, `#0a1113`); each semantic token is a step on it, in both themes. Light mode uses `tone-0` to `tone-10` (its ink is `tone-10`); `tone-11` is used by dark mode only. On the black dark ground, grouped areas sit on `tone-11`, cards and fills on `tone-10` and hairlines on `tone-9`, so each stands off the ground and light mode never changes when dark mode gets darker. The ground dark mode shipped with before, Night Slate (`tone-11`, with grouped areas sharing it), is kept in Core as `NIGHT_SLATE` and offered as the Slate swatch. Core's `packages/core/src/theme.ts` holds the same values (`DEFAULT_THEME`, `TONES`) and checks WCAG AA for every pair the app draws (`themeContrastIssues`); an app test fails if the shared CSS or the launch splash drift from it. `surface` is the tint laid over the glass of the floating chrome (at about 72%); `scrim` is the veil behind dialog and menu cards, laid at a quarter strength: the ink in light mode, the ground in dark. `grouped` and `on-accent` are also declared there but are not yet used by this world's components.

These are the shipped tokens; Teal and Ember, presets until #794, are built on them and read now as saved colours. Wave's default primary and secondary are white (#793): white in dark mode, and the ground's text colour (`foreground`) in light mode so they read on the light ground; the app lays them over `global.css` before the first screen. In Settings › Theme the owner picks a background for each mode and a primary (`accent`) and secondary (`highlight`) from swatches, each row led by the fixed **Default** swatch (that white), then up to four saved colours and the custom colour (the picker's Save adds one; a long press removes it); True black is the marked default for dark mode, and Slate gives Night Slate exactly; for any other background Core's `themeFor` derives every other token from it (each neutral keeps the contrast it has on fog or Night Slate, so cards stand off any ground) and deepens or brightens an ink until it meets its contrast minimum. The app lays the result over `global.css` at runtime with `Uniwind.updateCSSVariables`, so every class and `useThemeColor` reader recolours at once; the shared CSS stays the shipped theme. The launch splash follows the whole choice from the next cold start (Android 13 and later; Android 12 keeps the shipped theme): a config plugin (`plugins/withLaunchSplash.ts`) ships a splash style for each choice Settings › Theme can make (Core's `launchSplashThemes`, built at prebuild only): its ground, and the logo's top wave in the primary and bottom wave in the secondary, each as readable on that ground as in the app. Every theme change saves Core's `launchTheme` natively (`modules/wave-native`, `launch/LaunchThemeStore.kt`), which picks the matching style for Android to open with, so the app opens on one ground from the splash to the first screen. See Launch Screen for the logo's motion. The launcher icon follows too: its top wave takes the primary and its bottom wave the secondary (their dark tones; Teal's and Ember's colours keep #94's teal and amber, and every former preset's colour keeps its ink; the default is white over white, and a custom colour close to white takes white), still on black. Android can't recolour an icon, so Wave ships one per pair (Core's `LAUNCHER_ICONS`, vector drawables and activity aliases written at prebuild by `plugins/launcherIcons.ts`) and switches when Wave leaves the screen. Where the launcher drops the home-screen icon on a switch (`LAUNCHER` in `src/settings/launcherIcon.ts`), Settings asks first.

### Named Rules

**The One Ramp Rule.** Every neutral is a step on the tone ramp. No ad-hoc greys, no opacity-on-black greys; if a new neutral is needed, pick a ramp step.

**The Ground Rule.** The ground is fog in light and true black in dark. Never ship a screen on `#ffffff`, and never put a card, group or hairline on black without a ramp step between them.

**The Two Voices Rule.** Teal means active, ember means favorite or playing. If a colour on screen means neither, it should be a neutral. The exceptions are the destructive red on a Delete or Remove button and a Recap's colours (`recap-*`, above), which colour a Recap and nothing else and never mean a state. Settings' page glyphs use the secondary text tone.

**The Pewter Is Not Text Rule.** `tertiary` sits near 3:1 on the ground: enough for an icon, not for words. Text uses `foreground` or `secondary`.

## Typography

**Display Font:** Inter (bundled by the expo-font plugin, weights 300–800)
**Body Font:** Inter
**Label/Mono Font:** Inter, tracked caps for labels; tabular figures for every number that lines up

**Character:** One workhorse grotesk speaking at low volume. Light weights carry the big type, so size reads as calm rather than loud; small sizes do the exact work.

### Hierarchy

- **Display** (300, 56/64): the letter on the A–Z spine's plate while the spine is dragged. Nowhere else.
- **Headline** (300, 26/32, -0.6 tracking): the large title of a tab screen ("Library"), top-left, scrolling with the content. Home's is Wave's mark: the two waves in the primary over the secondary, 60% as tall as the capitals and on the baseline, one cell before "Wave".
- **Title** (300, 28/34, -0.4 tracking): the title of a pushed screen, under the Back button.
- **Entry** (400, 20/26): Library entries and settings row labels; one quiet line each.
- **Body** (400 / 500, 16/22): track rows (title at 500, artist at 400, same size), album titles under covers (500), the settings stepper value (500).
- **Subheadline** (400, 15/20): entry counts and empty-state messages.
- **Footnote** (400, 13/18): album furniture lines, track durations, helper text under settings. Numbers use tabular figures.
- **Label** (600, 12/16, 1.4 tracking, uppercase): the catalog line. Section heads ("Recently added", "Motion") and the artist line on a cover.
- **Spine** (600, 10/14, 0.7 tracking): the letters of the A–Z spine.

Sizes are in dp and scale with the system font size; at font scale 1.3 album furniture lines and song artists truncate to one line by design.

### Named Rules

**The One Size Per List Rule.** Within a list, title and secondary line share one size; rank comes from weight (500 vs 400) and tint (`foreground` vs `secondary`), never from a second size.

**The Light Title Rule.** Large titles are weight 300. Bold large titles are the category default this world was chosen against.

**The Catalog Line Rule.** Tracked caps label a section or a cover's metadata. They never sit as a kicker above a headline.

## Layout

Everything is a whole (or half/quarter) multiple of the 8dp cell (`CELL` in `src/catalog/grid.ts`): side margin 24dp, tile gutter 16dp, row height 56dp, a 32dp state cell, 40dp track thumbnails, and a 24dp-wide spine. Vertical rhythm uses the same steps: 12dp between artwork and its caption, 40dp above "Recently added", 24dp between album rows. Scrolling screens pad their bottom so the last row clears the floating chrome plus 24dp (`useChromeInset()` in `src/chrome/chrome.tsx`).

Album grids are two columns. Tile width is computed from the window: screen width minus the left margin, the spine's touch target and its inset, and one gutter, halved. Each tile reserves a fixed 96dp caption block (catalog line, two lines of title, furniture line), so every furniture line lands in the same place. Shelves (Home's, an artist page's Albums, Singles & EPs and Appears on) are one row of 152dp tiles instead, scrolling sideways edge to edge with the next cover peeking in at the right (`CoverRow` in `src/catalog/CoverRow.tsx`).

Rows are fixed-height (56dp), so long lists can be laid out by index and scroll at 120 Hz. Every track row reserves the same cells whether or not they are filled: leading thumbnail or track-number cell (in selection mode, a check cell before it), title and artist, a favorite cell, and a right-aligned 40dp duration (a 72dp play count on a ranking by plays). The playing track needs no cell of its own: it is marked on the title itself (ember, with a wavy underline). A missing file's glyph takes the track-number cell in album lists and, in Songs lists, sits after the text, taking its room from the title. State never moves the favorite or duration cells.

The A–Z spine sits 24dp in from the right edge, not on it, to stay clear of Android's system Back gesture zone (Android only lets an app exclude 200dp per edge). The spine's touch target is 48dp wide even though only 24dp is drawn, and lists that carry a spine keep their rows clear of all of it: they pad their right side by the touch target plus the inset (72dp), so rows end a margin short of the letters and a scroll or tap near a row's right edge never lands on the spine.

### Named Rules

**The One Module Rule.** If a dimension isn't a multiple of 8dp (or a half/quarter of it, for type-adjacent gaps), it's wrong.

**The Fixed Cell Rule.** Each piece of row state drawn as a glyph (favorite, check, track number) owns a fixed cell in every row; reserve the cell even when empty. Playing is marked on the title, not in a cell.

**The Back Zone Rule.** Nothing draggable lives in the outer 24dp of a screen edge.

## Elevation & Depth

The world is flat. There are no shadows, no elevation and no gradients (save the Now Playing ground, below); depth comes from the tone ramp (field squares and hairlines a step off the ground) and from artwork itself. Four things float: the spine's letter plate (a field square in the `fill` tone beside the finger, with no shadow), the floating chrome at the bottom, dialogs and menus, and the toast; the last three are glass.

**Glass** (the floating chrome, dialogs and menus, the toast): a live blur of the content underneath, a slight lens-like refraction at the rounded edge with a specular rim lit from the top left, and the `surface` tone laid over it so text stays legible. It is native (`modules/wave-glass`, RenderEffect + AGSL on the RenderThread) and sized for 120 Hz; blur, refraction, tint and rim are tuned in Settings › Glass (defaults in Core `GLASS_SETTINGS`), and refraction 0 is the blur + tint + rim fallback. See `docs/glass-spike.md`. Below Android 12 (no RenderEffect) glass is an opaque `surface`.

**Dialogs and menus** float as glass cards over the app: rounded (24dp), sized to their content, centred a margin clear of the system bars (a card with a text field, like the playlist name prompt, sits a margin below the status bar instead, and any card stays clear of the keyboard; a long-press menu opens next to its row or tile instead: below it, or above when there is no room; a card may draw over the floating chrome, tab bar and mini player included, and stays clear only of the system bars), over the app dimmed lightly (the scheme's darkest tone at 25%). They fade and grow in over 140 ms (fade only with reduce motion). They are drawn at the app root by `src/overlay/OverlayHost.tsx` rather than in a `Modal` (a separate window the blur can't see through). Back or a tap outside closes them, and screen readers move into the card. A long-press menu keeps the finger that opened it: slide onto an entry and lift to run it (`src/overlay/useSlideToChoose.ts`, hit-testing in Core's `slideEntry`); lists hold still while that finger is down (`useListScrollable`). What a card was opened from stays clear of the veil, washed with the accent at 16%, so a menu opened from a row, tile or button has no heading and starts at its entries (a Library entry's menu keeps its heading, the only place that counts its songs); one opened with nothing highlighted starts with its item (artwork, title, subtitle) over a divider (`src/overlay/CardHeading.tsx`, Core's `cardShowsHeading`). A menu's play actions come first, as one row of equal-width cards nearest the finger (`src/overlay/MenuChoices.tsx`, Core's `menuLayout`): under the heading in a menu opened below its row, at the card's bottom edge with the list running up from them in one opened above it (the heading stays at the top; screen readers keep heading, cards, entries). Each card is a 24dp line icon over its Footnote label, both ink, on a faint wash of the ink with 12dp corners, at least 72dp tall. Collections get Play, Play Next and Add to Queue, then Shuffle as the first list row (named and drawn as the chosen shuffle kind); songs get Play Next and Add to Queue. The sliding finger can lift on a card as on an entry. Each menu entry (`src/overlay/MenuRow.tsx`) is a list row: a Tabler line icon (22dp) then the label in Body, both in the row's ink, at least 56dp tall and taller with large text. Each action has one icon wherever it is offered, the selection bar included (`src/playback/actionIcons.ts`). Delete, Remove from Library, Delete Playlist and the selection bar's Delete Playlists are red; every other entry is ink.

### Named Rules

**The Flat Field Rule.** Surfaces never cast shadows. Separate things with a ramp step or a hairline. Glass belongs to what floats (tab bar, Search pill, mini player, dialog and menu cards, the toast); content surfaces stay flat.

## Shapes

Square everywhere. Artwork, empty cover slots, track thumbnails and placeholder fields have no corner radius and no frame, with two exceptions that take the shape of what holds them: artists' circles (below) and the mini player's thumbnail, whose corners are concentric with its glass pill. One small mark is rounded on purpose, after Apple Music, and isn't a chip: the **E badge** after an explicit song's title (`src/catalog/ExplicitBadge.tsx`: a 14dp square in graphite with 3dp corners, the letter cut out of it, growing with the system font size like the title beside it). Structure is drawn with one-pixel hairlines in the separator tone, running the full content width between entries; there are no boxed cards and no chips. What floats is the exception: the chrome's glass surfaces are pills (fully rounded ends) and dialog cards have 24dp corners, set apart from the square content beneath. Artists are circles: their image (their downloaded photo when there is one, else Core's `artistArtwork`: the cover of their own album with the most songs, else the album they appear on most), or their initial in graphite on a `fill` circle when they have no artwork, so artists read apart from albums. Rows lead with a 40dp circle, Home's artist shelf and the artist page head with a large one. The YouTube account's picture in Settings is a 40dp circle too, a person like an artist. The recurring silhouettes are the thin vertical column of spine letters on the right and the pills at the bottom.

### Named Rules

**The Photograph Rule.** Artwork is a photograph: square, unrounded, unbordered, never inside card chrome. Two exceptions, both deliberate: an artist's image is a circle, so artists read apart from albums; and the mini player's thumbnail rounds its corners concentric with the glass pill around it (the pill's radius minus the thumbnail's inset, Core's `concentricRadius`), so it follows the pill's curve. Nowhere else does artwork round.

## Components

Every tappable element is built on one press primitive, so the whole world feels the same under the thumb.

### Press (the motion primitive)

- **Behaviour:** on press-in the target dims to 65% opacity and sinks (scales down) by its depth; on release it returns. Ease-out exponential: fast to respond, quiet to settle.
- **Duration:** fixed at 140 ms. The system reduce-motion setting removes the scale and makes the dim instant.
- **Depth by size:** small icon buttons sink most (0.1), the default is 0.04, album tiles 0.02, track rows 0.015. Big targets move less.
- **Haptics:** `selection` for light taps (entries, tabs, icon buttons), `impact` (light) for actions such as play or favorite; a selection tick per letter on the spine.

### Buttons

- **Shape:** a 48dp square target, no visible container (0px radius, no fill).
- **Icon button:** a 24dp line icon (1.5 stroke) in teal; disabled drops to pewter. Used for Settings, Back and the stepper's minus/plus.
- **Text button:** a Body 500 label in teal (red for a destructive action, graphite when disabled), no container, a 48dp target.

### Alert Dialog

A glass dialog card (`src/overlay/alert.tsx`, opened from anywhere with `showMessage` / `confirmAction`): the title in Title3 ink, the message below in Subheadline graphite, then the buttons as text buttons right-aligned along the bottom. A message has a single OK; a confirmation has Cancel then the action, which is red when it deletes or removes. Back or a tap outside does what Cancel or OK does. A confirmation may rename Cancel when dismissing it does something gentler than nothing: an imported playlist whose name is taken asks Keep Both / Replace (red). Screen readers hear the title and message as it opens. There are no system alerts.

Import Playlists ends on a summary card of the same make (`src/library/importPlaylists.tsx`): the title, then one section per picked file (its name in Body 500 ink, what it became in Subheadline graphite, then each entry left out in Footnote graphite), scrolling when long, and OK.

### Toast

A result that needs no answer, like how Fix Song went ("Fixed 3 songs · 1 not found"), is a toast rather than a dialog (`src/overlay/ToastHost.tsx`, shown from anywhere with `showToast`): the line in Subheadline 500 ink, centred, up to three lines, on a glass pill sized to it (fully round on one line, 24dp corners on more), centred a cell under the status bar, clear of it and of any camera cutout (the safe area, in landscape too), over everything: Now Playing, open cards and menus. Every toast shows there, with no setting; nothing shows above the mini player. No veil. It may carry one action, a text button at its end (a Body 500 label in teal, such as Undo on "New queue playing"), and the pill is then at least 48dp tall; a tap from half the gap before the label to the pill's edge runs it, and TalkBack offers it as an action. It drops and fades in over 140 ms (fade only with reduce motion) and leaves on its own after four seconds, longer for a long line up to eight (Core's `toastDuration`), two seconds longer with an action, longer still when Android's accessibility timeout asks. A tap elsewhere sends it away sooner, and so does a swipe up, off the top, with the mini player's thresholds (Core's `toastSwipeDismisses`); a short drag springs back, and a toast held under a finger waits for it to lift. Screen readers hear the line as it shows. A newer toast takes the place of the one showing. Wave never uses Android's own toast, which shows at the bottom.

### Artist Choice

What Go to Artist opens on a song or album credited to several artists, and what the artist lines of Now Playing and an album's page open for them (`src/library/ArtistChoice.tsx`). A glass card laid out like Add to Playlist: a "Go to Artist" catalog line, then one artist row per credited artist in credit order (the 40dp artist circle, the name in Body 500 ink over the song count in Body graphite, 56dp), each after a card divider. Tapping one closes the card and opens their page. It follows up on the menu or link it came from, so that row stays highlighted, and it opens once the artists' rows are read, so it never grows under the finger. The artist page you're on is left out, and a choice of one is no choice: the link opens that artist straight away (Core's `artistLink`). A streamed song's choice (Core's `streamedArtistLink`) lists the Library's artists the same way and the others as their initial circle over "YouTube Music"; it opens at once (the rows need no read), and picking one opens them integrated: their Library page, or the YouTube Music artist page.

- **Hover / Focus:** touch only; the Press dim-and-sink is the whole feedback.

### Entry Row

The Library's entries (Playlists, Artists, Albums, Songs, Genres, Folders, Favorites) and settings links. One quiet line of Entry type, 56dp tall, with a right-aligned tabular count in Subheadline graphite whose column stays reserved when the count is unknown. A hairline below each; the list opens with a hairline above. No icon, no chevron, except that Settings' own rows lead with their page's plain 20dp line glyph (1.75 stroke) in graphite (`secondary`), centred in a 32dp column, 16dp before the title and summary, which keep one left edge (`src/settings/SettingsGlyph.tsx`). The column and spacing keep titles and separators where they were.

### Track Row

56dp, fixed cells, one type size. Songs lists lead with a 40dp square thumbnail; album track lists lead with the track number in a 32dp cell. Playing: title in ember with a thin ember wavy underline spanning its visible text, rippling one wavelength every 1.05 s while music plays and still when paused (static under reduce motion). Its pace follows Android's animator duration scale. Missing file: title in graphite, artist line reads "File not found", a file-off glyph in pewter (after the text in Songs lists, in place of the number in album lists), and the row is disabled. Favorite: a small filled star in ember in its own 24dp cell. Duration in tabular Footnote, right-aligned. A ranking by plays leads with plays: its rows show the counted plays the ranking was ordered by ("12 plays", "1 play") in the duration's place, in the same tabular Footnote graphite, right-aligned in a cell widened to 72dp for every row of the list, and the second line is the artist alone (Core's `trackRowTrailing`). Home's Most played uses this with the thumbnail row; Stats' song rankings and the artist page's Most played use the numbered row with the rank as the number (the top one in ember, 500). Every other list shows the length.

A song row swipes sideways to run an entry of its menu (`src/catalog/SwipeableRow.tsx`; spec, Swipe actions): by default right Add to Queue, left the row's way out (Remove from Playlist, Delete, Remove from Library); Settings › Swipe actions (a switch, then a Swipe right and a Swipe left radio list of the row's menu actions, as Settings' other choice lists are drawn) turns them off or picks another action for each side, which the row uncovers with that action's icon, teal unless it deletes. The row follows the finger over a fill strip that shows the action's 20dp icon and short label (Body 500) on the side it leaves, teal or destructive red, at half strength until the drag passes a third of the row, then full with a light `impact` tick. Letting go armed runs it (a row that leaves the list slides out over 160ms); letting go sooner springs back, at once under reduce motion. A direction with no action doesn't move. TalkBack gets each direction as a custom action. Up Next's rows don't swipe.

In Search, YT Music's results join the library's groups, after the library's rows. Its songs are Songs-list rows: YouTube's cover as the thumbnail (square, like any artwork), the artists and album as the second line ("Artist & Artist · Album"), the length in the duration cell (left empty when YouTube doesn't give one). Its artists are artist rows, the circle showing YouTube's picture (the initial without one) over a graphite "YouTube Music" line. Its albums are album rows, with YouTube's cover and the artists as the second line. As the top result, each says what it is first ("Artist · YouTube Music", "Album · Artist", "Song · Artist"). In place of results, YT Music can show one quiet line in Footnote graphite (searching, nothing found, all already in the library, offline, no answer); never an error card. When the library has nothing for the query, the same quiet line says so above the section. A YT Music row plays like a Library song's (tap streams the section from it, the playing one in ember). Playing, a streamed song looks like any track (mini player, Now Playing with its cover's tint) but has no star and a plain-text album; its artist is a link while YT Music is on, opening the artist integrated (the artist choice for several). When it can't stream, playback pauses and the line under the title (the artist in the mini player, the album in Now Playing) says why in graphite ("You're offline. YT Music songs need the network."); never a dialog.

A YT Music song's long-press menu is the track menu's card (quiet entries under the highlighted row; cover, title and credit first when nothing is highlighted): Play Next, Add to Queue and Go to Artist (while YT Music is on), then Download, or Cancel Download while it's waiting or downloading, Retry Download and Cancel Download after a failure, nothing while it's being saved. While a download is on its way the row's second line says where it is instead of the credit ("Waiting to download", "Downloading · 42%", "Saving to the Library", "Download failed: offline"), and a 2dp teal rule under the two lines fills up as the audio arrives (on a separator-coloured track, only once the size is known). Once saved, the song is in the Library and leaves the section. The system notification shows the same: "Downloading" with the title and a progress bar, then "Saving to the Library".

### Album Tile

A square cover at the computed tile width, then 12dp, then the caption: artist as a catalog line, the title in Body 500 with two lines always reserved, then the furniture line in Footnote graphite ("1975 · 9 · 41 min", tabular). Covers without art show a field square with a thin music note in pewter.

### DJ Grid

DJ's grid (`src/dj/DjScreen.tsx`, `src/dj/DjSelection.tsx`) sits under its title in Title 1 300. First the **Your selection** row: a catalog line "Your selection · 3", then a cell and a half, then the selected tiles in selection order as 52dp marks two cells apart (artists as circles, albums as their covers and genres as `fill` squares naming the family in Caption 500, both with the tiles' 6dp corners). Each mark carries a 20dp remove badge on its top-right corner, standing half a cell out of it: a separator-coloured disc with a 12dp X in ink at a 2.5 stroke, ringed 2dp in the ground's colour. A 52dp dashed circle (1.5dp, pewter) ends the row, with "Tap artists to start" in Footnote graphite beside it while nothing is selected. The row runs edge to edge and scrolls sideways; three cells separate it from the tiles. A selected tile wears a 2.5dp ring in the primary colour at its picture's edge, the picture inset 6dp inside it, and a filled check in the primary colour (24dp, on a disc of the ground) at the bottom-right corner, half a cell outside a square's corner. An artist tile whose artist isn't in the Library adds "New to you" in Footnote graphite under its name; album and genre tiles never do. Tiles the seed has no room for stay dimmed to 40%.

The bottom bar, on the ground: a 48dp search target (Tabler search, 24dp at a 1.5 stroke) sits beside the Adjust target. Adjust is one press target for the summary and trailing adjustments icon: the summary uses Footnote graphite, with a cell of inset from the margin, and the icon is 24dp at a 1.5 stroke in the primary colour. Below them, the primary pill spans the bar, with a filled play glyph and "Play · 3" in Body 600 (just "Play", disabled, with nothing selected; a spinner in place of the glyph while the first batch loads). Tapping the summary or adjustments icon opens the Adjust sheet.

### DJ Adjust Sheet

Adjust (`src/dj/DjAdjust.tsx`) is a glass sheet over DJ's grid, never a screen of its own. The grid and bottom bar dim behind a scrim (the theme's scrim colour at 55%), drawn inside the view the glass shows through so the glass blurs the dimmed grid. The sheet stands a cell clear of the screen's sides and of the system navigation bar, with 32dp corners: a grab handle at its top (a 36 × 4dp pewter bar, a cell and a half from the edge, in a full-width drag area), the "Adjust" title in Title 2 400 ink three cells in, then Artist variety and Music discovery, each its name in Footnote 500 graphite, a cell, its three options side by side in equal thirds on a hairline (Subheadline graphite, the chosen one Subheadline 500 in the primary colour with a 2dp underline in it, each 48dp tall), and the chosen option's note in Footnote graphite a cell under them; two and a half cells separate the groups. The Filters and Mood pills follow under names set as the groups' are, and the Play pill (as the bar's, with its failure line and Try Again over it) ends the sheet, two cells in and three under the last pill. The sheet grows to about 85% of the screen and a cell short of the status bar (Core's `djAdjustSheetHeight`); past that its content scrolls between the handle and Play, which stay. It rises 24dp as it fades in over 140 ms, ease-out exponential, and fades out as fast; under Remove animations it appears and leaves at once. Back, a tap on the scrim, or a drag down on the handle past a third of its height or a flick (Core's `djAdjustSheetSwipeCloses`) closes it, the sheet carrying on down as it fades; a shorter drag eases back. While the first batch is read the options dim to 40% and the pills show disabled, and none can be tapped. TalkBack reads each option group as a radio group with its name, each option as a radio with its selected state, and stays in the sheet while it's up.

### Show Card

Home's Upcoming Shows draws each show as a ticket (`src/home/UpcomingShows.tsx`), the one content card that is a field, so a show never reads as an album, a mix or a playlist. A flat `fill` field on its side (272dp at the standard font size, in a sideways row like Home's shelves): a stub with the day in Large Title 300, the month as a catalog line under it (never over it), the weekday in Footnote graphite and the time in Footnote 500 ink; a perforation of two notches and a column of 2dp holes in the ground's tone; then the artist's 40dp circle, name in Body 500 ink, city in Footnote ink and venue in Footnote graphite. Square, flat, no new colour. It widens and grows with the system font size, and a row's cards share the tallest one's height. Tap opens the ticket page; long press offers Go to Artist and Open Tickets.

### Text Field

Set like a row, flat on the ground or the card: no box, no fill, no radius. The input is Body ink (Title3 for a playlist's name) with the placeholder in graphite and a teal cursor, a row tall (56dp), over a hairline. The Search tab's field (`src/search/SearchField.tsx`) leads with the search glyph (24dp, graphite) in a 32dp cell, and keeps a 48dp cell at the end for the clear X (24dp, graphite, "Clear search"), reserved while the field is empty so the query never reflows; the X's target reaches 12dp into the margin, so both glyphs sit on the margins. Its hairline turns teal while it has the keyboard. The canvas shows it empty, filled and focused at `http://localhost:8099/search?state=search-field`, `?state=search-field-filled` and `?state=search-field-focused` (see `docs/canvas.md`).

### Catalog Line

Small tracked caps (Label) in graphite by default, with teal and ember tones available. One line, truncating. Used as section heads and cover captions.

### Navigation

- **Tab screens** open on a light large title at top-left, with at most one trailing icon button on the title line.
- **Pushed screens** show a Back icon button aligned so its glyph sits on the 24dp margin, then the title in Title type. System and predictive Back both work.
- **In-screen switches** (Albums / Songs) are text tabs in Body: selected is 600 ink with a 2dp teal underline, unselected is 400 graphite; each tab is at least 48dp tall.
- **Tab bar** floats a cell above the system inset with 24dp side margins: Home and the tabs the owner put after it (Library, Library sections with their section's icon) share one 64dp glass pill (24dp line icon over a one-line Caption 600 label, teal when current, graphite otherwise), and Search, when it's on, sits beside it, a cell apart, in its own 64dp round glass pill with the icon only. Up to five tabs. Tabs press with `selection` haptics; a long press on any of them opens the bar's editor, the same card as Home's editor with Home pinned on top and Search pinned at the bottom.
- **Section tabs:** what one opens (an artist, an album…) is pushed inside the tab, under the tab bar, and stays open while another tab is showing; the same screens opened from the Library are pushed over the tabs.
- **Mini player** floats a cell above the tab bar (or above the system inset on pushed Library screens) in a 56dp glass pill with the same side margins: a 40dp thumbnail whose corners are concentric with the pill (Core's `concentricRadius` works the radius out from the pill's height, radius and the thumbnail's 12dp inset; the no-artwork placeholder has the same corners), title (Body 500) over artist (Body 400 graphite), then play/pause and next as icon buttons. Tap it, or swipe it up, to open Now Playing. Swipe left for the next track, right for the previous one: the content follows the finger and fades, and a skip leaves the way it was pushed with a light `impact` haptic; a short slow drag springs back. Screen readers get "Next track" / "Previous track" actions instead of the swipe.

### Now Playing

- **Presentation:** a full-screen sheet over the tabs (`src/nowPlaying/NowPlayingSheet.tsx`, mounted once over the app and kept out of sight below the screen while closed, so a tap only starts its spring and the first frame already has the track's colours and artwork; motion in `src/nowPlaying/sheet.ts`, lifecycle in Core's `stepNowPlayingSheet`). It follows the finger up out of the mini player and down to dismiss, and springs (no wobble) to wherever it settles: a quarter of the screen or a flick commits, a flick back cancels (Core's `settleSheet`). The chevron and system Back slide it away too. Lists inside it (Up Next) keep their own scrolling; everything else drags the sheet.
- **Ground:** the one gradient in Wave. The artwork's main colour at the top, lightly toned and still vivid behind the cover, through its second colour around the title, eased into the theme's own ground three quarters down, where the progress bar and controls sit (Core's `groundGradient` with `NOW_PLAYING_FADE`). From the title down it is toned toward the ground until ink, graphite and teal all keep 4.5:1; under Lyrics and the Queue, all the way down. Artwork without a palette leaves the plain ground. On a track change it crossfades over 700 ms. Everything set on it uses the app palette, never the artwork's.
- **Player view:** the artwork as the largest square the space allows (still a photograph: square, unframed), stepping back to 84% on a soft spring while paused. A tap on it plays or pauses (no haptic: the step back is the feedback); a double-tap favorites the song and pops a filled Secondary star, 28% of the cover's side, at its centre (a quick spring in, then a 220 ms fade after 700 ms; under reduce motion it just shows and goes) with a light `impact` (`src/nowPlaying/CoverPress.tsx`). Under it the title (Title3 500, ink) with the favorite star in its own 48dp cell, then the artist and the album (Body graphite), each opening its screen (a song credited to several artists opens the Artist Choice).
- **Scrubber:** a 2dp rule: the elapsed part is a still teal wave, the playing-song underline's shape scaled up (Core's `elapsedWavePath`), that meets the flat pewter remaining line at the playhead, where a 12dp teal dot sits (none while the length is unknown). Flat at 0:00, all wave at the end; the dot is drawn whole at both ends. Touching anywhere scrubs (wave and line thicken together to 4dp, the dot grows to 16dp, and the join follows the finger), and the track seeks when the finger lifts, with a light `impact`. Elapsed and remaining (`-m:ss`) in tabular Footnote graphite below.
- **Transport:** previous, play/pause and next as filled glyphs in ink (32 / 48 / 32dp), each in a target a cell and a half larger on every side, with `impact` haptics. Previous restarts the track after its first three seconds.
- **Sleep timer:** the Zzz glyph beside Lyrics at the bottom left (graphite when off, teal while a timer runs, with the time left beside it in tabular Footnote teal, or "End of track"). It opens a glass dialog card laid out like the long-press menu: a "Sleep timer" catalog line over what the running timer will do, then 15 / 30 / 45 / 60 Minutes, Custom… (a stepper: minute steps under 10 min, 5 under an hour, 15 above, up to 12 h), End of Track and, while one runs, Turn Off Timer. The playback service enforces it, so it pauses with Wave in the background.
- **Queue view:** the Queue icon (teal while open) swaps the player view for the playing track in a small row, Shuffle and Repeat as labelled toggles (teal and 600 when on, graphite when off; Repeat cycles off → all → one). A long press on Shuffle opens the shuffle card next to it, the long-press menu's card with Real Shuffle, Smart Shuffle and Even Shuffle, the chosen one checked; picking one saves it and shuffles Up Next with it. While Smart Shuffle is chosen every shuffle control reads "Smart Shuffle" with a single spark replacing one arrowhead (`SmartShuffleIcon`, Tabler's rounded line style and stroke; selected in #320); while Even Shuffle is, "Even Shuffle" with the two lanes braided, crossing twice and taking turns passing over (`EvenShuffleIcon`, same style; selected in #702). The page buttons share the Queue toggle's card and accessibility hint through `useShuffleControl`; a tap keeps its usual shuffle action. Then the Up Next catalog line with its count and the list. Each Up Next row is a Songs-list row with a remove X and a drag handle (both graphite, 48dp). Dragging the handle lifts the row onto the `surface` tone under the finger while the others step aside; near the list's edges the list scrolls. Screen readers get Remove / Move up / Move down actions.
- **Lyrics view:** the Lyrics icon (bottom left, teal while open) swaps the player view for the same small track row, then the lyrics in Title2 500. Synced lyrics (embedded LRC or a sidecar `.lrc`; Core's `pickLyrics` prefers synced, then the sidecar) tint the sung line ink and the rest graphite, easing over 240 ms, and keep the sung line a third of the way down as the song plays. A pause between lines shows as three 4dp squares. Scrolling by hand stops the follow until three seconds after the finger lifts; tapping a line seeks there with a `selection` haptic. Unsynced lyrics are plain ink text to scroll; a song without lyrics shows the empty state. Lyrics are read from the file each time the view opens, so a newly added `.lrc` shows up without a rescan, and again as soon as Fix Song writes new ones. Translate (Tabler's language glyph, graphite off, teal on, before Share in the header) puts each line's translation into the phone's language under it in Body: tertiary, lit to ink at 72% with its sung line, part of the line's tap target. A still skeleton line stands in for each while it loads; "These lyrics are already in <language>." or "Couldn't translate the lyrics." with Try Again is one Footnote graphite line above the lyrics.

### Launch Screen

The splash Android draws while Wave starts: the chosen ground (see Colors) with the logo centred, its still shape as wide as the shipped splash's (80dp from the centre to its furthest edge, inside Android's 192dp icon circle). The logo moves from the first frame: both waves flow left together, one wavelength every 1.5 s, between round caps that stay where the still logo's are, so the logo keeps its outline and only the water moves (Core's `launchLogoWaves`; `plugins/launchLogoDrawable.ts` writes it as an animated vector, which Android plays on its RenderThread). Each sweep starts and ends on the still logo, so wherever the motion stops, the logo is whole.

The waves keep moving until Wave's first screen is ready, then the splash fades out over 400 ms and the first screen is underneath, already drawn. The fade starts as soon as Wave is ready, wherever the sweep is (Core's `launchLogoExit`, run natively by `launch/LaunchSplashExit.kt`). With the system's Remove animations on, the logo stands still and the splash goes as it always did. The waves follow Android's animator duration scale. Android 12 stops the motion after ten seconds and leaves the still logo.

### Stepper (Settings)

An Entry-type label, then minus / value / plus. The value is Body 500 tabular, centred in a minimum 72dp column on one line so it never wraps at large font scales; the buttons disable at the range ends. Helper text in Footnote sits below the row's closing hairline.

### YT Music account (Settings)

Below Use YT Music and its helper text, three cells down, between hairlines (`src/settings/YtMusicSettingsSection.tsx`; what shows is Core's `ytAccountView`):

- **Signed out:** a Sign In text button in a 56dp row, and Footnote graphite under the closing hairline saying signing in is optional and what it changes. While Google's page is open the button reads "Signing In…" in graphite, disabled. A sign-in that didn't work only changes that footnote (no connection, or YouTube didn't confirm it); never an error card.
- **Signed in:** the account as a 56dp row: its picture as a 40dp circle (a person, like an artist; their initial on a `fill` circle without one), the name in Body 500 ink over the email in Body graphite. Under the closing hairline, Sign Out as a text button in teal (it forgets a session, it doesn't delete anything) and a footnote saying what uses the account.
- **Expired:** like signed out, with Sign In Again and a footnote saying the session ended.
- **YT Music off:** no Sign In (it would talk to Google); a signed-in account still shows, so it can be signed out of.

Sign In opens Google's own page full screen over Wave (a plain web view in the system's light or dark theme, clear of the system bars and the keyboard); Back steps back through Google's pages and then out. It closes by itself once the account is signed in.

### Discover

Discover is one Home section, after DJ by default, of three rows in a fixed order: **Magic Queue** (Library songs to start one from), **Artist mixes** and **Genre mixes** (mix covers, with YT Music on and no sign-in needed), each one row like Home's other shelves. Its title is a catalog line like every section head; each row sits under a small label in Footnote 500 graphite, sentence case, a cell above its tiles, one level below the section title (a catalog line never sits over another), and the rows are three cells apart. On the right of the header sits the **adjustments icon** (Tabler's `adjustments-horizontal`, 24dp at a 1.5 stroke in teal, as Home's gear, in a 48dp target), opening Discover's level card beside it; the header shows no share and no "% new" text anywhere. A row with nothing to show isn't drawn (the mix rows are gone with YT Music off), and the section only when all three are. The Library has no Discover entry, and an old link to the former Discover screen (`src/app/library/discover.tsx`) lands on Home.

- **Level card:** one anchored card for all three rows, titled "Discover" over a hairline and three sliders, the Settings slider (`src/components/SettingsSlider.tsx`) in its compact form (label at Body, the value in Body medium graphite on the right, tabular figures, the teal track and thumb below): **New music** (each step's name and share: Mostly familiar · 20% new, More familiar · 40% new, Balanced · 60% new, Mostly new · 80% new, All new · 100% new), **Genre faithfulness** (Same genres, Close, Balanced, Neighbours, Wander) and **Popularity** (Hits, Popular, Balanced, Lesser known, Deep cuts), five steps each, the middle one the default. A drag or a tap on a track lands on a step with a selection tick; nothing needs confirming and the card stays open until dismissed. One set of values applies to every row. A move applies at once, offline: New music re-blends both rows' saved mixes, the other two re-rank them from the catalog once the finger lifts, and the tiles crossfade; the Magic Queue applies all three from its next batch. No tabs or segmented control in the card, and no new colour. TalkBack reads each slider as adjustable, with its name and value ("Popularity, Deep cuts"), and swiping up or down moves it one step. With YT Music off the adjustments icon is dimmed (pewter), opens nothing, and TalkBack reads it as "Discover settings, needs YT Music".

- **DJ card** (`src/home/DjCard.tsx`, with YT Music on, as its own Home section before Discover by default): a wide panel on the `fill` ground, 24dp corners, 20dp inset, at least 168dp tall. "DJ" in Headline (300, 36/44), the line "A queue made from the artists you pick" in Footnote graphite under it, and at its bottom-left "Pick artists" in Subheadline 500 teal after an 18dp plus. Up to four artist circles (104, 96, 92 and 88dp, the first artist the largest) fan out from the right edge and are clipped by it and the bottom, each ringed 4dp in `fill` so overlapping faces read apart; the text column ends before them. With no face the text stands alone at the same height. No disc icon, no chevron, no hairline. The whole panel is one button that opens DJ, read as "DJ, A queue made from the artists you pick".

- **Building:** with no mixes saved yet, the row is a still skeleton (fill boxes at the tiles' size, no pulse). The same still skeletons stand in for every online wait (`src/catalog/Skeletons.tsx`): track rows on Search (under its online results), the artist and album pages' Online sections and the YT Music album and playlist pages (numbered on an album), Up Next while the Magic Queue picks its next batch (ending in the space of the remove and drag cells), album tiles on shelves, and the Play and Shuffle line; never a "Searching…" or "Looking on…" line. With mixes saved, a rebuild keeps them on screen and the row's label is followed by a quiet "Updating…" in Footnote graphite (read out by screen readers); nothing pulses or shimmers.
- **Tile crossfade:** a tile whose mix changes (a rebuild, a pull, a level card move) crossfades its cover and caption to the new ones in place (`src/motion/Crossfade.tsx`, one 300 ms fade, never on first show); under reduce motion it is a plain swap.
- **Pull for new mixes:** pulling a carousel right from its start, past its edge, shows a graphite refresh arrow at the left edge that fades in and turns as it is pulled; past the threshold it becomes a teal spinner with a light haptic tick, and letting go rebuilds that section alone (`src/catalog/PullRefreshRow.tsx`). Let go before, it springs back. Under reduce motion the arrow doesn't turn and the spinner is a still teal arrow; TalkBack offers it as the row's action ("Get new artist mixes"). A "New mixes" toast offers Undo.

### YT Music list pages

A YT Music album, playlist or Discover mix opens a pushed screen laid out like a Library album (`src/ytmusic/YtSongList.tsx`): the cover as wide as the margins allow, the title in Title type, who made it in Body 500 graphite (plain text, not a link), the furniture line ("Album · 2013 · 12 songs · 52 min", "Playlist · 62 songs · 260 min"), Play and Shuffle, then its songs: an album's by number with the artists as the second line, a playlist's with their covers. A song the Library has is drawn as its Library row (its star, its menu) and plays the file; the others are YT Music rows with the YT Music song's menu (Play Next, Add to Queue and Download) and stream. The cover and title the tapped tile had show at once; offline or without an answer, the empty state takes the songs' place.

A YT Music album tile (Search's albums, an artist page's YouTube Music releases) long-presses to the album's menu (`src/ytmusic/YtAlbumActions.tsx`), the track menu's card with the cover, title and artists first when the tile isn't highlighted: Play Next and Add to Queue (the album's songs, the Library's files for those it has), then Download Album, Cancel Album Download while its songs are waiting or downloading, Retry Failed once the batch has ended with failures, and no download entry once the Library has every song (Core's `ytAlbumDownload`). The card opens once the album's page is read (at once the second time), so its entries never shift under the finger; offline or without an answer, a message card says so instead.

### YT Music on the artist page

The artist page is the Library's and opens without the network; YT Music only ever comes after it, at the end of the page, below the artist's songs (`src/ytmusic/YtArtistSection.tsx`; what shows is Core's `ytArtistSectionView`).

- **Library | Online toggle** (`src/ytmusic/OnlineToggle.tsx`; the album page and Search have the same one): while YT Music is on, it ends the Play and Shuffle line (before the sort button; on an album, after Download). Two segments on a `fill` pill (32dp tall, fully round, each segment's target 48dp): "Library" with the Library tab's stack icon and "Online" with a globe, 18dp line icons and Subheadline 600 labels. The selected one is a teal pill inset 2dp with `on-accent` ink; the other is graphite. Where the line is tight the segments show their icons alone (they go first, before an album's Download drops its label; Core's `listActionsForms`, measured ahead, unseen), still named for TalkBack as radio buttons. In Search it ends the search field's row, labelled only when the field keeps 240dp beside it. Nothing is asked before Online is tapped, unless Search online is set to Always (or Always search on Wi-Fi, off mobile data). A long press on either segment opens the Search online card (the title choice card, anchored to the toggle): "Always search online", "Always search on Wi-Fi" and "Only on demand", the current one checked. "Various Artists", "Unknown Artist" and names without letters get none.
- **Section:** once Online is tapped, a "YT Music" catalog line heads the section as the page's other sections are headed, then the artist's top songs the Library doesn't have as YT Music rows (YouTube's cover, artists · album, no length, since an artist page doesn't give one): tap streams the section from that song, long-press opens the YT Music song menu (Play Next, Add to Queue, Go to Artist, Download), and a download shows its line and rule like anywhere else. While Library songs are being selected the rows do nothing.
- **While it asks:** no line says so. Still skeleton rows stand where the top songs will go (the track rows' shape in fill boxes, no pulse or shimmer, `src/catalog/Skeletons.tsx`), grouped as one busy element TalkBack reads by its label; the answer swaps in in place.
- **Quiet lines,** one Footnote graphite line under the catalog line, never an error card: "Your library already has this artist's top songs.", "No songs online for this artist.", "Not found online.", "You're offline. Tap Online to try again when you're back online." and "No answer online. Tap Online to try again.". Offline or without an answer, Online stays selected and tapping it tries again.
- **Albums and singles:** under the top songs (or their quiet line), two shelves headed like the page's sections, "Albums" then "Singles & EPs", each Home's row of 152dp album tiles scrolling sideways edge to edge with the next cover peeking in, newest first (undated last; Core's `ytArtistShelves`). The catalog line is the release's artists, the furniture line its year ("Album" or "Single" without one). A release the Library already has (an album by this artist with its title, case, accents, punctuation and version notes aside; Core's `libraryAlbumFinder`) reads **In your Library** in the furniture line: tap opens the Library album, long-press its album menu. Any other tile opens the YT Music album page (the Library's files for songs it has, as from Search) and long-presses to the YT Music album menu (Play Next, Add to Queue, Download Album). A shelf with nothing on it isn't drawn. While Library items are being selected the tiles do nothing. The shelves come from the same saved artist page as the songs, so they show, and expire, with them.
- **Saved:** the answer is kept for a week. Opening the artist meanwhile shows the section straight away with Online selected; after a week the page opens on Library and the section goes until Online is tapped again. Tapping Library hides the section with no request; Online shows it again. With YT Music off the section and the toggle are gone.

### YT Music artist page

An artist the Library doesn't have opens a pushed screen laid out like the integrated artist page, with nothing from the Library but what it already has (`src/app/library/yt-artist/[id].tsx`, opened with `openYtArtist(browseId, name)`, or `openYtArtistNamed(name)` from a streamed song; what shows is Core's `ytArtistPageView`).

- **Head:** the artist's YouTube Music image as the artist page's large circle (three fifths of the content width; their initial on a tinted field without one), their name in Title 1 300 centred, then Play and Shuffle once there are songs. The name the opener knew shows on the first frame.
- **Body:** "Albums" then "Singles & EPs", each one row of 152dp album tiles scrolling sideways edge to edge as the artist page's shelves (`CoverRow`, Home's rows), newest first. A release the Library has is its Library album tile (tap opens it, long-press its album menu); the others open the YT Music album page and long-press to the YT Music album menu. Then "Songs": the artist's top songs in YouTube Music's order, the Library's as its rows with the downloaded icon (they play its files), the rest as YT Music rows with the YT Music song menu. Play, Shuffle and taps play the page's songs.
- **While it reads the page:** skeletons, never a line: a still circle and name bar for the head (hidden from TalkBack), tile skeletons for the shelves and track-row skeletons for the songs, grouped as one busy element, swapped for the answer in place.
- **Quiet lines,** one Footnote graphite line at the end of the page: the offline and no-answer lines with a **Try Again** text button under them, "Not found online." when the page was opened by name and nobody matched, and "YT Music is off. Turn it on in Settings to see this artist." with YT Music off. Never an error card.

An album's page downloads it whole: after Play and Shuffle a third teal line-icon action, the album's first download entry named short (Core's `ytAlbumDownloadButton`): "Download" (download icon) while the Library lacks songs, "Cancel" (cross) while they're on their way, "Retry Failed" (refresh) once the batch has ended with failures, nothing once the Library has every song. The three never wrap: when the third doesn't fit beside Play and Shuffle with its label, it shows its icon alone in a 48dp target at the end of the line (glyph on the right margin; on a playlist, just before ⋯), named in full for TalkBack. Each of its labels is measured ahead, unseen, so a change of state lands on its form at once (`src/catalog/PlayShuffle.tsx`, Core's `lastListActionForm`). While songs are on their way a Footnote teal line under the furniture says how far the album is ("Downloading · 3 of 10", tabular figures), and each song row keeps its own download line and rule. The system notification adds "N songs left" while more than one song is to come.

### Alphabet Spine (signature)

Wave's signature move: a thin column of tracked letters (Spine type, graphite) on the right, 24dp from the edge (`src/catalog/AlphabetSpine.tsx`, wired to a list by `src/library/useSpine.ts`).

- **Fixed places.** Every letter has its place, A to Z then `#` (where Core files names that start with a digit, a symbol or a non-Latin letter), so "M" sits at the same height in Artists, Albums and Songs and stays there after a scan. A list sorted Z to A gets the spine the same way up: `#`, then Z to A. A letter the list has is drawn; a missing one is a 2dp graphite dot that jumps to the next letter the list has (Core's `spineLayout`). Long lists only (24 rows and at least two letters, Core's `spineEntries`).
- **Fit.** Each place is 16dp tall when there is room. The spine is centred in the list's height above the floating chrome, and when 27 places don't fit they shrink and only every other (or every third…) present letter is drawn, the rest dots. Spine letters follow the system font size up to 1.3×, then thin out instead of overflowing.
- **Scrub.** The touch target is 48dp wide and the rows stay clear of it (see Layout). A touch on the spine jumps the list to the letter under the finger (Core's `spineSlotAt`) and moves on with it, once per letter change: a selection haptic, the letter on the spine turns teal, and the list jumps (no animated scroll: scrolling through thousands of rows on the way would trail the finger). The gesture runs on the UI thread; the JS thread only hears where the finger is and acts when the letter changes.
- **The plate.** Beside the finger, 16dp left of the touch target, an 80dp field square in the `fill` tone holds the letter (Display, ink), square like artwork and with no shadow. It follows the finger on the UI thread, centred on it and kept within the spine's height, and leaves the list in view so you see the rows you are landing on. It fades and grows in (from 92%) over 140 ms and fades out in half that; with reduce motion it only fades.
- **Accessibility.** A single adjustable control ("Alphabet index", hint "Swipe up or down to jump to a letter"). Increment and decrement step to the letter after or before the one at the top of the list on screen (Core's `spineStep`), and the new letter becomes the control's value and is announced. The plate is hidden from screen readers.

### Empty State

A 40dp line icon in pewter, an Entry-type title in ink, a Subheadline message in graphite, centred with generous top space. On the Library, empty cover slots in the field tone stand in for Recently Added until the first scan.

## Do's and Don'ts

### Do:

- **Do** size every margin, gap, row and tile from the 8dp cell (24dp margins, 16dp gutters, 56dp rows).
- **Do** take every neutral from the tone ramp and name it by its semantic token (`background`, `foreground`, `secondary`, `tertiary`, `separator`, `fill`).
- **Do** keep teal for active state and ember for favorite / now playing.
- **Do** rank list text by weight and tint at one size, and use tabular figures for counts, durations and furniture lines.
- **Do** reserve every row's leading, favorite and duration cells even when empty; mark the playing track on its title, not in a cell.
- **Do** build every tappable element on Press, so taps share the same 140 ms timing and respect reduce motion.
- **Do** keep draggable controls at least 24dp in from the screen edge, clear of the Back gesture zone.
- **Do** give every target at least 48dp, even when the drawn element is smaller.

### Don't:

- **Don't** put a screen on plain `#ffffff` or `#000000`.
- **Don't** round, frame or shadow artwork, or wrap it in a card. The only rounded images are artists' circles and the mini player's thumbnail, concentric with its pill.
- **Don't** use bold large titles; titles are weight 300.
- **Don't** add icons or chevrons to Library entry rows.
- **Don't** set text in `tertiary`.
- **Don't** add shadows, gradients or blur; separate with a ramp step or a hairline. Glass is for the floating chrome, dialog cards and the toast only, and the artwork gradient for the Now Playing ground only.
- **Don't** introduce a third accent colour. The destructive red is for Delete and Remove buttons only.
