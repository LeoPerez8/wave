/**
 * Web canvas stand-in for `expo-sqlite/kv-store`: the phone's settings store, kept in memory for the
 * page's life. The canvas never writes the owner's settings anywhere.
 */
const items = new Map<string, string>();

const getItemSync = (key: string): string | null => items.get(key) ?? null;
const setItemSync = (key: string, value: string): void => void items.set(key, value);
const removeItemSync = (key: string): boolean => items.delete(key);

export const Storage = {
  getItemSync,
  setItemSync,
  removeItemSync,
  getItem: async (key: string) => getItemSync(key),
  getItemAsync: async (key: string) => getItemSync(key),
  setItem: async (key: string, value: string) => setItemSync(key, value),
  setItemAsync: async (key: string, value: string) => setItemSync(key, value),
  removeItem: async (key: string) => removeItemSync(key),
  removeItemAsync: async (key: string) => removeItemSync(key),
  getAllKeys: async () => [...items.keys()],
  getAllKeysSync: () => [...items.keys()],
  clear: async () => items.clear(),
};

export default Storage;
