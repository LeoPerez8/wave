/** Expo can recreate params on a tab return. Missing and undefined keys both read as absent. */
export const sameRouteParams = (before?: object, after?: object): boolean => {
  if (before === after) return true;
  const a = before ?? {};
  const b = after ?? {};
  for (const key of Object.keys(a))
    if (!Object.is(a[key as never], Object.hasOwn(b, key) ? b[key as never] : undefined))
      return false;
  for (const key of Object.keys(b))
    if (!Object.hasOwn(a, key) && b[key as never] !== undefined) return false;
  return true;
};
