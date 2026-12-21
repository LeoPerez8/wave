export type CoverChoice = "retry" | "share" | "cancel";

/** One preview, one export at a time. Artist posters can have no lead cover. */
export function coverCapture() {
  let generation = 0;
  let pending = 0;
  let ready = true;
  let wake: (() => void) | undefined;
  const check = () => {
    if (ready && pending === 0) wake?.();
  };
  return {
    add: () => {
      pending++;
    },
    settle: () => {
      pending--;
      check();
    },
    onReady: (uri: string | undefined) => {
      ready = uri !== undefined;
      check();
    },
    cancel: () => {
      generation++;
      wake?.();
    },
    async prepare(ask: () => Promise<CoverChoice>, retry: () => void) {
      const attempt = generation;
      while (true) {
        if (ready && pending === 0) return true;
        await new Promise<void>((resolve) => {
          const timer = setTimeout(resolve, 3000);
          wake = () => {
            clearTimeout(timer);
            resolve();
          };
        });
        wake = undefined;
        if (attempt !== generation) return false;
        if (ready) return true;
        const choice = await ask();
        if (attempt !== generation || choice === "cancel") return false;
        if (choice === "share" || ready) return true;
        retry();
      }
    },
  };
}
