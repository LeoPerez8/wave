import * as Effect from "effect/Effect";

/** One settled turn per visible request. A recycled row stops listening without
 * cancelling a download another view of the same cover may still need. */
export function visibleArtwork(
  turn: Effect.Effect<void>,
  resolve: () => Promise<string | undefined>,
  show: (uri: string) => void,
) {
  const controller = new AbortController();
  let waiting = false;
  const refresh = () => {
    if (waiting || controller.signal.aborted) return;
    waiting = true;
    const read = turn.pipe(
      Effect.andThen(
        Effect.promise(() => {
          waiting = false;
          return resolve();
        }),
      ),
    );
    void Effect.runPromise(read, { signal: controller.signal })
      .then((uri) => {
        if (uri && !controller.signal.aborted) show(uri);
      })
      .catch(() => {
        /* Cancellation or lookup failure leaves the current cover in place. */
      });
  };
  refresh();
  return { refresh, stop: () => controller.abort() };
}
