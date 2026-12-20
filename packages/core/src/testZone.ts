// Core's test files share one process (`--test-isolation=none`), so a test that
// needs the phone in another time zone sets it only while it runs and puts the
// previous one back, even on failure, leaving every other file's clock alone.
const enterZone = (zone: string) => {
  const previous = process.env.TZ;
  // Deleting TZ leaves Node on the last zone set, so going back assigns the
  // zone in use now, then removes the variable if it wasn't set.
  const inUse = Intl.DateTimeFormat().resolvedOptions().timeZone;
  process.env.TZ = zone;
  return () => {
    process.env.TZ = previous ?? inUse;
    if (previous === undefined) delete process.env.TZ;
  };
};

/** A test body run with the clock in `zone`. */
export const inZone =
  (zone: string, run: () => void | Promise<void>) => async (): Promise<void> => {
    const leave = enterZone(zone);
    try {
      await run();
    } finally {
      leave();
    }
  };

/** A value worked out with the clock in `zone`, such as a local time fixed when a file loads. */
export const zoned = <T>(zone: string, make: () => T): T => {
  const leave = enterZone(zone);
  try {
    return make();
  } finally {
    leave();
  }
};
