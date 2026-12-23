/** The player controls a Recap needs from the queue loan. */
export interface RecapMusicQueueLoan<Track> {
  readonly play: (track: Track) => Promise<void>;
  readonly giveBack: () => Promise<void>;
}

/** Keeps mute scoped to the queue loan and the loan scoped to the whole Recap. */
export function createRecapMusicLoan<Track>(options: {
  readonly muted: boolean;
  readonly borrow: () => Promise<RecapMusicQueueLoan<Track>>;
  readonly setMuted: (muted: boolean) => Promise<void>;
  readonly pause: () => Promise<void>;
  readonly resume: () => Promise<void>;
}) {
  let loan: RecapMusicQueueLoan<Track> | null = null;
  let muted = options.muted;
  let hasPlayableSong = false;
  let left = false;

  return {
    /**
     * The Recap left the screen: the steps still waiting do nothing until `close`, so they can't
     * take the player from what was played since (Shuffle Favorites of Wave's icon).
     */
    leave: () => {
      left = true;
    },

    setMuted: async (next: boolean) => {
      muted = next;
      if (left) return;
      if (loan !== null) await options.setMuted(muted);
    },

    play: async (track: Track, paused: boolean) => {
      if (left) return;
      if (loan === null) {
        loan = await options.borrow();
        await options.setMuted(muted);
        if (left) return;
      }
      await loan.play(track);
      hasPlayableSong = true;
      if (paused) await options.pause();
    },

    /** A silent slide pauses the Recap song but holds the queue until close. */
    silent: async () => {
      hasPlayableSong = false;
      if (left) return;
      if (loan !== null) await options.pause();
    },

    hold: async (paused: boolean) => {
      if (left || loan === null || !hasPlayableSong) return;
      if (paused) await options.pause();
      else await options.resume();
    },

    /** Queue give-back pauses/restores the owner's player before mute is cleared. */
    close: async () => {
      left = false;
      const lent = loan;
      if (lent === null) return;
      loan = null;
      hasPlayableSong = false;
      try {
        await lent.giveBack();
      } finally {
        await options.setMuted(false);
      }
    },
  };
}
