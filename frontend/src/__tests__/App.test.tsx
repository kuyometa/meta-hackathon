import { fireEvent, render, screen } from '@testing-library/react-native';

import App from '../../App';
import { confirmCopy } from '../screens/ConfirmObjectsScreen';
import { scanCopy } from '../components/scan/ScanFlow';
import { homeCopy } from '../screens/HomeScreen';

describe('App shell', () => {
  it('renders Home with both CTAs and the boundary note', async () => {
    await render(<App />);

    expect(await screen.findByText(homeCopy.headline)).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: homeCopy.scanCta })).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: homeCopy.demoCta })).toBeOnTheScreen();
    expect(screen.getByText(homeCopy.boundary)).toBeOnTheScreen();
  });

  it('shows the five spec §5 tabs', async () => {
    await render(<App />);

    for (const tab of ['Home', 'Scan', 'Simulate', 'Agent', 'Reports']) {
      expect(await screen.findByRole('button', { name: new RegExp(`^${tab}, tab`) })).toBeOnTheScreen();
    }
  });

  it('Scan a room opens the Scan tab', async () => {
    await render(<App />);

    await fireEvent.press(await screen.findByRole('button', { name: homeCopy.scanCta }));
    expect(await screen.findByText(scanCopy.how)).toBeOnTheScreen();
  });

  it('Try the demo room opens the confirm-objects screen', async () => {
    await render(<App />);

    await fireEvent.press(await screen.findByRole('button', { name: homeCopy.demoCta }));
    expect(await screen.findByText(confirmCopy.title)).toBeOnTheScreen();
  });
});
