// "What do you want to check?" (#189): Earthquake biggest, the beta modules medium, the
// coming-soon ones small and not selectable.
import { fireEvent, render, screen, within } from '@testing-library/react-native';

import { MockSafeTwinApi } from '../../../api/MockSafeTwinApi';
import { sortModules } from '../scenarios';
import { ModulePicker, pickerCopy } from '../ModulePicker';

describe('ModulePicker (#189)', () => {
  it('Earthquake leads as the big card; beta cards follow; coming soon is grey and not a choice', async () => {
    const modules = sortModules(await new MockSafeTwinApi({ latencyMs: 0 }).listModules());
    const picked: string[] = [];
    await render(<ModulePicker modules={modules} selectedId="earthquake" onPick={(id) => picked.push(id)} />);

    expect(screen.getByRole('header', { name: `${pickerCopy.title}.` })).toBeOnTheScreen();
    const radios = screen.getAllByRole('radio');
    expect(radios[0]).toBeChecked();
    expect(radios[0].props.accessibilityLabel).toBe('Earthquake');
    expect(radios.map((r) => r.props.accessibilityLabel)).toEqual(['Earthquake', 'Child Safety', 'Wheelchair Accessibility']);
    // Earthquake's title is the big one.
    const quake = within(radios[0]).getByText('Earthquake');
    expect(quake.props.style).toEqual(expect.arrayContaining([expect.objectContaining({ fontSize: 32 })]));

    for (const id of ['earthquake', 'child_safety', 'accessibility']) expect(screen.getByTestId(`logo-${id}`, { includeHiddenElements: true })).toBeOnTheScreen();

    const soon = modules.filter((m) => m.status === 'coming_soon');
    expect(soon.length).toBeGreaterThan(0);
    for (const m of soon) expect(screen.getByLabelText(`${m.title}, coming soon`)).toBeDisabled();

    await fireEvent.press(screen.getByRole('radio', { name: 'Child Safety' }));
    expect(picked).toEqual(['child_safety']);
  });
});
