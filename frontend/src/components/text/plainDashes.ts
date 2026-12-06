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

/**
 * A source title as shown: a trailing "(… placeholder …)" note (any case) is dropped, so
 * a draft title from the server or fixtures never reaches the screen, then dashes go.
 */
export function sourceTitle(title: string): string {
  return plainDashes(title.replace(/\s*\([^()]*placeholder[^()]*\)\s*$/i, '').trim());
}

/** "Title (Publisher)", without the publisher when the title already names it. */
export function sourceLine(title: string, publisher: string): string {
  const t = sourceTitle(title);
  return publisher && !t.toLowerCase().includes(publisher.toLowerCase()) ? `${t} (${publisher})` : t;
}

/**
 * A recommendation's uncertainty as shown (#161). Recorded model text is kept as written,
 * but an empty value, "." or "none" hides the line, and a bare level word reads "Low".
 */
export function uncertaintyText(text: string | null | undefined): string | null {
  const t = (text ?? '').trim();
  const bare = t.replace(/[.\s]+$/, '').toLowerCase();
  if (bare === '' || bare === 'none' || bare === 'n/a') return null;
  if (bare === 'low' || bare === 'medium' || bare === 'high') return bare[0].toUpperCase() + bare.slice(1);
  return plainDashes(t);
}
