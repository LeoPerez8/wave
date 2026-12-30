import { homeFollowCards, boundHomeFollowSnapshot, type HomeFollowSnapshot } from "@wave/core";

/** Each refresh starts after earlier reads settle, including refreshes requested after a write. */
export const createHomeFollowReader = (
  read: (admitted?: HomeFollowSnapshot | "shows") => Promise<HomeFollowSnapshot>,
) => {
  let tail: Promise<unknown> = Promise.resolve();
  return (admitted?: HomeFollowSnapshot | "shows"): Promise<HomeFollowSnapshot> => {
    const request = tail.then(() => read(admitted));
    tail = request.catch(() => {});
    return request;
  };
};

/** Replace only tickets in the first-paint cache when release history is unavailable. */
export const withSavedTickets = (
  source: HomeFollowSnapshot,
  previous: HomeFollowSnapshot | undefined,
) =>
  boundHomeFollowSnapshot({
    ...source,
    shows: homeFollowCards(source, { now: Date.now() }).showCards,
    releases: previous?.releases ?? [],
  });
