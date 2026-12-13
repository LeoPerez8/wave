import { RootNavigationStateContext } from "expo-router/build/react-navigation/core/RootNavigationStateContext";
import { CHILD_STATE } from "expo-router/build/react-navigation/core/useRouteCache";
import { use, useState, type ReactNode } from "react";

// expo-router's copy of react-navigation keeps a route's nested state under this private symbol.
// Without it `TabContent` can't see a push inside a kept tab, so a bundle that lost it fails
// loudly in development; `tabRenders.test.ts` drives expo-router's own route cache.
if (process.env.NODE_ENV !== "production" && typeof CHILD_STATE !== "symbol")
  throw new Error("expo-router no longer exports CHILD_STATE from its route cache");

/**
 * The nested navigator's state a tab's route carries. react-navigation keeps a route's object
 * while its key, name and params hold, and hangs the nested state on it under `CHILD_STATE`
 * (`useRouteCache`, which drops `route.state`), so a push inside a tab changes this and not the
 * route.
 */
export const childStateOf = (route: object): unknown =>
  (route as unknown as Record<symbol, unknown>)[CHILD_STATE];

export const sameOptions = (a: object, b: object): boolean => {
  if (a === b) return true;
  const keys = Object.keys(a);
  if (keys.length !== Object.keys(b).length) return false;
  return keys.every((key) => Object.hasOwn(b, key) && Object.is(a[key as never], b[key as never]));
};

/**
 * Expo navigators read the whole root state. A sibling navigation publishes a new one even
 * when this screen didn't render. Keep the snapshot from its last render so context doesn't
 * bypass the screen's memo. A change inside this screen updates its nested state and supplies
 * fresh children and the current snapshot together. Only the router reads this context
 * (perf/memoryGuards.test.ts).
 */
export function HeldRootState({ children }: { children: ReactNode }) {
  const root = use(RootNavigationStateContext);
  const [held, setHeld] = useState({ children, root });
  // Adjusting state while rendering: new children mean the screen rendered.
  if (held.children !== children) setHeld({ children, root });
  const value = held.children === children ? held.root : root;
  return <RootNavigationStateContext value={value}>{children}</RootNavigationStateContext>;
}
