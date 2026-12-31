import { createContext } from "react";

/**
 * Whether the stack page these children are in is being removed: true from that very commit on
 * (`PageArrival`). Null outside any page.
 */
export const PageLeaving = createContext<{ readonly current: boolean } | null>(null);
