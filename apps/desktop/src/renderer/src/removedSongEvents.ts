import { desktopKey } from "@wave/core";
import type { KeyboardEvent, MouseEvent } from "react";
import { pressOf } from "./keys.ts";
import { itemMenuEvents, type MenuPoint } from "./Menu.tsx";

/** The row plays without recovery. Its buttons keep their own keyboard and click behaviour. */
export const removedSongEvents = (play: () => void, open: (at: MenuPoint) => void) => {
  const menu = itemMenuEvents(open);
  return {
    tabIndex: 0,
    onContextMenu: menu.onContextMenu,
    onDoubleClick: (event: MouseEvent<HTMLElement>) => {
      if (!(event.target as Element).closest("button")) play();
    },
    onKeyDown: (event: KeyboardEvent<HTMLElement>) => {
      if (event.target !== event.currentTarget) return;
      const command = desktopKey(pressOf(event), "list");
      if (command === "playRow") {
        event.preventDefault();
        play();
      } else if (command === "rowDown" || command === "rowUp") {
        event.preventDefault();
        const next =
          command === "rowDown"
            ? event.currentTarget.nextElementSibling
            : event.currentTarget.previousElementSibling;
        if (next instanceof HTMLElement) next.focus();
      } else menu.onKeyDown(event);
    },
  };
};
