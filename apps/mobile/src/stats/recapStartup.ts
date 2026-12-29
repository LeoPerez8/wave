const shortDelays = [1000, 5000, 30_000];
const retryDelays = [...shortDelays, 60_000, 120_000];

/** Share one startup across callers, including while the player waits to retry. */
export const recapStartup = (start: () => Promise<void>, report: (error: unknown) => void) => {
  let started: Promise<void> | undefined;
  const run = async () => {
    for (let failures = 0; ; failures++) {
      try {
        await start();
        return;
      } catch (error) {
        if (failures === shortDelays.length) report(error);
        const delay = retryDelays[failures] ?? 300_000;
        await new Promise<void>((resolve) => setTimeout(resolve, delay));
      }
    }
  };
  return () => (started ??= run());
};
