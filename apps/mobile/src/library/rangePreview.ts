import type { ListSelection } from "@/selection/useListSelection";

export const useRangeOptions = (shown: readonly number[], searching: boolean) => ({ shown, searching });
export function useRangePreview(_list: ListSelection<number>, _ids: readonly number[], _ready: boolean): void {}
