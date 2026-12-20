/** CPU used by this test thread, in milliseconds. */
export const threadMs = () => {
  const { user, system } = process.threadCpuUsage();
  return (user + system) / 1000;
};

/** Batch short operations so even Windows' coarse CPU ticks register the work. */
export const averageThreadMs = (runs: number, run: () => void) => {
  const started = threadMs();
  for (let i = 0; i < runs; i++) run();
  return (threadMs() - started) / runs;
};
