import { inZone } from "./testZone.ts";

// Recaps use the phone's calendar. Exercise the UTC boundary without changing
// the zone while other test files load or leaving it changed for later tests.
export const inSaoPaulo = (run: () => void | Promise<void>) => inZone("America/Sao_Paulo", run);
