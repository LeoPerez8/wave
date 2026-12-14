import { createContext } from "react";

import type { DiscoverMixesSection } from "@wave/core";
import type { MagicQueueSection } from "./magicQueueSection";

export const ArtistMixesContext = createContext<DiscoverMixesSection | null>(null);
export const MagicQueueContext = createContext<MagicQueueSection | null>(null);
