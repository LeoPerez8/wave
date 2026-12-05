/** Looks in Settings › Appearance: saving, previewing, applying and deleting them (#1788). */
export const looksEn = {
  yourLooks: "Your Looks",
  /** The card that ends the carousel and saves the current Appearance. */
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
  lookHint: "Previews it. Long-press to delete it.",
  /** The bar shown while a Look is previewed. */
  previewing: (name: string) => `Previewing ${name}`,
  saved: (name: string) => `Saved ${name}`,
  /** Save after changing an option of the applied Look (#1789). */
  update: (name: string) => `Update ${name}`,
  saveAsNew: "Save as New",
  updateQuestion: (name: string) => `Update ${name} with your changes, or save them as a new Look?`,
  updated: (name: string) => `Updated ${name}`,
  /** The applied Look's card, as TalkBack reads its check. */
  applied: "Applied",
  deleted: (name: string) => `Deleted ${name}`,
};
