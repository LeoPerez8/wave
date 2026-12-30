import type { OverlayRect } from "@wave/core";

/** Where a waiting request's row is, asked while it shows; its last place once it has gone. */
type Place = () => OverlayRect | undefined;

const places = new Map<string, Place>();

/** The row of request [id] shows at [place]. Returns what its unmounting calls. */
export const requestShows = (id: string, place: Place): (() => void) => {
  places.set(id, place);
  return () => {
    if (places.get(id) !== place) return;
    const last = place();
    places.set(id, () => last);
  };
};

/** Its row left some other way (a swipe): its song just comes in where it goes. */
export const requestSwiped = (id: string): void => void places.delete(id);

/** Where request [id] was as it was accepted. */
export const requestPlace = (id: string): OverlayRect | undefined => places.get(id)?.();

/** Forgets the rows of requests no longer [waiting]. */
export const forgetRequests = (waiting: readonly { readonly id: string }[]): void => {
  for (const id of places.keys())
    if (!waiting.some((request) => request.id === id)) places.delete(id);
};
