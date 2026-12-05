/**
 * Where saved Looks are kept, and who hears that one changed here: kept apart from `looks.ts`
 * so the app's services stamp changes for the Wave account without loading Appearance.
 */

/** The key-value store key the saved Looks are kept under (Core's `writeLookRows`). */
export const LOOKS_KEY = "looks";

let listener: ((id: string, deleted: boolean) => void) | null = null;

/**
 * Tells [next] the id of every Look saved, changed or deleted ([deleted]) on this phone, as it
 * happens: the Library store stamps it for the Wave account. Looks from the account aren't told.
 */
export const onLookChange = (next: (id: string, deleted: boolean) => void): void => {
  listener = next;
};

/** A Look was saved, changed or deleted here. */
export const lookChanged = (id: string, deleted: boolean): void => listener?.(id, deleted);
