import { perfMark } from "@/perf/perf";

/** A native long-press menu's timing: one of its phases, or the hold once its menu drew. */
export interface LongPressMenuTiming {
  readonly gesture: number;
  readonly phase?: "open" | "focus" | "dismiss";
  readonly atMs?: number;
  readonly inputMs?: number;
  readonly readyMs?: number;
  readonly drawMs?: number;
}

/** Marks [e]: a phase as `menu.<phase>`, else the hold as a `longPressMenu` interaction. */
export const markLongPressMenu = (e: LongPressMenuTiming): void => {
  if (e.phase) {
    perfMark("menu." + e.phase, JSON.stringify({ gesture: e.gesture, atMs: e.atMs }));
    return;
  }
  perfMark(
    "interaction",
    JSON.stringify({
      id: e.gesture,
      kind: "longPressMenu",
      origin: "hold",
      outcome: e.drawMs === undefined ? "failed" : "settled",
      inputMs: e.inputMs,
      contentMs: e.readyMs,
      drawMs: e.drawMs,
    }),
  );
};
