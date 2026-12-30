let carriesUntil = 0;

/** A skip swipe moves the mini player's song for [ms] from now. */
export const swipeCarriesFor = (ms: number, now = performance.now()): void => {
  carriesUntil = now + ms;
};

/** Whether a skip swipe is moving the song, its lines included, so they don't fade as well. */
export const swipeCarries = (now = performance.now()): boolean => now < carriesUntil;
