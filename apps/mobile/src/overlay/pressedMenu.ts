import { pressedElement, runPressedAt } from "@/motion/pressedRect";

import { followUp } from "./overlay";

/**
 * Opens what [read] gives to open (a menu), once it's read, next to the pressed element; nothing
 * when it gives null or the press no longer allows a menu.
 */
export const openPressedMenu = (read: () => Promise<(() => void) | null>): void => {
  const pressed = pressedElement();
  void followUp(() =>
    read().then((open) => {
      if (open === null) return;
      if (pressed?.menuAllowed?.() === false) return;
      runPressedAt(pressed?.rect, open, {
        key: pressed?.key ?? 0,
        onChrome: pressed?.onChrome ?? false,
        radius: pressed?.radius,
        ...(pressed?.menuAllowed ? { menuAllowed: pressed.menuAllowed } : {}),
        nothingOpened: pressed?.nothingOpened,
      });
    }),
  );
};
