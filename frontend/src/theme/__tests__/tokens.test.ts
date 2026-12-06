import { contrastRatio } from '../contrast';
import { DECK, palettes, stateOpacity, type ColorScheme, type Palette } from '../tokens';

const AA_TEXT = 4.5;
const AA_NON_TEXT = 3;

const TEXT: (keyof Palette)[] = ['text', 'textMuted', 'primary', 'riskMedium', 'riskHigh', 'safe'];
const BACKGROUNDS: (keyof Palette)[] = ['background', 'surface', 'surfaceMuted', 'primarySoft'];

describe.each<ColorScheme>(['light', 'dark'])('%s palette', (scheme) => {
  const p = palettes[scheme];

  it.each(TEXT.flatMap((fg) => BACKGROUNDS.map((bg) => [fg, bg] as const)))(
    '%s on %s meets AA for body text',
    (fg, bg) => {
      expect(contrastRatio(p[fg], p[bg])).toBeGreaterThanOrEqual(AA_TEXT);
    },
  );

  it('onPrimary on primary meets AA for body text', () => {
    expect(contrastRatio(p.onPrimary, p.primary)).toBeGreaterThanOrEqual(AA_TEXT);
  });

  it('primary stands out from the page as a control colour (3:1)', () => {
    expect(contrastRatio(p.primary, p.background)).toBeGreaterThanOrEqual(AA_NON_TEXT);
    expect(contrastRatio(p.primary, p.surface)).toBeGreaterThanOrEqual(AA_NON_TEXT);
  });

  it('uses the deck blue (no violet) and keeps risk colours apart from it', () => {
    expect(p.primary).toBe(DECK.blue);
    expect(Object.values(p).join(' ')).not.toMatch(/6741D9|B4A0FF/i);
    for (const risk of [p.riskHigh, p.riskMedium, p.safe]) expect(risk).not.toBe(p.primary);
  });
});

describe('contrastRatio', () => {
  it('matches the WCAG extremes', () => {
    expect(contrastRatio('#000000', '#FFFFFF')).toBeCloseTo(21, 5);
    expect(contrastRatio('#777777', '#777777')).toBe(1);
  });
});

describe('stateOpacity', () => {
  it('dims pressed a little and disabled more', () => {
    expect(stateOpacity(false)).toBe(1);
    expect(stateOpacity(true)).toBe(0.8);
    expect(stateOpacity(true, true)).toBe(0.5);
  });
});
