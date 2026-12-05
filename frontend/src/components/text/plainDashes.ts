// The human never sees an em or en dash in the app (#141, 2026-12-05). App copy has none;
// text from data or the server (disclaimers, source titles, warnings, agent text) goes
// through this helper where it is rendered. The synced fixtures stay untouched.

/** " — " (spaced em or en dash) becomes ", "; any other em or en dash becomes "-". */
export function plainDashes(text: string): string;
export function plainDashes(text: string | null | undefined): string | null | undefined;
export function plainDashes(text: string | null | undefined): string | null | undefined {
  if (!text) return text;
  return text.replace(/\s+[—–]\s+/g, ', ').replace(/[—–]/g, '-');
}
