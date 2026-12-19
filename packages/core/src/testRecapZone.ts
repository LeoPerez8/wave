import { test } from "node:test";

// Recaps use the phone's calendar. Exercise the UTC boundary without changing
// the zone while other test files load or leaving it changed for later tests.
export const testInSaoPaulo = (name: string, run: () => void | Promise<void>) =>
  test(name, async () => {
    const previous = process.env.TZ;
    try {
      process.env.TZ = "America/Sao_Paulo";
      await run();
    } finally {
      if (previous === undefined) delete process.env.TZ;
      else process.env.TZ = previous;
    }
  });
