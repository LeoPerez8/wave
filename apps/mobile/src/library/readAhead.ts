type Read = (id: number) => void;

const reads: { artist?: Read; genre?: Read; playlist?: Read } = {};

/** Says how the read of a page is started (`hooks.ts`, which the routes can't import). */
export const readsAhead = (page: keyof typeof reads, read: Read): void => {
  reads[page] = read;
};

/**
 * Starts the read of [page] [id] in the tap that opens it: mounting the page can take longer than
 * reading what it shows (#3358).
 */
export const readAhead = (page: keyof typeof reads, id: number): void => reads[page]?.(id);
