export const createRetryableReadiness = (
  start: () => Promise<void>,
  onFailure: () => void,
): (() => Promise<void>) => {
  let ready: Promise<void> | undefined;

  return () => {
    if (ready === undefined) {
      const current = start().catch(() => {
        if (ready === current) ready = undefined;
        onFailure();
      });
      ready = current;
    }
    return ready;
  };
};
