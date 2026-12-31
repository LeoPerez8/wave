import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

// An animated style that sets a layout property lays the screen out again on every frame (#3358).
// Move by `transform` and `opacity`; a style that can't is reviewed and listed here with its reason.

const LAYOUT =
  /(?<=[{,]\s*)((?:min|max)?(?:width|height)|left|right|top|bottom|inset|flex(?:Grow|Shrink|Basis)?|(?:margin|padding)(?:Top|Bottom|Left|Right|Horizontal|Vertical)?|(?:row|column)?gap|fontSize|lineHeight|letterSpacing|borderWidth)(?=\s*[:,}])/gi;

/** Each file with the layout properties its animated styles name, and why they stay. */
const REVIEWED: Readonly<Record<string, readonly [properties: string, why: string]>> = {
  "catalog/EntryLine.tsx": ["height", "what's below makes room for the line"],
  "catalog/SwipeableRow.tsx": ["width", "cuts what a swipe uncovers; absolute, nothing beside it"],
  "components/PageDots.tsx": ["width", "a 6 dp dot, absolute, twice per change of page"],
  "library/SortHighlight.tsx": ["height width", "a frame that cuts the words as it passes them"],
  "madeForYou/SmartSongRuleCards.tsx": ["flexGrow marginLeft", "the field beside it makes room"],
  "motion/MotionPresence.tsx": ["height width", "its neighbours close up as it goes"],
  "motion/MotionSlot.tsx": ["height", "what's below follows the slot's size"],
  "motion/swapFlight.tsx": ["width", "what's beside a swapped text follows its width"],
  "nowPlaying/LyricsPinch.tsx": [
    "fontSize height lineHeight minHeight paddingTop paddingVertical",
    "the lyrics' size, set once as a pinch ends and never per frame",
  ],
  "nowPlaying/playerMorph.tsx": ["height top width", "set as the pill is measured, not per frame"],
  "overlay/MenuChoices.tsx": ["height", "the card grows as its choices open"],
  "overlay/OverlayHost.tsx": [
    "bottom height left right top width",
    "the ring jumps to what was pressed and stays there",
  ],
  "search/ArtistCompletion.tsx": ["width", "cuts one word; absolute, nothing beside it"],
  "selection/SelectionChrome.tsx": ["bottom height", "native glass, blurred if it's scaled"],
  "settings/GenreLine.tsx": ["width", "the line makes room for the genre being written"],
  "stats/HourCard.tsx": ["height width", "the page below makes room for the card"],
  "stats/dayFlight.tsx": ["width", "read by `dayAt`: one empty square, absolute"],
  "stats/recapFlight.tsx": ["left top", "centres the art in a card that changes shape"],
  "stats/recapViewerMotion.tsx": ["width", "only read, for the cover's growth"],
};

const src = new URL("../", import.meta.url);

/** Where the bracket opened at [open] closes. */
const closes = (text: string, open: number): number => {
  let depth = 0;
  for (let at = open; at < text.length; at++) {
    if ("([{".includes(text[at]!)) depth++;
    else if (")]}".includes(text[at]!) && --depth === 0) return at;
  }
  return text.length;
};

/** The code of each animated style of [text], without what it only moves, reads or says. */
const stylesOf = (text: string): string[] => {
  const code = text.replace(/\/\*[\s\S]*?\*\/|(?<!:)\/\/.*/g, "");
  return Array.from(code.matchAll(/useAnimatedStyle(?:<[^(]*>)?\(/g), ({ 0: call, index }) => {
    const open = index + call.length - 1;
    let body = code.slice(open + 1, closes(code, open));
    for (let at = body.indexOf("transform: ["); at >= 0; at = body.indexOf("transform: ["))
      body = body.slice(0, at) + body.slice(closes(body, body.indexOf("[", at)) + 1);
    return body.replace(/const \{[^}]*\}/g, "");
  });
};

test("layout properties are animated only where reviewed", () => {
  const unreviewed: string[] = [];
  for (const path of readdirSync(fileURLToPath(src), { recursive: true, encoding: "utf8" })) {
    if (!/(?<!\.test)\.tsx?$/.test(path)) continue;
    const file = path.replaceAll("\\", "/");
    const reviewed = REVIEWED[file]?.[0].split(" ") ?? [];
    for (const style of stylesOf(readFileSync(new URL(file, src), "utf8")))
      for (const property of style.match(LAYOUT) ?? [])
        if (!reviewed.includes(property)) unreviewed.push(`${file}: ${property}`);
  }
  assert.deepEqual(unreviewed, []);
});

test("the guard sees a style's layout, and not what it only moves or reads", () => {
  const seen = (text: string) => stylesOf(text).flatMap((style) => style.match(LAYOUT) ?? []);
  assert.deepEqual(seen("useAnimatedStyle(() => ({ width: at.get(), opacity: 1 }))"), ["width"]);
  assert.deepEqual(
    seen("useAnimatedStyle(() => { const { top } = box.get(); return a ? {} : { height }; })"),
    ["height"],
  );
  assert.deepEqual(
    seen(
      "useAnimatedStyle(() => ({ transform: [{ translateX: { left: 1 }.left }] })); ({ top: 1 })",
    ),
    [],
  );
});
