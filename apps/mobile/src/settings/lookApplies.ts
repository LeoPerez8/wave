import { isLookApplierId } from "@wave/core";

/** The sync service's route that records an apply of a community Look. */
const APPLY_PATH = "/v1/looks/apply";

const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";

/** A new random applier id: 24 letters and digits. */
const newApplierId = (): string => {
  const bytes = new Uint8Array(24);
  const crypto = (globalThis as { crypto?: { getRandomValues?: (a: Uint8Array) => Uint8Array } })
    .crypto;
  if (crypto?.getRandomValues !== undefined) crypto.getRandomValues(bytes);
  else for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
  return Array.from(bytes, (byte) => ALPHABET[byte % ALPHABET.length]).join("");
};

/**
 * Records a tap of Apply on the community Look with gallery id [id], for Popular
 * (docs/spec.md, Looks): signed in, by the Wave account, with the session; signed out, by a
 * random id this phone keeps for this alone ([applierId]) and sends nowhere else. Sent once;
 * offline or refused, the apply is dropped. Never rejects.
 */
export const lookApplyRecorder =
  (ports: {
    readonly signedIn: () => Promise<boolean>;
    readonly sendWithSession: (path: string, body: string) => Promise<unknown>;
    readonly sendSignedOut: (path: string, body: string) => Promise<unknown>;
    readonly applierId: {
      readonly get: () => string | null;
      readonly set: (id: string) => void;
    };
  }) =>
  async (id: string): Promise<void> => {
    try {
      if (await ports.signedIn()) {
        await ports.sendWithSession(APPLY_PATH, JSON.stringify({ look: id }));
        return;
      }
      let applier = ports.applierId.get();
      if (!isLookApplierId(applier)) {
        applier = newApplierId();
        ports.applierId.set(applier);
      }
      await ports.sendSignedOut(APPLY_PATH, JSON.stringify({ look: id, applier }));
    } catch {
      // Popular only loses one apply.
    }
  };
