import { palettes, type ColorScheme, type Palette } from './tokens';

/** The deck's light look in both system modes for now (#188). */
export function useTheme(): { scheme: ColorScheme; colors: Palette } {
  return { scheme: 'light', colors: palettes.light };
}
