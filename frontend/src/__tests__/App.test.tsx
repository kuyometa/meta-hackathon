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

  it('Scan a room opens Scan and the camera at once', async () => {
    await render(<App />);

    await fireEvent.press(await screen.findByRole('button', { name: homeCopy.scanCta }));
    expect(await screen.findByText(scanCopy.how)).toBeOnTheScreen();
    await waitFor(() => expect(pickPhoto).toHaveBeenCalledWith('camera'));
  });

  it('Upload a photo opens Scan and the photo library at once', async () => {
    await render(<App />);

    await fireEvent.press(await screen.findByRole('button', { name: homeCopy.uploadCta }));
    expect(await screen.findByText(scanCopy.how)).toBeOnTheScreen();
    await waitFor(() => expect(pickPhoto).toHaveBeenCalledWith('library'));
  });
});
