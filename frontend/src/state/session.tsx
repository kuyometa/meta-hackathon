// In-memory session store (#111): the latest twin, run, agent analysis and the fixes
// tried, for the Reports tab. React context only (no package); nothing is persisted.
// Without a provider the hooks are no-ops, so screens stay testable on their own.

import { createContext, useContext, useMemo, useState, type ReactNode } from 'react';

import type {
  ComparisonResult,
  ModuleRunRequest,
  ModuleRunResult,
  RoomSession,
  SafetyAnalysis,
} from '../api/types';

export interface SessionState {
  twin: RoomSession | null;
  request: ModuleRunRequest | null;
  run: ModuleRunResult | null;
  /** The analysis of `run` (dropped when a new run arrives). */
  analysis: SafetyAnalysis | null;
  /** Fixes tried against `run`, newest last, one per intervention set. */
  compares: ComparisonResult[];
}

export interface SessionStore extends SessionState {
  recordTwin: (twin: RoomSession) => void;
  recordRun: (request: ModuleRunRequest, run: ModuleRunResult) => void;
  /** The analysis the Agent screen shows for run `runId`. */
  recordAnalysis: (analysis: SafetyAnalysis, runId: string) => void;
  recordCompare: (comparison: ComparisonResult) => void;
}

export const EMPTY_SESSION: SessionState = {
  twin: null,
  request: null,
  run: null,
  analysis: null,
  compares: [],
};

const key = (c: ComparisonResult) => JSON.stringify(c.withInterventions.interventions);

/** Pure transitions, tested without React. */
export const sessionReducers = {
  twin: (s: SessionState, twin: RoomSession): SessionState =>
    // A different room invalidates the run and everything derived from it.
    s.twin && s.twin.sessionId !== twin.sessionId ? { ...EMPTY_SESSION, twin } : { ...s, twin },
  run: (s: SessionState, request: ModuleRunRequest, run: ModuleRunResult): SessionState =>
    s.run?.runId === run.runId
      ? s.request === request
        ? s // nothing new: no re-render
        : { ...s, request }
      : { ...s, request, run, analysis: null, compares: [] },
  analysis: (s: SessionState, analysis: SafetyAnalysis, runId: string): SessionState =>
    // Kept only for the run it was shown with.
    s.analysis === analysis || !s.run || s.run.runId !== runId ? s : { ...s, analysis },
  compare: (s: SessionState, c: ComparisonResult): SessionState => {
    const run = s.run ?? c.baseline;
    if (c.baseline.runId !== run.runId && s.run) {
      // A compare from another baseline starts a new story.
      return { ...s, run: c.baseline, analysis: null, compares: [c] };
    }
    const rest = s.compares.filter((x) => key(x) !== key(c));
    return { ...s, run, compares: [...rest, c] };
  },
};

const noop = () => {};
const Ctx = createContext<SessionStore>({
  ...EMPTY_SESSION,
  recordTwin: noop,
  recordRun: noop,
  recordAnalysis: noop,
  recordCompare: noop,
});

export function SessionProvider({ children, initial }: { children: ReactNode; initial?: Partial<SessionState> }) {
  const [state, setState] = useState<SessionState>({ ...EMPTY_SESSION, ...initial });
  // Stable recorders, so screens can list them as effect dependencies.
  const actions = useMemo(
    () => ({
      recordTwin: (t: RoomSession) => setState((s) => sessionReducers.twin(s, t)),
      recordRun: (q: ModuleRunRequest, r: ModuleRunResult) => setState((s) => sessionReducers.run(s, q, r)),
      recordAnalysis: (a: SafetyAnalysis, runId: string) => setState((s) => sessionReducers.analysis(s, a, runId)),
      recordCompare: (c: ComparisonResult) => setState((s) => sessionReducers.compare(s, c)),
    }),
    [],
  );
  const store = useMemo<SessionStore>(() => ({ ...state, ...actions }), [state, actions]);
  return <Ctx.Provider value={store}>{children}</Ctx.Provider>;
}

export function useSession(): SessionStore {
  return useContext(Ctx);
}
