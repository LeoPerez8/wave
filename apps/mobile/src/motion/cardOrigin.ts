import type { OverlayRect } from "@wave/core";

let readCardOrigin = (): OverlayRect | undefined => undefined;
/** Where the element whose press opened the top card sits, if a card is open. */
export const cardOriginRect = (): OverlayRect | undefined => readCardOrigin();
/** The overlay says how: what asks for it needn't load the cards. */
export const readCardOriginWith = (read: () => OverlayRect | undefined): void => {
  readCardOrigin = read;
};
