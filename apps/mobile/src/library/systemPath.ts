/**
 * What expo-router does with a link Android hands Wave (`+native-intent.tsx`). As a root mounts it
 * is given the activity's link, which a recreated activity still carries after it opened, so a
 * `wave://` one is taken from its native inbox instead, which hands each link over once. With no
 * file access yet it stays there for `useOpenedLinks`: the screens it opens aren't up. A song or
 * playlist link tapped in another app (the `https`/`http` VIEW filter in app.config.ts) would
 * route to an unmatched `/watch`, so the native inbox carries it to `openSharedText` instead
 * (docs/spec.md, "Opening a song link") and the router starts Wave at its root. A link reaching a
 * Wave already started navigates nowhere here (null): React Native drops one that comes before the
 * router listens, so native inboxes keep them, `wave://` ones for `useOpenedLinks` (#2639).
 */
export const routedSystemPath = (
  {
    path,
    initial,
  }: {
    readonly path: string;
    readonly initial: boolean;
  },
  phone: { hasAllFilesAccess(): boolean; takeOpenedLink(): string | null },
): string | null => {
  if (!initial) return null;
  if (/^https?:/iu.test(path)) return "/";
  if (!/^wave:/iu.test(path)) return path;
  return (phone.hasAllFilesAccess() ? phone.takeOpenedLink() : null) ?? "/";
};

/** The route a `wave://` link names: `wave://settings/library` and `wave:///settings/library` alike. */
export const waveLinkPath = (link: string): string => `/${link.replace(/^wave:\/*/iu, "")}`;
