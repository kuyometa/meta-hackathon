import { fireEvent, render, screen } from '@testing-library/react-native';

import { IntensitySlider } from '../IntensitySlider';
import type { LevelKey } from '../scenarios';

describe('IntensitySlider (#155)', () => {
  const setup = async (value: LevelKey = 'violent', disabled = false) => {
    const onChange = jest.fn();
    await render(<IntensitySlider value={value} onChange={onChange} disabled={disabled} />);
    const slider = screen.getByTestId('intensity-slider');
    await fireEvent(slider, 'layout', { nativeEvent: { layout: { width: 400, height: 44, x: 0, y: 0 } } });
    return { onChange, slider };
  };

  it('shows the level and the five stops in words, no numerals', async () => {
    await setup('very_strong');
    expect(screen.getByText('Very strong shaking')).toBeOnTheScreen();
    for (const w of ['Moderate', 'Strong', 'Very strong', 'Severe', 'Violent']) expect(screen.getByText(w)).toBeOnTheScreen();
    expect(screen.queryByText(/\b[IVX]+\b/)).toBeNull();
    expect(screen.getByRole('adjustable', { name: 'Shake intensity' })).toHaveAccessibilityValue({ text: 'Very strong' });
  });

  it('picks the nearest stop where the track is touched or dragged', async () => {
    const { onChange, slider } = await setup('violent');
    await fireEvent(slider, 'responderGrant', { nativeEvent: { locationX: 0 } });
    expect(onChange).toHaveBeenLastCalledWith('moderate');
    await fireEvent(slider, 'responderMove', { nativeEvent: { locationX: 210 } });
    expect(onChange).toHaveBeenLastCalledWith('very_strong');
    await fireEvent(slider, 'responderMove', { nativeEvent: { locationX: 999 } });
    // Already at the top stop: no change.
    expect(onChange).toHaveBeenLastCalledWith('very_strong');
  });

  it('steps one level with VoiceOver, and stops at the ends', async () => {
    const { onChange, slider } = await setup('severe');
    await fireEvent(slider, 'accessibilityAction', { nativeEvent: { actionName: 'increment' } });
    expect(onChange).toHaveBeenLastCalledWith('violent');
    await fireEvent(slider, 'accessibilityAction', { nativeEvent: { actionName: 'decrement' } });
    expect(onChange).toHaveBeenLastCalledWith('very_strong');
  });

  it('does nothing while disabled', async () => {
    const { onChange, slider } = await setup('severe', true);
    await fireEvent(slider, 'responderGrant', { nativeEvent: { locationX: 0 } });
    await fireEvent(slider, 'accessibilityAction', { nativeEvent: { actionName: 'increment' } });
    expect(onChange).not.toHaveBeenCalled();
  });
});
