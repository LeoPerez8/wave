/**
 * When Home's mix rows re-rank their saved mixes at Discover's sliders
 * (#1564). A row re-ranks when the sliders differ from those its saved mixes
 * were ranked at, which are kept with them, so mixes loaded at startup don't
 * re-rank on Home's first focus. One re-rank at a time per row: one asked for
 * while it or a build goes on runs after it, when still needed. A re-rank
 * that fails isn't tried again at the same sliders until the next launch;
 * moving them tries again. Kept free of React Native for the Node tests.
 */
import type { MixSliders } from "@wave/core";

/** What a re-rank made: the mixes and the sliders it ranked them at, or nothing. */
export type MixRerankOutcome<M> =
  | { readonly ranked: true; readonly mixes: M; readonly sliders: MixSliders }
  | { readonly ranked: false };

export interface MixRerankDeps<Id, M> {
  /** Whether Home builds [id]'s row now. */
  readonly buildable: (id: Id) => boolean;
  readonly slidersNow: () => MixSliders;
  /** [id]'s saved mixes; a build or a refresh replaces them with a new value. */
  readonly saved: (id: Id) => M | null;
  /** Whether a build of [id] goes on. */
  readonly building: (id: Id) => boolean;
  /** The sliders [id]'s saved mixes were last ranked at, kept with them; null: not known. */
  readonly rankedWith: {
    readonly get: (id: Id) => MixSliders | null;
    readonly set: (id: Id, sliders: MixSliders | null) => void;
  };
  /** Ranks [saved] again at the sliders now. */
  readonly rank: (id: Id, saved: M) => Promise<MixRerankOutcome<M>>;
  /** Saves re-ranked [mixes] as [id]'s, in place of those they were ranked from. */
  readonly save: (id: Id, mixes: M) => void;
}

/** Whether two settings of the sliders are the same. */
export const sameSliders = (a: MixSliders | null, b: MixSliders): boolean =>
  a !== null && a.faithfulness === b.faithfulness && a.popularity === b.popularity;

export const createMixReranker = <Id, M>(deps: MixRerankDeps<Id, M>) => {
  const rows = new Map<Id, { reranking: boolean; again: boolean; failedAt: MixSliders | null }>();
  const rowOf = (id: Id) => {
    let row = rows.get(id);
    if (row === undefined) {
      row = { reranking: false, again: false, failedAt: null };
      rows.set(id, row);
    }
    return row;
  };

  const rerank = (id: Id): void => {
    if (!deps.buildable(id)) return;
    const row = rowOf(id);
    if (deps.building(id) || row.reranking) {
      row.again = true;
      return;
    }
    const saved = deps.saved(id);
    const now = deps.slidersNow();
    if (saved === null || sameSliders(deps.rankedWith.get(id), now)) return;
    // It failed at these sliders this launch: trying on every focus would cost as much each time.
    if (sameSliders(row.failedAt, now)) return;
    row.reranking = true;
    void deps
      .rank(id, saved)
      .then(
        (outcome) => {
          if (!outcome.ranked) {
            row.failedAt = now;
            return;
          }
          // A build, a refresh or an Undo saved others meanwhile: they say what they're ranked at.
          if (deps.saved(id) !== saved) {
            row.again = true;
            return;
          }
          row.failedAt = null;
          if (outcome.mixes !== saved) deps.save(id, outcome.mixes);
          // Unchanged or not, the saved mixes are what the sliders now rank.
          deps.rankedWith.set(id, outcome.sliders);
        },
        () => {
          row.failedAt = now;
        },
      )
      .finally(() => {
        row.reranking = false;
        afterward(id);
      });
  };

  /** After a build or a re-rank: the re-rank asked for meanwhile. */
  const afterward = (id: Id): void => {
    const row = rowOf(id);
    if (!row.again) return;
    row.again = false;
    rerank(id);
  };

  return {
    /** Re-ranks [id]'s saved mixes at the sliders now, unless they're ranked at them already. */
    rerank,
    /** A build or a refresh of [id] ended. */
    afterward,
    /** [id]'s mixes were saved by a build, a refresh or an Undo, ranked at [sliders] (null: not known). */
    saved: (id: Id, sliders: MixSliders | null): void => {
      rowOf(id).failedAt = null;
      deps.rankedWith.set(id, sliders);
    },
  };
};
