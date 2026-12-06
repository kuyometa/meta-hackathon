import { fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';

import { ApiError } from '../../api/errors';
import { demoLobby } from '../../api/demoLobby';
import { demoV3 } from '../../api/demoV3';
import { fixtures } from '../../api/fixtures';
import { MockSafeTwinApi } from '../../api/MockSafeTwinApi';
import type { RoomSession } from '../../api/types';
import { processingTiming, ScanFlow, scanCopy } from '../../components/scan/ScanFlow';
import { pickerCopy, pickPhoto } from '../../components/scan/photoPicker';
import { PRIVACY_LINE } from '../../components/scan/scanSteps';
import { revealCopy } from '../../components/scan/ScanReveal';
import { processingPhotoCopy } from '../../components/scan/ProcessingPhoto';

jest.mock('../../components/scan/photoPicker', () => ({
  ...jest.requireActual('../../components/scan/photoPicker'),
  pickPhoto: jest.fn(),
}));
jest.mock('../../components/scan/RoomPreview', () => {
  const { Text } = jest.requireActual('react-native');
  return { RoomPreview: ({ sessionId }: { sessionId: string }) => <Text testID="room-preview">{sessionId}</Text> };
});
jest.mock('../../components/home/MascotView', () => ({ MascotView: () => null }));
const pick = pickPhoto as jest.MockedFunction<typeof pickPhoto>;
processingTiming.stepMs = 0;
const PHOTO = { kind: 'photo' as const, uri: 'file:///tmp/room.jpg', width: 1600, height: 1200 };

/** Offline, the scan first asks which recorded room (#195). */
const chooseRoom = (title: 'Bedroom' | 'Office lobby') =>
  fireEvent.press(screen.getByRole('button', { name: new RegExp(`^${title},`) }));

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
    await fireEvent.press(screen.getByRole('button', { name: scanCopy.continue }));
    expect(pick).toHaveBeenCalledWith(src);
    expect(analyze).not.toHaveBeenCalled();
    await chooseRoom('Bedroom');
    expect(analyze).toHaveBeenCalledWith({ imageUri: PHOTO.uri, demoRoom: 'bedroom' });
    // Offline the recorded bedroom is shown, so its own photo is (the human); the picked one is not.
    expect(screen.getByTestId('processing-photo').props.accessibilityLabel).toMatch(/^The bedroom photo/);
    expect(screen.queryByText(/1600 × 1200/)).toBeNull();
    expect(screen.getByText('Your photo was not analysed; showing the recorded bedroom.')).toBeOnTheScreen();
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
    await fireEvent.press(screen.getByRole('button', { name: scanCopy.continue }));
    expect(screen.getByText(pickerCopy.denied)).toBeOnTheScreen();
    expect(analyze).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByRole('button', { name: scanCopy.useDemo }));
    await chooseRoom('Bedroom');
    expect(analyze).toHaveBeenCalledWith({ useDemo: true, demoRoom: 'bedroom' });
  });

  it('a cancel does nothing', async () => {
    pick.mockResolvedValue({ kind: 'cancel' });
    const api = new MockSafeTwinApi();
    const analyze = jest.spyOn(api, 'analyzeRoom');
    await setup(api);
    await fireEvent.press(screen.getByRole('button', { name: pickerCopy.library }));
    await fireEvent.press(screen.getByRole('button', { name: scanCopy.continue }));
    expect(analyze).not.toHaveBeenCalled();
    expect(screen.queryByTestId('scan-progress')).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('demo room (demo-v3) → steps (no source labels) → boxes become 3D → Check the objects', async () => {
    const { done } = await setup();
    await fireEvent.press(screen.getByRole('button', { name: scanCopy.useDemo }));
    await chooseRoom('Bedroom');
    const progress = within(await screen.findByTestId('scan-progress'));
    expect(progress.getByLabelText('SAM 3.1 · finding objects: done')).toBeOnTheScreen();
    expect(progress.getByText('9 objects found')).toBeOnTheScreen();
    expect(progress.getByLabelText('Ready.: done')).toBeOnTheScreen();
    expect(screen.getByTestId('room-preview')).toHaveTextContent(demoV3.sessionId);
    expect(progress.getByLabelText('Making it life-size: done')).toBeOnTheScreen();
    // Recorded SAM 3.1 / SAM 3D results: cached on every step, never live.
    // No "Cached" or "Demo" labels in the app (the human, #141).
    expect(progress.queryByText('◐ Cached')).toBeNull();
    expect(progress.queryByText('● Live')).toBeNull();
    expect(progress.getByText('9 of 9 objects have a 3D model')).toBeOnTheScreen();

    await fireEvent.press(screen.getByRole('button', { name: scanCopy.check }));
    expect(done).toHaveLength(1);
    expect(done[0].sessionId).toBe(demoV3.sessionId);
    expect(done[0].objects).toHaveLength(9);
  });

  it('from Home, demo goes straight to the bedroom, never the lobby choice (#202)', async () => {
    const done: RoomSession[] = [];
    await render(<ScanFlow api={new MockSafeTwinApi()} onDone={(t) => done.push(t)} autoPick={{ source: 'demo', at: 1 }} />);
    await fireEvent.press(await screen.findByRole('button', { name: scanCopy.check }));
    expect(screen.queryByTestId('room-choice')).toBeNull();
    expect(screen.getByTestId('processing-photo')).toBeOnTheScreen();
    expect(done[0].sessionId).toBe(demoV3.sessionId);
  });

  it('live: the long-wait note comes before the picker; Back returns, Continue opens it (#202)', async () => {
    pick.mockResolvedValue({ kind: 'cancel' });
    const api = new MockSafeTwinApi();
    Object.defineProperty(api, 'mode', { value: 'http' });
    await setup(api);
    await fireEvent.press(screen.getByRole('button', { name: pickerCopy.library }));
    expect(screen.getByText(scanCopy.waitNote)).toBeOnTheScreen();
    expect(pick).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByRole('button', { name: scanCopy.back }));
    expect(screen.queryByTestId('wait-note')).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: pickerCopy.camera }));
    await fireEvent.press(screen.getByRole('button', { name: scanCopy.continue }));
    expect(pick).toHaveBeenCalledWith('camera');
  });

  it('live: the note offers the demo room instead (#202)', async () => {
    const api = new MockSafeTwinApi();
    Object.defineProperty(api, 'mode', { value: 'http' });
    await render(<ScanFlow api={api} onDone={() => {}} autoPick={{ source: 'camera', at: 1 }} />);
    const note = within(await screen.findByTestId('wait-note'));
    await fireEvent.press(note.getByRole('button', { name: scanCopy.useDemo }));
    expect(await screen.findByRole('button', { name: scanCopy.check })).toBeOnTheScreen();
    expect(pick).not.toHaveBeenCalled();
  });

  it('offline too: 5 to 10 minutes, the demo room first, then Continue anyway opens the picker (the human)', async () => {
    pick.mockResolvedValue({ kind: 'cancel' });
    await setup();
    await fireEvent.press(screen.getByRole('button', { name: pickerCopy.camera }));
    const note = within(screen.getByTestId('wait-note'));
    expect(note.getByText(/5 to 10 minutes/)).toBeOnTheScreen();
    // The demo room is the first choice on the note.
    expect(note.getAllByRole('button')[0]).toHaveTextContent(scanCopy.useDemo);
    expect(pick).not.toHaveBeenCalled();
    await fireEvent.press(note.getByRole('button', { name: scanCopy.continue }));
    expect(pick).toHaveBeenCalledWith('camera');
  });

  it('bedroom: its photo comes first, with SAM 3.1 boxes once found, and no demo text (#197)', async () => {
    await setup();
    await fireEvent.press(screen.getByRole('button', { name: scanCopy.useDemo }));
    await chooseRoom('Bedroom');
    await screen.findByRole('button', { name: scanCopy.check });
    const frame = screen.getByTestId('processing-photo');
    expect(frame).toHaveProp('accessibilityLabel', `The bedroom photo, ${demoV3.room.objects.length} objects marked`);
    expect(within(frame).getAllByText(demoV3.room.objects[0].displayName).length).toBeGreaterThan(0);
    // The photo is the first thing in the processing block.
    const progress = screen.getByTestId('scan-progress');
    expect(within(progress).getAllByTestId('processing-photo')).toHaveLength(1);
    expect(screen.queryByTestId('scan-reveal')).toBeNull();
    expect(screen.queryByText(processingPhotoCopy.placeholder)).toBeNull(); // the bundled photo
    expect(screen.queryByText(/demo|cached/i)).toBeNull();
  });

  it('offline, a picked photo + Bedroom shows the bedroom photo with its boxes, no grey reveal (the human)', async () => {
    pick.mockResolvedValue(PHOTO);
    await setup();
    await fireEvent.press(screen.getByRole('button', { name: pickerCopy.library }));
    await fireEvent.press(screen.getByRole('button', { name: scanCopy.continue }));
    await chooseRoom('Bedroom');
    await screen.findByRole('button', { name: scanCopy.check });
    expect(screen.getByTestId('processing-photo')).toHaveProp('accessibilityLabel', `The bedroom photo, ${demoV3.room.objects.length} objects marked`);
    expect(screen.queryByTestId('scan-reveal')).toBeNull();
    expect(screen.queryByText(revealCopy.noPhoto)).toBeNull();
    expect(screen.queryByText(/Demo mode/)).toBeNull();
  });

  it('offline, a picked photo + Office lobby shows the picked photo without boxes (the lobby has no photo)', async () => {
    pick.mockResolvedValue(PHOTO);
    await setup();
    await fireEvent.press(screen.getByRole('button', { name: pickerCopy.library }));
    await fireEvent.press(screen.getByRole('button', { name: scanCopy.continue }));
    await chooseRoom('Office lobby');
    await screen.findByTestId('scan-progress');
    expect(screen.getByTestId('processing-photo')).toHaveProp('accessibilityLabel', 'Your room photo');
  });

  it('the scan reveal (#129) shows the lobby’s detected objects (no photo) and a tap skips it', async () => {
    await setup();
    await fireEvent.press(screen.getByRole('button', { name: scanCopy.useDemo }));
    await chooseRoom('Office lobby');
    const reveal = await screen.findByTestId('scan-reveal');
    expect(screen.queryByTestId('processing-photo')).toBeNull();
    expect(within(reveal).getByText(revealCopy.noPhoto)).toBeOnTheScreen();
    expect(within(reveal).getAllByText(demoLobby.room.objects[0].displayName).length).toBeGreaterThan(0);
    await fireEvent.press(reveal);
    expect(screen.queryByTestId('scan-reveal')).toBeNull();
    expect(screen.getByRole('button', { name: scanCopy.check })).toBeOnTheScreen();
  });

  it('steps fill in while the 3D models are built; Looks right only once ready', async () => {
    const api = new MockSafeTwinApi();
    let finish: (t: RoomSession) => void = () => {};
    api.reconstructObjects = ({ onProgress }) => {
      onProgress?.(fixtures.jobRunning);
      return new Promise((r) => (finish = r));
    };
    await setup(api);
    await fireEvent.press(screen.getByRole('button', { name: scanCopy.useDemo }));
    const pressed = chooseRoom('Bedroom');
    const progress = within(await screen.findByTestId('scan-progress'));
    expect(progress.getByText('3 of 7 3D models')).toBeOnTheScreen();
    expect(progress.getByLabelText('SAM 3D · building 3D objects: active')).toBeOnTheScreen();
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
    await chooseRoom('Bedroom');
    expect(await screen.findByText(/no longer in the server’s memory/)).toBeOnTheScreen();
    expect(screen.getAllByRole('button', { name: scanCopy.useDemo }).length).toBe(2);
  });

  it('a network error offers Try again and the offline demo, which completes', async () => {
    const api = new MockSafeTwinApi();
    api.analyzeRoom = () =>
      Promise.reject(new ApiError({ code: 'network_error', message: 'x', retryable: true, fallbackAvailable: false }, null));
    const { done } = await setup(api);
    await fireEvent.press(screen.getByRole('button', { name: scanCopy.useDemo }));
    await chooseRoom('Bedroom');
    expect(await screen.findByText('Cannot reach the SafeTwin server right now.')).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: scanCopy.retry })).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: scanCopy.offlineDemo }));
    await chooseRoom('Bedroom');
    await fireEvent.press(await screen.findByRole('button', { name: scanCopy.check }));
    await waitFor(() => expect(done).toHaveLength(1));
  });

  it('offline, the photo leads to one choice: Bedroom or Office lobby, each with its top view (#195)', async () => {
    pick.mockResolvedValue(PHOTO);
    await setup();
    await fireEvent.press(screen.getByRole('button', { name: pickerCopy.library }));
    await fireEvent.press(screen.getByRole('button', { name: scanCopy.continue }));
    const choice = within(screen.getByTestId('room-choice'));
    expect(choice.getByRole('button', { name: 'Bedroom, 9 objects' })).toBeOnTheScreen();
    expect(choice.getByRole('button', { name: 'Office lobby, 7 objects' })).toBeOnTheScreen();
    expect(choice.getAllByTestId('room-top-view')).toHaveLength(2);
    // The pick card waits behind the choice.
    expect(screen.queryByRole('button', { name: pickerCopy.camera })).toBeNull();
  });

  it('Office lobby → its 7 objects, its 3D preview, and its twin on Looks right (#195)', async () => {
    const { done } = await setup();
    await fireEvent.press(screen.getByRole('button', { name: scanCopy.useDemo }));
    await chooseRoom('Office lobby');
    const progress = within(await screen.findByTestId('scan-progress'));
    expect(progress.getByText('7 objects found')).toBeOnTheScreen();
    expect(progress.getByText('7 of 7 objects have a 3D model')).toBeOnTheScreen();
    expect(screen.getByTestId('room-preview')).toHaveTextContent(demoLobby.sessionId);
    await fireEvent.press(screen.getByRole('button', { name: scanCopy.check }));
    expect(done[0].sessionId).toBe(demoLobby.sessionId);
    expect(done[0].objects.map((o) => o.displayName)).toContain('Phone booth');
  });

  it('the bedroom photo is sized to its frame, not drawn at 1280 × 720 (the human: only wall showed)', async () => {
    await setup();
    await fireEvent.press(screen.getByRole('button', { name: scanCopy.useDemo }));
    await chooseRoom('Bedroom');
    const frame = await screen.findByTestId('processing-photo');
    await fireEvent(frame, 'layout', { nativeEvent: { layout: { x: 0, y: 0, width: 343, height: 193 } } });
    expect(screen.getByTestId('processing-photo-image')).toHaveStyle({ width: 343, height: 193 });
  });
});
