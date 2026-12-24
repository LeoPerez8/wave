import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  cardContentHeight,
  cardKeepsKeyboard,
  cardListOverflows,
  entryDivider,
  placeOverlayCard,
  menuSheetPull,
  settleMenuSheet,
  sheetSwipeCloses,
} from "./index.ts";

// A phone in portrait, in dp: status bar on top, gesture bar below.
const phone = {
  window: { width: 412, height: 915 },
  insets: { top: 32, bottom: 24, left: 0, right: 0 },
  margin: 24,
  maxWidth: 480,
};

test("search is offered from measured overflow, including a smaller landscape viewport", () => {
  assert.equal(cardListOverflows(280, 280), false);
  assert.equal(cardListOverflows(280, 281), false);
  assert.equal(cardListOverflows(280, 200), true);
  assert.equal(cardListOverflows(560, 280), true);
  assert.equal(cardListOverflows(280, 0), false);
});

test("sub-dp rounding does not offer search on a list that fits", () => {
  assert.equal(cardListOverflows(280.4, 280), false);
  assert.equal(cardListOverflows(281, 280), false);
  assert.equal(cardListOverflows(281.1, 280), true);
});

describe("placeOverlayCard", () => {
  test("a keyboard taller than the available window leaves a zero-height card", () => {
    assert.equal(
      placeOverlayCard({
        ...phone,
        window: { width: 800, height: 260 },
        cardHeight: 600,
        searching: true,
        keyboard: 190,
      }).maxHeight,
      0,
    );
  });

  test("a short card floats in the middle of the screen, a margin in from each side", () => {
    assert.deepEqual(placeOverlayCard({ ...phone, cardHeight: 300 }), {
      left: 24,
      top: 312,
      width: 364,
      maxHeight: 811,
      flow: "down",
    });
  });

  test("a card taller than the screen stops a margin short of both system bars", () => {
    const frame = placeOverlayCard({ ...phone, cardHeight: 2000 });
    assert.equal(frame.top, 56);
    assert.equal(frame.maxHeight, 811);
  });

  test("on a wide screen the card keeps its maximum width, centred clear of a side cutout", () => {
    const frame = placeOverlayCard({
      ...phone,
      window: { width: 915, height: 412 },
      insets: { top: 24, bottom: 0, left: 32, right: 0 },
      cardHeight: 200,
    });
    assert.deepEqual(frame, { left: 234, top: 118, width: 480, maxHeight: 340, flow: "down" });
  });

  test("a card someone types into sits a margin below the status bar, whatever its height", () => {
    assert.deepEqual(placeOverlayCard({ ...phone, cardHeight: 200, align: "top" }), {
      left: 24,
      top: 56,
      width: 364,
      maxHeight: 811,
      flow: "down",
    });
  });

  test("an open keyboard shortens the card so the keyboard never covers it", () => {
    // 300dp of keyboard above the 24dp gesture bar: 915 - 32 - 24 - 300 - 2 × 24.
    const frame = placeOverlayCard({ ...phone, cardHeight: 200, align: "top", keyboard: 300 });
    assert.deepEqual(frame, { left: 24, top: 56, width: 364, maxHeight: 511, flow: "down" });
  });

  test("a centred card centres in the space above an open keyboard", () => {
    // Space from 32 to 915 - 24 - 300 = 591, so a 200dp card starts at 32 + (559 - 200) / 2.
    const frame = placeOverlayCard({ ...phone, cardHeight: 200, keyboard: 300 });
    assert.equal(frame.top, 212);
  });
});

// A full-width row, 56 dp tall, and a menu kept 8 dp from it.
const near = (top: number) => ({ rect: { top, bottom: top + 56, left: 0, right: 412 }, gap: 8 });

// An album tile on a tablet.
const tile = (left: number, right: number) => ({
  rect: { top: 100, bottom: 400, left, right },
  gap: 8,
});

describe("placeOverlayCard next to an anchor", () => {
  test("even an anchored card has no negative height in a window smaller than its margins", () => {
    assert.equal(
      placeOverlayCard({
        ...phone,
        window: { width: 412, height: 64 },
        cardHeight: 300,
        anchor: near(0),
      }).maxHeight,
      0,
    );
  });

  test("a menu opens just below the long-pressed row when it fits there", () => {
    assert.deepEqual(placeOverlayCard({ ...phone, cardHeight: 400, anchor: near(200) }), {
      left: 24,
      top: 264,
      width: 364,
      // The room below the row: content scrolls rather than run past it.
      maxHeight: 603,
      side: "below",
      flow: "down",
    });
  });

  test("a row near the bottom gets its menu above it instead", () => {
    const frame = placeOverlayCard({ ...phone, cardHeight: 400, anchor: near(600) });
    assert.equal(frame.side, "above");
    assert.equal(frame.top, 192);
  });

  test("a menu under a row near the bottom opens below it, over the mini player and tab bar", () => {
    // The floating chrome (tab bar and mini player, 755 to 891 dp) is no bottom edge: only the
    // gesture bar is. A 100 dp card fits between the row's foot (756 + 8) and 915 - 24 - 24.
    const frame = placeOverlayCard({ ...phone, cardHeight: 100, anchor: near(700) });
    assert.deepEqual([frame.side, frame.top, frame.maxHeight], ["below", 764, 103]);
  });

  test("a menu too tall for either side shrinks to fit the roomier side and scrolls", () => {
    const lower = placeOverlayCard({ ...phone, cardHeight: 600, anchor: near(400) });
    assert.deepEqual([lower.side, lower.top, lower.maxHeight], ["below", 464, 403]);
    const higher = placeOverlayCard({ ...phone, cardHeight: 600, anchor: near(500) });
    assert.deepEqual([higher.side, higher.top, higher.maxHeight], ["above", 56, 436]);
  });

  test("a menu shrinks beside its anchor only down to the anchor's least height", () => {
    // A tall tile leaves 159 dp below it and 236 dp above.
    const rect = { top: 300, bottom: 700, left: 0, right: 412 };
    const roomy = placeOverlayCard({
      ...phone,
      cardHeight: 600,
      anchor: { rect, gap: 8, minHeight: 200 },
    });
    assert.deepEqual([roomy.side, roomy.top, roomy.maxHeight], ["above", 56, 236]);
    // Too little room on either side: the card covers the tile rather than shrink further.
    const cramped = placeOverlayCard({
      ...phone,
      cardHeight: 600,
      anchor: { rect, gap: 8, minHeight: 240 },
    });
    assert.deepEqual([cramped.side, cramped.top, cramped.maxHeight], ["above", 56, 811]);
  });

  test("with larger text a menu needs more room beside its anchor before it covers it", () => {
    // The same tall tile: 159 dp below it, 236 dp above. Its heading and entries take
    // twice the room at twice the text size, so 160 dp of them becomes 320.
    const rect = { top: 300, bottom: 700, left: 0, right: 412 };
    const anchor = { rect, gap: 8, minHeight: 160 };
    const usual = placeOverlayCard({ ...phone, cardHeight: 600, anchor, textScale: 1 });
    assert.deepEqual([usual.side, usual.top, usual.maxHeight], ["above", 56, 236]);
    const large = placeOverlayCard({ ...phone, cardHeight: 600, anchor, textScale: 2 });
    assert.deepEqual([large.side, large.top, large.maxHeight], ["above", 56, 811]);
    // Smaller text never lets the menu shrink below the anchor's least height.
    const small = placeOverlayCard({
      ...phone,
      cardHeight: 600,
      anchor: { ...anchor, minHeight: 240 },
      textScale: 0.85,
    });
    assert.equal(small.maxHeight, 811);
  });

  test("a card opened from the tab bar draws over the mini player, clear of the status bar", () => {
    // The tab bar's editor, from a long press on a tab: the bar (64 dp) sits a cell above
    // the gesture bar. The card may run from a gap above the tab (819 - 8 = 811) to a margin
    // below the status bar (56): 755 dp, its rows scrolling and Done showing at its foot.
    const tab = { rect: { top: 819, bottom: 883, left: 24, right: 106 }, gap: 8, minHeight: 160 };
    const tall = placeOverlayCard({ ...phone, cardHeight: 900, anchor: tab });
    assert.deepEqual(tall, {
      left: 24,
      top: 56,
      width: 364,
      maxHeight: 755,
      side: "above",
      flow: "up",
    });
    // A card that fits sits just above the tab, over the mini player.
    const short = placeOverlayCard({ ...phone, cardHeight: 400, anchor: tab });
    assert.deepEqual([short.top, short.maxHeight], [411, 755]);
  });

  test("a menu from a row scrolled up under the status bar stays a margin below the bar", () => {
    // Only the row's last 8 dp show under the 32 dp status bar.
    const frame = placeOverlayCard({ ...phone, cardHeight: 900, anchor: near(-16) });
    assert.deepEqual([frame.side, frame.top, frame.maxHeight], ["below", 56, 811]);
  });

  test("on a wide screen the menu centres under the album tile, kept a margin inside the edges", () => {
    const tablet = { ...phone, window: { width: 1000, height: 1400 }, cardHeight: 300 };
    assert.equal(placeOverlayCard({ ...tablet, anchor: tile(360, 840) }).left, 360);
    assert.equal(placeOverlayCard({ ...tablet, anchor: tile(520, 980) }).left, 496);
    assert.equal(placeOverlayCard({ ...tablet, anchor: tile(20, 480) }).left, 24);
  });
});

describe("placeOverlayCard as a bottom sheet", () => {
  // A long-press menu: it opens as a sheet wherever its row is.
  const sheet = { ...phone, sheet: true } as const;

  test("a phone's sheet spans the window, its foot on the window's bottom, as tall as its content", () => {
    assert.deepEqual(placeOverlayCard({ ...sheet, cardHeight: 420 }), {
      left: 0,
      top: 495,
      // Placed by its foot, so content that grows (More's entries) grows it upward.
      bottom: 0,
      width: 412,
      // The window less the status bar and 48 dp.
      maxHeight: 835,
      flow: "down",
      // The gesture bar's inset, drawn inside the sheet.
      paddingBottom: 24,
    });
  });

  test("a taller content keeps the sheet's foot on the edge: only its top edge rises", () => {
    const compact = placeOverlayCard({ ...sheet, cardHeight: 420 });
    const grown = placeOverlayCard({ ...sheet, cardHeight: 640 });
    assert.deepEqual([compact.bottom, grown.bottom], [0, 0]);
    assert.deepEqual([compact.top, grown.top], [495, 275]);
  });

  test("a floating card is placed by its top edge alone", () => {
    assert.equal(placeOverlayCard({ ...phone, cardHeight: 300 }).bottom, undefined);
    assert.equal(
      placeOverlayCard({ ...phone, cardHeight: 300, anchor: near(100) }).bottom,
      undefined,
    );
  });

  test("a window drawn behind the navigation bar pads the sheet's foot by the bar's inset", () => {
    // The insets' frame is the screen, and the window reaches its foot (edge to edge).
    const frame = placeOverlayCard({ ...sheet, cardHeight: 420, insetFrameHeight: 915 });
    assert.equal(frame.paddingBottom, 24);
  });

  test("a window that ends above the navigation bar needs no padding at its foot", () => {
    // The screen is 939 dp; the window stops at the bar's top edge (915).
    const frame = placeOverlayCard({ ...sheet, cardHeight: 420, insetFrameHeight: 939 });
    assert.deepEqual([frame.paddingBottom, frame.top], [0, 495]);
  });

  test("a window that reaches partway into the navigation bar pads its foot by the part it covers", () => {
    const frame = placeOverlayCard({
      ...sheet,
      insets: { ...phone.insets, bottom: 48 },
      cardHeight: 420,
      insetFrameHeight: 945,
    });
    // The bar runs from 897 to 945: the window covers its first 18 dp.
    assert.equal(frame.paddingBottom, 18);
  });

  test("the sheet opens in the same place whatever row opened it", () => {
    const high = placeOverlayCard({ ...sheet, cardHeight: 420, anchor: near(100) });
    const low = placeOverlayCard({ ...sheet, cardHeight: 420, anchor: near(700) });
    assert.deepEqual(high, low);
    assert.deepEqual(high, placeOverlayCard({ ...sheet, cardHeight: 420 }));
  });

  test("its entries always run top to bottom, whatever side of the row there was room on", () => {
    assert.equal(placeOverlayCard({ ...sheet, cardHeight: 400, anchor: near(600) }).flow, "down");
    assert.equal(
      placeOverlayCard({ ...sheet, cardHeight: 400, anchor: near(600) }).side,
      undefined,
    );
  });

  test("content taller than the room stops 48 dp under the status bar and scrolls", () => {
    const frame = placeOverlayCard({ ...sheet, cardHeight: 1200 });
    assert.deepEqual([frame.top, frame.maxHeight], [80, 835]);
  });

  test("large text makes the content taller, not the room: past it the sheet scrolls", () => {
    const usual = placeOverlayCard({ ...sheet, cardHeight: 500, textScale: 1 });
    const large = placeOverlayCard({ ...sheet, cardHeight: 1000, textScale: 2 });
    assert.equal(usual.maxHeight, large.maxHeight);
    assert.deepEqual([usual.top, large.top], [415, 80]);
  });

  test("on a tablet or in landscape the sheet keeps its maximum width, centred", () => {
    const tablet = placeOverlayCard({
      ...sheet,
      window: { width: 1000, height: 1400 },
      cardHeight: 600,
    });
    assert.deepEqual([tablet.left, tablet.width, tablet.top], [260, 480, 800]);
    const landscape = placeOverlayCard({
      ...sheet,
      window: { width: 915, height: 412 },
      insets: { top: 24, bottom: 0, left: 48, right: 48 },
      cardHeight: 600,
    });
    assert.deepEqual(
      [landscape.left, landscape.width, landscape.top, landscape.maxHeight],
      [218, 480, 72, 340],
    );
  });

  test("a taller gesture or navigation bar is more padding inside, the foot still on the edge", () => {
    const frame = placeOverlayCard({
      ...sheet,
      insets: { ...phone.insets, bottom: 48 },
      cardHeight: 420,
    });
    assert.deepEqual([frame.top, frame.paddingBottom], [495, 48]);
  });

  test("a window smaller than the status bar and its clearance leaves a zero-height sheet", () => {
    const frame = placeOverlayCard({
      ...sheet,
      window: { width: 412, height: 64 },
      cardHeight: 300,
    });
    assert.deepEqual([frame.maxHeight, frame.top], [0, 64]);
  });

  test("an open keyboard leaves the sheet where it is: a menu closes the keyboard", () => {
    assert.deepEqual(
      placeOverlayCard({ ...sheet, cardHeight: 420, keyboard: 300 }),
      placeOverlayCard({ ...sheet, cardHeight: 420 }),
    );
  });
});

describe("sheetSwipeCloses", () => {
  test("a drag down past a third of the sheet closes it", () => {
    assert.equal(sheetSwipeCloses({ translationY: 160, velocityY: 0, height: 420 }), true);
  });

  test("a shorter, slow drag settles back", () => {
    assert.equal(sheetSwipeCloses({ translationY: 100, velocityY: 50, height: 420 }), false);
  });

  test("a fling down closes it however short", () => {
    assert.equal(sheetSwipeCloses({ translationY: 30, velocityY: 900, height: 420 }), true);
  });

  test("a fling back up keeps it, however far it was dragged", () => {
    assert.equal(sheetSwipeCloses({ translationY: 300, velocityY: -900, height: 420 }), false);
  });
});

// 350 dp reduced, 250 dp of extra rows, all of it on screen once expanded.
const expandedMenu = { reducedHeight: 350, extraHeight: 250, maxHeight: 800 };

describe("menuSheetPull", () => {
  const pull = (translationY: number, sheet = expandedMenu, scrolled = false) =>
    menuSheetPull({ ...sheet, translationY, scrolled });

  test("the extra rows fold away before the sheet moves", () => {
    assert.deepEqual(pull(0), { reveal: 1, lowered: 0, reduced: false });
    assert.deepEqual(pull(125), { reveal: 0.5, lowered: 0, reduced: false });
    assert.deepEqual(pull(250), { reveal: 0, lowered: 0, reduced: true });
    assert.deepEqual(pull(310), { reveal: 0, lowered: 60, reduced: true });
  });

  test("a pull up leaves the expanded sheet as it is", () => {
    assert.deepEqual(pull(-40), { reveal: 1, lowered: 0, reduced: false });
  });

  test("a menu taller than the window follows the finger from the start", () => {
    // 100 dp of the extra rows are on screen, so 50 dp of pull leaves 50 of the 250.
    const tall = { ...expandedMenu, maxHeight: 450 };
    assert.deepEqual(pull(50, tall), { reveal: 0.2, lowered: 0, reduced: false });
    assert.deepEqual(pull(130, tall), { reveal: 0, lowered: 30, reduced: true });
  });

  test("with no room to expand, the pull moves the sheet at once", () => {
    assert.deepEqual(pull(40, { ...expandedMenu, maxHeight: 350 }), {
      reveal: 1,
      lowered: 40,
      reduced: false,
    });
  });

  test("with its list scrolled, the whole sheet moves and its rows stay", () => {
    assert.deepEqual(pull(40, expandedMenu, true), { reveal: 1, lowered: 40, reduced: false });
    assert.deepEqual(pull(260, expandedMenu, true), { reveal: 1, lowered: 260, reduced: true });
  });
});

describe("settleMenuSheet", () => {
  const settle = (translationY: number, velocityY = 0, sheet = expandedMenu) =>
    settleMenuSheet({ ...sheet, translationY, velocityY });

  test("a slow drag settles at the nearest height", () => {
    assert.equal(settle(60), "expanded");
    assert.equal(settle(150), "reduced");
    assert.equal(settle(300), "reduced");
    assert.equal(settle(450), "closed");
  });

  test("a light flick reduces and a strong one closes", () => {
    assert.equal(settle(80, 800), "reduced");
    assert.equal(settle(80, 2000), "closed");
  });

  test("a flick back up expands it again, however far it was dragged", () => {
    assert.equal(settle(400, -900), "expanded");
  });

  test("a menu taller than the window settles by what is on screen", () => {
    assert.equal(settle(60, 0, { ...expandedMenu, maxHeight: 450 }), "reduced");
    assert.equal(settle(300, 0, { ...expandedMenu, maxHeight: 450 }), "closed");
  });

  test("with no room to expand, a short drag springs back", () => {
    assert.equal(settle(60, 0, { ...expandedMenu, maxHeight: 350 }), "expanded");
    assert.equal(settle(200, 0, { ...expandedMenu, maxHeight: 350 }), "closed");
  });
});

describe("which way a card's entries run", () => {
  test("a menu below its row lists its entries downwards, the first one nearest the finger", () => {
    assert.equal(placeOverlayCard({ ...phone, cardHeight: 400, anchor: near(200) }).flow, "down");
  });

  test("a menu above its row lists its entries upwards, so the first one sits next to the row", () => {
    assert.equal(placeOverlayCard({ ...phone, cardHeight: 400, anchor: near(600) }).flow, "up");
  });

  test("a centred card, opened without a finger on a row, lists its entries downwards", () => {
    assert.equal(placeOverlayCard({ ...phone, cardHeight: 400 }).flow, "down");
  });
});

describe("entryDivider", () => {
  test("entries listed downwards have a hairline under each one but the last", () => {
    const lines = [0, 1, 2].map((index) => entryDivider(index, 3, "down"));
    assert.deepEqual(lines, [true, true, false]);
  });

  test("entries listed upwards end at the first one, which goes without a hairline", () => {
    const lines = [0, 1, 2].map((index) => entryDivider(index, 3, "up"));
    assert.deepEqual(lines, [false, true, true]);
  });
});

describe("cardKeepsKeyboard", () => {
  test("a centred card entering search keeps the keyboard and moves above it, then recentres", () => {
    assert.equal(cardKeepsKeyboard({ searching: true }), true);
    assert.deepEqual(
      placeOverlayCard({ ...phone, cardHeight: 1200, searching: true, keyboard: 320 }),
      {
        left: 24,
        top: 56,
        width: 364,
        maxHeight: 491,
        flow: "down",
      },
    );
    assert.equal(placeOverlayCard({ ...phone, cardHeight: 300, searching: false }).top, 312);
  });

  test("a card nobody types into, such as a menu, doesn't keep it", () => {
    assert.equal(cardKeepsKeyboard({}), false);
    assert.equal(cardKeepsKeyboard({ align: "center", searching: false }), false);
  });

  test("a card someone types into keeps the keyboard", () => {
    assert.equal(cardKeepsKeyboard({ align: "top" }), true);
  });
});

describe("cardContentHeight", () => {
  test("search keeps the full card's height while results and New Playlist step aside", () => {
    const known = cardContentHeight({ known: 1200, laidOut: 250, maxHeight: 491, searching: true });
    assert.equal(known, 1200);
    assert.equal(cardContentHeight({ known, laidOut: 250, maxHeight: 811, searching: false }), 250);
  });
  test("a layout shorter than the card's limit is its content's height", () => {
    assert.equal(cardContentHeight({ known: 300, laidOut: 250, maxHeight: 800 }), 250);
  });

  test("a layout cut short by the limit keeps the taller content height measured before", () => {
    assert.equal(cardContentHeight({ known: 1200, laidOut: 800, maxHeight: 800 }), 1200);
  });

  test("content that grows into the limit is at least as tall as the limit", () => {
    assert.equal(cardContentHeight({ known: 500, laidOut: 800, maxHeight: 800 }), 800);
  });

  test("a layout within a pixel of the limit counts as cut short", () => {
    assert.equal(cardContentHeight({ known: 1200, laidOut: 799.5, maxHeight: 800 }), 1200);
  });

  test("a centred card stays put when moving it changes its height by a pixel", () => {
    // At 2.75 px a dp, a card's edges snap to pixels: placed one dp apart, the same content
    // reports heights a pixel apart, each centring the card where it reports the other.
    const at = (cardHeight: number) => placeOverlayCard({ ...phone, cardHeight }).top;
    const tall = 480.36;
    const short = tall - 1 / 2.75;
    assert.notEqual(at(tall), at(short));
    const known = cardContentHeight({ known: tall, laidOut: short, maxHeight: 800 });
    assert.equal(at(known), at(tall));
    assert.equal(cardContentHeight({ known, laidOut: tall, maxHeight: 800 }), known);
  });

  test("content that changes by a dp or more still re-places the card", () => {
    assert.equal(cardContentHeight({ known: 480, laidOut: 481, maxHeight: 800 }), 481);
    assert.equal(cardContentHeight({ known: 480, laidOut: 470, maxHeight: 800 }), 470);
  });
});
