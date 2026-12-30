type Scheduler = (run: () => void, name: string) => () => void;
type Waiting = {
  readonly run: () => void;
  readonly name: string;
  cancelled: boolean;
  cancel?: () => void;
};

let scheduler: Scheduler | undefined;
const waiting = new Set<Waiting>();

/** Connects the lightweight turn facade to the app's background scheduler. */
export const installWhenFreeScheduler = (next: Scheduler): void => {
  scheduler = next;
  for (const task of waiting) {
    waiting.delete(task);
    if (!task.cancelled) task.cancel = next(task.run, task.name);
  }
};

/** Schedules named cleanup on the shared free-turn scheduler once it is available. */
export const scheduleWhenFree = (run: () => void, name: string): (() => void) => {
  const task: Waiting = { run, name, cancelled: false };
  const cancel = (): void => {
    task.cancelled = true;
    task.cancel?.();
    waiting.delete(task);
  };
  if (scheduler === undefined) waiting.add(task);
  else task.cancel = scheduler(run, name);
  return cancel;
};
