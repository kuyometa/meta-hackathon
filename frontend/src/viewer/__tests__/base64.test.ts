import { bytesToBase64, glbDataUri } from '../base64';

function reference(bytes: Uint8Array): string {
  let bin = '';
  bytes.forEach((b) => (bin += String.fromCharCode(b)));
  return btoa(bin);
}

describe('bytesToBase64', () => {
  it('matches btoa on small inputs, including padding', () => {
    for (const n of [0, 1, 2, 3, 4, 5]) {
      const bytes = Uint8Array.from({ length: n }, (_, i) => (i * 37 + 11) & 0xff);
      expect(bytesToBase64(bytes)).toBe(reference(bytes));
    }
  });

  it('is seamless across chunk boundaries', () => {
    const n = 3 * 0x2000 * 2 + 5;
    const bytes = Uint8Array.from({ length: n }, (_, i) => (i * 131 + (i >> 7)) & 0xff);
    expect(bytesToBase64(bytes)).toBe(reference(bytes));
  });

  it('builds a GLB data URI', () => {
    const glTF = new Uint8Array([0x67, 0x6c, 0x54, 0x46]);
    expect(glbDataUri(glTF)).toBe('data:model/gltf-binary;base64,Z2xURg==');
  });
});
