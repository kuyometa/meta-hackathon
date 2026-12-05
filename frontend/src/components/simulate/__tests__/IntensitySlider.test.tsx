import { fireEvent, render, screen } from '@testing-library/react-native';

import { IntensitySlider } from '../IntensitySlider';
import type { LevelKey } from '../scenarios';

describe('IntensitySlider (#155)', () => {
  const setup = async (value: LevelKey = 'mmi8', disabled = false) => {
    const onChange = jest.fn();
    await render(<IntensitySlider value={value} onChange={onChange} disabled={disabled} />);
    const slider = screen.getByTestId('intensity-slider');
    await fireEvent(slider, 'layout', { nativeEvent: { layout: { width: 400, height: 44, x: 0, y: 0 } } });
    return { onChange, slider };
  };

  it('shows the level and the five stops, V to IX', async () => {
    await setup('mmi7');
    expect(screen.getByText('Intensity VII · Very strong')).toBeOnTheScreen();
    for (const r of ['V', 'VI', 'VII', 'VIII', 'IX']) expect(screen.getByText(r)).toBeOnTheScreen();
    expect(screen.getByRole('adjustable', { name: 'Shake intensity' })).toHaveAccessibilityValue({
      text: 'Intensity VII, Very strong',
    });
  });

  it('picks the nearest stop where the track is touched or dragged', async () => {
    const { onChange, slider } = await setup('mmi8');
    await fireEvent(slider, 'responderGrant', { nativeEvent: { locationX: 0 } });
    expect(onChange).toHaveBeenLastCalledWith('mmi5');
    await fireEvent(slider, 'responderMove', { nativeEvent: { locationX: 210 } });
    expect(onChange).toHaveBeenLastCalledWith('mmi7');
    await fireEvent(slider, 'responderMove', { nativeEvent: { locationX: 999 } });
    expect(onChange).toHaveBeenLastCalledWith('mmi9');
  });

  it('steps one level with VoiceOver, and stops at the ends', async () => {
    const { onChange, slider } = await setup('mmi8');
    await fireEvent(slider, 'accessibilityAction', { nativeEvent: { actionName: 'increment' } });
    expect(onChange).toHaveBeenLastCalledWith('mmi9');
    await fireEvent(slider, 'accessibilityAction', { nativeEvent: { actionName: 'decrement' } });
    expect(onChange).toHaveBeenLastCalledWith('mmi7');
  });

  it('does nothing while disabled', async () => {
    const { onChange, slider } = await setup('mmi8', true);
    await fireEvent(slider, 'responderGrant', { nativeEvent: { locationX: 0 } });
    await fireEvent(slider, 'accessibilityAction', { nativeEvent: { actionName: 'increment' } });
    expect(onChange).not.toHaveBeenCalled();
  });
});
