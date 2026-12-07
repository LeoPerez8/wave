/**
 * Prototype for #1689: a large cover's corner radius in proportion to its side, so it reads like
 * a 136dp tile's 6dp corner at any size (the ticket puts the real rule in Core's radius tokens).
 */
export const largeCoverRadius = (side: number): number => Math.max(6, Math.round((side * 6) / 136));
