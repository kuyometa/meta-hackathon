import { useMemo } from 'react';

import { bundledTwin } from '../api/demo';
import type { RoomSession } from '../api/types';
import { useSession } from './session';

/** The twin for a session: given, else the one saved in this app session, else bundled. */
export function useTwin(sessionId: string, given?: RoomSession): RoomSession {
  const { twin: stored } = useSession();
  return useMemo(() => {
    if (given) return given;
    if (stored && stored.sessionId === sessionId) return stored;
    return bundledTwin(sessionId);
  }, [given, stored, sessionId]);
}
