// The recorded rooms the offline app can show (#195): the bedroom (demo-v3) and the office
// lobby (demo-lobby). Each brings its twin, its earthquake runs at every slider stop, its
// Child Safety and Accessibility runs, and its advice (Glimmer's recordings exist only for
// the bedroom; everything else is labelled rule-based).

import { accessibility, accessibilityAdvice, accessibilityLobby, accessibilityLobbyAdvice } from './accessibility';
import { childSafety, childSafetyAdvice, childSafetyLobby, childSafetyLobbyAdvice } from './childSafety';
import { demoLobby } from './demoLobby';
import type { DemoRoomData } from './demoRoomData';
import { demoV3 } from './demoV3';
import { recordedAnalysis } from './demoV3Glimmer';
import type { ModuleRunRequest, ModuleRunResult, SafetyAnalysis } from './types';

export type DemoRoomId = 'bedroom' | 'lobby';

interface RuleCheck {
  requests: { baseline: ModuleRunRequest; fixed: ModuleRunRequest };
  runs: { baseline: ModuleRunResult; fixed: ModuleRunResult };
  advice: SafetyAnalysis;
}

export interface DemoRoom {
  id: DemoRoomId;
  /** Shown on the room choice (#195). */
  title: string;
  earthquake: DemoRoomData;
  childSafety: RuleCheck;
  accessibility: RuleCheck;
  /** Muse Glimmer's recorded advice for this run, if there is one. */
  glimmer: (runId: string) => SafetyAnalysis | null;
}

export const DEMO_ROOMS: readonly DemoRoom[] = [
  {
    id: 'bedroom',
    title: 'Bedroom',
    earthquake: demoV3,
    childSafety: { ...childSafety, advice: childSafetyAdvice },
    accessibility: { ...accessibility, advice: accessibilityAdvice },
    glimmer: recordedAnalysis,
  },
  {
    id: 'lobby',
    title: 'Office lobby',
    earthquake: demoLobby,
    childSafety: { ...childSafetyLobby, advice: childSafetyLobbyAdvice },
    accessibility: { ...accessibilityLobby, advice: accessibilityLobbyAdvice },
    glimmer: () => null,
  },
];

export function demoRoomById(id: DemoRoomId | undefined): DemoRoom {
  return DEMO_ROOMS.find((r) => r.id === id) ?? DEMO_ROOMS[0];
}

/** The recorded room for a session; no session means the bedroom (the app's default). */
export function demoRoomFor(sessionId: string | null | undefined): DemoRoom | undefined {
  if (!sessionId) return DEMO_ROOMS[0];
  return DEMO_ROOMS.find((r) => r.earthquake.sessionId === sessionId);
}
