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
  /** The Save sheet (#1837): the name it suggests (Core's `suggestedLookName`) and the field's limit. */
  suggestedName: (number: number) => `Look ${number}`,
  nameLimit: "Up to 40 characters",
  publishToo: "Publish Too",
  publishTooLine: "Anyone using Wave will be able to apply it",
  cancel: "Cancel",
  apply: "Apply",
  delete: "Delete",
  /** A Look's card, as TalkBack reads it. */
  look: (name: string) => `Look, ${name}`,
  lookHint: "Previews it. Long-press for more options.",
  /** The bar shown while a Look is previewed. */
  previewing: (name: string) => `Previewing ${name}`,
  /** The floating preview bar (#1839, Core's `lookPreviewBar`). */
  preview: "Preview",
  previewBy: (author: string) => `Preview · by ${author}`,
  returnToAppearance: "Returns to Appearance",
  returnToCommunity: "Returns to Community Looks",
  cancelPreview: "Cancel Preview",
  moreActions: "More Actions",
  saved: (name: string) => `Saved ${name}`,
  /** Save after changing an option of the applied Look (#1789). */
  update: (name: string) => `Update ${name}`,
  saveAsNew: "Save as New",
  updateQuestion: (name: string) => `Update ${name} with your changes, or save them as a new Look?`,
  updated: (name: string) => `Updated ${name}`,
  /** The Changed notice under Your Looks (#1837, Core's `lookChangedNotice`). */
  youChanged: (name: string) => `You changed ${name}`,
  /** The option groups it names, in order. */
  groups: {
    mode: "Mode",
    theme: "Theme",
    pageGradient: "Colour at the Top",
    glass: "Glass",
    icon: "Icon",
  },
  /** [groups]: the names above, in order, at least one. */
  differs: (groups: readonly string[]) =>
    groups.length === 1
      ? `${groups[0]} differs from the saved Look.`
      : `${groups.slice(0, -1).join(", ")} and ${groups.at(-1)} differ from the saved Look.`,
  undoChanges: "Undo Changes",
  undoHint: "Applies the saved Look again",
  alsoInCommunity: "Also updates it in Community Looks.",
  /** A card's state line (#1836): it matches the Appearance now. */
  applied: "Applied",
  /** A card's state line: this phone's applied Look, changed since. */
  changed: "Changed",
  /** A card's state line: published, neither applied nor changed. */
  publishedState: "Published",
  /** The first card of Your Looks when the Appearance matches none of them. */
  current: "Current",
  notSaved: "Not saved",
  /** The fixed sample song every Look's card draws (#2376), short enough for its line. */
  sampleTitle: "Sunrise",
  /** The Current card, as TalkBack reads it. */
  currentLook: "Current Appearance, not saved",
  deleted: (name: string) => `${name} deleted`,
  /** Publishing (#1791). */
  publish: "Publish",
  unpublish: "Unpublish",
  publishNotice:
    "Anyone using Wave can find and apply this Look in Community Looks. It shows your Google name and photo.",
  published: (name: string) => `Published ${name}`,
  unpublished: (name: string) => `Unpublished ${name}`,
  publishLimit: (max: number) => `You can have ${max} published Looks. Unpublish one first.`,
  /** The Publish sheet (#1838): its heading, and how many of the account's Looks are published. */
  publishLook: (name: string) => `Publish ${name}`,
  publishedCount: (count: number, max: number) => `${count} of ${max} published`,
  /** A Look's menu (#1838). */
  updateWithCurrent: "Update with Current Appearance",
  rename: "Rename",
  renameTitle: "Rename Look",
  renamed: (name: string) => `Renamed ${name}`,
  undo: "Undo",
  /** A community Look's menu. */
  byAuthor: (author: string) => `by ${author}`,
  saveCopy: "Save to My Looks",
  savedCopy: (name: string) => `${name} saved to your Looks`,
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
