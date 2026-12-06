import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';

import App from '../../App';
import { scanCopy } from '../components/scan/ScanFlow';
import { pickPhoto } from '../components/scan/photoPicker';
import { homeCopy } from '../screens/HomeScreen';

jest.mock('../components/scan/photoPicker', () => ({
  ...jest.requireActual('../components/scan/photoPicker'),
  pickPhoto: jest.fn(async () => ({ kind: 'cancel' })),
}));

describe('App shell (#188)', () => {
  beforeEach(() => jest.mocked(pickPhoto).mockClear());

  it('Home has the mascot, the headline and three choices (#202)', async () => {
    await render(<App />);

    expect(await screen.findByRole('header', { name: `${homeCopy.headline}.` })).toBeOnTheScreen();
    expect(screen.getByRole('image', { name: 'SafeTwin mascot' })).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: homeCopy.scanCta })).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: homeCopy.uploadCta })).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: homeCopy.demoCta })).toBeOnTheScreen();
    // The human: "Feel safer at home", and the demo room first, above Scan and Upload.
    expect(homeCopy.headline).toBe('Feel safer at home');
    const actions = screen.getAllByRole('button', {
      name: new RegExp(`^(${homeCopy.demoCta}|${homeCopy.scanCta}|${homeCopy.uploadCta})$`),
    });
    [homeCopy.demoCta, homeCopy.scanCta, homeCopy.uploadCta].forEach((cta, i) => expect(actions[i]).toHaveTextContent(cta));
  });

  it('Use the demo room opens the bedroom at once: its photo first, no room choice, no picker (#202)', async () => {
    await render(<App />);

    await fireEvent.press(await screen.findByRole('button', { name: homeCopy.demoCta }));
    expect(await screen.findByTestId('processing-photo')).toBeOnTheScreen();
    expect(screen.queryByTestId('room-choice')).toBeNull();
    expect(pickPhoto).not.toHaveBeenCalled();
  });

  it('the tab bar keeps only Home and Reports (a linear flow)', async () => {
    await render(<App />);

    for (const tab of ['Home', 'Reports']) {
      expect(await screen.findByRole('button', { name: new RegExp(`^${tab}, tab`) })).toBeOnTheScreen();
    }
    for (const tab of ['Scan', 'Simulate', 'Agent']) {
      expect(screen.queryByRole('button', { name: new RegExp(`^${tab}, tab`) })).toBeNull();
    }
  });

  it('Scan a room: the long-wait note, then the camera', async () => {
    await render(<App />);

    await fireEvent.press(await screen.findByRole('button', { name: homeCopy.scanCta }));
    // The human: a real scan takes 5 to 10 minutes, so Scan says so first and offers the demo room.
    expect(await screen.findByText(scanCopy.waitNote)).toBeOnTheScreen();
    expect(pickPhoto).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByRole('button', { name: scanCopy.continue }));
    await waitFor(() => expect(pickPhoto).toHaveBeenCalledWith('camera'));
  });

  it('Upload a photo: the long-wait note, then the photo library', async () => {
    await render(<App />);

    await fireEvent.press(await screen.findByRole('button', { name: homeCopy.uploadCta }));
    // The human: a real scan takes 5 to 10 minutes, so Scan says so first and offers the demo room.
    expect(await screen.findByText(scanCopy.waitNote)).toBeOnTheScreen();
    expect(pickPhoto).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByRole('button', { name: scanCopy.continue }));
    await waitFor(() => expect(pickPhoto).toHaveBeenCalledWith('library'));
  });
});
