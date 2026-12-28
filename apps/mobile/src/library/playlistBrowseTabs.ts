export type PlaylistBrowseTab = "personal" | "smart";

/** Personal playlists come first; both tabs remain available when either list is empty. */
export const playlistBrowseTabs = (labels: { personal: string; smart: string }) =>
  [
    { id: "personal", label: labels.personal },
    { id: "smart", label: labels.smart },
  ] as const;
