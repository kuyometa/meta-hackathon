import { fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';

import { ApiError } from '../../api/errors';
import { fixtures } from '../../api/fixtures';
import { MockSafeTwinApi } from '../../api/MockSafeTwinApi';
import type { RoomSession } from '../../api/types';
import { ScanFlow, scanCopy } from '../../components/scan/ScanFlow';
import { PRIVACY_LINE } from '../../components/scan/scanSteps';

async function setup(api = new MockSafeTwinApi()) {
  const done: RoomSession[] = [];
  await render(<ScanFlow api={api} onDone={(t) => done.push(t)} />);
  return { api, done };
}

describe('Scan (mock API)', () => {
  it('explains the flow, the privacy rule and the disabled camera', async () => {
    await setup();
    expect(screen.getByText(scanCopy.how)).toBeOnTheScreen();
    expect(screen.getByText(PRIVACY_LINE)).toBeOnTheScreen();
    expect(screen.getByLabelText(scanCopy.camera)).toBeDisabled();
  });

  it('demo room → steps with source badges → boxes become 3D → Check the objects', async () => {
    const { done } = await setup();
    await fireEvent.press(screen.getByRole('button', { name: scanCopy.useDemo }));
    const progress = within(await screen.findByTestId('scan-progress'));
    expect(progress.getByLabelText('Detecting objects (SAM 3.1): done')).toBeOnTheScreen();
    expect(progress.getByLabelText('Making it life-size: done')).toBeOnTheScreen();
    expect(progress.getByText('◇ Demo')).toBeOnTheScreen();
    expect(progress.getAllByText('◐ Cached').length).toBe(2);
    expect(progress.getByText('7 of 7 objects have a 3D model')).toBeOnTheScreen();
    expect(progress.getByText('◆ Bookshelf')).toBeOnTheScreen();

    await fireEvent.press(screen.getByRole('button', { name: scanCopy.check }));
    expect(done).toHaveLength(1);
    expect(done[0]).toEqual(fixtures.jobDone.result);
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
