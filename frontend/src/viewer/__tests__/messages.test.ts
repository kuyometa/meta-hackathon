import { commandScript, parseViewerEvent, readyCommands } from '../messages';

describe('viewer bridge messages', () => {
  it('parses known events', () => {
    expect(parseViewerEvent('{"type":"fps","fps":58,"t":1.5,"playing":true}')).toEqual({
      type: 'fps',
      fps: 58,
      t: 1.5,
      playing: true,
    });
  });

  it('turns bad or unknown messages into errors', () => {
    expect(parseViewerEvent('not json').type).toBe('error');
    expect(parseViewerEvent('{"type":"hello"}')).toMatchObject({
      type: 'error',
      message: 'unknown viewer event',
    });
    expect(parseViewerEvent('null').type).toBe('error');
  });

  it('builds an injectable script that ends with true', () => {
    const js = commandScript({ type: 'seek', t: 2 });
    expect(js).toContain('window.__stViewer.receive({"type":"seek","t":2})');
    expect(js.trim().endsWith('true;')).toBe(true);
  });

  it('re-sends the current settings first when a (re)loaded page reports ready', () => {
    const pause = { type: 'pause' } as const;
    const dark = { reduceMotion: true, colorScheme: 'dark' } as const;
    expect(readyCommands([], dark)).toEqual([{ type: 'settings', ...dark }]);
    expect(readyCommands([pause], dark)).toEqual([{ type: 'settings', ...dark }, pause]);
    // Queued settings are older than the current ones and are dropped.
    const stale = { type: 'settings', reduceMotion: false, colorScheme: 'light' } as const;
    expect(readyCommands([stale, pause, stale], dark)).toEqual([{ type: 'settings', ...dark }, pause]);
  });
});
