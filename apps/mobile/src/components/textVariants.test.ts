/// <reference types="node" />
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, test } from "node:test";

import {
  FOOTNOTE_SIZE,
  headerTitleStyle,
  heldText,
  COMPACT_TITLE_SCALE,
  TEXT_VARIANTS,
  textStyle,
  toneClass,
  type TextVariant,
} from "./textVariants.ts";

const read = (path: string): string => readFileSync(new URL(path, import.meta.url), "utf8");

const design = read("../../DESIGN.md");
const css = read("../../global.css");

/** DESIGN.md's frontmatter typography: each token's size, weight, line height and tracking. */
const designTokens = (): Map<string, Record<string, string>> => {
  const block = /\ntypography:\n([\s\S]*?)\n\w/.exec(design)?.[1] ?? "";
  const tokens = new Map<string, Record<string, string>>();
  let current: Record<string, string> | undefined;
  for (const line of block.split("\n")) {
    const name = /^ {2}([\w-]+):$/.exec(line);
    if (name?.[1] !== undefined) {
      current = {};
      tokens.set(name[1], current);
      continue;
    }
    const field = /^ {4}(\w+): "?([^"]*)"?$/.exec(line);
    if (field?.[1] !== undefined && current !== undefined) current[field[1]] = field[2] ?? "";
  }
  return tokens;
};

/** The weights DESIGN.md's hierarchy table gives each role, by its class name. */
const tableWeights = (): Map<string, number[]> => {
  const weights = new Map<string, number[]>();
  for (const [, token, use] of design.matchAll(
    /^\| [^|]*`text-([\w-]+)`[^|]*\|[^|]*\|([^|]*)\|$/gm,
  ))
    if (token !== undefined && use !== undefined)
      weights.set(
        token,
        [...use.matchAll(/\b([3-8]00)\b/g)].map(([, w]) => Number(w)),
      );
  return weights;
};

/** A token name as a variant name: `large-title` → `largeTitle`. */
const variantOf = (token: string): TextVariant =>
  token.replace(/-(\w)/g, (_, c: string) => c.toUpperCase()) as TextVariant;

const weightClass: Record<number, string> = {
  300: "font-light",
  400: "font-normal",
  500: "font-medium",
  600: "font-semibold",
};

const classes = (className: string): string[] => className.split(" ").filter(Boolean);

describe("text variants", () => {
  test("every DESIGN.md type token is a variant, and only those are", () => {
    assert.deepEqual([...TEXT_VARIANTS].sort(), [...designTokens().keys()].map(variantOf).sort());
  });

  test("a variant's own weight and tracking are DESIGN.md's", () => {
    for (const [token, spec] of designTokens()) {
      const style = textStyle(variantOf(token));
      assert.ok(
        classes(style.className).includes(weightClass[Number(spec.fontWeight)] ?? "?"),
        `${token} sets weight ${spec.fontWeight}`,
      );
      assert.ok(classes(style.className).includes(`text-${token}`), `${token} sets its size`);
      const tracking =
        spec.letterSpacing === undefined ? undefined : parseFloat(spec.letterSpacing);
      assert.equal(style.style.letterSpacing, tracking, `${token}'s tracking`);
    }
  });

  test("a variant offers exactly the weights the hierarchy table gives its role", () => {
    const table = tableWeights();
    assert.equal(table.size, designTokens().size, "the table has a row per token");
    for (const [token, weights] of table) {
      for (const weight of weights) {
        const style = textStyle(variantOf(token), { weight: weight as never });
        assert.ok(
          classes(style.className).includes(weightClass[weight] ?? "?"),
          `${token} ${weight}`,
        );
      }
      for (const weight of [300, 400, 500, 600].filter((w) => !weights.includes(w)))
        assert.throws(
          () => textStyle(variantOf(token), { weight: weight as never }),
          `${token} ${weight}`,
        );
    }
  });

  test("the catalog line is set in capitals", () => {
    assert.ok(classes(textStyle("catalog").className).includes("uppercase"));
    assert.ok(!classes(textStyle("body").className).includes("uppercase"));
  });

  test("global.css defines every type token at DESIGN.md's size and line height", () => {
    for (const [token, spec] of designTokens()) {
      const size = new RegExp(`--text-${token}:\\s*([\\d.]+px);`).exec(css)?.[1];
      const line = new RegExp(`--text-${token}--line-height:\\s*([\\d.]+px);`).exec(css)?.[1];
      assert.equal(size, spec.fontSize, `${token}'s size`);
      assert.equal(line, spec.lineHeight, `${token}'s line height`);
    }
  });

  test("Footnote's size measured ahead of layout is global.css's", () => {
    assert.ok(css.includes(`--text-footnote: ${FOOTNOTE_SIZE}px;`));
  });

  test("held-back text sets global.css's size and line height, both at its own scale", () => {
    for (const role of ["title3", "body", "footnote", "caption"] as const) {
      const at1 = heldText(role, 1, 1.3);
      assert.equal(at1?.allowFontScaling, false);
      assert.ok(css.includes(`--text-${role}: ${at1?.style.fontSize}px;`), `${role}'s size`);
      assert.ok(
        css.includes(`--text-${role}--line-height: ${at1?.style.lineHeight}px;`),
        `${role}'s line height`,
      );
      assert.equal(heldText(role, 1.5, 2)?.style.lineHeight, at1.style.lineHeight * 1.5);
    }
  });

  test("text with room to grow by the whole font scale is left to grow", () => {
    assert.equal(heldText("caption", 1.3, 1.3), undefined);
  });
});

describe("text tones", () => {
  test("each semantic tone colours the text, foreground by default", () => {
    assert.ok(classes(textStyle("body").className).includes("text-foreground"));
    assert.ok(
      classes(textStyle("body", { tone: "secondary" }).className).includes("text-secondary"),
    );
    assert.ok(
      classes(textStyle("body", { tone: "onAccent" }).className).includes("text-on-accent"),
    );
    assert.ok(
      classes(textStyle("body", { tone: "destructive" }).className).includes("text-destructive"),
    );
  });

  test("tertiary is not a text tone", () => {
    assert.throws(() => textStyle("body", { tone: "tertiary" as never }));
  });

  test("a variant leaves the colour to its caller when asked to", () => {
    const className = textStyle("body", { tone: "none" }).className;
    assert.ok(!/\btext-(foreground|secondary)\b/.test(className));
  });
});

describe("tabular figures", () => {
  test("are off unless asked for", () => {
    assert.equal(textStyle("footnote").style.fontVariant, undefined);
    assert.deepEqual(textStyle("footnote", { tabular: true }).style.fontVariant, ["tabular-nums"]);
  });

  test("a variant's style is one shared object per choice, so rows don't make new ones", () => {
    assert.equal(
      textStyle("footnote", { tabular: true }).style,
      textStyle("footnote", { tabular: true }).style,
    );
    assert.equal(textStyle("catalog").style, textStyle("catalog").style);
  });
});

describe("a run inside a line", () => {
  test("takes only its tone, so it keeps the line's size and weight", () => {
    assert.equal(toneClass("foreground"), "text-foreground");
    assert.equal(toneClass("secondary"), "text-secondary");
    assert.equal(toneClass("none"), "");
  });
});

test("Back's title starts at Large Title and reaches Body 500", () => {
  for (const [scale, token, weight] of [
    [1, "large-title", "300"],
    [COMPACT_TITLE_SCALE, "body", "500"],
  ] as const) {
    const style = headerTitleStyle(scale);
    assert.ok(css.includes(`--text-${token}: ${style.fontSize}px;`));
    assert.ok(css.includes(`--text-${token}--line-height: ${style.lineHeight}px;`));
    assert.equal(style.fontWeight, weight);
  }
});
