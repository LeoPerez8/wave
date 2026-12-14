import { settleScreenSwipe, SPRINGS, type NowPlayingPage } from "@wave/core";
import { makeMutable, withSpring } from "react-native-reanimated";
import { createSynchronizable, scheduleOnRN, scheduleOnUI } from "react-native-worklets";

/** A turn owns its drag, destination and completion until the next input. JS
 * follows the winning turn without starting another spring. */
export function createPageTurn(follow: (page: NowPlayingPage, at: number) => void) {
  const position = makeMutable(0);
  const target = makeMutable<NowPlayingPage>("player");
  const { revision, begin } = createMotionOwner();
  const commit = (id: number, page: NowPlayingPage, at: number) => {
    if (id === revision.getDirty()) follow(page, at);
  };
  const move = (page: NowPlayingPage, still: boolean, velocity = 0) => {
    "worklet";
    const id = begin();
    const to = page === "queue" ? 1 : 0;
    target.set(page);
    position.set(still ? to : withSpring(to, { ...SPRINGS.settle, velocity }));
    scheduleOnRN(commit, id, page, performance.now());
  };
  const release = (
    id: number,
    from: NowPlayingPage,
    translationX: number,
    velocityX: number,
    width: number,
    still: boolean,
  ) => {
    "worklet";
    if (id !== revision.getDirty()) return;
    const to = width > 0 ? settleScreenSwipe({ from, translationX, velocityX, width }) : from;
    move(to, still, width > 0 ? -velocityX / width : 0);
  };
  const back = (still: boolean) => {
    "worklet";
    if (target.get() === "queue" || position.get() > 0) {
      move("player", still);
      return "player";
    }
    begin();
    return "close";
  };
  return { position, target, revision, begin, move, release, back };
}

function createMotionOwner() {
  const revision = createSynchronizable(0, { fixedType: true });
  const begin = () => {
    "worklet";
    const next = revision.getDirty() + 1;
    revision.setBlocking(next);
    return next;
  };
  return { revision, begin };
}

/** A new gesture or screen request supersedes even a spring that already
 * finished on UI but hasn't delivered its completion to React yet. */
export function createRelatedMotion(rested: (open: boolean) => void) {
  const { revision, begin } = createMotionOwner();
  const position = makeMutable(0);
  // A settled panel hides the player Activity. A closed one is unmounted.
  // Only a commit with both present can safely show an intermediate frame.
  const ready = createSynchronizable(false, { fixedType: true });
  const held = makeMutable<{ id: number; value: number } | null>(null);
  const current = (id: number) => {
    "worklet";
    return revision.getDirty() === id;
  };
  const catchUp = () => {
    "worklet";
    const last = held.get();
    if (!last || !ready.getDirty()) return;
    held.set(null);
    if (current(last.id)) position.set(last.value);
  };
  let pending: (() => void) | null = null;
  const setReady = (value: boolean) => {
    ready.setBlocking(value);
    if (!value) return;
    const present = pending;
    pending = null;
    present?.();
    scheduleOnUI(catchUp);
  };
  const drag = (id: number, value: number) => {
    "worklet";
    if (!current(id)) return;
    const next = Math.min(1, Math.max(0, value));
    if (!ready.getDirty()) {
      held.set({ id, value: next });
      return;
    }
    // A live update can beat the scheduled catch-up to the UI thread.
    if (held.get()) held.set(null);
    position.set(next);
  };
  const endDrag = (id: number) => {
    "worklet";
    // Drop the held frame before JS gets the release or cancellation.
    if (held.get()?.id === id) held.set(null);
  };
  const finish = (id: number, open: boolean) => {
    if (current(id)) rested(open);
  };
  const move = (open: boolean, velocity: number, slide: boolean) => {
    const id = begin();
    pending = null;
    const to = open ? 1 : 0;
    if (!slide) {
      position.set(to);
      finish(id, open);
      return;
    }
    const present = () => {
      if (!current(id)) return;
      position.set(
        withSpring(to, { ...SPRINGS.settle, velocity }, (finished) => {
          if (finished === true) scheduleOnRN(finish, id, open);
        }),
      );
    };
    if (ready.getDirty()) present();
    else pending = present;
  };
  return { begin, current, position, drag, endDrag, move, setReady };
}
