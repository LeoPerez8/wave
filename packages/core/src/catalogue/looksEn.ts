/** Looks in Settings › Appearance: saving, previewing, applying and deleting them (#1788). */
export const looksEn = {
  yourLooks: "Your Looks",
  /** Your Looks' heading button, and the Current card's action: saves the current Appearance. */
  save: "Save",
  saveHint: "Saves your Appearance as a Look",
  /** The name prompt. */
  saveTitle: "Save Look",
  name: "Look name",
  nameTooLong: "Use 40 characters or fewer.",
  cancel: "Cancel",
  apply: "Apply",
  delete: "Delete",
  /** A Look's card, as TalkBack reads it. */
  look: (name: string) => `Look, ${name}`,
  lookHint: "Previews it. Long-press for more options.",
  /** The bar shown while a Look is previewed. */
  previewing: (name: string) => `Previewing ${name}`,
  saved: (name: string) => `Saved ${name}`,
  /** Save after changing an option of the applied Look (#1789). */
  update: (name: string) => `Update ${name}`,
  saveAsNew: "Save as New",
  updateQuestion: (name: string) => `Update ${name} with your changes, or save them as a new Look?`,
  updated: (name: string) => `Updated ${name}`,
  /** A card's state line (#1836): it matches the Appearance now. */
  applied: "Applied",
  /** A card's state line: this phone's applied Look, changed since. */
  changed: "Changed",
  /** A card's state line: published, neither applied nor changed. */
  publishedState: "Published",
  /** The first card of Your Looks when the Appearance matches none of them. */
  current: "Current",
  notSaved: "Not saved",
  /** The Current card, as TalkBack reads it. */
  currentLook: "Current Appearance, not saved",
  deleted: (name: string) => `Deleted ${name}`,
  /** Publishing (#1791). */
  publish: "Publish",
  unpublish: "Unpublish",
  publishTitle: "Publish Look",
  publishNotice:
    "Anyone using Wave can find and apply this Look in Community Looks. It shows your Google name and photo.",
  published: (name: string) => `Published ${name}`,
  unpublished: (name: string) => `Unpublished ${name}`,
  publishLimitTitle: "Too many published Looks",
  publishLimit: (max: number) => `You can have ${max} published Looks. Unpublish one first.`,
  /** The service refused a publish: another phone published the last one first. */
  publishRefused: (max: number) => `Not published: you already have ${max} published Looks.`,
  /** The gallery. */
  communityLooks: "Community Looks",
  seeAll: "See All",
  by: (author: string) => `By ${author}`,
  communityLook: (name: string, author: string | null) =>
    author === null ? `Look, ${name}` : `Look, ${name}, by ${author}`,
  communityHint: "Previews it.",
  galleryOffline: "Couldn't load Community Looks. Check your connection.",
  galleryEmpty: "No Looks published yet.",
  loadMore: "Load More",
  retry: "Try Again",
  loading: "Loading…",
  /** See All's one order (#1836). */
  mostApplied: "Most applied first",
};
