/**
 * Keys kept by settings Wave no longer has: the hidden tabs' choice and Developer's visibility,
 * both gone with Settings › Developer (#1893). A start deletes what's left under them, so a phone
 * that had picked another way for hidden tabs keeps the default and nothing lingers.
 */
const RETIRED_KEYS = ["wave.tabs.choice", "settings.developerVisible"];

/** Deletes what retired settings left in [storage], if anything. */
export const forgetRetiredSettings = (storage: {
  getItemSync(key: string): string | null;
  removeItemSync(key: string): void;
}): void => {
  for (const key of RETIRED_KEYS)
    if (storage.getItemSync(key) !== null) storage.removeItemSync(key);
};
