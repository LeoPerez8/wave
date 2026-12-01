/** App storage and network adapter for the radio reader shared by Discover's mix rows. */
import { radioPages } from "@/ytmusic/radioPageRows";
import { noteRadioNow } from "@/ytmusic/candidateCatalog";
import { createCachedArtistRadioReader } from "./cachedArtistRadio";
import { artistRadio } from "./ytArtistPage";

export const mixRadioPages = radioPages;

export const readMixArtistRadio = createCachedArtistRadioReader({
  cache: mixRadioPages,
  live: artistRadio,
  note: (name, page) => noteRadioNow([name], page.songs),
});
