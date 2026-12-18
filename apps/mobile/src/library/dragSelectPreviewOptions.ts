import type { ListSelection } from "@/selection/useListSelection";

/** A list offering the canvas's drag-select scenarios. */
export interface DragSelectPreview<T> {
  /** The list's rows as it shows them, and each row's selection key. */
  readonly rows: readonly T[];
  readonly keyOf: (row: T) => string;
  /** Starts selecting on [row], as a menu's Select does. */
  readonly start: (row: T) => void;
  readonly selection: Pick<ListSelection<unknown>, "selecting" | "set">;
  readonly ready: boolean;
}
