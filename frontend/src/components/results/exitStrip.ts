// The fix moment (#129): one line per exit whose state differs between the two runs, or
// that stays blocked. Pure, so the wording is tested once.

import type { ComparisonResult } from '../../api/types';
import type { NameOf } from './resultCopy';

export type ExitState = 'blocked' | 'clear';

export interface ExitRow {
  id: string;
  /** "Door", from the twin's name for the opening ("the door"). */
  label: string;
  before: ExitState;
  after: ExitState;
  /** "Door: blocked → clear" (words, so colour is never the only signal). */
  text: string;
}

const cap = (s: string) => s.replace(/^the /i, '').replace(/^./, (c) => c.toUpperCase());

export function exitRows(c: ComparisonResult, nameOf: NameOf): ExitRow[] {
  const before = new Set(c.diff.blockedRoutesBefore);
  const after = new Set(c.diff.blockedRoutesAfter);
  const ids = [...new Set([...before, ...after])].sort();
  return ids.map((id) => {
    const b: ExitState = before.has(id) ? 'blocked' : 'clear';
    const a: ExitState = after.has(id) ? 'blocked' : 'clear';
    const label = cap(nameOf(id));
    return { id, label, before: b, after: a, text: `${label}: ${b} → ${a}` };
  });
}
