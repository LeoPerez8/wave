import { useEffect, useState, type ReactNode } from "react";
import type { MenuItem } from "./Menu.tsx";
import type { useSongActions } from "./SongActions.tsx";
import { text } from "./text.ts";

export function useSelectionMenu<T, M>(
  target: T | null,
  revision: number,
  read: (target: T) => Promise<M>,
) {
  const [about, setAbout] = useState<{ target: T; menu: M }>();
  useEffect(() => {
    if (target === null) return;
    let active = true;
    void read(target)
      .then((menu) => {
        if (active) setAbout({ target, menu });
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [target, revision, read]);
  return target !== null && about?.target === target ? about.menu : undefined;
}

type Buttons = readonly { readonly item: MenuItem }[];
export function SelectionActions({
  count,
  children,
  done,
  bar,
  more,
  openItems,
}: {
  readonly count: number;
  readonly children?: ReactNode;
  readonly done: () => void;
  readonly bar: Buttons;
  readonly more: Buttons;
  readonly openItems: ReturnType<typeof useSongActions>["openItems"];
}) {
  return (
    <div className="selection-bar" role="toolbar" aria-label={text.library.selectionActions}>
      <span className="selection-count" role="status">
        {text.library.selected(count)}
      </span>
      <div className="selection-actions">
        {bar.map(({ item }) => (
          <button
            key={item.key}
            className={item.destructive ? "destructive" : undefined}
            disabled={item.disabled}
            onClick={(event) =>
              item.open
                ? openItems(item.submenu ?? item.label, item.open(), event.currentTarget)
                : item.run?.()
            }
          >
            {item.label}
          </button>
        ))}
        {more.length > 0 && (
          <button
            aria-haspopup="menu"
            onClick={(event) =>
              openItems(
                text.library.more,
                more.map(({ item }) => item),
                event.currentTarget,
              )
            }
          >
            {text.library.more}
          </button>
        )}
      </div>
      {children}
      <button className="accent" onClick={done}>
        {text.library.done}
      </button>
    </div>
  );
}
