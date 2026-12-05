// Design tokens for SafeTwin AI: neutral greys with a violet primary (the human's choice
// on 2026-12-05, #137; replaces spec §12's teal). Risks stay measured amber/red and a
// clear exit stays green. Risk colours must always be paired with an icon or text, never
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
}

/** The violet accent, shared with the 3D viewer (#136). */
export const VIOLET = { light: '#6741D9', dark: '#B4A0FF' } as const;

export const palettes: Record<ColorScheme, Palette> = {
  light: {
    background: '#F4F4F7',
    surface: '#FFFFFF',
    surfaceMuted: '#ECEBF2',
    text: '#1D1B24',
    textMuted: '#555361',
    border: '#DAD9E1',
    primary: VIOLET.light,
    primarySoft: '#EEE9FC',
    onPrimary: '#FFFFFF',
    riskMedium: '#965800',
    riskHigh: '#B3261E',
    safe: '#276C2B',
  },
  dark: {
    background: '#121117',
    surface: '#1C1B22',
    surfaceMuted: '#26252E',
    text: '#EDECF2',
    textMuted: '#AAA8B6',
    border: '#34323D',
    primary: VIOLET.dark,
    primarySoft: '#2C2546',
    onPrimary: '#1A1033',
    riskMedium: '#F0B45A',
    riskHigh: '#F2867E',
    safe: '#7BC67E',
  },
};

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

export const typography = {
  title: { fontSize: 30, fontWeight: '700', lineHeight: 36 },
  headline: { fontSize: 20, fontWeight: '600', lineHeight: 26 },
  body: { fontSize: 16, fontWeight: '400', lineHeight: 22 },
  /** Short UI labels: tabs, chips' small print. */
  label: { fontSize: 14, fontWeight: '600', lineHeight: 18 },
  caption: { fontSize: 13, fontWeight: '400', lineHeight: 18 },
} as const;

/** Minimum touch target in dp (spec §11: large touch targets). */
export const minTouchTarget = 48;
