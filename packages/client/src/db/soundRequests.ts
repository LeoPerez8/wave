/** Process-local attempts, including retries. Capture reads only the delta while picking. */
let attempts = 0;
export const noteSoundRequest = () => {
  attempts++;
};
export const soundRequestCount = () => attempts;
