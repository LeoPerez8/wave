import type { TextLayoutEvent } from "react-native";

/** RNW has no onTextLayout. Measure browser lines and font metrics for its native callback. */
export const textLayout = (element: HTMLElement): TextLayoutEvent => {
  const style = getComputedStyle(element);
  const context = document.createElement("canvas").getContext("2d")!;
  context.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
  const metrics = context.measureText("Hx");
  const height =
    Number.parseFloat(style.lineHeight) ||
    metrics.fontBoundingBoxAscent + metrics.fontBoundingBoxDescent;
  const ascender =
    metrics.fontBoundingBoxAscent +
    (height - metrics.fontBoundingBoxAscent - metrics.fontBoundingBoxDescent) / 2;
  const capHeight = context.measureText("H").actualBoundingBoxAscent;
  const xHeight = context.measureText("x").actualBoundingBoxAscent;
  const origin = element.getBoundingClientRect();
  const lines: TextLayoutEvent["nativeEvent"]["lines"] = [];
  const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  let node: Node | null;
  while ((node = walker.nextNode()) !== null) {
    const text = node.textContent ?? "";
    for (let index = 0; index < text.length; index++) {
      range.setStart(node, index);
      range.setEnd(node, index + 1);
      const rect = range.getBoundingClientRect();
      const last = lines.at(-1);
      if (last !== undefined && Math.abs(last.y - (rect.top - origin.top)) < 1) {
        lines[lines.length - 1] = {
          ...last,
          text: last.text + text[index],
          width: rect.right - origin.left - last.x,
        };
      } else {
        lines.push({
          text: text[index]!,
          x: rect.left - origin.left,
          y: rect.top - origin.top,
          width: rect.width,
          height,
          ascender,
          descender: height - ascender,
          capHeight,
          xHeight,
        });
      }
    }
  }
  return { nativeEvent: { lines } } as TextLayoutEvent;
};
