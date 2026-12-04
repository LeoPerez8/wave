import type { OnlineToggleForm } from "@wave/core";

/**
 * Where Search's Library | Online toggle goes, from the form Core's
 * `listActionsForms` fits beside the field: beside it while its labels fit,
 * otherwise on its own line under it, still labelled, so it never shrinks to
 * the icons alone and reads as the same segmented control as Stats' periods.
 * Null until measured.
 */
export const searchToggleLine = (form: OnlineToggleForm | null): "beside" | "below" | null =>
  form === null ? null : form === "labelled" ? "beside" : "below";
