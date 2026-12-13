import type { PressedPlace } from "./measureRect";
type Preview = { touchAt: number; delayMs: number; onChrome: boolean; shown: (at: number) => void };
type Arm = (preview: Preview & PressedPlace) => () => void;

let arm: Arm | undefined;
/** Only the idle menu accepts a new hold. The owner withdraws it on handoff. */
export const installMenuPreview = (start: Arm) => {
  arm = start;
  return () => {
    if (arm === start) arm = undefined;
  };
};
export const armMenuPreview = (place: () => PressedPlace, preview: Preview) =>
  arm?.({ ...place(), ...preview });
