import { fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';

import { ApiError } from '../../api/errors';
import { demoV2 } from '../../api/demoV2';
import { fixtures } from '../../api/fixtures';
import { MockSafeTwinApi } from '../../api/MockSafeTwinApi';
import type { RoomSession } from '../../api/types';
import { ScanFlow, scanCopy } from '../../components/scan/ScanFlow';
import { pickerCopy, pickPhoto } from '../../components/scan/photoPicker';
import { PRIVACY_LINE } from '../../components/scan/scanSteps';
import { revealCopy } from '../../components/scan/ScanReveal';

jest.mock('../../components/scan/photoPicker', () => ({
  ...jest.requireActual('../../components/scan/photoPicker'),
  pickPhoto: jest.fn(),
}));
const pick = pickPhoto as jest.MockedFunction<typeof pickPhoto>;
const PHOTO = { kind: 'photo' as const, uri: 'file:///tmp/room.jpg', width: 1600, height: 1200 };

async function setup(api = new MockSafeTwinApi()) {
  const done: RoomSession[] = [];
  await render(<ScanFlow api={api} onDone={(t) => done.push(t)} />);
  return { api, done };
}

describe('Scan (mock API)', () => {
  beforeEach(() => pick.mockReset());

  it('explains the flow and the privacy rule, offers camera, gallery and the demo room', async () => {
    await setup();
    expect(screen.getByText(scanCopy.how)).toBeOnTheScreen();
    expect(screen.getByText(PRIVACY_LINE)).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: pickerCopy.camera })).toBeEnabled();
    expect(screen.getByRole('button', { name: pickerCopy.library })).toBeEnabled();
    expect(screen.getByRole('button', { name: scanCopy.useDemo })).toBeEnabled();
  });

  it.each([
    ['camera', pickerCopy.camera],
    ['library', pickerCopy.library],
  ] as const)('%s: the photo goes to analyzeRoom, then reconstruct → Confirm; mock mode says so', async (src, label) => {
    pick.mockResolvedValue(PHOTO);
    const api = new MockSafeTwinApi();
    const analyze = jest.spyOn(api, 'analyzeRoom');
    const { done } = await setup(api);
    await fireEvent.press(screen.getByRole('button', { name: label }));
    expect(pick).toHaveBeenCalledWith(src);
    expect(analyze).toHaveBeenCalledWith({ imageUri: PHOTO.uri });
    expect(screen.getByLabelText('Your room photo')).toBeOnTheScreen();
    expect(screen.getByText(/1600 × 1200/)).toBeOnTheScreen();
    expect(screen.getByText('Demo mode: your photo was not analysed; showing the demo room.')).toBeOnTheScreen();
    expect(screen.getByText(PRIVACY_LINE)).toBeOnTheScreen();
    await fireEvent.press(await screen.findByRole('button', { name: scanCopy.check }));
    expect(done).toHaveLength(1);
  });

  it('a camera denial explains and keeps the demo room', async () => {
    pick.mockResolvedValue({ kind: 'denied', source: 'camera' });
    const api = new MockSafeTwinApi();
    const analyze = jest.spyOn(api, 'analyzeRoom');
    await setup(api);
    await fireEvent.press(screen.getByRole('button', { name: pickerCopy.camera }));
    expect(screen.getByText(pickerCopy.denied)).toBeOnTheScreen();
    expect(analyze).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByRole('button', { name: scanCopy.useDemo }));
    expect(analyze).toHaveBeenCalledWith({ useDemo: true });
  });

  it('a cancel does nothing', async () => {
    pick.mockResolvedValue({ kind: 'cancel' });
    const api = new MockSafeTwinApi();
    const analyze = jest.spyOn(api, 'analyzeRoom');
    await setup(api);
    await fireEvent.press(screen.getByRole('button', { name: pickerCopy.library }));
    expect(analyze).not.toHaveBeenCalled();
    expect(screen.queryByTestId('scan-progress')).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('demo room (demo-v2) → steps (no source labels) → boxes become 3D → Check the objects', async () => {
    const { done } = await setup();
    await fireEvent.press(screen.getByRole('button', { name: scanCopy.useDemo }));
    const progress = within(await screen.findByTestId('scan-progress'));
    expect(progress.getByLabelText('Detecting objects (SAM 3.1): done')).toBeOnTheScreen();
    expect(progress.getByLabelText('Making it life-size: done')).toBeOnTheScreen();
    // Recorded SAM 3.1 / SAM 3D results: cached on every step, never live.
    // No "Cached" or "Demo" labels in the app (the human, #141).
    expect(progress.queryByText('◐ Cached')).toBeNull();
    expect(progress.queryByText('● Live')).toBeNull();
    expect(progress.getByText('10 of 10 objects have a 3D model')).toBeOnTheScreen();
    expect(progress.getByText('◆ Bookshelf')).toBeOnTheScreen();
    expect(progress.getByText('◆ Skateboard')).toBeOnTheScreen();

    await fireEvent.press(screen.getByRole('button', { name: scanCopy.check }));
    expect(done).toHaveLength(1);
    expect(done[0].sessionId).toBe(demoV2.sessionId);
    expect(done[0].objects).toHaveLength(10);
  });

  it('the scan reveal (#129) shows the detected objects and a tap skips it', async () => {
    await setup();
    await fireEvent.press(screen.getByRole('button', { name: scanCopy.useDemo }));
    const reveal = await screen.findByTestId('scan-reveal');
    expect(within(reveal).getByText(revealCopy.noPhoto)).toBeOnTheScreen();
    expect(within(reveal).getAllByText(demoV2.room.objects[0].displayName).length).toBeGreaterThan(0);
    await fireEvent.press(reveal);
    expect(screen.queryByTestId('scan-reveal')).toBeNull();
    expect(screen.getByRole('button', { name: scanCopy.check })).toBeOnTheScreen();
  });

  it('shows boxes as soon as the twin exists, before the meshes', async () => {
    const api = new MockSafeTwinApi();
    let finish: (t: RoomSession) => void = () => {};
    api.reconstructObjects = ({ onProgress }) => {
      onProgress?.(fixtures.jobRunning);
      return new Promise((r) => (finish = r));
    };
    await setup(api);
    const pressed = fireEvent.press(screen.getByRole('button', { name: scanCopy.useDemo }));
    const progress = within(await screen.findByTestId('scan-progress'));
    expect(progress.getByText('▢ Bookshelf')).toBeOnTheScreen();
    expect(progress.getByText('3 of 7 3D models')).toBeOnTheScreen();
    expect(progress.getByLabelText('Building 3D models (SAM 3D): active')).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: scanCopy.check })).toBeNull();
    finish(fixtures.jobDone.result!);
    await pressed;
    expect(await screen.findByRole('button', { name: scanCopy.check })).toBeOnTheScreen();
  });

  it('422 (no photo in memory) offers the demo room', async () => {
    const api = new MockSafeTwinApi();
    api.reconstructObjects = () =>
      Promise.reject(new ApiError({ code: 'no_image', message: 'x', retryable: false, fallbackAvailable: true }, 422));
    await setup(api);
    await fireEvent.press(screen.getByRole('button', { name: scanCopy.useDemo }));
    expect(await screen.findByText(/no longer in the server’s memory/)).toBeOnTheScreen();
    expect(screen.getAllByRole('button', { name: scanCopy.useDemo }).length).toBe(2);
  });

  it('a network error offers Try again and the offline demo, which completes', async () => {
    const api = new MockSafeTwinApi();
    api.analyzeRoom = () =>
      Promise.reject(new ApiError({ code: 'network_error', message: 'x', retryable: true, fallbackAvailable: false }, null));
    const { done } = await setup(api);
    await fireEvent.press(screen.getByRole('button', { name: scanCopy.useDemo }));
    expect(await screen.findByText('Cannot reach the SafeTwin server right now.')).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: scanCopy.retry })).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: scanCopy.offlineDemo }));
    await fireEvent.press(await screen.findByRole('button', { name: scanCopy.check }));
    await waitFor(() => expect(done).toHaveLength(1));
  });
});
