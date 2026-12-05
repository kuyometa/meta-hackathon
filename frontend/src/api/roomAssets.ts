// The twin in the shape of `GET /rooms/{id}/assets` (#49), for the mock and the viewer.

import type { RoomAssets, RoomSession } from './types';

/** The twin in the shape of `GET /rooms/{id}/assets` (same transform, size and asset). */
export function roomAssetsFromSession(session: RoomSession): RoomAssets {
  const { width, length, height } = session.room.dimensionsM;
  return {
    apiVersion: 'v1',
    sessionId: session.sessionId,
    source: session.provenance.pipelineSource === 'user' ? 'demo' : session.provenance.pipelineSource,
    dimensionsM: { width, length, height },
    openings: session.openings.map((o) => ({ ...o })),
    objects: session.objects.map((o) => ({
      objectId: o.id,
      displayName: o.displayName,
      transform: o.transform,
      dimensionsM: o.dimensionsM,
      asset: o.asset,
    })),
  };
}
