// Which demo room the app uses (#155): demo-v3 everywhere. The older fixtures stay for
// tests and for sessions that name them explicitly.

import { demoV3 } from './demoV3';
import { fixtures } from './fixtures';
import type { RoomSession } from './types';

export const DEMO_SESSION_ID = demoV3.sessionId;

export function isDemoSession(sessionId: string | null | undefined): boolean {
  return !sessionId || sessionId === DEMO_SESSION_ID;
}

/** demo-v3 as the app bundles it: recorded once, so `cached`, never `live`. */
export function demoTwin(): RoomSession {
  const t = JSON.parse(JSON.stringify(demoV3.room)) as RoomSession;
  t.provenance.pipelineSource = 'cached';
  return t;
}

/**
 * The bundled twin for a session, for object names and the room summary. An unknown
 * (live) session gets an empty twin, so ids show instead of another room's names.
 */
export function bundledTwin(sessionId: string | null | undefined): RoomSession {
  if (isDemoSession(sessionId)) return demoTwin();
  if (sessionId === fixtures.scannedRoom.sessionId) return fixtures.scannedRoom;
  if (sessionId === fixtures.demoRoom.sessionId) return fixtures.demoRoom;
  return {
    ...fixtures.demoRoom,
    sessionId: sessionId!,
    room: { ...fixtures.demoRoom.room, name: 'Your room' },
    objects: [],
    openings: [],
    provenance: { pipelineSource: 'live', createdAt: '' },
  };
}
