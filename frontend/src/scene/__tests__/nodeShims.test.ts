describe('nodeShims', () => {
  it('gives process a no-op emitWarning so three.cjs can load in React Native', () => {
    const proc = process as unknown as { emitWarning?: unknown };
    const original = proc.emitWarning;
    proc.emitWarning = undefined;
    try {
      jest.isolateModules(() => {
        // eslint-disable-next-line @typescript-eslint/no-require-imports -- re-run the module's side effect in isolation
        require('../nodeShims');
      });
      expect(typeof proc.emitWarning).toBe('function');
      expect(() => (proc.emitWarning as () => void)()).not.toThrow();
    } finally {
      proc.emitWarning = original;
    }
  });
});
