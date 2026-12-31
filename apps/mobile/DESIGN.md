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
  index:
    fontFamily: "Inter"
    fontSize: "56px"
    fontWeight: 300
    lineHeight: "64px"
  large-title:
    fontFamily: "Inter"
    fontSize: "26px"
    fontWeight: 300
    lineHeight: "32px"
    letterSpacing: "-0.6px"
  title1:
    fontFamily: "Inter"
    fontSize: "28px"
    fontWeight: 300
    lineHeight: "34px"
    letterSpacing: "-0.4px"
  album-title:
    fontFamily: "Inter"
    fontSize: "23px"
    fontWeight: 300
    lineHeight: "27px"
    letterSpacing: "-0.55px"
  title2:
    fontFamily: "Inter"
    fontSize: "22px"
    fontWeight: 400
    lineHeight: "28px"
  title3:
    fontFamily: "Inter"
    fontSize: "20px"
    fontWeight: 400
    lineHeight: "26px"
  body:
    fontFamily: "Inter"
    fontSize: "16px"
    fontWeight: 400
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
  caption:
    fontFamily: "Inter"
    fontSize: "12px"
    fontWeight: 600
    lineHeight: "16px"
  catalog:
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
  badge: "3px"
  row: "4px"
  tile: "6px"
  choice: "12px"
  overlay: "24px"
  recap: "16px"
  full: "9999px"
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
components:
  entry-row:
    textColor: "{colors.foreground}"
    typography: "{typography.title3}"
    height: "{spacing.row}"
    rounded: "{rounded.none}"
  track-row:
    textColor: "{colors.foreground}"
    typography: "{typography.body}"
    height: "{spacing.row}"
    rounded: "{rounded.none}"
  track-row-playing:
    textColor: "{colors.highlight}"
  track-row-missing:
    textColor: "{colors.secondary}"
  album-artwork:
    backgroundColor: "{colors.fill}"
    rounded: "{rounded.tile}"
  catalog-line:
    textColor: "{colors.secondary}"
    typography: "{typography.catalog}"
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
---

# Design system: Wave

## Overview

This is the design contract decided in #1676 on 2 December. It describes the shipped
system where it already agrees and the required direction where follow-up tickets still
have work to do. Foundation rules below are contracts for those tickets. The radius, icon,
motion and disabled-tone modules exist (#1679); not every component has migrated to them
yet. Product scope lives in
`PRODUCT.md`; behavior, data and language contracts live in `../../docs/spec.md`.

**Creative North Star: "The Quiet Catalog"**

Wave sets the owner's library the way a record label sets its catalog (the ECM cover program is the touchstone): artwork sits in wide, calm, tinted fields and the type around it is small and exact. Calm here comes from alignment, not from emptiness. Every margin, row, tile and the A–Z spine snaps to one 8dp cell, so a screen of tens of thousands of tracks still reads as ordered furniture rather than density.

The light ground is tinted, never plain white: fog blue-grey. The dark ground is true black, so an OLED screen goes dark around the artwork, and everything raised from it (groups, cards, hairlines) climbs the same tinted ramp. Every neutral is a step on that one ramp. Hierarchy is quiet. The large title is light, not bold; lists use one type size and rank by weight and tint; labels are small tracked capitals, like the catalog line printed under a sleeve. Two chromatic voices only: a deep teal for what is active, an ember for what is loved or playing.

The world rejects the category default it was chosen against: bold large titles, chevron-and-icon rows, rounded "card" chrome around artwork, and a single accent on pure white. (The app icon sits on black too: two white waves by default, so it holds up among other launcher icons; see #94 and #793.) Components are fully custom (chosen over Material 3), but Android's own conventions still hold: system and predictive Back work, touch targets are 48dp, and the theme follows the system light/dark setting.

**Key Characteristics:**

- Fog ground in light, true black in dark; neutrals from one ramp (OKLCH hue ~215).
- One 8dp cell module for every dimension.
- Artwork as photographs: square proportions, rounded consistently, unframed (artists are circles; the mini player's thumbnail follows its pill).
- Light large titles; one size per list, rank by weight and tint.
- Small tracked-caps catalog lines for section heads and cover captions; Home's shelves take titles instead (see Reading order).
- Teal for active, ember for favorite and now playing; nothing else is coloured, save the red on a Delete or Remove button and a Recap's own `recap-*` colours. Settings rows lead with grey glyphs in the secondary text tone.
- Flat content without shadows or boxes. Artwork gradients belong to Now Playing and the optional page-top tint. Glass belongs to floating chrome, action bars, overlay cards and toasts.
- Every press sinks and dims over a fixed 140 ms; Bounce amount and Long-press delay are separate preferences.

## Colors

A cool, low-chroma tonal ramp carrying two small, saturated voices: teal and ember.

### Primary

- **Darkroom Teal** (`accent`; deep in light, a lifted mint-teal in dark): the active state. Icon buttons, the selected segment's pill in the segmented control, toggles and progress. It marks what you can act on or what is currently selected, never decoration.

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

- **Recap colours** (`recap-*`) follow the Recap experience voice below.

The full ramp lives in `packages/theme/colours.css`, imported by `global.css`, as `tone-0` (lightest, `#eff4f6`) to `tone-11` (darkest, `#0a1113`); each semantic token is a step on it, in both themes. Light mode uses `tone-0` to `tone-10` (its ink is `tone-10`); `tone-11` is used by dark mode only. On the black dark ground, grouped areas sit on `tone-11`, cards and fills on `tone-10` and hairlines on `tone-9`, so each stands off the ground and light mode never changes when dark mode gets darker. The ground dark mode shipped with before, Night Slate (`tone-11`, with grouped areas sharing it), is kept in Core as `NIGHT_SLATE` and offered as the Slate swatch. Core's `packages/core/src/theme.ts` holds the same values (`DEFAULT_THEME`, `TONES`) and checks WCAG AA for every pair the app draws (`themeContrastIssues`); an app test fails if the shared CSS or the launch splash drift from it. `surface` is the tint laid over the glass of the floating chrome (at about 72%); `scrim` is the veil behind dialog and menu cards, laid at a quarter strength: the ink in light mode, the ground in dark. `grouped` separates grouped content from the ground; `on-accent` supplies readable ink on an accent fill, including a selected segment. Both are active semantic tokens.

These are the shipped tokens; Teal and Ember, presets until #794, are built on them and read now as saved colours. Wave's default primary and secondary are white (#793): white in dark mode, and the ground's text colour (`foreground`) in light mode so they read on the light ground; the app lays them over `global.css` before the first screen. In Settings › Theme the owner picks a background for each mode and a primary (`accent`) and secondary (`highlight`) from swatches, each row led by the fixed **Default** swatch (that white), then up to four saved colours and the custom colour (the picker's Save adds one; a long press removes it); True black is the marked default for dark mode, and Slate gives Night Slate exactly; for any other background Core's `themeFor` derives every other token from it (each neutral keeps the contrast it has on fog or Night Slate, so cards stand off any ground) and deepens or brightens an ink until it meets its contrast minimum. The app lays the result over `global.css` at runtime with `Uniwind.updateCSSVariables`, so every class and `useThemeColor` reader recolours at once; the shared CSS stays the shipped theme. The launch splash follows the whole choice from the next cold start (Android 13 and later; Android 12 keeps the shipped theme): a config plugin (`plugins/withLaunchSplash.ts`) ships a splash style for each choice Settings › Theme can make (Core's `launchSplashThemes`, built at prebuild only): its ground, and the logo's top wave in the primary and bottom wave in the secondary, each as readable on that ground as in the app. Every theme change saves Core's `launchTheme` natively (`modules/wave-native`, `launch/LaunchThemeStore.kt`), which picks the matching style for Android to open with, so the app opens on one ground from the splash to the first screen. See Launch Screen for the logo's motion. The launcher icon follows too: its top wave takes the primary and its bottom wave the secondary (their dark tones; Teal's and Ember's colours keep #94's teal and amber, and every former preset's colour keeps its ink; the default is white over white, and a custom colour close to white takes white), still on black. Android can't recolour an icon, so Wave ships one per pair (Core's `launcherIcons()`, vector drawables and activity aliases written at prebuild by `plugins/launcherIcons.ts`) and switches when Wave leaves the screen. Where the launcher drops the home-screen icon on a switch (`LAUNCHER` in `src/settings/launcherIcon.ts`), Settings asks first.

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

The role name is the token name in `global.css`, without the `text-` prefix. Text sets
them through `Text` (`src/components/Text.tsx`): a named variant per role (its size, the
weights below and the role's tracking, from `src/components/textVariants.ts`, which a test
holds to this file), a semantic tone (never `tertiary`) and, where numbers line up, tabular
figures. The catalog line, card titles and headings, entry rows, song rows and the A–Z spine
use it; other call sites migrate before a guard rejects raw text styling. Weight is a role
choice, not a new size token.

| Role / class                     | Size / line height | Weight and use                                                                                                                          |
| -------------------------------- | ------------------ | --------------------------------------------------------------------------------------------------------------------------------------- |
| Index / `text-index`             | 56 / 64            | 300; an artist's initial                                                                                                                |
| Large title / `text-large-title` | 26 / 32            | 300; tab-screen title and Home's Wave mark line                                                                                         |
| Title 1 / `text-title1`          | 28 / 34            | 300; pushed-screen and detail-page title                                                                                                |
| Album title / `text-album-title` | 23 / 27            | 300, beside the cover on the Album page                                                                                                 |
| Title 2 / `text-title2`          | 22 / 28            | 400 for card titles, 500 for lyrics                                                                                                     |
| Title 3 / `text-title3`          | 20 / 26            | 400 for Library entry labels and dialog titles; 500 for the playing title and prominent inputs                                          |
| Body / `text-body`               | 16 / 22            | 400 for secondary lines and settings, menu and card row labels; 500 for tile titles and text buttons; 600 for selected controls         |
| Subheadline / `text-subheadline` | 15 / 20            | 400 for counts and empty copy; 500 for list row titles and a toast                                                                      |
| Footnote / `text-footnote`       | 13 / 18            | 400 for list rows' second lines, furniture, durations, genre counts, a settings row's second line and helper copy; 500 for row subheads |
| Caption / `text-caption`         | 12 / 16            | 600 for tab labels; 500 for compact DJ genre names                                                                                      |
| Catalog / `text-catalog`         | 12 / 16            | 600, 1.4dp tracking, rendered uppercase for section heads and cover metadata                                                            |
| Spine / `text-spine`             | 10 / 14            | 600, 0.7dp tracking; A-Z letters                                                                                                        |

Use Inter throughout (bundled weights 300-800). Tabular figures align durations, counts
and slider values. Title tracking is -0.6dp for Large title, -0.55dp for Album title and -0.4dp for Title 1.
Recap uses these size roles with its own bold weights; it does not create a parallel scale.

Sizes are in dp and scale with the system font size. From Android 14 the phone enlarges large text
less than small text: at 2.0, Body's 16 draws at 28 and a Title 3's 20 at 34. A size worked out in
code comes from `drawnTextSizes`, never from a multiple of the font scale, and a title's line stays
tall enough for its letters (`titleLine`) (#2750). At font scale 1.3 album furniture lines and song artists truncate to one line by design.

### Reading order

Size follows what the reader reads first on a screen, not how deep a thing sits in the structure. A section head sits above its rows in the structure, but on most screens nobody opens a page to read its section names: they come to find a row. The row is the content; the head is a sign that helps them find it and then gets out of the way. A sign doesn't need to be bigger than what it points to, only easy to find.

So the order on a Settings page, a menu, a card or an editor is **title > row > label > note**: the pushed screen's Title 1 (300, 28/34), each row in Body (400, 16/22), the section's Catalog line (12/16), and helper copy in Footnote (13/18). The catalog line is smaller than the rows on purpose. It stays distinct through four channels other than size: capitals, tracking, the graphite tone, and proximity (it sits on its group, with a wide gap above it). Android's and Apple's own settings keep the same order, a 13–14 section header over 16–17 rows.

When a page feels like its titles are smaller than its options, the rows are too big, not the label too small. With rows in Title 3 (20) the label shrinks to 0.6 of a row and reads as a stray caption, and a 28 light title barely outweighs a 20 regular row, so nothing leads. Raising every head instead (titles in 28 bold over each section, tried in the 2 December mock-ups) makes a wall of titles with no focal point. The fix is a quieter middle: rows a step down, so the title leads by contrast (28 against 16) and the label belongs to its group.

To size a section head, ask what the reader reads first on that screen:

- **Their rows, to find one** (Settings, menus, cards, editors): the head is a label, a catalog line smaller than the rows.
- **The sections themselves, as content to browse** (Home's shelves, an artist page's groups): the head may be a title, larger than what's under it. Home's shelves are titles (#1941): Title 3 500 in ink, 12dp above the shelf, and a shelf's action (See all as text, Refresh as an icon) at the right end in the graphite tone so the title leads. Shelves that show the same kind of tiles (Recently added, Recently played) are told apart by their head alone, so it is read first. Stats' sections (Recaps, Songs, Albums, Artists, Genres) and an artist page's groups (Library and YouTube Music: Stats, Most played, Albums, Singles & EPs, Appears on, Songs, Fans might also like, About, Shows in a country) are titles the same way (#1957), drawn by `TitledSection` or `TitleHead` (`src/catalog/TitleHead.tsx`), whose list slot grows with the font size.

Every section head, title or label, follows five points (#1956):

1. **Spacing.** A head sits 40dp under the section before it and close to its own group: 8dp for a label, 12dp for a title. The first section on a page or card keeps a smaller lead under the page's head (24dp). In a list slot the label head is `SectionHead`, 64dp tall (40 + the 16dp line + 8), and the title head is `TitleHead` (40 + Title 3's 26dp line + 12 at normal font size); both heights live in `src/catalog/sectionHead.ts`.
2. **TalkBack.** A head is a heading (`header`), so heading navigation jumps section to section. On artist Home, a linked heading owns the press, the header role and the hint describing its destination (#2333). A head never sits inside a button: where a section is tappable (Genius About, the sign-in section), the head stands above the tappable part.
3. **Action tone.** A text action beside a head (Clear, See all, Save, Retry), like Home's Refresh icon, is in graphite, so the head leads. It shares the head's bottom edge and gets its 48dp touch area from hit slop, so the head row doesn't grow.
4. **Fit.** A head fits one line at 384dp in English and Brazilian Portuguese; a catalogue string is shortened rather than truncated. A head that carries data (a country name) may wrap where it isn't in a fixed list slot.
5. **No repeat.** A head doesn't repeat the name of its first row; the card or page title above it doesn't repeat it either.

A head that repeats the words of its rows ("Shuffle" over Real shuffle, Smart shuffle and Even shuffle) only groups them, and is the clearest case for keeping it small.

Settled cases:

- **Tiles are not lists.** A tile's caption is a Body 500 title over a Footnote line, 12dp under the artwork; The One Row Type Rule is for rows.
- **A day in Listening history is a label.** Its rows are songs to find, so the day is a catalog line 8dp above them, not a Title 3 heading, and later days sit 40dp under the day before.
- **A reading page may use titles.** Where the sections are the text being read (Version history's releases), a section head may be Title 3 over Body. The groups inside a release (New, Fixes), like What's new's, are labels.
- **Find-a-row screens and panels use labels.** Settings and its pages, Music folders, Search (recent searches and result sections), a Stats ranking's period, playlist recommendations, an album's disc heads, Listening history, DJ (Your selection, Artists, Adjust's pill groups), Failed downloads, Looks, and Now Playing's panels (Queue's Up next and History, Genius, More insights) all head their sections with catalog lines. Related alone heads its two sections, Songs and Artists, in Body 500, with the pages' dots beside Songs.
- **Share images keep their own scale.** The Skia share images size type from the image's own unit, so they are outside the token scale; so does a Recap slide's artist initial, drawn in proportion to its circle.
- **An artist's initial takes its circle's role.** It is the first letter of the name shown, so pt-BR's "Artista desconhecido" has an A (#2750). An empty artist circle's initial is the largest of Body, Title 3, Title 2 and Title 1 no bigger than 42% of the circle (`src/catalog/monogramType.ts`): Body on a 40dp row, Title 3 on DJ's 52dp mark, Title 1 on tiles. The artist page's hero without a photo is a display: the square field fills the hero and the initial, in the index role at 300, is drawn in proportion to the square (42% of it), outside the token scale like a share image's.
- **Labels on cards are catalog lines too.** A card's section ("Sort by", "Import", "About · Genius", the songs left out of an import) is a catalog line, not a Body or Footnote line in 500 over a hairline, 8dp over its group. A card's later group sits 40dp under the one before; a card that opens upward reverses its groups and keeps each head 8dp toward its own group.

### Named Rules

**The One Row Type Rule.** Every song, album, artist, playlist and genre row sets its title in Subheadline 500 ink and its second line in Footnote graphite, in every list and wherever kinds mix (#2850), Followed Artists, Library Health, party requests and the YT Music import and export pickers included (#2883). No list picks sizes of its own. Search's lead song, the mini player and Now Playing's track header are not list rows and keep theirs.

**The Light Title Rule.** Large titles are weight 300, except inside Recap, whose experience voice is defined below.

**The Catalog Line Rule.** Tracked caps label a section or a cover's metadata. They never sit as a kicker above a headline.

**The Label Is Not a Title Rule.** On a screen whose rows are the content, a section head is a label: a catalog line, smaller than the rows, set apart by capitals, tracking, tone and proximity, never by size. Don't enlarge it to fix a hierarchy; quiet the rows under it.

**The One Lead Rule.** One thing leads each screen: its title, or on a browsing screen its artwork. When two levels read at about the same weight (a light title over regular rows close to its size), step the lower one down rather than the upper one up.

## Layout

Everything is a whole (or half/quarter) multiple of the 8dp cell (`CELL` in `src/catalog/grid.ts`): side margin 24dp, tile gutter 16dp, row height 56dp, a 32dp state cell, 40dp track thumbnails, and a 24dp-wide spine. Vertical rhythm uses the same steps: 12dp between artwork and its caption, 40dp above "Recently added", 24dp between album rows.

Sections of a Settings page, a menu or an editor keep one rhythm: 40dp between sections; the catalog line 8dp above its group, with no hairline under it (a head is not a row; Settings' own index draws one, as its group's first rule); hairlines between rows and after the last one; a note 12dp under that last hairline. A head sits closer to its own group than to the one above, so it never reads as the previous group's caption. Every section on a page has a head, or none does. Scrolling screens pad their bottom so the last row clears the floating chrome plus 24dp (`useChromeInset()` in `src/chrome/chrome.tsx`).

Album grids are two columns. Tile width is computed from the window: screen width minus the left margin, the spine's touch target and its inset, and one gutter, halved. Each tile reserves a fixed 96dp caption block (catalog line, two lines of title, furniture line), so every furniture line lands in the same place. Shelves (Home's, an artist page's Albums, Singles & EPs and Appears on) are one row of 152dp tiles instead, scrolling sideways edge to edge with the next cover peeking in at the right (`CoverRow` in `src/catalog/CoverRow.tsx`).

Rows are fixed-height (56dp, growing with the font size by what their two lines grow: 70dp at 1.3, 100dp at 2, `twoLineRowHeight` in `src/catalog/grid.ts`), so long lists can be laid out by index and scroll at 120 Hz. Every track row reserves the same cells whether or not they are filled: leading thumbnail or track-number cell (in selection mode, a check cell before it), title and artist, a favorite cell, and a right-aligned 40dp duration whose cell widens with the font size (a 72dp play count on a ranking by plays). The playing track needs no cell of its own: it is marked on the title itself (ember, with a wavy underline). A missing file's glyph takes the track-number cell in album lists and, in Songs lists, sits after the text, taking its room from the title. State never moves the favorite or duration cells.

The A–Z spine sits 24dp in from the right edge, not on it, to stay clear of Android's system Back gesture zone (Android only lets an app exclude 200dp per edge). The spine's touch target is 48dp wide even though only 24dp is drawn, and lists that carry a spine keep their rows clear of all of it: they pad their right side by the touch target plus the inset (72dp), so rows end a margin short of the letters and a scroll or tap near a row's right edge never lands on the spine.

### Named Rules

**The One Module Rule.** If a dimension isn't a multiple of 8dp (or a half/quarter of it, for type-adjacent gaps), it's wrong.

**The Fixed Cell Rule.** Each piece of row state drawn as a glyph (favorite, check, track number) owns a fixed cell in every row; reserve the cell even when empty. Playing is marked on the title, not in a cell.

**The Back Zone Rule.** Nothing draggable lives in the outer 24dp of a screen edge.

## Elevation & Depth

Content stays flat, without shadows or elevation. Depth comes from the tone ramp, artwork, the Now Playing gradient and the optional page gradient. Glass belongs to what floats: tab bar, Search pill, mini player, selection chrome, DJ action bar, dialogs, menus, picker sheets, photo cropper and toast.

**Glass** (all the floating surfaces listed above): a live blur of the content underneath, a slight lens-like refraction at the rounded edge with a specular rim lit from the top left, and the `surface` tone laid over it so text stays legible. It is native (`modules/wave-glass`, RenderEffect + AGSL on the RenderThread) and sized for 120 Hz; blur, refraction, tint and rim are tuned in Settings › Glass (defaults in Core `GLASS_SETTINGS`), and refraction 0 is the blur + tint + rim fallback. See `docs/glass-spike.md`. Below Android 12 (no RenderEffect) glass is an opaque `surface`.

**Dialogs and menus** float as glass cards over the app: rounded (24dp), sized to their content, centred a margin clear of the system bars (a card with a text field, like the playlist name prompt, sits a margin below the status bar instead, and any card stays clear of the keyboard; a small option card (Sort, Import, a title's card) opens next to its button instead: below it, or above when there is no room; a card may draw over the floating chrome, tab bar and mini player included, and stays clear only of the system bars), over the app dimmed lightly (the scheme's darkest tone at 25%). They fade and grow in over 140 ms (fade only with reduce motion). They are drawn at the app root by `src/overlay/OverlayHost.tsx` rather than in a `Modal` (a separate window the blur can't see through). Back or a tap outside closes them, and screen readers move into the card. A long-press menu about one thing (a song, album, artist, playlist, genre, mix, YT Music item, unavailable entry, Now Playing's ⋯) opens as a bottom sheet (`sheet` on the request, Core's `placeOverlayCard`): docked to the bottom edge, full width up to a card's width, 24dp top corners, a 36×4dp grabber in Tertiary, the gesture bar's inset as padding inside, as tall as its content up to the window less the status bar and 48dp, over the app dimmed at 55%. It slides up as it enters and down as it leaves, and a drag down on its grabber or heading past a third of its height, or a fling, closes it (Core's `sheetSwipeCloses`; an expanded menu can also reduce, below). Sheets with secondary actions replace the grabber with a shallow upward chevron and show a faded 32dp glimpse of the next action. Pull up on the handle, heading or list to expand. The chevron turns downward with the pull and toggles expansion on tap. Dragging the expanded sheet down from the top of the list folds the extra rows, then moves the sheet, with a selection haptic at the reduced height. It settles expanded, reduced or closed by the distance and speed of the drag (Core's `settleMenuSheet`). Lifting the finger after the long press leaves it open to tap. What a card was opened from stays clear of the veil, washed with the accent at 16%. A menu's sheet always starts with its item (artwork, title, subtitle) over a divider (`src/overlay/CardHeading.tsx`); a floating card with a heading drops it while what it came from is highlighted (Core's `cardShowsHeading`). A menu's play actions come first, as one row of equal-width cards under the heading (`src/overlay/MenuChoices.tsx`, Core's `menuLayout`), and its list runs down from them. Each card is a 24dp line icon over its Footnote label, both ink, on a faint wash of the ink with 12dp corners, at least 72dp tall. Collections get Play, Play Next and Add to Queue, then Shuffle as the first list row (named and drawn as the chosen shuffle kind); songs get Play Next and Add to Queue. Each menu entry (`src/overlay/MenuRow.tsx`) is a list row: a Tabler line icon (22dp) then the label in Body, both in the row's ink, at least 56dp tall and taller with large text. Each action has one icon wherever it is offered, the selection bar included (`src/playback/actionIcons.ts`). Delete, Remove from Library, Delete Playlist and the selection bar's Delete Playlists are red; every other entry is ink.

### Named Rules

**The Flat Field Rule.** Surfaces never cast shadows. Separate things with a ramp step or a hairline. Glass belongs to the floating surfaces listed above; content stays on the ground. Genius About and annotation content, private-copy notices and release-kind labels use type and spacing, without boxed cards or chips. The Upcoming Shows ticket uses a flat neutral paper field.

## Shapes

Covers have square proportions with 6dp corners on tiles and 4dp corners on row
thumbnails. Playlist row mosaics keep their Kind-card exception of 3dp. Large album,
playlist and YT Music page covers, Now Playing artwork and Recognize's result use
`max(6, side * 6 / 136)` dp,
so the shape reads like the reference tile as it grows. Apply the same mask to art,
placeholders and mosaics. Artist images remain circles. The mini player's thumbnail
remains concentric with its pill (`concentricRadius`), rather than using the row radius.

### Radius contract

Core's `corners.ts` is the one radius module (`RADIUS`, `largeCoverRadius`, `fullRadius`, and
`concentricRadius` for the mini player). These semantic roles replace local copies; they are
not permission to round content containers.

| Role        | Radius / rule               | Use                                                                   |
| ----------- | --------------------------- | --------------------------------------------------------------------- |
| none        | 0dp                         | Flat fields and row containers                                        |
| badge       | 3dp                         | Explicit E badge; playlist row mosaic shares this value               |
| row         | 4dp                         | Row covers                                                            |
| tile        | 6dp                         | Tile covers and DJ square tiles                                       |
| large cover | `max(6, side * 6 / 136)` dp | Detail heads, Now Playing and Recognize's result                      |
| choice      | 12dp                        | Play-action choices inside menus                                      |
| overlay     | 24dp                        | Dialog/menu cards and multiline toasts                                |
| recap       | 16dp                        | One fixed Recap corner radius, including tiles and share compositions |
| full        | Half the smaller side       | Artist circles, pills and round buttons                               |

The existing DJ Adjust sheet has 32dp corners. It is a sheet-specific shape pending
foundation consolidation, not a second menu-card radius. Its dismissal and height rules stay.

**The Photograph Rule.** Artwork fills its own rounded square without a frame, shadow
or surrounding card. A cover keeps the same shape across Library, YT Music and mixes;
only its size role changes. Artists are circles and mini-player artwork follows its pill.
A song tile alone carries a play disc; song rows never do. Hairlines separate rows.

## Foundation contracts

- **Icons:** one size/stroke module (Core's `ICON`: `button`, `choice`, `menu`, `libraryEntry`, `settings`, `small`, `caption`). Icon buttons use 24dp / 1.5; Library category marks use 22dp / 1.65; menu and settings glyphs use 20-22dp / 1.75; a glyph a size down beside text or in a row's trailing cell (a toast's glyph, Up Next's remove and drag handle, Now Playing's Related chevron) uses 20dp / 1.5; a glyph leading a Caption line (a Look card's state, its published badge) uses 12dp / 2. Transport's filled 32/48/32dp glyphs and decorative/brand art retain their explicit roles. Every interactive target is at least 48dp.
- **Motion:** one module (Core's `MOTION_MS` and `SPRINGS`) names the cover's play/pause star (90 ms), a skipped mini-player song leaving (120 ms) and the next sliding in (240 ms), tap/card/toast/spine timing (140 ms), row removal, a toast swiped away and a held skip's label showing (160 ms), the artist page's tab underline, the main tab's short directional travel, selected tint and filter changes (180 ms), Search's in-place crossfade (150 ms), a segmented control's selected pill travel (220 ms), star fade (220 ms after a 700 ms hold), lyric highlight (240 ms), tile crossfade (300 ms), a Recap slide's lines rising (520 ms, each 120 ms after the one above), splash exit (400 ms), the splash's logo becoming the mini player (620 ms) and artwork-ground crossfade (700 ms). Use shared settle and pop springs (and the cover's softer step) instead of local spring constants; none of them scales with Bounce amount (sheets are navigation, a pop is tap feedback); only the return springs (`RETURN_SPRINGS`) do. Gesture thresholds stay where they are. The detailed Bounce contract in the spec defines which interactions scale. Reduce motion always wins.
- **Disabled tone:** one semantic disabled tone (Core's `disabledTone`; `DISABLED_MARK` in `src/theme/disabled.ts`) replaces per-control/row opacity. A picture can't take a tone, so an unavailable row's cover fades by `DISABLED_COVER_OPACITY`. Words keep a readable secondary tone; non-text glyphs may use tertiary. Keep accessibility disabled state and action eligibility separate from its appearance. Press dimming, veils and transition fades are motion, not disabled styling.
- **Headers and controls:** one ScreenHeader has tab and pushed kinds plus a trailing slot. A visible dots button opens each large title's existing options card; holding the title remains a shortcut. One segmented control (`SegmentedControl`) serves Library | Online, Stats' periods and the Recognize card's source, without changing Search's online choice: segments on a fill-tone track, 32dp drawn and 48dp to touch, the selected one a teal pill with on-accent ink in Subheadline 500, the rest graphite. Choices of a view are radio buttons, Stats' periods tabs. Spanning a row, segments share it by their labels' widths, so a label never truncates while the row holds them all. Search keeps its toggle labelled: beside the field while it fits, otherwise on its own line under it. Every TextButton variant presses through Press.
- **Overlays:** sheets, pickers and the photo cropper live inside OverlayHost, so glass sees app content, Back has one owner and focus stays in the active card. Avoid a separate React Native Modal window.

## Page gradient

Colour at the Top of Pages is off by default (No colour). With Album colour it takes the
page's own cover on an album, playlist or artist page, otherwise the playing song's palette.
With Custom colour, pages without a cover of their own take one colour per mode, picked in
Light mode and Dark mode rows that work like the theme's Primary row, led by a Primary colour
swatch that follows the theme; the tint tones it exactly as it tones a cover. A page with no cover of its
own remains plain rather than borrowing the playing song's colours. `PAGE_TOP_FADE`
blends the main colour into the ground by 42% of window height, with every text stop at
4.5:1. It scrolls away with content; song rows let it show through. Missing palettes leave
the theme ground. This is separate from Now Playing's longer artwork gradient.

## Recap experience voice

Recap is a manually paged sequence of up to six music posters. Keep each 9:16 print
identical in the viewer and export. Keep the Wave mark and period aligned at the top
through the liquid reveal. Pair an oversized vinyl record with listening minutes on
a pale ground, a full-width artist portrait with discoveries, and a centred song cover
with its play count. Follow with listening habits and a musical age print with release
decades. Finish with a record sliding out of its sleeve on the iridescent album field.
Use bold Inter for the main figures and titles and lighter labels for ranks and axes.
The regular viewer carries the controls and segments. Full screen hides them all.
Swipe to turn the page and tap to return. Nothing advances on a timer.

The neutral theme uses mint for the summary, peach for the artist, orange for the
song and lavender for musical age. Keep the original iridescent fields for habits and
album. A custom primary tints the summary, habits, album and monthly entries, and a
custom secondary tints the artist and yearly entries (#2361).
Entry tiles and the ready card are
crops of the same fields with a dark scrim at the foot and the 16dp `recap` corner: a month's
tile is square, a year's spans two, and the ready card is a banner with the month large. A
monthly tile separates month and year into two localized lines.
Use concrete songs, artists, time and periods, without invented awards or promotional claims.

## Settings organization

Settings has three groups, 40dp apart like any page's sections, the first 24dp under the large title (#1942): Listening (Playback, Lyrics and tags, Downloads, Swipe actions,
Disliked Songs), Interface (Appearance, Touch and motion, Layout), Account (Accounts,
Library). About Wave is a page at the end, holding Version History, the install action and
Developer, revealed/hidden by five taps on About Wave's title. Listening History belongs
in Stats; Followed Artists belongs in the Library. Existing history and version-history
links continue to work. These are the decided destinations; their route moves belong to
the corresponding implementation tickets.

Appearance contains mode, page tint, theme and Glass. Touch and motion contains Bounce
amount and Long-press delay, with their existing samples and stored values. About Wave
keeps the update/version line and developer visibility preference.

## Components

Every tappable element is built on one press primitive, so the whole world feels the same under the thumb.

### Press (the motion primitive)

- **Behaviour:** on press-in the target dims to 65% opacity and sinks (scales down) by its depth; on release it returns. Ease-out exponential: fast to respond, quiet to settle.
- **Duration:** fixed at 140 ms. The system reduce-motion setting removes the scale and makes the dim instant.
- **Depth by size:** small icon buttons sink most (0.1), the default is 0.04, album tiles 0.02, track rows 0.015. Big targets move less.
- **Haptics:** `selection` for light taps (entries, tabs, icon buttons), `impact` (light) for actions such as play or favorite; a selection tick per letter on the spine.

### Buttons

- **Shape:** a 48dp square target, no visible container (0px radius, no fill).
- **Icon button:** a 24dp line icon (1.5 stroke) in teal; disabled drops to pewter. Used for Settings and Back; settings values use sliders.
- **Text button:** a Body 500 label in teal (red for a destructive action, graphite when disabled), no container, a 48dp target.

### Alert Dialog

A glass dialog card (`src/overlay/alert.tsx`, opened from anywhere with `showMessage` / `confirmAction`): the title in Title 3 ink, the message below in Subheadline graphite, then the buttons as text buttons right-aligned along the bottom. A message has a single OK; a confirmation has Cancel then the action, which is red when it deletes or removes. Back or a tap outside does what Cancel or OK does. A confirmation may rename Cancel when dismissing it does something gentler than nothing: an imported playlist whose name is taken asks Keep Both / Replace (red). Screen readers hear the title and message as it opens. There are no system alerts.

Import Playlists ends on a summary card of the same make (`src/library/importPlaylists.tsx`): the title, then one section per picked file (its name in Body 500 ink, what it became in Subheadline graphite, then each entry left out in Footnote graphite), scrolling when long, and OK.

### Toast

A result that needs no answer, like how Fix Song went ("Fixed 3 songs · 1 not found"), is a toast rather than a dialog (`src/overlay/ToastHost.tsx`, shown from anywhere with `showToast`): the line in Subheadline 500 ink, centred, up to three lines, on a glass pill sized to it (fully round on one line, 24dp corners on more), centred a cell under the status bar, clear of it and of any camera cutout (the safe area, in landscape too), over everything: Now Playing, open cards and menus. Every toast shows there, with no setting; nothing shows above the mini player. No veil. It may carry one action, a text button at its end (a Body 500 label in teal, such as Undo on "New queue playing"), and the pill is then at least 48dp tall; the label is never cut, the line wraps instead; its touch area is larger than the pill, from the line's end to 16dp past the pill's end and bottom and up to the status bar (#3273), and a tap there runs it, and TalkBack offers it as an action. It drops and fades in over 140 ms (fade only with reduce motion) and leaves on its own after four seconds, longer for a long line up to eight (Core's `toastDuration`), two seconds longer with an action, longer still when Android's accessibility timeout asks. A tap elsewhere sends it away sooner, and so does a swipe up, off the top, with the mini player's thresholds (Core's `toastSwipeDismisses`); a short drag springs back, and a toast held under a finger waits for it to lift. Screen readers hear the line as it shows, then the action's label. A newer toast takes the place of the one showing. Wave never uses Android's own toast, which shows at the bottom.

### Artist Choice

What Go to Artist opens on a song or album credited to several artists, and what the artist lines of Now Playing and an album's page open for them (`src/library/ArtistChoice.tsx`). A glass card laid out like Add to Playlist: a "Go to Artist" catalog line, then one artist row per credited artist in credit order (the 40dp artist circle, the name in Subheadline 500 ink over the song count in Footnote graphite, 56dp), each after a card divider. Tapping one closes the card and opens their page. It follows up on the menu or link it came from, so that row stays highlighted, and it opens once the artists' rows are read, so it never grows under the finger. The artist page you're on is left out, and a choice of one is no choice: the link opens that artist straight away (Core's `artistLink`). A streamed song's choice (Core's `streamedArtistLink`) lists the Library's artists the same way and the others as their initial circle over "YouTube Music"; it opens at once (the rows need no read), and picking one opens them integrated: their Library page, or the YouTube Music artist page.

- **Hover / Focus:** touch only; the Press dim-and-sink is the whole feedback.

### Entry Row

The Library's entry rows are at least 48dp tall and grow for large text. A thin 22dp accent outline marks each category, with 12dp to its Title 3 label. The tabular count sits at the right in Subheadline graphite, blank when unknown. An accent dot before the Playlists count marks a waiting invite. A hairline opens the list and sits below each row. No chevron.

### Genre Row

Library › Genres (`src/catalog/GenreBarRow.tsx`): a family, or a genre in the list of every genre. The name in Subheadline 500 ink with its count in Footnote graphite on one baseline, a Footnote graphite line under it (a family's genres, a genre's family, or none), then a 4dp square-ended bar in the accent on a separator track. 70dp with the line, 52dp without. A family's bar is split by genre with 2dp gaps, each part a lighter shade of the accent; the fourth part joins every genre after the third. A family that unfolds ends in a 20dp accent chevron, down when closed and up when open; one of a single genre keeps that cell empty so the counts line up. Open, the family loses its line and shows Play and Shuffle, then its genres stepped in 24dp, 55dp tall with a 1dp bar. Unfolding is instant.

### Track Row

56dp at font scale 1, fixed cells, the title in Subheadline 500 over a Footnote second line. Songs lists lead with a 48dp cover with 4dp corners and no play disc; album track lists lead with the track number in a 32dp cell. Playing: title in ember with a thin ember wavy underline spanning its visible text, rippling one wavelength every 1.05 s while music plays and still when paused (static under reduce motion). Its pace follows Android's animator duration scale. Missing file: title in graphite, artist line reads "File not found", a file-off glyph in pewter (after the text in Songs lists, in place of the number in album lists), and the row uses the unavailable tone and missing-song action defined in the spec (a synced missing song can be downloaded). Favorite: a small filled star in ember in its own 24dp cell. Duration in tabular Footnote, right-aligned. A ranking by plays leads with plays: its rows show the counted plays the ranking was ordered by ("12 plays", "1 play") in the duration's place, in the same tabular Footnote graphite, right-aligned in a cell widened to 72dp for every row of the list, and the second line is the artist alone (Core's `trackRowTrailing`). Home's Most played uses this with the thumbnail row; Stats' song rankings and the artist page's Most played use the numbered row with the rank as the number (the top one in ember, 500). Every other list shows the length. The artist page's Popular, a ranking with covers, leads with the rank in a 24dp cell (Body tabular, graphite 400, the top one in ember 500) before the 40dp cover; a song without a rank keeps the cell empty so the covers line up, and a missing file's glyph sits after the text as in a Songs list.

A song row swipes sideways to run an entry of its menu (`src/catalog/SwipeableRow.tsx`; spec, Swipe actions): by default right Add to Queue, left the row's way out (Remove from Playlist, Delete, Remove from Library); Settings › Swipe actions (a switch, then a Swipe right and a Swipe left radio list of the row's menu actions, as Settings' other choice lists are drawn) turns them off or picks another action for each side, which the row uncovers with that action's icon, teal unless it deletes. The row follows the finger over a fill strip that shows the action's 20dp icon and short label (Body 500) on the side it leaves, teal or destructive red, inside a ring that closes as the drag nears a third of the row and there fills to a disc, with a light `impact` tick. All of it is drawn at the first touch, so nothing renders while the row moves. Letting go armed runs it (a row that leaves the list slides out over 160ms); letting go sooner springs back, at once under reduce motion. A direction with no action doesn't move. TalkBack gets each direction as a custom action. Up Next's rows don't swipe.

In Search, YT Music's results join the library's groups, after the library's rows. Its songs are Songs-list rows: YouTube's cover as the thumbnail (4dp corners, no play disc), the artists and album as the second line ("Artist & Artist · Album"), the length in the duration cell (left empty when YouTube doesn't give one). Its artists are artist rows, the circle showing YouTube's picture (the initial without one) over a graphite "YouTube Music" line. Its albums are album rows, with YouTube's cover and the artists as the second line. As the top result, each says what it is first ("Artist · YouTube Music", "Album · Artist", "Song · Artist"). In place of results, YT Music can show one quiet line in Footnote graphite (nothing found, all already in the library, offline, no answer); never an error card. When the library has nothing for the query, the same quiet line says so above the section. A YT Music row plays like a Library song's (tap streams the section from it, the playing one in ember). Playing, a streamed song looks like any track (mini player, Now Playing with its cover's tint) with the same star (favoriting downloads it) and a plain-text album; its artist is a link while YT Music is on, opening the artist integrated (the artist choice for several). When it can't stream, playback pauses and the line under the title (the artist in the mini player, the album in Now Playing) says why in graphite ("You're offline. YT Music songs need the network."); never a dialog.

A YT Music song's long-press menu is the track menu's card (quiet entries under the highlighted row; cover, title and credit first when nothing is highlighted): Play Next, Add to Queue and Go to Artist (while YT Music is on), then Download, or Cancel Download while it's waiting or downloading, Retry Download and Cancel Download after a failure, nothing while it's being saved. While a download is on its way the row's second line says where it is instead of the credit ("Waiting to download", "Downloading · 42%", "Saving to the Library", "Download failed: offline"), and a 2dp teal rule under the two lines fills up as the audio arrives (on a separator-coloured track, only once the size is known). Once saved, the song is in the Library and leaves the section. The system notification shows the same: "Downloading" with the title and a progress bar, then "Saving to the Library".

### Album tile and Kind cards

`src/catalog/cards/` owns Album, Artist, Song and Playlist cards in tile and row forms.
The Albums grid and Library/YT Music artist shelves use the same Album card: 6dp cover,
Body 500 title over the secondary artist line, no furniture line.

| Kind     | Tile                                                                                                       | Row                                                                           |
| -------- | ---------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| Album    | Cover at tile width, 6dp corners; title and artist                                                         | 40dp cover, 4dp corners; title over the artist                                |
| Artist   | Circle at tile width; centred name                                                                         | 40dp circle; name alone or over "YouTube Music"                               |
| Song     | 104dp reference cover with 6dp corners; 28dp play disc inset 8dp, scaling with tile size; title and artist | 40dp cover, 4dp corners, no play disc; title over the credit, duration at end |
| Playlist | Mosaic, 6dp corners; name and song count                                                                   | 40dp mosaic, 3dp corners; name over the song count                            |

Playlist sleeves are two 3dp bars with 2dp gaps, at 88% and 76% of the cover width,
each a quieter tone. Home and Search use them; the Playlists page omits them in List,
Grid and Large Cards. Artless covers use `fill`, with the existing placeholder where
that component has one. Removing a row's play disc does not add a new placeholder.
Playback, selection checks, long press and slide to choose are shared behavior.

### DJ Grid

DJ's grid (`src/dj/DjScreen.tsx`, `src/dj/DjSelection.tsx`) uses the standard pushed-screen header, with Back and a Title 1 300 title. First the **Your selection** row: a catalog line "Your selection · 3", then a cell and a half, then the selected tiles in selection order as 52dp marks two cells apart (artists as circles, albums as their covers and genres as `fill` squares naming the family in Caption 500, both with the tiles' 6dp corners). Each mark carries a 20dp remove badge on its top-right corner, standing half a cell out of it: a separator-coloured disc with a 12dp X in ink at a 2.5 stroke, ringed 2dp in the ground's colour. A 52dp dashed circle (1.5dp, pewter) ends the row, with "Tap artists to start" in Footnote graphite beside it while nothing is selected. The row runs edge to edge and scrolls sideways; three cells separate it from the tiles. A selected tile wears a 2.5dp ring in the primary colour at its picture's edge, the picture inset 6dp inside it, and a filled check in the primary colour (24dp, on a disc of the ground) at the bottom-right corner, half a cell outside a square's corner. An artist tile whose artist isn't in the Library adds "New to you" in Footnote graphite under its name; album and genre tiles never do. Tiles the seed has no room for use the disabled tone.

A glass action bar floats at the bottom, like the selection bar, clear of the system
inset and grid content. It holds Search, the Adjust summary and its adjustments glyph,
and Play · N as the primary action without a filled pill. Play is disabled with no
selection and shows its loading state while the first batch is read. Adjust remains one
accessible target for its summary and icon. After Play starts the queue, open Now Playing.

### DJ Adjust Sheet

Adjust (`src/dj/DjAdjust.tsx`) is a glass sheet over DJ's grid, never a screen of its own. The grid and bottom bar dim behind a scrim (the theme's scrim colour at 55%), drawn inside the view the glass shows through so the glass blurs the dimmed grid. The sheet stands a cell clear of the screen's sides and of the system navigation bar, with 32dp corners: a grab handle at its top (a 36 × 4dp pewter bar, a cell and a half from the edge, in a full-width drag area), the "Adjust" title in Title 2 400 ink three cells in, then Artist variety and Music discovery, each its name in Footnote 500 graphite, a cell, its three options side by side in equal thirds on a hairline (Subheadline graphite, the chosen one Subheadline 500 in the primary colour with a 2dp underline in it, each 48dp tall), and the chosen option's note in Footnote graphite a cell under them; two and a half cells separate the groups. The Filters and Mood pills follow under names set as the groups' are, and the Play pill (as the bar's, with its failure line and Try Again over it) ends the sheet, two cells in and three under the last pill. The sheet grows to about 85% of the screen and a cell short of the status bar (Core's `djAdjustSheetHeight`); past that its content scrolls between the handle and Play, which stay. It rises 24dp as it fades in over 140 ms, ease-out exponential, and fades out as fast; under Remove animations it appears and leaves at once. Back, a tap on the scrim, or a drag down on the handle past a third of its height or a flick (Core's `djAdjustSheetSwipeCloses`) closes it, the sheet carrying on down as it fades; a shorter drag eases back. While the first batch is read the options and actions use the disabled tone, and none can be tapped. TalkBack reads each option group as a radio group with its name, each option as a radio with its selected state, and stays in the sheet while it's up.

### Show Card

Home's Upcoming Shows uses a single stack between the page margins. Up to two inset edges peek above the first ticket. The landscape ticket has a 16dp radius, a hairline and no shadow. Neutral graphite (#1c1c1e) or off-white (#fafafa) keeps the artist photo prominent. The inset portrait fills about two thirds of the width. The artist leads in Body 600, with the weekday and date alongside or below. A line of round perforations separates the fixed right stub. The city leads, followed by venue and optional time. A ticket not seen yet carries a tilted New stamp above the bars, in plain black and white that never takes the primary. Decorative bars and spaced date digits close the stub. Swiping cycles the stack without tilting or tearing. Tap opens the official page and long press opens the menu.

### Text Field

Set like a row, flat on the ground or the card: no box, no fill, no radius. The input is Body ink (Title 3 for a playlist's name) with the placeholder in graphite and a teal cursor, a row tall (56dp), over a hairline. The Search tab's field (`src/search/SearchField.tsx`) leads with the search glyph (24dp, graphite) in a 32dp cell, and keeps a 48dp cell at the end for the clear X (24dp, graphite, "Clear search"), reserved while the field is empty so the query never reflows; the X's target reaches 12dp into the margin, so both glyphs sit on the margins. Its hairline turns teal while it has the keyboard, and its placeholder is "Search music". It sits at the top of Search, under the large title, with the filter pills under it (#1992). The keyboard's search key runs the tap of the first result row shown (`src/search/resultTap.ts`, Core's `searchKeyRow`, #1953). The canvas shows it empty, filled and focused at `http://localhost:8099/search?state=search-field`, `?state=search-field-filled` and `?state=search-field-focused` (see `docs/canvas.md`).

### Catalog Line

Small tracked caps (Catalog) in graphite by default, with teal and ember tones available. One line, truncating. Used as section heads (not the title heads of Home, Stats and artist pages) and cover captions; a count or caption under a name ("7 ALBUMS · 78 SONGS") stays a caption, not a heading. A section head is a heading to TalkBack (`header`), so heading navigation jumps section to section (#1943).

### Navigation

- **Tab screens** open on a light large title at top-left, with at most one trailing icon button on the title line: the ⋯ of a title with a long-press card, or Home's Settings gear, whose title opens its card from the long press alone (#1932).
- **Pushed screens** show a Back icon button aligned so its glyph sits on the 24dp margin, then the title in Title 1. System and predictive Back both work.
- **In-screen switches** (Stats' periods, Library | Online) are the one segmented control (Foundation contracts › Headers and controls): the selected segment a teal pill with on-accent ink on a fill-tone track; each segment is at least 48dp tall to touch.
- **Tab bar** floats a cell above the system inset with 24dp side margins: Home and the tabs the owner put after it (Library, Library sections with their section's icon) share one 64dp glass pill (24dp line icon over a one-line Caption 600 label, teal when current, graphite otherwise; at large text the labels share the size the longest has room for, Core's `tabNameScale`), and Search, when it's on, sits beside it, a cell apart, in its own 64dp round glass pill with the icon only. Up to five tabs. Tabs press with `selection` haptics; a long press on any of them opens the bar's editor, the same card as Home's editor with Home pinned on top and Search pinned at the bottom.
- **Section tabs:** what one opens (an artist, an album…) is pushed inside the tab, under the tab bar, and stays open while another tab is showing; the same screens opened from the Library are pushed over the tabs.
- **Mini player** floats a cell above the tab bar (or above the system inset on pushed Library screens) in a 56dp glass pill (as tall as a row at larger font sizes) with the same side margins: a 40dp thumbnail whose corners are concentric with the pill (Core's `concentricRadius` works the radius out from the pill's height, radius and the thumbnail's 12dp inset; the no-artwork placeholder has the same corners), title (Body 500) over artist (Body 400 graphite), then play/pause and next as icon buttons. Tap it, or swipe it up, to open Now Playing. Swipe left for the next track, right for the previous one: the content follows the finger and fades, and a skip leaves the way it was pushed with a light `impact` haptic; a short slow drag springs back. Screen readers get "Next track" / "Previous track" actions instead of the swipe.

### Now Playing

- **Presentation:** a full-screen sheet over the tabs (`src/nowPlaying/NowPlayingSheet.tsx`, mounted once over the app and kept out of sight below the screen while closed, so a tap only starts its spring and the first frame already has the track's colours and artwork; motion in `src/nowPlaying/sheet.ts`, lifecycle in Core's `stepNowPlayingSheet`). It follows the finger up out of the mini player and down to dismiss, and springs (no wobble) to wherever it settles: a quarter of the screen or a flick commits, a flick back cancels (Core's `settleSheet`). The chevron and system Back slide it away too. Lists inside it (Up Next) keep their own scrolling; everything else drags the sheet.
- **Ground:** an artwork gradient distinct from the optional page-top gradient. The artwork's main colour at the top, lightly toned and still vivid behind the cover, through its second colour around the title, eased into the theme's own ground three quarters down, where the progress bar and controls sit (Core's `groundGradient` with `NOW_PLAYING_FADE`). From the title down it is toned toward the ground until ink, graphite and teal all keep 4.5:1; under Lyrics and the Queue, all the way down. Artwork without a palette leaves the plain ground. On a track change it crossfades over 700 ms. Everything set on it uses the app palette, never the artwork's.
- **Player view:** the artwork as the largest square the space allows (still a photograph: square proportions, proportional rounded corners, unframed), the same size playing or paused, and only a picture (#1769) unless Cover gestures is on (#2347). Then it steps back to 92% on a soft spring while paused; a tap plays or pauses (no haptic: the step back is the feedback), a double-tap favorites the song and pops a filled Secondary star, 28% of the cover's side, at its centre (a quick spring in, then a 220 ms fade after 700 ms; under reduce motion it just shows and goes) with a light `impact`, and a hold opens the song's menu (`src/nowPlaying/CoverPress.tsx`). Under it the title (Title 3 500, ink) with the favorite star in its own 48dp cell aligned to the title line, then the artist and the album (Body graphite), each opening its screen (a song credited to several artists opens the Artist Choice).
- **Scrubber:** a 2dp line, straight and pewter after the dot at rest, and a teal wave up to it that calms just before it (Core's `progressBar`; behaviour in story 38c, `docs/spec/now-playing.md`). A 12dp teal dot stays whole at both ends (none when the duration is unknown). Touching thickens both sides to 4dp and grows the dot to 16dp; the track seeks only on release, with one light `impact`. What travels on the line is always the line itself, in its own colour, never something drawn over it. Elapsed and remaining (`-m:ss`) stay in tabular Footnote graphite below.
- **Transport:** previous, play/pause and next as filled glyphs in ink (32 / 48 / 32dp), each in a target a cell and a half larger on every side, with `impact` haptics. Previous restarts the track after its first three seconds.
- **Header:** the close chevron, what the song plays from and the song menu (or Done in edit mode), over the artwork's vivid colours. The origin (`src/nowPlaying/PlayingFrom.tsx`) is centred between the buttons, on the player view alone, and moves nothing: "Playing from" in Footnote 400 over the name in Subheadline 500, the two one press target with a light press; "Added by you" is the Footnote line alone. A long name ends in an ellipsis. Nothing there uses graphite: every line takes the buttons' ink (Core's `topButtonInk`), and size and weight make the hierarchy.
- **Title and scrubber:** keep the title/artist/album block close to the scrubber, including at 1.3 font scale on short screens. Avoid a flexible blank gap between them. The star aligns with the title, not the three-line block.
- **Configurable slots:** seven places, five below transport and two beside Previous/Next. Default footer: Lyrics, Add to Playlist, Download, Dislike, Queue; Repeat left of Previous, Shuffle right of Next. Choices are None, Lyrics, Queue, Add to Playlist, Download, Shuffle, Repeat, Share, Dislike, Magic Queue, Go to Artist and Go to Album. An action occurs once; choosing one held elsewhere swaps slots. Related's title chevron and the header's song menu have fixed places, outside the slots. Download keeps its existing double confirmation.
- **Edit mode:** holding any filled slot enters editing. All seven show outlines and empty ones show a plus. The player content and transport dim and stop taking touches; Done replaces the header actions. Tap a slot for the anchored Change button card, or hold and drag a filled slot to move/swap it. Picks and moves save immediately and sync. Done or Back leaves edit mode first; a downward dismissal also ends it. Settings › Layout › Now Playing opens this same editor without starting playback.
- **Playing-song menu:** the header's vertical dots, holding play/pause and holding the mini player open the same anchored card. Share stays. Favorite is absent while playing because the star is visible. Song Details opens one card for Library and streamed songs alike, drawn once: a row per fact (Genre, Family, Plays, Last played, Released) with its name in Body secondary on the left and its values stacked on the right in Body ink, "(probable)" secondary after one; a value that opens something has a chevron and a 48dp target of its own, any other is plain text. Under them come the file (Footnote heading and folder, Subheadline facts), a Stats menu row once the song was played and, last, a Fix Song menu row when it applies. Overlay hairlines part them. Configured Magic Queue and artist/album slots keep their behavior.
- **Hold transport:** holding Next/Previous seeks 5 seconds immediately after the configured long-press delay, then every 500 ms; backward stops at zero. Holding play/pause opens the song menu without toggling playback. Transport slots and the mini player's Next do not seek on hold. See stories 38d and 46b for cancellation and accessibility.
- **Choice cards:** Shuffle and Change button use `MenuRow`: leading action icon, Body label, optional Footnote secondary line, trailing accent check, overlay dividers and the same minimum row height as a song menu. A chosen option has a check, not a separate filled panel.
- **Queue view:** swipe left from the player (outside the scrubber) to bring in the separate Queue screen, following the finger. It has Back, the playing-song header, sticky Shuffle/Repeat controls, then History and Up Next. While songs lined up by hand come next, "Added by you" heads them in the same sticky bar as Up Next's (heading, count, Clear), and Up Next's own bar follows over the rest and takes its place as it scrolls up. A row dragged across that second bar moves it aside as it does a row. A Queue slot opens it too. Shuffle's long press opens its choice card; a slot's long press always edits slots. Up Next rows have remove and drag targets; accessible Move up/down and Remove actions match dragging. Queue rows do not swipe for song actions.
- **Lyrics view:** the Lyrics icon (bottom left, teal while open) swaps the player view for the same small track row, then the lyrics in Title 2 500. Synced lyrics (embedded LRC or a sidecar `.lrc`; Core's `pickLyrics` prefers synced, then the sidecar) tint the sung line ink and the rest graphite, easing over 240 ms, and keep the sung line a third of the way down as the song plays. A pause between lines shows as three 4dp squares. Scrolling by hand stops the follow until three seconds after the finger lifts; tapping a line seeks there with a `selection` haptic. Unsynced lyrics are plain ink text to scroll; a song without lyrics shows the empty state. Lyrics are read from the file each time the view opens, so a newly added `.lrc` shows up without a rescan, and again as soon as Fix Song writes new ones. Translate (Tabler's language glyph, graphite off, teal on, before Share in the header) puts each line's translation into the phone's language under it in Body: secondary, lit to ink at 72% with its sung line, part of the line's tap target. A still skeleton line stands in for each while it loads; "These lyrics are already in <language>." or "Couldn't translate the lyrics." with Try Again is one Footnote graphite line above the lyrics.

### Launch Screen

The splash Android draws while Wave starts: the chosen ground (see Colors) with the logo centred, its still shape as wide as the shipped splash's (80dp from the centre to its furthest edge, inside Android's 192dp icon circle). The logo moves from the first frame: both waves flow left together, one wavelength every 1.5 s, between round caps that stay where the still logo's are, so the logo keeps its outline and only the water moves (Core's `launchLogoWaves`; `plugins/launchLogoDrawable.ts` writes it as an animated vector, which Android plays on its RenderThread). Each sweep starts and ends on the still logo, so wherever the motion stops, the logo is whole.

The waves keep moving until Wave's first screen is ready, then the splash fades out over 400 ms and the first screen is underneath, already drawn. The fade starts as soon as Wave is ready, wherever the sweep is (Core's `launchLogoExit`, run natively by `launch/LaunchSplashExit.kt`). With the system's Remove animations on, the logo stands still and the splash goes as it always did. The waves follow Android's animator duration scale. Android 12 stops the motion after ten seconds and leaves the still logo.

With a song in the queue the logo becomes the mini player instead (620 ms, `launch/OpeningWaveMotion.kt`): the two lines go down, join, straighten, thicken and take the pill's surface colour, and the bar fades off the pill it covers. The ground leaves in the first 40%. The spec's state changes say when the fade stays.

### Settings rows and sliders

One settings row base supplies switch, slider, choice, page and swipe-direction rows, on
Settings pages and in the editors and cards that set something. Its label is Body 400 ink;
the row is at least 48dp tall, with a cell of padding above and below the text so large text
grows it instead of clipping; a second line, when there is one, is Footnote graphite under the
label; a value beside the label is Body secondary; helper copy is Footnote below the closing
hairline. Settings' own rows (the Settings tab) lead with their page's plain 20dp line glyph
(1.75 stroke) in graphite, centred in a 32dp column, 16dp before the label and its line, which
keep one left edge (`src/settings/SettingsGlyph.tsx`).

Kinds of row are told apart without a chevron:

- **Opens something** (a page, an editor, another screen): its second line says what's there
  or its current value ("Sections and order", "2 accounts"). That line is how Android's own
  preferences mark a row that leads on, and it says what a chevron would only hint at.
- **A choice** in a radio list: a fixed 20dp check cell on the right in the accent, reserved on
  every row (The Fixed Cell Rule).
- **A toggle**: the switch on the right; the label says what it does when on.

A section that mixes kinds splits into sections by kind. A switch responds from its entire row as one accessible switch;
its off track and thumb remain visible on both grounds. Use a slider for adjustable
settings, with a tabular value beside the label, an accent track and thumb, and named
steps for TalkBack. Discover uses the compact Body-label form.

### YT Music account (Settings)

As its own section, 40dp below Use YT Music and its helper text (`src/settings/YtMusicSettingsSection.tsx`; what shows is Core's `ytAccountView`):

- **Signed out:** a Sign In text button in a 56dp row, and Footnote graphite under the closing hairline saying signing in is optional and what it changes. While Google's page is open the button reads "Signing In…" in graphite, disabled. A sign-in that didn't work only changes that footnote (no connection, or YouTube didn't confirm it); never an error card.
- **Signed in:** the account as a 56dp row: its picture as a 40dp circle (a person, like an artist; their initial on a `fill` circle without one), the name in Body 500 ink over the email in Body graphite. Under the closing hairline, Sign Out as a text button in teal (it forgets a session, it doesn't delete anything) and a footnote saying what uses the account.
- **Expired:** like signed out, with Sign In Again and a footnote saying the session ended.
- **YT Music off:** no Sign In (it would talk to Google); a signed-in account still shows, so it can be signed out of.

Sign In opens Google's own page full screen over Wave (a plain web view in the system's light or dark theme, clear of the system bars and the keyboard); Back steps back through Google's pages and then out. It closes by itself once the account is signed in.

### Home and Discover

Home is a set of browsable sections in the owner's saved order. Edit Home controls that
order and which sections are shown; preserve existing arrangements as the sections evolve.
The title opens Adjust recommendations on tap and Edit Home on long press, with Settings
as its trailing action. The section background follows the theme surface.

Mixes and playlists has Made for you and Your playlists pages, with two columns and three
rows of shortcuts per page. Swiping crosses between the two lists, and each tab returns to
the last page visited. Artist mixes use square playlist artwork and a play badge; tapping
plays the mix and long pressing opens its menu. Personal playlist covers open their page.
Most played switches in place between Songs, Albums, Artists and Favorites. Each filter
shows up to five entries; switching filters keeps the section height stable. Album rows
show counted plays, and See all opens the active ranking or full Favorites collection.

Orbits shows one person's 3-by-3 song grid at a time, with a portrait strip and an All
picker. Choosing a person changes the grid without playing. Swiping the grid moves to the
neighboring person; the selected portrait stays in view. A song starts a Magic Queue guided
by that person's taste, and long press opens its menu. The current listening song appears
under the person's name in the highlight colour with a native wave; the selected portrait
keeps its ring. All uses the same live indicator and independently checks the person whose
grid is open. The grid drops to two columns, then one, at large system text sizes. It is
omitted when fewer than nine songs can show for the owner, while other people's grids may
remain available.

Home keeps loading skeletons still, without pulse or shimmer. Pull to refresh updates the
visible refreshable rows; refresh controls remain on their own rows. The playing queue
doesn't change as recommendations refresh. See `docs/spec/home.md` for section behavior,
empty states, refresh rules and the Home editor.

### YT Music list pages

A Discover mix opens a pushed screen (`src/ytmusic/YtSongList.tsx`). Download sits in Back's row. The shortcut's 112dp square cover and the Title 1 heading are centred, with 12dp between them. A horizontally scrolling strip fits three equal columns between the margins, 12dp apart. Each shows a round portrait or initial above a centred Footnote name. The shortcut's artists come first, then the remaining leads and guests, each once. Beside the song count and duration, Names only replaces the strip with up to three names in Footnote graphite and “and others” when there are more. Show artists restores the strip. Download progress appears above Play and Shuffle. The song rows follow, each with its cover. A YT Music album opens on the Album page; a YT Music playlist opens on the Playlist page every playlist has (`src/catalog/PlaylistPage.tsx`, its head `PlaylistHead.tsx`): the cover as wide as the margins allow (its artwork, a Library playlist's mosaic), the title in Title 1, who made it in Body 500 graphite, "62 songs · 260 min" with ⋯ at its end (Download Playlist among its entries), its status line, Play and Shuffle, then its songs with their covers. A song the Library has is drawn as its Library row (its star, its menu) and plays the file; the others are YT Music rows with the YT Music song's menu (Play Next, Add to Queue and Download) and stream. The cover and title the tapped tile had show at once; offline or without an answer, the empty state takes the songs' place.

A YT Music album tile (Search's albums, an artist page's YouTube Music releases) long-presses to the album menu every album has (Core's `albumMenu`; `src/ytmusic/YtAlbumActions.tsx` wires it), the same card a Library album's opens, with the cover, title and artists first when the tile isn't highlighted and the same entries in the same order. Only its download entries are a streamed album's: Download Album, Cancel Album Download while its songs are waiting or downloading (then Pause or Resume Downloads), Retry Failed once the batch has ended with failures, and no download entry once the Library has every song (Core's `ytAlbumDownload`). The card opens once the album's page is read (at once the second time), so its entries never shift under the finger; offline or without an answer, a message card says so instead.

### YT Music on artist and album pages

Artist and album pages open from local data immediately. A YT Music section at the end
replaces their Library | Online toggle and the merge into local shelves/tracklists.
Search retains its Library | Online toggle. Search online policy decides automatic work:
Always permits any usable connection; Always on Wi-Fi permits automatic work off mobile
data; Only on demand waits. Otherwise show a quiet See on YT Music entry. Explicit entry
and retry are consent to ask; every request still checks connectivity, page settlement
and sight. With YT Music off hide the section and send nothing.

The artist's local Albums, Singles & EPs, Appears on and Songs stay first, followed by
its existing related/about content and the final YT Music section. Online releases use
the same Album card as local shelves; songs the Library has are not duplicated as streams.
An album's section follows its local tracks and uses Library files for matched songs.
Keep cached answers, matching, download progress, still skeletons and quiet offline,
no-match or retry lines; a failure never blocks the local page.

Follow is a text button under the artist's name on both Library and YT Music artist pages.
The playback line holds playback actions. Album, artist, playlist and genre page heads
use the same count convention: downloaded songs out of total when some lack a file,
otherwise the total. A playlist head shows one status line, the highest-priority state,
rather than stacking independent download, import and collaboration messages.

### YT Music artist page

An artist the Library doesn't have opens a pushed screen laid out like the integrated artist page, with nothing from the Library but what it already has (`src/app/library/yt-artist/[id].tsx`, opened with `openYtArtist(browseId, name)`, or `openYtArtistNamed(name)` from a streamed song; what shows is Core's `ytArtistPageView`).

- **Head:** the artist's YouTube Music image as the artist page's large circle (three fifths of the content width; their initial on a tinted field without one), their name in Title 1 300 centred, Follow as a labelled teal action centred beneath it (the page has no count line to end), then Play and Shuffle once there are songs. The name the opener knew shows on the first frame.
- **Body:** "Albums" then "Singles & EPs", each one row of 152dp album tiles scrolling sideways edge to edge as the artist page's shelves (`CoverRow`, Home's rows), newest first. A release the Library has is its Library album tile (tap opens it, long-press its album menu); the others open the YT Music album page and long-press to the same album menu. Then "Songs": the artist's top songs in YouTube Music's order, the Library's as its rows with the downloaded icon (they play its files), the rest as YT Music rows with the YT Music song menu. Play, Shuffle and taps play the page's songs.
- **While it reads the page:** skeletons, never a line: a still circle and name bar for the head (hidden from TalkBack), tile skeletons for the shelves and track-row skeletons for the songs, grouped as one busy element, swapped for the answer in place.
- **Quiet lines,** one Footnote graphite line at the end of the page: the offline and no-answer lines with a **Try Again** text button under them, "Not found online." when the page was opened by name and nobody matched, and "YT Music is off. Turn it on in Settings to see this artist." with YT Music off. Never an error card.

An album's page downloads it whole: a teal icon at the end of the title's line beside the small cover, level with the title as Now Playing's star is, or of the furniture line when the title is centred or wouldn't fit in two lines beside it (#3301), the album's first download entry (Core's `ytAlbumDownloadButton`): download while the Library lacks songs, cross (Cancel) while they're on their way, refresh (Retry Failed) once the batch has ended with failures, nothing once the Library has every song, named in full for TalkBack.

Play and Shuffle have their line to themselves, labelled, and nothing else joins it (#2032). On pushed Songs, Favorites, genre and Library playlist pages, Sort sits at the end of Back's row (#2072). A list's other actions (Follow, the download, Sort, a playlist's ⋯) are 48dp teal icons at the end of the line above, the count or furniture line (an album's download joins its title's line beside the small cover), the last glyph on the right margin; the targets reach past that line rather than make it taller (`LineWithActions`). Shuffle says the chosen shuffle's name ("Even Shuffle") when it fits beside Play, and plain "Shuffle" when it doesn't (large text), heard in full either way; both are measured ahead, unseen, and where the plain pair doesn't fit either, both labels grow less than the font, so neither label is ever cut (`src/catalog/PlayShuffle.tsx`, Core's `shuffleLabelForm` and `playShuffleScale`). While songs are on their way a Footnote teal line under the furniture says how far the album is ("Downloading · 3 of 10", tabular figures), and each song row keeps its own download line and rule. The system notification adds "N songs left" while more than one song is to come.

### Alphabet Spine (signature)

Wave's signature move: a thin column of tracked letters (Spine, graphite) on the right, 24dp from the edge (`src/catalog/AlphabetSpine.tsx`, wired to a list by `src/library/useSpine.ts`).

- **Fixed places.** Every letter has its place, A to Z then `#` (where Core files names that start with a digit, a symbol or a non-Latin letter), so "M" sits at the same height in Artists, Albums and Songs and stays there after a scan. A list sorted Z to A gets the spine the same way up: `#`, then Z to A. A letter the list has is drawn; a missing one is a 2dp graphite dot that jumps to the next letter the list has (Core's `spineLayout`). Long lists only (24 rows and at least two letters, Core's `spineEntries`).
- **Fit.** Each place is 16dp tall when there is room. The spine is centred in the list's height above the floating chrome, and when 27 places don't fit they shrink and only every other (or every third…) present letter is drawn, the rest dots. Spine letters follow the system font size up to 1.3×, then thin out instead of overflowing.
- **Scrub.** The touch target is 48dp wide and the rows stay clear of it (see Layout). A touch on the spine jumps the list to the letter under the finger (Core's `spineSlotAt`) and moves on with it: a selection haptic per letter, and the list jumps once the finger rests 80 ms, at most every 250 ms while it moves, and at its lift (`src/catalog/spineScrub.ts`). The rows on screen stay until the ones at the new place are drawn, so the list is never empty. Rows only passed by load no covers: they show the placeholder, or a cover still in memory at once, and the rest fade in over the placeholder once the list rests (no animated scroll: scrolling through thousands of rows on the way would trail the finger). The gesture runs on the UI thread; the JS thread only hears where the finger is and acts when the letter changes.
- **The bubble.** Beside the finger, 16dp left of the touch target, an 80dp square with the overlay corner, wider for a date, holds the letter (Index, ink) on the fill tone, opaque and with no shadow (`src/catalog/SpineBubble.tsx`). It follows the finger on the UI thread, centred on it and kept within the spine's height: two views move and nothing renders, because a list drawing its rows holds back every other view Reanimated moves. It fades in over 140 ms and out in half that, and is mounted only meanwhile. It replaced the curve of #3343, which stuttered under a long list (#3358).
- **Accessibility.** A single adjustable control ("Alphabet index", hint "Swipe up or down to jump to a letter"). Increment and decrement step to the letter after or before the one at the top of the list on screen (Core's `spineStep`), and the new letter becomes the control's value and is announced. The bubble is hidden from screen readers.

### Empty State

A 40dp line icon in pewter, a Title 3 title in ink, a Subheadline message in graphite, centred with generous top space. On the Library, empty cover slots in the field tone stand in for Recently Added until the first scan.

## Do's and Don'ts

### Do:

- **Do** size every margin, gap, row and tile from the 8dp cell (24dp margins, 16dp gutters, 56dp rows at font scale 1).
- **Do** take every neutral from the tone ramp and name it by its semantic token (`background`, `foreground`, `secondary`, `tertiary`, `separator`, `fill`).
- **Do** keep teal for active state and ember for favorite / now playing.
- **Do** rank list text by weight and tint at one size, and use tabular figures for counts, durations and furniture lines.
- **Do** reserve every row's leading, favorite and duration cells even when empty; mark the playing track on its title, not in a cell.
- **Do** build every tappable element on Press, so taps share the same 140 ms timing and respect reduce motion.
- **Do** keep draggable controls at least 24dp in from the screen edge, clear of the Back gesture zone.
- **Do** give every target at least 48dp, even when the drawn element is smaller.

### Don't:

- **Don't** replace the chosen theme ground with plain white. True black is the default dark ground.
- **Don't** frame or shadow artwork, wrap it in a box, or invent a corner radius. Use its cover role; artists remain circles.
- **Don't** use bold large titles outside Recap; screen titles are weight 300.
- **Don't** add navigation chevrons to Library entry rows or Settings rows. Library entry rows keep their approved thin category icons (#2609); their tap opens the category. A chevron is reserved for inline expansion, such as a multi-genre family in Library › Genres (#2854), and never signals navigation to another screen. Settings rows that open a page describe it on their second line.
- **Don't** set settings, menu or card rows in Title 3; Title 3 rows are the Library's entries.
- **Don't** enlarge a section head to fix a hierarchy; quiet the rows under it.
- **Don't** set text in `tertiary`.
- **Don't** add decorative shadows or blur to content. Use glass for floating surfaces and gradients only for Now Playing and the optional page-top tint.
- **Don't** introduce decorative state colours. Destructive actions use red; Recap alone uses its fixed `recap-*` fields.
