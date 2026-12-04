/** Web canvas: react-native-worklets with a plain-box `createSynchronizable` (one thread on web). */
export * from "react-native-worklets";

export const createSynchronizable = <T>(initial: T) => {
  let value = initial;
  return {
    getDirty: () => value,
    getBlocking: () => value,
    setBlocking: (next: T | ((previous: T) => T)) => {
      value = typeof next === "function" ? (next as (previous: T) => T)(value) : next;
    },
    lock: () => {},
    unlock: () => {},
  };
};
