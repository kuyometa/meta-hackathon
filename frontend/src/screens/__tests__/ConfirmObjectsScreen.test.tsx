import { fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';

import { fixtures } from '../../api/fixtures';
import { MockSafeTwinApi } from '../../api/MockSafeTwinApi';
import type { RoomSession } from '../../api/types';
import { ConfirmObjects, confirmCopy } from '../ConfirmObjectsScreen';

const demo = (): RoomSession => JSON.parse(JSON.stringify(fixtures.demoRoom));
const noDoorTwin = (): RoomSession => {
  const t = demo();
  t.openings = t.openings.filter((o) => o.kind !== 'door');
  return t;
};

async function setup(twin: RoomSession = demo()) {
  const api = new MockSafeTwinApi();
  const saved: RoomSession[] = [];
  const loadTwin = () => Promise.resolve(twin);
  await render(<ConfirmObjects api={api} loadTwin={loadTwin} onConfirmed={(t) => saved.push(t)} />);
  await screen.findByText(confirmCopy.title);
  return { api, saved };
}

describe('ConfirmObjects (demo room, mock API)', () => {
  it('shows every object with its estimates and labels, then saves with one tap', async () => {
    const { api, saved } = await setup();
    for (const o of fixtures.demoRoom.objects) expect(screen.getByText(o.displayName)).toBeOnTheScreen();
    expect(screen.getAllByText('~ Recorded values').length).toBe(fixtures.demoRoom.objects.length);
    expect(screen.getByText('45 kg (about 36 to 54 kg)')).toBeOnTheScreen();
    expect(screen.getAllByText('Unknown is treated as not anchored.').length).toBeGreaterThan(0);
    // The demo room has a door, so no door prompt.
    expect(screen.queryByText(confirmCopy.doorTitle)).toBeNull();

    await fireEvent.press(screen.getByRole('button', { name: confirmCopy.confirm }));
    await waitFor(() => expect(saved).toHaveLength(1));
    // "Looks right" saves the estimates as they are: nothing is relabelled as confirmed.
    expect(saved[0]).toEqual(fixtures.demoRoom);
    expect(api.getSavedTwin(fixtures.demoRoom.sessionId)).toEqual(fixtures.demoRoom);
  });

  it('saves an optional edit as user_confirmed', async () => {
    const { saved } = await setup();
    const card = within(screen.getByTestId('object-obj_01'));
    await fireEvent.press(card.getByRole('radio', { name: 'Anchored' }));
    await fireEvent.press(card.getByRole('button', { name: 'Adjust Bookshelf' }));
    await fireEvent.press(card.getByRole('radio', { name: 'top-heavy' }));
    await fireEvent.changeText(card.getByLabelText('Mass in kilograms'), '60');
    await fireEvent.press(card.getByRole('button', { name: 'Use these values' }));
    expect(card.getByText('~ Recorded values')).toBeOnTheScreen(); // size still estimated
    expect(card.getByText('60 kg')).toBeOnTheScreen();

    await fireEvent.press(screen.getByRole('button', { name: confirmCopy.confirm }));
    await waitFor(() => expect(saved).toHaveLength(1));
    const o = saved[0].objects.find((x) => x.id === 'obj_01')!;
    expect(o.physics).toMatchObject({ anchored: 'yes', contents: 'top-heavy', massKg: 60, massSource: 'user_confirmed' });
    expect(o.dimensionsM.source).toBe('demo');
  });

  it('Rotate 90° turns a floor object on the plan and saves it; sizes stay; wall items have no button', async () => {
    // The plan shows while the door is being marked.
    const { saved } = await setup(noDoorTwin());
    await fireEvent(screen.getByTestId('room-plan-area'), 'layout', {
      nativeEvent: { layout: { width: 320, height: 400, x: 0, y: 0 } },
    });
    const yawOnPlan = () =>
      (screen.getByTestId('plan-obj_01').props.style as object[])
        .flat()
        .map((x) => (x as { transform?: { rotate: string }[] })?.transform?.[0]?.rotate)
        .find(Boolean);
    const w0 = fixtures.demoRoom.objects[0].dimensionsM;
    expect(parseFloat(yawOnPlan()!)).toBeCloseTo(Math.PI / 2); // yaw −π/2 drawn as +π/2 on screen

    const shelf = within(screen.getByTestId('object-obj_01'));
    await fireEvent.press(shelf.getByRole('button', { name: 'Adjust Bookshelf' }));
    await fireEvent.press(shelf.getByRole('button', { name: 'Rotate Bookshelf 90°' }));
    expect(parseFloat(yawOnPlan()!)).toBeCloseTo(0); // −π/2 + π/2: the footprint turned
    expect(shelf.getByLabelText('Width in metres')).toHaveDisplayValue(String(w0.width));

    const socket = within(screen.getByTestId('object-obj_07'));
    await fireEvent.press(socket.getByRole('button', { name: 'Adjust Wall socket' }));
    expect(socket.queryByRole('button', { name: /Rotate/ })).toBeNull();

    await fireEvent.press(screen.getByRole('button', { name: 'Front wall' }));
    await fireEvent.press(screen.getByRole('button', { name: confirmCopy.confirm }));
    await waitFor(() => expect(saved).toHaveLength(1));
    const o = saved[0].objects.find((x) => x.id === 'obj_01')!;
    expect(o.transform.rotation[1]).toBeCloseTo(0);
    expect(o.dimensionsM).toMatchObject({ width: w0.width, depth: w0.depth, source: 'user_confirmed' });
  });

  it('asks for the door when the twin has none, and saves the tapped door', async () => {
    const { saved } = await setup(noDoorTwin());
    expect(screen.getByText(confirmCopy.doorTitle)).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: 'Front wall' }));
    expect(screen.getByText(/Door marked on the front wall/)).toBeOnTheScreen();

    await fireEvent.press(screen.getByRole('button', { name: confirmCopy.confirm }));
    await waitFor(() => expect(saved).toHaveLength(1));
    expect(saved[0].openings.find((o) => o.kind === 'door')).toEqual({
      id: 'door_user_01',
      kind: 'door',
      position: [0, 0, 2.5],
      widthM: 0.9,
      heightM: 2,
    });
  });

  it('shows a save error and keeps the user on the screen', async () => {
    const api = new MockSafeTwinApi();
    api.saveTwin = () => Promise.reject(new Error('backend down'));
    const saved: RoomSession[] = [];
    await render(<ConfirmObjects api={api} loadTwin={() => Promise.resolve(demo())} onConfirmed={(t) => saved.push(t)} />);
    await fireEvent.press(await screen.findByRole('button', { name: confirmCopy.confirm }));
    expect(await screen.findByText('Could not save: backend down')).toBeOnTheScreen();
    expect(saved).toHaveLength(0);
  });
});
