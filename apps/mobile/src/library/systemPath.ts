/**
 * What expo-router does with a link Android hands Wave (`+native-intent.tsx`). It opens only the
 * `wave://` link that started Wave. A song or playlist link tapped in another app (the
 * `https`/`http` VIEW filter in app.config.ts) would route to an unmatched `/watch`, so the native
 * inbox carries it to `openSharedText` instead (docs/spec.md, "Opening a song link") and the
 * router starts Wave at its root. A link reaching a Wave already started navigates nowhere here
 * (null): React Native drops one that comes before the router listens, so native inboxes keep
 * them, `wave://` ones for `useOpenedLinks` (#2639).
 */
export const routedSystemPath = ({
  path,
  initial,
}: {
  readonly path: string;
  readonly initial: boolean;
}): string | null => {
  if (!initial) return null;
  return /^https?:/iu.test(path) ? "/" : path;
};

/** The route a `wave://` link names: `wave://settings/library` and `wave:///settings/library` alike. */
export const waveLinkPath = (link: string): string => `/${link.replace(/^wave:\/*/iu, "")}`;
