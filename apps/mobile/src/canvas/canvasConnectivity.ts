/**
 * The canvas's connectivity: online, unless a scenario takes the phone offline. The Expo
 * stand-in answers the native module's `connectivity` from here and reports each change as the
 * phone would.
 */
interface Connectivity {
  readonly online: boolean;
  readonly onMobileData: boolean;
}

let connectivity: Connectivity = { online: true, onMobileData: false };
let changed: ((connectivity: Connectivity) => void) | null = null;

/** The connectivity the canvas's native module reports now. */
export const canvasConnectivity = (): Connectivity => connectivity;

/** Lets the Expo stand-in report a change as the native module's event. */
export const onCanvasConnectivity = (report: (connectivity: Connectivity) => void): void => {
  changed = report;
};

/** Takes the canvas's phone online or offline. */
export const setCanvasOnline = (online: boolean): void => {
  connectivity = { ...connectivity, online };
  changed?.(connectivity);
};
