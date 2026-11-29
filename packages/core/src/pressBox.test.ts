import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { splitPressStyle } from "./index.ts";

describe("splitPressStyle", () => {
  test("where the press sits goes on the box, what it looks like and lays out goes inside", () => {
    const { box, content } = splitPressStyle({
      flex: 1,
      alignSelf: "flex-start",
      marginTop: 8,
      marginHorizontal: 4,
      width: 120,
      minHeight: 48,
      position: "absolute",
      top: 0,
      zIndex: 2,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      padding: 12,
      gap: 6,
      backgroundColor: "#123456",
      borderRadius: 16,
      overflow: "hidden",
      opacity: 0.4,
    });
    assert.deepEqual(box, {
      flex: 1,
      alignSelf: "flex-start",
      marginTop: 8,
      marginHorizontal: 4,
      width: 120,
      minHeight: 48,
      position: "absolute",
      top: 0,
      zIndex: 2,
    });
    assert.deepEqual(content, {
      flexGrow: 1,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      padding: 12,
      gap: 6,
      backgroundColor: "#123456",
      borderRadius: 16,
      overflow: "hidden",
      opacity: 0.4,
    });
  });

  test("the content fills the box, so the touch area and the look stay the same size", () => {
    assert.deepEqual(splitPressStyle({ height: 44 }).content, { flexGrow: 1 });
  });

  test("no style gives the same two styles every time", () => {
    const first = splitPressStyle(undefined);
    assert.deepEqual(first, { box: {}, content: { flexGrow: 1 } });
    assert.equal(splitPressStyle(undefined), first);
    assert.equal(splitPressStyle(null), first);
  });

  test("every inset, size and margin key is the box's", () => {
    const keys = [
      "start",
      "end",
      "left",
      "right",
      "bottom",
      "inset",
      "insetBlock",
      "insetInline",
      "margin",
      "marginVertical",
      "marginStart",
      "marginEnd",
      "marginLeft",
      "marginRight",
      "marginBottom",
      "marginBlock",
      "marginInline",
      "flexGrow",
      "flexShrink",
      "flexBasis",
      "height",
      "minWidth",
      "maxWidth",
      "maxHeight",
      "aspectRatio",
      "display",
    ];
    const style = Object.fromEntries(keys.map((key, i) => [key, i]));
    const { box, content } = splitPressStyle(style);
    assert.deepEqual(box, style);
    assert.deepEqual(content, { flexGrow: 1 });
  });

  test("a transform stays on the content, under the box's own sink", () => {
    const transform = [{ rotate: "90deg" }];
    assert.deepEqual(splitPressStyle({ transform }), {
      box: {},
      content: { flexGrow: 1, transform },
    });
  });
});
