import type { CanvasParams } from "@wave/core";

let params: CanvasParams | null = null;
export const setCanvasParams = (value: CanvasParams): void => {
  params = value;
};
export const getCanvasParams = (): CanvasParams => {
  if (params === null) throw new Error("Canvas parameters not loaded");
  return params;
};
export const canvasLanguage = (): string => getCanvasParams().lang;
