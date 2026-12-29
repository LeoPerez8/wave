/** Share one startup across callers, including while the player waits to retry. */
export const recapStartup = (start: () => Promise<void>) => {
  let started: Promise<void> | undefined;
  const run = async () => {
    for (const delay of [1000, 5000, 30_000]) {
      try {
        await start();
        return;
      } catch {
        await new Promise<void>((resolve) => setTimeout(resolve, delay));
      }
    }
    await start();
  };
  return () => (started ??= run());
};
