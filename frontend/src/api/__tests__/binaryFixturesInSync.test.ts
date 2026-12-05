// The demo-room files copied from contracts/fixtures/demo35 (#77) must equal the
// contract copies byte for byte (`npm run sync:fixtures`). Skipped while contracts/
// does not have them yet.
type Fs = {
  existsSync(path: string): boolean;
  readdirSync(path: string): string[];
  readFileSync(path: string): Uint8Array;
};
const fs = jest.requireActual<Fs>('fs');

const frontend = process.cwd();
const contracts = `${frontend}/../contracts/fixtures/demo35`;
const pairs: [string, string][] = [
  [`${contracts}/glb`, `${frontend}/assets/demo/meshes`],
  [contracts, `${frontend}/assets/demo/demo35`],
];

function same(a: Uint8Array, b: Uint8Array): boolean {
  return a.length === b.length && a.every((v, i) => v === b[i]);
}

describe('bundled demo-room files match contracts/fixtures/demo35', () => {
  const available = fs.existsSync(contracts);
  (available ? it : it.skip)('meshes and JSON are byte-identical', () => {
    for (const [from, to] of pairs) {
      const ext = from.endsWith('glb') ? '.glb' : '.json';
      const wanted = fs
        .readdirSync(from)
        .filter((f) => f.endsWith(ext) && (ext === '.glb' || ['room-session.json', 'earthquake.run.json'].includes(f)));
      expect(fs.readdirSync(to).filter((f) => f.endsWith(ext)).sort()).toEqual(wanted.sort());
      for (const f of wanted) {
        expect(same(fs.readFileSync(`${from}/${f}`), fs.readFileSync(`${to}/${f}`))).toBe(true);
      }
    }
  });

  it('bundles 9 GLBs, each with the glTF magic and within the 2 MB budget', () => {
    const dir = `${frontend}/assets/demo/meshes`;
    const glbs = fs.readdirSync(dir).filter((f) => f.endsWith('.glb'));
    expect(glbs).toHaveLength(9);
    for (const f of glbs) {
      const b = fs.readFileSync(`${dir}/${f}`);
      expect(String.fromCharCode(b[0], b[1], b[2], b[3])).toBe('glTF');
      expect(b.length).toBeLessThanOrEqual(2 * 1024 * 1024);
    }
  });
});
