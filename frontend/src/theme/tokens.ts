// Design tokens for SafeTwin AI (spec §12): calm teal/blue primary, risks in measured
// amber/red. Risk colours must always be paired with an icon or text, never used alone.

export type ColorScheme = 'light' | 'dark';

export interface Palette {
  background: string;
  surface: string;
  text: string;
  textMuted: string;
  border: string;
  primary: string;
  onPrimary: string;
  riskMedium: string;
  riskHigh: string;
  /** A clear exit (#129); same green as the viewer's clear door outline. */
  safe: string;
}

export const palettes: Record<ColorScheme, Palette> = {
  light: {
    background: '#F5F9FA',
    surface: '#FFFFFF',
    text: '#12262B',
    textMuted: '#4A6268',
    border: '#D3E1E4',
    primary: '#0F7C86',
    onPrimary: '#FFFFFF',
    riskMedium: '#B26A00',
    riskHigh: '#B3261E',
    safe: '#2E7D32',
  },
  dark: {
    background: '#0E1A1D',
    surface: '#16262A',
    text: '#E7F1F2',
    textMuted: '#A3B8BC',
    border: '#2A3F44',
    primary: '#5CC6CF',
    onPrimary: '#06282B',
    riskMedium: '#F0B45A',
    riskHigh: '#F2867E',
    safe: '#7BC67E',
  },
};

export const spacing = { xs: 4, sm: 8, md: 16, lg: 24, xl: 32 } as const;

export const radius = { md: 12, lg: 16 } as const;

export const typography = {
  title: { fontSize: 30, fontWeight: '700', lineHeight: 36 },
  headline: { fontSize: 20, fontWeight: '600', lineHeight: 26 },
  body: { fontSize: 16, fontWeight: '400', lineHeight: 22 },
  caption: { fontSize: 13, fontWeight: '400', lineHeight: 18 },
} as const;

/** Minimum touch target in dp (spec §11: large touch targets). */
export const minTouchTarget = 48;
