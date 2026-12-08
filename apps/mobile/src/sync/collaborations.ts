import { collaborationService } from "@wave/client/sync/collaborationService";
import { orbitService } from "@wave/client/sync/orbitService";
import { WaveAccount } from "@/native/waveAccount";

/**
 * The sync service's collaborative-playlist routes on the phone (`@wave/client`'s
 * `collaborationService`), sent by the native module with the session JS never sees, as the
 * account's push and pull are.
 */
export const collaborations = collaborationService(WaveAccount);

/** The sync service's public orbit routes on the phone (Other orbits, spec #1965), sent the same way. */
export const orbits = orbitService(WaveAccount);
