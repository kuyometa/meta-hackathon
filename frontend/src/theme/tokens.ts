// Design tokens for SafeTwin AI in the pitch deck's style (#188, the human, 2026-12-06):
// white page, ink text, thin black rules, a blue accent (replaces #137's violet), Helvetica
// Neue, square corners. Red is high risk, orange medium, green clear. The app uses the light
// look in both system modes for now (the deck is light). Risk colours must always be paired with an icon or text, never
// used alone. Contrast for every text/background pair is checked in __tests__/tokens.test.ts.

export type ColorScheme = 'light' | 'dark';

export interface Palette {
  background: string;
  surface: string;
  /** Quiet fill for secondary areas (track of a progress bar, idle chips). */
  surfaceMuted: string;
  text: string;
  textMuted: string;
  border: string;
  primary: string;
  /** Tinted fill for selected or highlighted items; text on it stays `text`. */
  primarySoft: string;
  onPrimary: string;
  riskMedium: string;
  riskHigh: string;
  /** A clear exit (#129); same meaning as the viewer's clear door outline. */
  safe: string;
  /** Thin section rules (the deck's black lines). */
  rule: string;
  /** The faint vertical grid lines behind a page. */
  grid: string;
}

/** The deck's colours (#188), shared with the 3D viewer's markers and routes. */
export const DECK = {
  ink: '#0B1220',
  muted: '#59606B',
  blue: '#1F5CFF',
  green: '#0A7D4F',
  red: '#B3261E',
  orange: '#C4420C',
} as const;

const deckLight: Palette = {
  background: '#FFFFFF',
  surface: '#FFFFFF',
  surfaceMuted: '#F2F3F5',
  text: DECK.ink,
  textMuted: DECK.muted,
  border: '#D5D8DE',
  primary: DECK.blue,
  primarySoft: '#F0F4FF',
  onPrimary: '#FFFFFF',
  riskMedium: DECK.orange,
  riskHigh: DECK.red,
  safe: DECK.green,
  rule: DECK.ink,
  grid: '#EEF0F3',
};

/** One light look in both system modes (the deck is light, #188). */
export const palettes: Record<ColorScheme, Palette> = { light: deckLight, dark: deckLight };

export const spacing = { xs: 4, sm: 8, md: 16, lg: 24, xl: 32 } as const;

/**
 * Square corners everywhere (the human, 2026-12-05: rounded boxes read as generated UI).
 * Kept as tokens so the coming restyle can set them in one place.
 */
export const radius = { sm: 0, md: 0, lg: 0 } as const;

/** One look for every button and chip: pressed dims a little, disabled a lot. */
export const states = { pressedOpacity: 0.8, disabledOpacity: 0.5 } as const;

/** Opacity of a pressable in its current state (disabled wins over pressed). */
export function stateOpacity(pressed: boolean, disabled = false): number {
  if (disabled) return states.disabledOpacity;
  return pressed ? states.pressedOpacity : 1;
}

/** Helvetica Neue, built into iOS (the deck's type). */
export const FONT = 'Helvetica Neue';

export const typography = {
  /** Home's big headline, ending in a blue dot like the logo. */
  display: { fontFamily: FONT, fontSize: 46, fontWeight: '700', lineHeight: 48, letterSpacing: -1.5 },
  title: { fontFamily: FONT, fontSize: 32, fontWeight: '700', lineHeight: 36, letterSpacing: -0.8 },
  headline: { fontFamily: FONT, fontSize: 19, fontWeight: '700', lineHeight: 24, letterSpacing: -0.2 },
  body: { fontFamily: FONT, fontSize: 16, fontWeight: '400', lineHeight: 22 },
  /** Short UI labels: tabs, chips' small print. */
  label: { fontFamily: FONT, fontSize: 14, fontWeight: '500', lineHeight: 18 },
  caption: { fontFamily: FONT, fontSize: 13, fontWeight: '400', lineHeight: 18 },
  /** The deck's small UPPERCASE labels with letter-spacing ("02 · SCAN"). */
  overline: {
    fontFamily: FONT,
    fontSize: 12,
    fontWeight: '500',
    lineHeight: 16,
    letterSpacing: 1.6,
    textTransform: 'uppercase',
  },
} as const;

/** Minimum touch target in dp (spec §11: large touch targets). */
export const minTouchTarget = 48;
