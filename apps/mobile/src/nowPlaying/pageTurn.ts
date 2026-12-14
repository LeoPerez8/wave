import { settleScreenSwipe, SPRINGS, type NowPlayingPage } from "@wave/core";
import { makeMutable, withSpring } from "react-native-reanimated";
import { createSynchronizable, scheduleOnRN } from "react-native-worklets";

/** A turn owns its drag, destination and completion until the next input. JS
 * follows the winning turn without starting another spring. */
export function createPageTurn(follow: (page: NowPlayingPage, at: number) => void) {
  const position = makeMutable(0);
  const target = makeMutable<NowPlayingPage>("player");
  const revision = createSynchronizable(0, { fixedType: true });
  const begin = () => {
    "worklet";
    const next = revision.getDirty() + 1;
    revision.setBlocking(next);
    return next;
  };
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
