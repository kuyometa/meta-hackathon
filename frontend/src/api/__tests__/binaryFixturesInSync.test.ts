// The demo room the app bundles (#128) must equal contracts/fixtures/demo-v2 byte for
// byte (`npm run sync:fixtures`), and match its SHA256SUMS. Skipped without contracts/.
type Fs = {
  existsSync(path: string): boolean;
  readdirSync(path: string): string[];
  readFileSync(path: string, enc?: string): Uint8Array & string;
};
const fs = jest.requireActual<Fs>('fs');
const crypto = jest.requireActual<{
  createHash(alg: string): { update(b: Uint8Array): { digest(enc: string): string } };
}>('crypto');

const frontend = process.cwd();
const contracts = `${frontend}/../contracts/fixtures/demo-v2`;
const pairs: [string, string, string][] = [
  [`${contracts}/glb`, `${frontend}/assets/demo/meshes`, '.glb'],
  [contracts, `${frontend}/assets/demo/demo-v2`, '.json'],
];
const sha = (b: Uint8Array) => crypto.createHash('sha256').update(b).digest('hex');

describe('bundled demo room matches contracts/fixtures/demo-v2', () => {
  const available = fs.existsSync(contracts);

  (available ? it : it.skip)('meshes and JSON are byte-identical (report.json not bundled)', () => {
    for (const [from, to, ext] of pairs) {
      const wanted = fs.readdirSync(from).filter((f) => f.endsWith(ext) && f !== 'report.json');
      expect(fs.readdirSync(to).filter((f) => f.endsWith(ext)).sort()).toEqual(wanted.sort());
      for (const f of wanted) expect(sha(fs.readFileSync(`${to}/${f}`))).toBe(sha(fs.readFileSync(`${from}/${f}`)));
    }
  });

  (available ? it : it.skip)('every bundled copy matches SHA256SUMS', () => {
    const sums = (fs.readFileSync(`${contracts}/SHA256SUMS`, 'utf8') as string)
      .split('\n')
      .map((l) => l.match(/^([0-9a-f]{64})\s+\*?(.+)$/))
      .filter((m): m is RegExpMatchArray => !!m);
    let checked = 0;
    for (const [, hash, name] of sums) {
      const file = name.trim();
      const copy = file.startsWith('glb/')
        ? `${frontend}/assets/demo/meshes/${file.slice(4)}`
        : `${frontend}/assets/demo/demo-v2/${file}`;
      if (!fs.existsSync(copy)) continue; // README / report.json are not bundled
      expect(sha(fs.readFileSync(copy))).toBe(hash);
      checked += 1;
    }
    expect(checked).toBe(22); // 12 JSON + 10 GLB
  });

  it('bundles exactly the 10 demo-v2 GLBs (demo35 dropped), each glTF and ≤ 2 MB', () => {
    const dir = `${frontend}/assets/demo/meshes`;
    const glbs = fs.readdirSync(dir).filter((f) => f.endsWith('.glb'));
    expect(glbs.sort()).toEqual(Array.from({ length: 10 }, (_, i) => `obj_${String(i + 1).padStart(2, '0')}.glb`));
    for (const f of glbs) {
      const b = fs.readFileSync(`${dir}/${f}`);
      expect(String.fromCharCode(b[0], b[1], b[2], b[3])).toBe('glTF');
      expect(b.length).toBeLessThanOrEqual(2 * 1024 * 1024);
    }
  });
});
