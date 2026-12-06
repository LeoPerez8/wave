import { readLookGalleryPage, type GalleryLook } from "@wave/core";
import { makeExternalStore, type ExternalStore } from "@wave/client/externalStore";

/**
 * The community gallery as this phone last saw it (docs/spec.md, Looks): `loading` while a page
 * is on its way, `loaded`, `offline` when the service couldn't be reached and the Looks shown
 * are the ones last loaded, and `failed` when it couldn't and none were.
 */
export interface CommunityLooks {
  readonly status: "idle" | "loading" | "loaded" | "offline" | "failed";
  readonly looks: readonly GalleryLook[];
  /** Whether another page waits. */
  readonly more: boolean;
}

export interface CommunityLooksStore extends Pick<
  ExternalStore<CommunityLooks>,
  "get" | "subscribe"
> {
  /** Loads the first page again; offline, shows the one last loaded. */
  readonly load: () => Promise<void>;
  /** Loads the page after the ones shown, when one waits. */
  readonly loadMore: () => Promise<void>;
}

/**
 * The gallery's pages, asked with [fetchPage] (the answer's text for the page [cursor] names,
 * the first for null; it throws offline). The first page is kept in [kept] for offline.
 */
export const communityLooksStore = ({
  fetchPage,
  kept,
}: {
  readonly fetchPage: (cursor: string | null) => Promise<string>;
  readonly kept: { readonly get: () => string | null; readonly set: (page: string) => void };
}): CommunityLooksStore => {
  const store = makeExternalStore<CommunityLooks>({ status: "idle", looks: [], more: false });
  let next: string | null = null;
  let loading: Promise<void> | null = null;

  const once = (work: () => Promise<void>): Promise<void> => {
    loading ??= work().finally(() => {
      loading = null;
    });
    return loading;
  };

  const ask = async (cursor: string | null) => {
    try {
      return readLookGalleryPage(await fetchPage(cursor));
    } catch {
      return null;
    }
  };

  const load = () =>
    once(async () => {
      store.update((shown) => ({ ...shown, status: "loading" }));
      const text = await fetchPage(null).catch(() => null);
      const page = text === null ? null : readLookGalleryPage(text);
      if (page !== null && text !== null) {
        kept.set(text);
        next = page.next;
        store.set({ status: "loaded", looks: page.looks, more: next !== null });
        return;
      }
      const last = kept.get();
      const keptPage = last === null ? null : readLookGalleryPage(last);
      next = null;
      store.set(
        keptPage === null
          ? { status: "failed", looks: [], more: false }
          : { status: "offline", looks: keptPage.looks, more: false },
      );
    });

  const loadMore = () =>
    once(async () => {
      const cursor = next;
      if (cursor === null) return;
      const page = await ask(cursor);
      if (page === null) return;
      next = page.next;
      // Pages follow a sort that moves as Looks are published and applied, so the next one can
      // repeat a Look shown already: it stays where it is.
      store.update((shown) => {
        const ids = new Set(shown.looks.map((each) => each.id));
        return {
          status: "loaded",
          looks: [...shown.looks, ...page.looks.filter((each) => !ids.has(each.id))],
          more: next !== null,
        };
      });
    });

  return { get: store.get, subscribe: store.subscribe, load, loadMore };
};
