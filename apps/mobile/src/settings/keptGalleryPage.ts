/** Where the gallery's first page is kept between launches, as the page's text. */
export interface KeptPage {
  readonly get: () => string | null;
  readonly set: (page: string | null) => void;
}

const keptFor = (stored: string): { readonly account: string | null; readonly page: string } => {
  try {
    const value: unknown = JSON.parse(stored);
    if (typeof value === "object" && value !== null) {
      const { account, page } = value as Record<string, unknown>;
      if (typeof page === "string" && (account === null || typeof account === "string")) {
        return { account, page };
      }
    }
  } catch {
    // Not one of ours: the bare page below.
  }
  // An older Wave kept the bare page, always asked with no session.
  return { account: null, page: stored };
};

/**
 * The gallery's first page kept offline (docs/spec.md, Looks), tied to the Wave account
 * (`waveAccountKey`) it was asked for: each account's pages leave out its own Looks, so a page
 * kept for another account, or with no session, never shows and goes. [account] gives the
 * account now, undefined while the phone can't tell yet: then nothing kept shows, and nothing
 * is kept.
 */
export const accountKeptPage = (ports: {
  readonly stored: KeptPage;
  readonly account: () => string | null | undefined;
}): KeptPage => ({
  get: () => {
    const stored = ports.stored.get();
    const account = ports.account();
    if (stored === null || account === undefined) return null;
    const kept = keptFor(stored);
    if (kept.account === account) return kept.page;
    ports.stored.set(null);
    return null;
  },
  set: (page) => {
    const account = ports.account();
    ports.stored.set(
      page === null || account === undefined ? null : JSON.stringify({ account, page }),
    );
  },
});
