/** Only the opted-in worker subscribes. A queue update never waits for a read or request. */
const paths = new Set<string>();
const videos = new Set<string>();
let wake: (() => void) | undefined;

export const soundDemand = {
  listen(schedule: (turn: () => void) => void, run: () => void) {
    let queued = false;
    const notify = () => {
      if (queued) return;
      queued = true;
      schedule(() => {
        queued = false;
        if (wake === notify) run();
      });
    };
    wake = notify;
    return () => {
      if (wake !== notify) return;
      wake = undefined;
      paths.clear();
      videos.clear();
    };
  },
  fix(songs: readonly { readonly path: string }[] = []) {
    if (!wake) return;
    for (const song of songs) paths.add(song.path);
    wake();
  },
  videos(ids: readonly string[]) {
    if (!wake) return;
    for (const id of ids) if (id) videos.add(id);
    if (videos.size) wake();
  },
  take() {
    const demand = { paths: [...paths], videos: [...videos] };
    paths.clear();
    videos.clear();
    return demand;
  },
};
