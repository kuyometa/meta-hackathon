// #197: only the resized, metadata-free copy of the bedroom photo is bundled.
type Fs = {
  readdirSync(path: string): string[];
  readFileSync(path: string): Uint8Array;
};
const fs = jest.requireActual<Fs>('fs');

const dir = 'assets/rooms'; // jest runs from frontend/
const bytes = fs.readFileSync(`${dir}/bedroom.jpg`);

/** JPEG marker ids of the segments before the image data (SOS). */
function markers(b: Uint8Array): number[] {
  const out: number[] = [];
  let i = 2;
  while (i + 4 <= b.length && b[i] === 0xff && b[i + 1] !== 0xda) {
    out.push(b[i + 1]);
    i += 2 + ((b[i + 2] << 8) | b[i + 3]);
  }
  return out;
}

const ascii = (b: Uint8Array) => Array.from(b, (c) => String.fromCharCode(c)).join('');

describe('bundled bedroom photo (#197)', () => {
  it('is a small JPEG (≤ 400 KB)', () => {
    expect([bytes[0], bytes[1]]).toEqual([0xff, 0xd8]);
    expect(bytes.length).toBeLessThanOrEqual(400 * 1024);
  });

  it('has no EXIF, XMP or GPS metadata (no APP1–APP15 segments)', () => {
    expect(markers(bytes).filter((m) => m >= 0xe1 && m <= 0xef)).toEqual([]);
    expect(ascii(bytes).includes('Exif')).toBe(false);
  });

  it('is the only room photo bundled (the lobby has none)', () => {
    expect(fs.readdirSync(dir)).toEqual(['bedroom.jpg']);
  });
});
