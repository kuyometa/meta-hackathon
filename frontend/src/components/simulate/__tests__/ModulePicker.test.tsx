// "What do you want to check?" (#189, #202): Earthquake, Child Safety, Accessibility as
// three equal cards first; the coming-soon ones small and not selectable.
import { fireEvent, render, screen, within } from '@testing-library/react-native';

import { MockSafeTwinApi } from '../../../api/MockSafeTwinApi';
import { sortModules } from '../scenarios';
import { ModulePicker, pickerCopy } from '../ModulePicker';

describe('ModulePicker (#189)', () => {
  it('Earthquake, Child Safety, Accessibility lead as equal cards; coming soon is grey and not a choice', async () => {
    const modules = sortModules(await new MockSafeTwinApi({ latencyMs: 0 }).listModules());
    const picked: string[] = [];
    await render(<ModulePicker modules={modules} selectedId="earthquake" onPick={(id) => picked.push(id)} />);

    expect(screen.getByRole('header', { name: `${pickerCopy.title}.` })).toBeOnTheScreen();
    const radios = screen.getAllByRole('radio');
    expect(radios[0]).toBeChecked();
    expect(radios[0].props.accessibilityLabel).toBe('Earthquake');
    expect(radios.map((r) => r.props.accessibilityLabel)).toEqual(['Earthquake', 'Child Safety', 'Wheelchair Accessibility']);
    // Equal choices: the three titles share one size.
    const sizes = radios.map((r, i) => within(r).getByText(['Earthquake', 'Child Safety', 'Wheelchair Accessibility'][i]).props.style);
    expect(sizes[1]).toEqual(sizes[0]);
    expect(sizes[2]).toEqual(sizes[0]);

    for (const id of ['earthquake', 'child_safety', 'accessibility']) expect(screen.getByTestId(`logo-${id}`, { includeHiddenElements: true })).toBeOnTheScreen();

    const soon = modules.filter((m) => m.status === 'coming_soon');
    expect(soon.length).toBeGreaterThan(0);
    for (const m of soon) expect(screen.getByLabelText(`${m.title}, coming soon`)).toBeDisabled();

    await fireEvent.press(screen.getByRole('radio', { name: 'Child Safety' }));
    expect(picked).toEqual(['child_safety']);
  });
});
