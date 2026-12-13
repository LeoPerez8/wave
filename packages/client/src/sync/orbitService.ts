/**
 * The sync service's public orbit routes for the app (Other orbits, spec #1965): the
 * account's own summary, kept or taken off, and the other accounts' summaries Home's Other
 * orbits shows, with who of them is listening now (spec #2134). They go through the collaborative playlists' transport (`collaborationService`),
 * which holds the session and sends only the requests Core's `isCollaborationRequest` takes.
 * Each call resolves to what it came to and rejects only for a bug.
 */
import {
  listeningCall,
  orbitsCall,
  putOrbitCall,
  removeOrbitCall,
  type CollaborationResult,
  type OrbitSummary,
  type ServedListening,
  type ServedOrbit,
} from "@wave/core";

import { sendCollaborationCall, type CollaborationTransport } from "./collaborationService.ts";

export interface OrbitService {
  /** Makes [summary] the account's public orbit, replacing the one the service kept. */
  readonly put: (summary: OrbitSummary) => Promise<CollaborationResult<null>>;
  /** Takes the account's orbit off the service: nobody is served it any more. */
  readonly remove: () => Promise<CollaborationResult<null>>;
  /** The other accounts' orbits built in the last 14 days, with who each is. */
  readonly list: () => Promise<CollaborationResult<readonly ServedOrbit[]>>;
  /** The other public accounts' last starts from the last hour, with the service's time. */
  readonly listening: () => Promise<CollaborationResult<ServedListening>>;
}

export const orbitService = (transport: CollaborationTransport): OrbitService => ({
  put: (summary) => sendCollaborationCall(transport, putOrbitCall(summary)),
  remove: () => sendCollaborationCall(transport, removeOrbitCall()),
  list: () => sendCollaborationCall(transport, orbitsCall()),
  listening: () => sendCollaborationCall(transport, listeningCall()),
});
