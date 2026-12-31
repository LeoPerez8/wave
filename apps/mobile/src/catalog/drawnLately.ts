/** About as many row covers as Android keeps decoded in memory. */
const KEPT = 150;

/** The addresses of the pictures drawn last, the oldest first. */
const drawn = new Set<string>();

/** The picture at [address] has just been drawn. */
export const rememberDrawn = (address: string): void => {
  drawn.delete(address);
  drawn.add(address);
  if (drawn.size > KEPT) drawn.delete(drawn.values().next().value!);
};

/** Whether the picture at [address] is likely still decoded in memory, so it shows at once. */
export const drawnLately = (address: string | undefined): boolean =>
  address !== undefined && drawn.has(address);
