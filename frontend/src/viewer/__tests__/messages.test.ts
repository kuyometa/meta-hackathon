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

  it('restores Reduce Motion when a reloaded page reports ready', () => {
    const pause = { type: 'pause' } as const;
    expect(readyCommands([], true)).toEqual([{ type: 'settings', reduceMotion: true }]);
    expect(readyCommands([pause], false)).toEqual([{ type: 'settings', reduceMotion: false }, pause]);
    // Unknown setting yet, or already queued: the queue goes as is.
    expect(readyCommands([pause], null)).toEqual([pause]);
    const queued = [{ type: 'settings', reduceMotion: true } as const, pause];
    expect(readyCommands(queued, true)).toBe(queued);
  });
});
